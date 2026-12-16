// Server-only: pulls live data from aviationweather.gov and Open-Meteo, then runs the flight math.
import { currencyForFlight } from "./currency";
import type { Aircraft, Flight, Pilot } from "./types";
import * as C from "./calc";

const AWC = "https://aviationweather.gov/api/data/";
const UA = "SecondSeatDispatch/1.0 (pilot dispatch helper)";
const cache = new Map<string, { at: number; body: unknown }>();
const TTL = 5 * 60 * 1000;
export const clearCache = () => cache.clear();

export class SourceLog { ok: string[] = []; failed: string[] = []; }

async function get(url: string, kind: "json" | "text", log: SourceLog, label: string): Promise<any> {
  const key = kind + url;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) { log.ok.push(label); return hit.body; }
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: kind === "json" ? "application/json" : "text/plain" }, signal: AbortSignal.timeout(12000), cache: "no-store" });
    if (res.status === 204) { log.ok.push(label); const empty = kind === "json" ? [] : ""; cache.set(key, { at: Date.now(), body: empty }); return empty; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = kind === "json" ? await res.json() : await res.text();
    cache.set(key, { at: Date.now(), body });
    log.ok.push(label);
    return body;
  } catch (e) {
    log.failed.push(`${label} (${(e as Error).message})`);
    return kind === "json" ? null : "";
  }
}

const ids = (s: string) => s.toUpperCase().split(/[\s,]+/).filter((x) => /^[A-Z0-9]{3,4}$/.test(x));
const ft = (m: number) => Math.round(m * 3.28084);

export interface AirportWx {
  icao: string; name: string; lat: number; lon: number; elevFt: number;
  runways: C.RunwayInfo[]; metar: any | null; taf: any | null;
  now: C.Conditions | null; atTime: (C.Conditions & { lines: number }) | null;
  runwayWinds: C.RunwayWind[]; density: { pressureAlt: number; densityAlt: number } | null;
}

function metarConditions(m: any): C.Conditions | null {
  if (!m) return null;
  return { ceiling: C.ceilingOf(m.clouds, m.vertVis), vis: C.visNum(m.visib), wdir: m.wdir ?? null, wspd: m.wspd ?? 0, wgst: m.wgst ?? null, wx: m.wxString ?? null };
}

async function airportsWx(list: string[], times: Record<string, Date>, log: SourceLog): Promise<Record<string, AirportWx>> {
  const q = list.join(",");
  const [apts, metars, tafs] = await Promise.all([
    get(`${AWC}airport?ids=${q}&format=json`, "json", log, "Airport data"),
    get(`${AWC}metar?ids=${q}&format=json`, "json", log, "METARs"),
    get(`${AWC}taf?ids=${q}&format=json`, "json", log, "TAFs"),
  ]);
  const out: Record<string, AirportWx> = {};
  for (const icao of list) {
    const a = (apts ?? []).find((x: any) => x.icaoId === icao);
    const m = (metars ?? []).find((x: any) => x.icaoId === icao) ?? null;
    const t = (tafs ?? []).find((x: any) => x.icaoId === icao) ?? null;
    if (!a && !m) continue;
    const lat = a?.lat ?? m?.lat, lon = a?.lon ?? m?.lon, elevFt = ft(a?.elev ?? m?.elev ?? 0);
    const when = times[icao] ?? new Date();
    const s = Math.floor(when.getTime() / 1000);
    const atTime = t ? C.tafWorst(t.fcsts ?? [], s - 3600, s + 3600) : null;
    const now = metarConditions(m);
    const wind = atTime && (atTime.wspd || atTime.wgst) ? atTime : now;
    const runways: C.RunwayInfo[] = (a?.runways ?? []).map((r: any) => ({ id: r.id, alignment: Number(r.alignment), dimension: r.dimension, surface: r.surface }));
    out[icao] = {
      icao, name: a?.name?.trim() ?? m?.name ?? icao, lat, lon, elevFt, runways, metar: m, taf: t, now, atTime,
      runwayWinds: wind ? C.runwayWinds(runways, wind.wdir, wind.wspd ?? 0, wind.wgst) : [],
      density: m && m.altim && m.temp != null ? C.densityAltitude(elevFt, m.altim, m.temp) : null,
    };
  }
  return out;
}

