"use client";
import type { Flight, Pilot, Release, Aircraft } from "../../lib/types";

type Level = "red" | "amber" | "green" | "grey";
interface Tile { label: string; value: string; sub: string; level: Level; }
const catLevel = (c: string | null | undefined, rules: string): Level => !c ? "grey" : c === "VFR" ? "green" : c === "MVFR" ? "amber" : c === "IFR" ? (rules === "IFR" ? "amber" : "red") : "red";
const worst = (...l: Level[]): Level => (l.includes("red") ? "red" : l.includes("amber") ? "amber" : l.includes("green") ? "green" : "grey");
const wind = (c: any) => (c ? `${c.wdir === "VRB" ? "VRB" : String(c.wdir ?? 0).padStart(3, "0")}° ${c.wspd ?? 0}${c.wgst ? `G${c.wgst}` : ""} kt` : "no wind data");

export function tilesFor(b: any, f: Flight, pilot: Pilot, ac?: Aircraft): Tile[] {
  const dep = b.airports[b.flight.dep], dest = b.airports[b.flight.dest];
  const cat = b.categories ?? {};
  const t: Tile[] = [];
  for (const [name, a, when] of [["Departure", dep, "at ETD"], ["Destination", dest, "at ETA"]] as const) {
    const c = cat[a.icao]?.atTime ?? cat[a.icao]?.now;
    const cond = a.atTime ?? a.now;
    const mins = b.personalMinimums?.[a.icao] ?? [];
    t.push({ label: `${name} ${a.icao}`, value: c ? (mins.length ? `${c}, over your limits` : c) : "No data", sub: `${when}: ${cond?.ceiling ? `ceiling ${cond.ceiling} ft, ` : "no ceiling, "}${cond?.vis ?? "?"} SM, ${wind(cond)}${mins.length ? ` · ${mins[0]}` : ""}`, level: worst(catLevel(c, f.rules), mins.length ? "red" : "green") });
  }
  const rw = dest.runwayWinds?.[0];
  if (rw) {
    const lim = pilot.mins.maxXwind;
    t.push({ label: `Crosswind ${dest.icao}`, value: `${rw.gustCross} kt`, sub: `Best runway ${rw.end}, ${rw.head >= 0 ? `${rw.head} kt headwind` : `${-rw.head} kt TAILWIND`}. Your limit ${lim} kt.`, level: rw.gustCross > lim || rw.head < -10 ? "red" : rw.gustCross > lim * 0.75 ? "amber" : "green" });
  }
  const fu = b.fuel;
  t.push({ label: "Fuel", value: `Lands with ${fu.landing} gal`, sub: fu.ok ? `${fu.extra} gal above required (${fu.required} gal).` : `SHORT ${Math.abs(fu.extra)} gal of the ${fu.required} gal required.`, level: !fu.ok ? "red" : ac && fu.extra < ac.cruiseGph * 0.5 ? "amber" : "green" });
  const h = b.hazards;
  const names = [...h.sigmets.map((s: any) => `${s.hazard} SIGMET`), ...h.gairmets.map((g: any) => `${g.hazard} G-AIRMET`), ...h.cwas.map(() => "CWA")];
  t.push({ label: "Hazards on route", value: names.length ? `${names.length} active` : "None", sub: names.length ? [...new Set(names)].join(", ") : "No SIGMETs, G-AIRMETs or CWAs within 25 NM.", level: h.sigmets.length ? "red" : names.length ? "amber" : "green" });
  const tf = h.tfrs ?? [];
  t.push({ label: "TFRs on route", value: tf.length ? `${tf.length} TFR${tf.length > 1 ? "s" : ""}` : "None", sub: tf.length ? tf.map((x: any) => `${x.id} ${x.type}${x.top != null ? `, ${x.base ? `${x.base} ft ${x.baseRef ?? ""}` : "surface"} to ${x.top} ft ${x.topRef ?? ""}`.trimEnd() : ""}`).join("; ") : "No FAA TFRs within 5 NM of the route.", level: tf.length ? "red" : "green" });
  const altn = b.alternateRule;
  t.push({ label: "Alternate", value: altn.required ? "Required" : "Not required", sub: altn.required ? (b.alternateLegs.length ? `Fuel planned to ${b.alternateLegs[0].icao}.` : "None listed. Add one.") : "Destination meets the 1-2-3 rule.", level: altn.required && !b.alternateLegs.length ? "red" : altn.required ? "amber" : "green" });
  const wb = b.weightBalance;
  t.push({ label: "Weight", value: `${wb.takeoff} lb`, sub: wb.overBy > 0 ? `OVER max gross by ${wb.overBy} lb.` : `${wb.maxGross - wb.takeoff} lb under max gross.`, level: wb.overBy > 0 ? "red" : "green" });
  const pilotIssues = [...(b.currency ?? []), ...(b.duty?.hoursLeft != null && b.duty.hoursLeft < 0 ? [b.duty.text] : [])];
  const watch: string[] = b.currencyWatch ?? [];
  t.push({ label: "Pilot", value: pilotIssues.length ? "Not legal" : watch.length ? "Check dates" : b.duty?.hoursLeft != null ? `${b.duty.hoursLeft} hr duty left` : "Current", sub: pilotIssues.length ? pilotIssues.join(" ") : watch.length ? watch.join(" ") : b.duty?.text ?? "", level: pilotIssues.length ? "red" : watch.length || (b.duty?.hoursLeft != null && b.duty.hoursLeft < 2) ? "amber" : "green" });
  const unchecked = [...(b.sources?.failed ?? []).map((s: string) => s.split(" (")[0]), ...(f.briefingText ? [] : ["NOTAMs (paste your briefing)"])];
  if (unchecked.length) t.push({ label: "Not checked", value: `${unchecked.length} item${unchecked.length > 1 ? "s" : ""}`, sub: unchecked.join(", "), level: "amber" });
  return t;
}

export function Glance({ b, r, f, pilot, ac }: { b: any; r?: Release; f: Flight; pilot: Pilot; ac?: Aircraft }) {
  const tiles = b ? tilesFor(b, f, pilot, ac) : [];
  return (
    <section className="glance" aria-label="At a glance">
      {r?.highlights?.length ? (
        <ol className="highlights">{r.highlights.map((h, i) => <li key={i} className={h.level}><span className="dot" aria-hidden />{h.text}</li>)}</ol>
      ) : null}
      {tiles.length > 0 && <div className="tiles">{tiles.map((t) => (
        <div key={t.label} className={`tile ${t.level}`}>
          <div className="tl">{t.label}</div><div className="tv">{t.value}</div><div className="ts">{t.sub}</div>
        </div>
      ))}</div>}
    </section>
  );
}
