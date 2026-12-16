// Pure flight-planning math. No network. All directions are TRUE, speeds in knots.
import type { Aircraft, Flight, Pilot } from "./types";

const R_NM = 3440.065;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
export const norm360 = (d: number) => ((d % 360) + 360) % 360;
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface LatLon { lat: number; lon: number; }

export function distanceNm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function trueCourse(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return norm360(deg(Math.atan2(y, x)));
}

/** Points along the straight line a→b (good enough for route sampling under ~1,000 NM). */
export function routePoints(a: LatLon, b: LatLon, stepNm = 10): LatLon[] {
  const n = Math.max(1, Math.ceil(distanceNm(a, b) / stepNm));
  return Array.from({ length: n + 1 }, (_, i) => ({ lat: a.lat + ((b.lat - a.lat) * i) / n, lon: a.lon + ((b.lon - a.lon) * i) / n }));
}

/** Headwind (+) / tailwind (−) and crosswind (+ from right) for a heading. */
export function windComponents(heading: number, wdir: number, wspd: number) {
  const a = rad(wdir - heading);
  return { head: wspd * Math.cos(a), cross: wspd * Math.sin(a) };
}

/** Wind triangle: ground speed and wind correction angle. */
export function groundSpeed(tas: number, course: number, wdir: number, wspd: number) {
  const a = rad(wdir - course);
  const wca = Math.asin(Math.max(-1, Math.min(1, (wspd * Math.sin(a)) / tas)));
  const gs = tas * Math.cos(wca) - wspd * Math.cos(a);
  return { gs: Math.max(gs, 1), wca: deg(wca) };
}