async function windsAloft(points: C.LatLon[], when: Date, altitude: number, log: SourceLog) {
  const level = C.nearestLevel(altitude);
  const lat = points.map((p) => p.lat.toFixed(3)).join(","), lon = points.map((p) => p.lon.toFixed(3)).join(",");
  const vars = [850, 700, 500, 300].flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `temperature_${l}hPa`]).concat("freezing_level_height").join(",");
  const day = when.toISOString().slice(0, 10);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${vars}&wind_speed_unit=kn&models=gfs_seamless&timezone=GMT&start_date=${day}&end_date=${day}`;
  const body = await get(url, "json", log, "Winds aloft (Open-Meteo GFS)");
  if (!body) return { level, avg: null, samples: [] as any[] };
  const arr = Array.isArray(body) ? body : [body];
  const hour = when.getUTCHours();
  const samples = arr.map((b: any, i: number) => {
    const h = b.hourly; const at = (k: string) => h?.[k]?.[hour] ?? null;
    return {
      point: points[i],
      levels: [850, 700, 500, 300].map((l) => ({ hPa: l, dir: at(`wind_direction_${l}hPa`), spd: at(`wind_speed_${l}hPa`), tempC: at(`temperature_${l}hPa`) })),
      freezingLevelFt: at("freezing_level_height") != null ? ft(at("freezing_level_height")) : null,
    };
  });
  const atLevel = samples.map((s) => s.levels.find((l: any) => l.hPa === level)).filter((l: any) => l?.dir != null && l?.spd != null);
  return { level, avg: C.averageWind(atLevel.map((l: any) => ({ dir: l.dir, spd: l.spd }))), samples };
}

async function terrain(pts: C.LatLon[], log: SourceLog) {
  const p = C.thin(pts, 60);
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${p.map((x) => x.lat.toFixed(4)).join(",")}&longitude=${p.map((x) => x.lon.toFixed(4)).join(",")}`;
  const body = await get(url, "json", log, "Terrain elevation (Open-Meteo)");
  const elev: number[] = body?.elevation ?? [];
  return elev.length === p.length ? p.map((x, i) => ({ ...x, elevFt: ft(elev[i]) })) : [];
}

/** Pull altitudes, times and NOTAM text out of an FAA TFR detail XML (regex: the schema is large and stable). */
export function parseTfrXml(xml: string) {
  const tag = (t: string) => xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1]?.trim() ?? null;
  const ft = (code: string | null, val: string | null, uom: string | null) => {
    if (val == null) return null; const n = Number(val); if (!Number.isFinite(n)) return null;
    const feet = uom === "FL" || code === "STD" ? n * 100 : n;
    return { ft: feet, ref: code === "HEI" ? "AGL" : code === "STD" ? "FL" : "MSL" };
  };
  return {
    top: ft(tag("codeDistVerUpper"), tag("valDistVerUpper"), tag("uomDistVerUpper")),
    bottom: ft(tag("codeDistVerLower"), tag("valDistVerLower"), tag("uomDistVerLower")),
    effective: tag("dateEffective"), expires: tag("dateExpire"), timeZone: tag("codeTimeZone"),
    text: (tag("txtDescrUSNS") ?? tag("txtDescrPurpose") ?? "").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").slice(0, 1500),
  };
}

async function tfrsOnRoute(pts: C.LatLon[], log: SourceLog) {
  const url = "https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=500&outputFormat=application/json&srsname=EPSG:4326";
  const fc = await get(url, "json", log, "TFRs (FAA)");
  const hits = ((fc?.features ?? []) as any[]).map((f) => {
    const g = f.geometry; const rings: number[][][] = g?.type === "Polygon" ? [g.coordinates[0]] : g?.type === "MultiPolygon" ? g.coordinates.map((p: any) => p[0]) : [];
    const polys = rings.map((r) => r.map(([lon, lat]) => ({ lat, lon })));
    return { f, polys };
  }).filter(({ polys }) => polys.some((p) => C.routeCrosses(pts, p, 5))).slice(0, 8);
  return Promise.all(hits.map(async ({ f, polys }) => {
    const p = f.properties ?? {};
    const id = String(p.NOTAM_KEY ?? f.id ?? "").replace(/^V_TFR_LOC\./, "").split("-")[0];
    const xml = id ? await get(`https://tfr.faa.gov/download/detail_${id.replace("/", "_")}.xml`, "text", log, `TFR ${id} details`) : "";
    const d = xml ? parseTfrXml(xml) : null;
    return { id, title: p.TITLE ?? "", type: p.LEGAL ?? "", coords: polys[0], extraRings: polys.slice(1),
      base: d?.bottom?.ft ?? 0, top: d?.top?.ft ?? null, baseRef: d?.bottom?.ref ?? null, topRef: d?.top?.ref ?? null,
      effective: d?.effective ?? null, expires: d?.expires ?? null, timeZone: d?.timeZone ?? null, text: d?.text ?? "",
      link: id ? `https://tfr.faa.gov/tfr3/?page=detail_${id.replace("/", "_")}` : "https://tfr.faa.gov" };
  }));
}

const coordsOf = (x: any): C.LatLon[] => (x.coords ?? []).map((c: any) => ({ lat: Number(c.lat), lon: Number(c.lon) }));

function hazardsOnRoute<T>(list: any[] | null, pts: C.LatLon[], when: Date, label: (x: any) => T): T[] {
  const t = when.getTime() / 1000;
  return (list ?? []).filter((x) => {
    const coords = (x.coords ?? []).map((c: any) => ({ lat: Number(c.lat), lon: Number(c.lon) }));
    const from = x.validTimeFrom ?? x.issueTime ?? 0, to = x.validTimeTo ?? x.expireTime ?? Infinity;
    return C.routeCrosses(pts, coords) && to >= t - 3600;
  }).map(label);
}

export async function buildBriefing(pilot: Pilot, ac: Aircraft, f: Flight) {
  const log = new SourceLog();
  if (!f?.dep || !f?.dest) throw new Error("Enter a departure and destination.");
  const dep = f.dep.toUpperCase(), dest = f.dest.toUpperCase();
  const alts = ids(f.alternates).filter((x) => x !== dep && x !== dest);
  const etd = new Date(f.etdUtc);

  // First pass for coordinates, then the times each airport matters.
  const prelim = await airportsWx([dep, dest, ...alts], { [dep]: etd }, log);
  const A = prelim[dep], B = prelim[dest];
  if (!A || !B) {
    if (log.failed.length) throw new Error(`aviationweather.gov could not be reached: ${log.failed.join("; ")}`);
    throw new Error(`Could not find ${!A ? dep : dest} in aviationweather.gov airport data. Use the 4-letter ICAO id (e.g. KDEN).`);
  }
  const pts = C.routePoints(A, B, 10);
  const sample = [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]];
  const winds = await windsAloft(sample, etd, f.altitude, log);
  const leg = C.planLeg(ac, { ...A, elev: A.elevFt }, { ...B, elev: B.elevFt }, f.altitude, winds.avg);
  const eta = new Date(etd.getTime() + leg.eteMin * 60000);

  const times: Record<string, Date> = { [dep]: etd, [dest]: eta };
  for (const x of alts) times[x] = new Date(eta.getTime() + 60 * 60000);
  const wx = await airportsWx([dep, dest, ...alts], times, log); // cached, re-evaluated at the right times

  const altLegs = alts.filter((x) => wx[x]).map((x) => ({ icao: x, ...C.planLeg(ac, { ...B, elev: B.elevFt }, { ...wx[x], elev: wx[x].elevFt }, Math.min(f.altitude, 9000), winds.avg) }));
  const altn = C.alternateRequired(wx[dest].atTime);
  const altFuel = altLegs[0]?.tripGal ?? 0;
  const fuel = C.fuelPlan(ac, f, leg.tripGal, f.rules === "IFR" ? altFuel : 0);
  const wb = C.weightBalance(ac, f, leg.tripGal);
  const duty = C.dutyCheck(pilot, f, eta);

  const [pirepDep, pirepDest, sigmets, gairmets, cwas] = await Promise.all([
    get(`${AWC}pirep?id=${dep}&distance=100&age=3&format=raw`, "text", log, `PIREPs near ${dep}`),
    get(`${AWC}pirep?id=${dest}&distance=100&age=3&format=raw`, "text", log, `PIREPs near ${dest}`),
    get(`${AWC}airsigmet?format=json`, "json", log, "SIGMETs"),
    get(`${AWC}gairmet?format=json`, "json", log, "G-AIRMETs"),
    get(`${AWC}cwa?format=json`, "json", log, "Center Weather Advisories"),
  ]);
  const sig = hazardsOnRoute(sigmets, pts, etd, (s) => ({ id: `${s.airSigmetType} ${s.seriesId ?? ""}`.trim(), hazard: s.hazard, raw: s.rawAirSigmet, validTo: s.validTimeTo ? new Date(s.validTimeTo * 1000).toISOString() : null,
    base: C.altFt(s.altitudeLow1 ?? s.altitudeLow2) ?? 0, top: C.altFt(s.altitudeHi2 ?? s.altitudeHi1), coords: coordsOf(s) }));
  const gSeen = new Set<string>();
  const gair = hazardsOnRoute(gairmets, pts, etd, (g) => ({ product: g.product, hazard: g.hazard, dueTo: g.due_to, top: C.altFt(g.top), base: C.altFt(g.base), fzlbase: g.fzlbase, fzltop: g.fzltop, validTime: g.validTime, forecastHour: g.forecastHour, coords: coordsOf(g) }))
    .filter((g: any) => { const k = `${g.product}|${g.hazard}|${g.dueTo}`; if (gSeen.has(k)) return false; gSeen.add(k); return true; });
  const cwa = hazardsOnRoute(cwas, pts, etd, (c) => ({ id: `${c.cwsu ?? ""} ${c.seriesId ?? c.name ?? ""}`.trim(), hazard: c.hazard, raw: c.cwaText ?? c.rawCWA ?? c.text, base: C.altFt(c.base), top: C.altFt(c.top), coords: coordsOf(c) }));
  const [terrainProfile, tfrs] = await Promise.all([terrain(pts, log), tfrsOnRoute(pts, log)]);
  const cats: Record<string, { now: C.FltCat | null; atTime: C.FltCat | null }> = {};
  for (const [k, a] of Object.entries(wx)) cats[k] = { now: a.now ? C.flightCategory(a.now.ceiling, a.now.vis) : null, atTime: a.atTime ? C.flightCategory(a.atTime.ceiling, a.atTime.vis) : null };

  const pilotMins = {
    [dep]: C.minimumsCheck(wx[dep].atTime ?? wx[dep].now, pilot, f.rules, f.night),
    [dest]: C.minimumsCheck(wx[dest].atTime ?? wx[dest].now, pilot, f.rules, f.night),
  };
  const xwindFlags: string[] = [];
  for (const k of [dep, dest]) {
    const best = wx[k].runwayWinds[0];
    if (best && best.gustCross > pilot.mins.maxXwind) xwindFlags.push(`${k}: best runway ${best.end} has ${best.gustCross} kt crosswind (with gusts), over your ${pilot.mins.maxXwind} kt limit.`);
    if (best && best.head < -10) xwindFlags.push(`${k}: best runway ${best.end} has a ${-best.head} kt tailwind.`);
  }
  const cur = currencyForFlight(pilot, etd.toISOString(), f, ac);
  const equipment: string[] = [];
  if (f.altitude > 12500 && !ac.oxygen) equipment.push(`Planned ${f.altitude} ft needs oxygen planning (91.211) and the aircraft has none listed.`);
  if (f.altitude > ac.serviceCeiling) equipment.push(`Planned altitude is above the ${ac.serviceCeiling} ft service ceiling.`);
  const icingOnRoute = gair.some((g: any) => g.hazard === "ICE") || sig.some((s: any) => s.hazard === "ICE");
  if (icingOnRoute && !ac.fiki) equipment.push("Icing advisories cross the route and the aircraft is not FIKI.");

  return {
    generatedAt: new Date().toISOString(),
    flight: { dep, dest, alternates: alts, route: f.route, altitude: f.altitude, rules: f.rules, night: f.night, etdUtc: etd.toISOString(), etaUtc: eta.toISOString() },
    aircraft: { tail: ac.tail, type: ac.type, equipment: ac.equipment, fiki: ac.fiki, oxygen: ac.oxygen, squawks: ac.squawks },
    airports: wx, leg, alternateLegs: altLegs, alternateRule: altn, fuel, weightBalance: wb, duty,
    currency: cur.blocks, currencyWatch: cur.watch, currencyItems: cur.items, personalMinimums: pilotMins, crosswind: xwindFlags, equipment,
    winds, hazards: { sigmets: sig, gairmets: gair, cwas: cwa, tfrs }, categories: cats, route: C.thin(pts, 80), terrain: terrainProfile, pireps: { [dep]: pirepDep, [dest]: pirepDest },
    sources: { ok: [...new Set(log.ok)], failed: [...new Set(log.failed)] },
  };
}
export type Briefing = Awaited<ReturnType<typeof buildBriefing>>;

/** Nearby airports with current weather, for a divert decision. */
export async function nearby(lat: number, lon: number, radiusNm: number) {
  const log = new SourceLog();
  const d = radiusNm / 60, dl = d / Math.cos((lat * Math.PI) / 180);
  const bbox = [lat - d, lon - dl, lat + d, lon + dl].map((n) => n.toFixed(2)).join(",");
  const m = await get(`${AWC}metar?bbox=${bbox}&format=json`, "json", log, "Nearby METARs");
  const list = (m ?? []).map((x: any) => ({ icao: x.icaoId, name: x.name, raw: x.rawOb, fltCat: x.fltCat, distanceNm: Math.round(C.distanceNm({ lat, lon }, { lat: x.lat, lon: x.lon })) }))
    .filter((x: any) => x.distanceNm <= radiusNm).sort((a: any, b: any) => a.distanceNm - b.distanceNm).slice(0, 12);
  return { list, sources: log };
}