export function pointInPolygon(p: LatLon, poly: LatLon[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].lon, yi = poly[i].lat, xj = poly[j].lon, yj = poly[j].lat;
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance (NM) from p to segment a-b, on a local flat projection (fine at these scales). */
export function distToSegmentNm(p: LatLon, a: LatLon, b: LatLon): number {
  const k = Math.cos(rad(p.lat)) * 60;
  const ax = (a.lon - p.lon) * k, ay = (a.lat - p.lat) * 60, bx = (b.lon - p.lon) * k, by = (b.lat - p.lat) * 60;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** True when the route passes through the area or within bufferNm of its edge. */
export function routeCrosses(points: LatLon[], poly: LatLon[], bufferNm = 25): boolean {
  if (poly.length < 3) return false;
  return points.some((p) => pointInPolygon(p, poly) || poly.some((v, i) => i > 0 && distToSegmentNm(p, poly[i - 1], v) <= bufferNm));
}

// ---------- Runways ----------
export interface RunwayInfo { id: string; alignment: number; dimension?: string; surface?: string; }
export interface RunwayWind { end: string; heading: number; head: number; cross: number; gustCross: number; length?: string; }

export function runwayWinds(runways: RunwayInfo[], wdir: number | "VRB" | null, wspd: number, wgst: number | null): RunwayWind[] {
  const out: RunwayWind[] = [];
  for (const rw of runways) {
    if (rw.alignment == null || isNaN(rw.alignment)) continue;
    const ends = rw.id.split("/");
    ends.forEach((end, i) => {
      const hdg = norm360(rw.alignment + i * 180);
      if (wdir === "VRB" || wdir == null) {
        out.push({ end, heading: hdg, head: 0, cross: wspd, gustCross: wgst ?? wspd, length: rw.dimension });
        return;
      }
      const c = windComponents(hdg, wdir, wspd);
      const g = wgst ? windComponents(hdg, wdir, wgst) : c;
      out.push({ end, heading: hdg, head: r1(c.head), cross: r1(Math.abs(c.cross)), gustCross: r1(Math.abs(g.cross)), length: rw.dimension });
    });
  }
  return out.sort((a, b) => b.head - a.head || a.cross - b.cross);
}

// ---------- Atmosphere ----------
export function densityAltitude(elevFt: number, altimHpa: number, tempC: number) {
  const inHg = altimHpa * 0.02953;
  const pa = elevFt + (29.92 - inHg) * 1000;
  const isa = 15 - (2 * pa) / 1000;
  return { pressureAlt: Math.round(pa), densityAlt: Math.round(pa + 120 * (tempC - isa)) };
}

// ---------- Weather decode ----------
export interface Cloud { cover: string; base: number | null; }
export interface Conditions { ceiling: number | null; vis: number; wdir: number | "VRB" | null; wspd: number; wgst: number | null; wx?: string | null; }

export function visNum(v: string | number | null | undefined): number {
  if (v == null || v === "") return 10;
  if (typeof v === "number") return v;
  const s = v.replace("+", "").trim();
  if (s.includes("/")) {
    const parts = s.split(" ");
    let t = 0;
    for (const p of parts) { if (p.includes("/")) { const [n, d] = p.split("/").map(Number); t += n / d; } else t += Number(p); }
    return t;
  }
  return Number(s) || 10;
}

export function ceilingOf(clouds: Cloud[] | undefined, vertVis?: number | null): number | null {
  const layers = (clouds ?? []).filter((c) => ["BKN", "OVC", "OVX"].includes(c.cover) && c.base != null).map((c) => c.base as number);
  if (vertVis != null) layers.push(vertVis);
  return layers.length ? Math.min(...layers) : null;
}

export interface TafPeriod { timeFrom: number; timeTo: number; fcstChange: string | null; probability?: number | null; wdir: number | "VRB" | null; wspd: number | null; wgst: number | null; visib: string | number | null; clouds: Cloud[]; vertVis?: number | null; wxString?: string | null; }

/** Worst conditions forecast in [from, to] (unix seconds), counting TEMPO/PROB lines. */
export function tafWorst(fcsts: TafPeriod[], from: number, to: number): (Conditions & { lines: number }) | null {
  const hits = fcsts.filter((f) => f.timeFrom < to && f.timeTo > from);
  if (!hits.length) return null;
  let ceiling: number | null = null, vis = 99, wspd = 0, wgst: number | null = null, wdir: Conditions["wdir"] = null;
  // Base-line ceilings/vis carry into TEMPO lines that omit them, so evaluate each line on its own.
  for (const f of hits) {
    const c = ceilingOf(f.clouds, f.vertVis);
    const hasCloud = (f.clouds?.length ?? 0) > 0 || f.vertVis != null;
    if (hasCloud && c != null && (ceiling == null || c < ceiling)) ceiling = c;
    if (f.visib !== "" && f.visib != null) vis = Math.min(vis, visNum(f.visib));
    if ((f.wgst ?? f.wspd ?? 0) >= (wgst ?? wspd)) { wspd = f.wspd ?? 0; wgst = f.wgst; wdir = f.wdir; }
  }
  return { ceiling, vis: vis === 99 ? 10 : vis, wdir, wspd, wgst, lines: hits.length };
}

/** 14 CFR 91.169(b): alternate required unless ETA±1h forecast is ceiling ≥2,000 and vis ≥3 SM. */
export function alternateRequired(worst: Conditions | null): { required: boolean; reason: string } {
  if (!worst) return { required: true, reason: "No TAF covers ETA ±1 hr, so an alternate is required." };
  const ceilOk = worst.ceiling == null || worst.ceiling >= 2000;
  const visOk = worst.vis >= 3;
  if (ceilOk && visOk) return { required: false, reason: `Forecast ETA ±1 hr: ceiling ${worst.ceiling ?? "none"} ft, vis ${worst.vis} SM (1-2-3 rule met).` };
  return { required: true, reason: `Forecast ETA ±1 hr: ceiling ${worst.ceiling ?? "none"} ft, vis ${worst.vis} SM, below 2,000 ft / 3 SM.` };
}

export function minimumsCheck(c: Conditions | null, pilot: Pilot, rules: "VFR" | "IFR", night: boolean): string[] {
  if (!c) return ["No forecast to check against personal minimums."];
  const m = pilot.mins;
  const [ceil, vis] = rules === "IFR" ? [m.ifrCeil, m.ifrVis] : night ? [m.nightVfrCeil, m.nightVfrVis] : [m.dayVfrCeil, m.dayVfrVis];
  const out: string[] = [];
  if (c.ceiling != null && c.ceiling < ceil) out.push(`Ceiling ${c.ceiling} ft is below your ${ceil} ft minimum.`);
  if (c.vis < vis) out.push(`Visibility ${c.vis} SM is below your ${vis} SM minimum.`);
  if ((c.wgst ?? 0) > m.maxGust) out.push(`Gusts ${c.wgst} kt exceed your ${m.maxGust} kt limit.`);
  return out;
}

// ---------- Fuel & time ----------
export interface LegPlan {
  distanceNm: number; course: number; windDir: number | null; windSpd: number | null;
  headwind: number; gs: number; climbMin: number; cruiseMin: number; descentMin: number; eteMin: number;
  tripGal: number;
}

export function planLeg(ac: Aircraft, a: LatLon & { elev: number }, b: LatLon & { elev: number }, altitude: number, wind: { dir: number; spd: number } | null): LegPlan {
  const dist = distanceNm(a, b);
  const course = trueCourse(a, b);
  const w = wind ?? { dir: 0, spd: 0 };
  const climbMin = Math.max(0, (altitude - a.elev) / Math.max(ac.climbFpm, 100));
  const descentMin = Math.max(0, (altitude - b.elev) / 500);
  const climbGs = groundSpeed(ac.climbTas || ac.cruiseTas * 0.8, course, w.dir, w.spd).gs;
  const cruise = groundSpeed(ac.cruiseTas, course, w.dir, w.spd);
  let climbNm = (climbGs * climbMin) / 60, descNm = (cruise.gs * descentMin) / 60;
  let cMin = climbMin, dMin = descentMin;
  if (climbNm + descNm > dist) { // short leg: scale climb/descent to fit
    const k = dist / (climbNm + descNm); cMin *= k; dMin *= k; climbNm *= k; descNm *= k;
  }
  const cruiseNm = Math.max(0, dist - climbNm - descNm);
  const cruiseMin = (cruiseNm / cruise.gs) * 60;
  const tripGal = (cMin / 60) * ac.climbGph + (cruiseMin / 60) * ac.cruiseGph + (dMin / 60) * ac.descentGph;
  return {
    distanceNm: r1(dist), course: Math.round(course), windDir: wind?.dir ?? null, windSpd: wind?.spd ?? null,
    headwind: r1(windComponents(course, w.dir, w.spd).head), gs: Math.round(cruise.gs),
    climbMin: Math.round(cMin), cruiseMin: Math.round(cruiseMin), descentMin: Math.round(dMin),
    eteMin: Math.round(cMin + cruiseMin + dMin), tripGal: r1(tripGal),
  };
}

export interface FuelPlan { taxi: number; trip: number; alternate: number; reserve: number; reserveRule: string; contingency: number; required: number; onBoard: number; extra: number; landing: number; enduranceMin: number; ok: boolean; }

export function fuelPlan(ac: Aircraft, f: Flight, tripGal: number, altnGal: number): FuelPlan {
  const reserveMin = f.rules === "IFR" ? 45 : f.night ? 45 : 30;
  const reserveRule = f.rules === "IFR" ? "91.167: fly to alternate + 45 min" : f.night ? "91.151: VFR night 45 min" : "91.151: VFR day 30 min";
  const up = (n: number) => Math.ceil(n * 10) / 10; // round against the pilot
  const reserve = up((reserveMin / 60) * ac.cruiseGph);
  const contingency = up(tripGal * 0.1);
  const taxi = up(ac.taxiFuel);
  const trip = up(tripGal), alternate = up(altnGal);
  const required = up(taxi + trip + alternate + reserve + contingency);
  const onBoard = Math.min(f.fuelOnBoard, ac.usableFuel);
  const landing = r1(onBoard - taxi - trip);
  return {
    taxi, trip, alternate, reserve, reserveRule, contingency, required, onBoard,
    extra: r1(onBoard - required), landing, enduranceMin: Math.floor(((onBoard - taxi) / ac.cruiseGph) * 60), ok: onBoard >= required,
  };
}

export function weightBalance(ac: Aircraft, f: Flight, tripGal: number) {
  const lbPerGal = ac.fuelType === "Jet-A" ? 6.7 : 6.0;
  const payload = f.people.reduce((s, p) => s + (Number(p) || 0), 0) + (Number(f.baggage) || 0);
  const rampWeight = Math.round(ac.emptyWeight + payload + f.fuelOnBoard * lbPerGal);
  const takeoff = Math.round(rampWeight - ac.taxiFuel * lbPerGal);
  const landing = Math.round(takeoff - tripGal * lbPerGal);
  return { payload, rampWeight, takeoff, landing, maxGross: ac.maxGross, overBy: Math.max(0, takeoff - ac.maxGross), note: "Totals only. Check CG against your POH loading envelope." };
}

export function dutyCheck(pilot: Pilot, f: Flight, etaUtc: Date) {
  if (!f.dutyStartUtc) return { hoursAtEta: null, hoursLeft: null, text: "Duty start not entered." };
  const start = new Date(f.dutyStartUtc).getTime();
  const hrs = (etaUtc.getTime() - start) / 3.6e6;
  const left = pilot.dutyLimitHr - hrs;
  return { hoursAtEta: r1(hrs), hoursLeft: r1(left), text: left < 0 ? `Over your ${pilot.dutyLimitHr} hr duty limit by ${r1(-left)} hr at ETA.` : `${r1(left)} hr left on your ${pilot.dutyLimitHr} hr duty day at ETA.` };
}

export function currencyCheck(pilot: Pilot, onDate: Date, rules: "VFR" | "IFR"): string[] {
  const out: string[] = [];
  const before = (d: string) => d && new Date(d + "T23:59:59Z") < onDate;
  if (pilot.flightReview) {
    const due = new Date(pilot.flightReview + "T00:00:00Z"); due.setUTCMonth(due.getUTCMonth() + 25); due.setUTCDate(0); // end of 24th calendar month
    if (due < onDate) out.push("Flight review is past due (61.56).");
  }
  if (before(pilot.medicalExpires)) out.push("Medical has expired.");
  if (rules === "IFR" && before(pilot.ifrCurrentUntil)) out.push("IFR currency has lapsed (61.57(c)).");
  return out;
}

/** Pick the pressure level nearest the planned altitude. */
export function nearestLevel(altFt: number): 850 | 700 | 500 | 300 {
  const levels: [number, 850 | 700 | 500 | 300][] = [[5000, 850], [10000, 700], [18000, 500], [30000, 300]];
  return levels.reduce((best, l) => (Math.abs(l[0] - altFt) < Math.abs(best[0] - altFt) ? l : best))[1];
}

/** Average several wind vectors. */
export function averageWind(ws: { dir: number; spd: number }[]): { dir: number; spd: number } | null {
  if (!ws.length) return null;
  let u = 0, v = 0;
  for (const w of ws) { u += w.spd * Math.sin(rad(w.dir)); v += w.spd * Math.cos(rad(w.dir)); }
  u /= ws.length; v /= ws.length;
  return { dir: Math.round(norm360(deg(Math.atan2(u, v)))), spd: Math.round(Math.hypot(u, v)) };
}

export type FltCat = "VFR" | "MVFR" | "IFR" | "LIFR";
/** FAA flight category from ceiling (ft AGL) and visibility (SM). */
export function flightCategory(ceiling: number | null, vis: number): FltCat {
  const c = ceiling ?? 99999;
  if (c < 500 || vis < 1) return "LIFR";
  if (c < 1000 || vis < 3) return "IFR";
  if (c <= 3000 || vis <= 5) return "MVFR";
  return "VFR";
}

/** Altitude in feet from AWC fields that may be feet, hundreds of feet, "FL180" or "SFC". */
export function altFt(v: unknown): number | null {
  if (v == null || v === "") return null;
  const s = String(v).toUpperCase().trim();
  if (s === "SFC") return 0;
  const n = Number(s.replace(/^FL/, ""));
  if (!Number.isFinite(n)) return null;
  return s.startsWith("FL") || n < 1000 ? n * 100 : n;
}

/** Keep at most n evenly spaced items. */
export function thin<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  return Array.from({ length: n }, (_, i) => arr[Math.round((i * (arr.length - 1)) / (n - 1))]);
}
