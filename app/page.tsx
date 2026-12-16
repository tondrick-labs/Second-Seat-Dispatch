"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Aircraft, Flight, Pilot, Release } from "../lib/types";
import { blankFlight, defaultPilot, newId, sampleAircraft, store } from "../lib/store";
import { Glance } from "./components/Glance";
import RouteMap, { CAT_COLOR } from "./components/RouteMap";
import Profile from "./components/Profile";
import { currencyItems, daysBetween, type CurItem } from "../lib/currency";

type View = "flights" | "flight" | "pilot" | "aircraft" | "settings";
const callClass = (c?: string) => (c === "GO" ? "GO" : c === "NO-GO" ? "NOGO" : c ? "CONDITIONS" : "");
const z = (iso?: string) => (iso ? new Date(iso).toISOString().slice(11, 16) + "Z" : "—");
const local = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const toLocalInput = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

async function api(path: string, body: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "x-access-code": store.code() }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("flights");
  const [pilot, setPilot] = useState<Pilot>(defaultPilot);
  const [fleet, setFleet] = useState<Aircraft[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => { setPilot(store.pilot()); setFleet(store.aircraft()); setFlights(store.flights()); setReady(true); }, []);
  useEffect(() => { if (ready) store.setPilot(pilot); }, [pilot, ready]);
  useEffect(() => { if (ready) store.setAircraft(fleet); }, [fleet, ready]);
  useEffect(() => { if (ready) store.setFlights(flights); }, [flights, ready]);

  const saveFlight = (f: Flight) => setFlights((all) => (all.some((x) => x.id === f.id) ? all.map((x) => (x.id === f.id ? f : x)) : [f, ...all]));
  const open = (id: string) => { setOpenId(id); setView("flight"); };
  const newFlight = () => {
    let ac = fleet[0];
    if (!ac) { ac = { ...sampleAircraft, id: newId() }; setFleet([ac]); }
    const f = blankFlight(pilot, ac.id); saveFlight(f); open(f.id);
  };
  const trySample = () => {
    let ac = fleet.find((a) => a.type === sampleAircraft.type);
    if (!ac) { ac = { ...sampleAircraft, id: newId() }; setFleet((x) => [...x, ac!]); }
    const f = { ...blankFlight(pilot, ac.id), dep: "KDEN", dest: "KCOS", alternates: "KPUB KAPA", altitude: 10500, rules: "VFR" as const, people: [190, 160], baggage: 40, fuelOnBoard: 70 };
    saveFlight(f); open(f.id);
  };
  const current = flights.find((f) => f.id === openId);

  return (
    <>
      <header>
        <div><h1>Second Seat Dispatch</h1><small>Your dispatcher for every flight</small></div>
        <nav>
          {(["flights", "pilot", "aircraft", "settings"] as View[]).map((v) => (
            <button key={v} aria-current={view === v || (v === "flights" && view === "flight")} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </nav>
      </header>
      <main>
        {!ready ? <p className="mute">Loading…</p> : view === "flights" ? (
          <FlightList flights={flights} fleet={fleet} onOpen={open} onNew={newFlight} onSample={trySample} onDelete={(id) => setFlights((a) => a.filter((x) => x.id !== id))} pilotSet={!!pilot.name} />
        ) : view === "flight" && current ? (
          <FlightView key={current.id} flight={current} pilot={pilot} fleet={fleet} onChange={saveFlight} />
        ) : view === "pilot" ? <PilotForm pilot={pilot} fleet={fleet} onChange={setPilot} /> : view === "aircraft" ? <Fleet fleet={fleet} onChange={setFleet} /> : view === "settings" ? <Settings /> : <p>Flight not found.</p>}
      </main>
      <footer>Advisory only. Not an FAA-approved weather source or a Part 121 dispatch release. The pilot in command is responsible for the flight (14 CFR 91.3, 91.103). Always get an official briefing. Weather from aviationweather.gov; winds aloft from the GFS model via Open-Meteo. Your data stays in this browser.</footer>
    </>
  );
}

function FlightList({ flights, fleet, onOpen, onNew, onSample, onDelete, pilotSet }: { flights: Flight[]; fleet: Aircraft[]; onOpen: (id: string) => void; onNew: () => void; onSample: () => void; onDelete: (id: string) => void; pilotSet: boolean }) {
  return (
    <>
      <h2>Flights</h2>
      {!pilotSet && <div className="panel">Start with your <b>Pilot</b> page (personal minimums and currency) and your <b>Aircraft</b>. The dispatcher checks every flight against them.</div>}
      <div className="row" style={{ marginBottom: 14 }}><button onClick={onNew}>New flight</button><button className="ghost" onClick={onSample}>Try a sample flight (KDEN to KCOS)</button></div>
      {flights.length === 0 && <p className="mute">No flights yet.</p>}
      {flights.map((f) => {
        const ac = fleet.find((a) => a.id === f.aircraftId);
        return (
          <div className="panel flight" key={f.id}>
            <div><strong>{f.dep || "????"} → {f.dest || "????"}</strong> <span className="mute">{ac?.tail} · ETD {z(f.etdUtc)} ({local(f.etdUtc)}) · {f.status}</span></div>
            <div className="row">
              {f.release && <span className={`badge ${callClass(f.release.call)}`}>{f.release.call}</span>}
              <button onClick={() => onOpen(f.id)}>Open</button>
              <button className="ghost" onClick={() => onDelete(f.id)}>Delete</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

function Num({ label, value, onChange, step }: { label: string; value: number; onChange: (n: number) => void; step?: number }) {
  return <label>{label}<input type="number" step={step ?? 1} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}
function Txt({ label, value, onChange, upper, type }: { label: string; value: string; onChange: (s: string) => void; upper?: boolean; type?: string }) {
  return <label>{label}<input type={type ?? "text"} value={value} onChange={(e) => onChange(upper ? e.target.value.toUpperCase() : e.target.value)} /></label>;
}
function Chk({ label, value, onChange }: { label: string; value: boolean; onChange: (b: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

function FlightView({ flight, pilot, fleet, onChange }: { flight: Flight; pilot: Pilot; fleet: Aircraft[]; onChange: (f: Flight) => void }) {
  const [f, setF] = useState(flight);
  const [fresh, setBriefing] = useState<any>(null);
  const briefing = fresh ?? (f.briefing as any) ?? null;
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [tab, setTab] = useState("release");
  const ac = fleet.find((a) => a.id === f.aircraftId) ?? fleet[0];
  const locked = !!f.signedAt;
  const set = (p: Partial<Flight>) => { const n = { ...f, ...p }; setF(n); onChange(n); };
  const addLog = (n: Flight, kind: Flight["log"][number]["kind"], text: string): Flight => ({ ...n, log: [...n.log, { at: new Date().toISOString(), kind, text }] });

  async function run(mode: "release" | "follow" | "divert", position?: unknown) {
    if (!ac) { setErr("Add an aircraft first."); return; }
    setErr(""); setBusy(mode === "release" ? "Pulling live weather and preparing your release…" : "Re-checking weather…");
    try {
      const j = await api("/api/dispatch", { mode, pilot, aircraft: ac, flight: f, position });
      setBriefing(j.briefing);
      if (mode === "release") { set({ release: j.release as Release, briefing: j.briefing, status: "released", signedAt: undefined, signedBy: undefined }); setTab("release"); }
      else {
        const u = j.update;
        const n = addLog({ ...f, briefing: j.briefing }, "update", `${u.status}: ${u.summary}${u.changes?.length ? " | Changes: " + u.changes.join("; ") : ""} | ${u.recommendation}${u.decisionPoint ? " | Decision point: " + u.decisionPoint : ""}`);
        setF(n); onChange(n); setTab("following");
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  // Flight following: re-check every 15 minutes while the page is open and the flight is airborne.
  const runRef = useRef(run); runRef.current = run;
  useEffect(() => {
    if (f.status !== "airborne") return;
    const t = setInterval(() => runRef.current("follow"), 15 * 60 * 1000);
    return () => clearInterval(t);
  }, [f.status]);

  return (
    <>
      <h2>{f.dep || "????"} → {f.dest || "????"} <span className="mute">{ac?.tail}</span></h2>
      {f.release && <CallBanner r={f.release} />}
      <div className="tabs">
        {["plan", "release", "weather", "numbers", "following"].map((t) => <button key={t} aria-current={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {err && <div className="panel warn">{err}</div>}
      {busy && <div className="panel">{busy}</div>}

      {tab === "plan" && (
        <div className="panel">
          {locked && <p className="warn">This release is signed. Changing the plan needs a new release.</p>}
          <div className="grid">
            <label>Aircraft<select value={f.aircraftId} onChange={(e) => set({ aircraftId: e.target.value })}>{fleet.map((a) => <option key={a.id} value={a.id}>{a.tail} · {a.type}</option>)}</select></label>
            <Txt label="Departure (ICAO)" value={f.dep} upper onChange={(v) => set({ dep: v })} />
            <Txt label="Destination (ICAO)" value={f.dest} upper onChange={(v) => set({ dest: v })} />
            <Txt label="Alternates (space separated)" value={f.alternates} upper onChange={(v) => set({ alternates: v })} />
            <Num label="Cruise altitude (ft MSL)" value={f.altitude} step={500} onChange={(v) => set({ altitude: v })} />
            <label>ETD (your local time)<input type="datetime-local" value={toLocalInput(f.etdUtc)} onChange={(e) => set({ etdUtc: new Date(e.target.value).toISOString() })} /></label>
            <label>Rules<select value={f.rules} onChange={(e) => set({ rules: e.target.value as "VFR" | "IFR" })}><option>IFR</option><option>VFR</option></select></label>
            <Num label="Fuel at engine start (gal)" value={f.fuelOnBoard} onChange={(v) => set({ fuelOnBoard: v })} />
            <Txt label="People on board, lb each (comma separated)" value={f.people.join(", ")} onChange={(v) => set({ people: v.split(/[,\s]+/).filter(Boolean).map(Number) })} />
            <Num label="Baggage (lb)" value={f.baggage} onChange={(v) => set({ baggage: v })} />
            <label>Duty day started (local)<input type="datetime-local" value={toLocalInput(f.dutyStartUtc)} onChange={(e) => set({ dutyStartUtc: new Date(e.target.value).toISOString() })} /></label>
            <Chk label="Night flight" value={f.night} onChange={(v) => set({ night: v })} />
          </div>
          <h3>Route</h3>
          <input style={{ width: "100%" }} value={f.route} onChange={(e) => set({ route: e.target.value.toUpperCase() })} placeholder="Paste the ForeFlight route string" />
          <h3>Briefing and NOTAMs</h3>
          <p className="mute">Paste your ForeFlight or FAA briefing here (NOTAMs, TFRs). There is no free live NOTAM feed, so this is how the dispatcher reads them.</p>
          <textarea value={f.briefingText} onChange={(e) => set({ briefingText: e.target.value })} />
          <div className="row" style={{ marginTop: 12 }}><button disabled={!!busy || !f.dep || !f.dest} onClick={() => run("release")}>Run dispatch</button></div>
        </div>
      )}

      {(tab === "release" || tab === "following") && briefing && <>
        <Glance b={briefing} r={tab === "release" ? f.release : undefined} f={f} pilot={pilot} ac={ac} />
        <div className="picture">
          <div><RouteMap b={briefing} /><div className="legend">{Object.entries(CAT_COLOR).map(([k, c]) => <span key={k} style={{ ["--c" as any]: c }}>{k}</span>)}<span style={{ ["--c" as any]: "#b91c1c" }}>TFR</span><span style={{ ["--c" as any]: "#d64545" }}>SIGMET area</span><span style={{ ["--c" as any]: "#e08a00" }}>Turbulence G-AIRMET</span><span style={{ ["--c" as any]: "#06b6d4" }}>Icing G-AIRMET</span><span style={{ ["--c" as any]: "#2b6cdf" }}>IFR / mtn obscuration</span></div></div>
          <Profile b={briefing} climbFpm={ac?.climbFpm ?? 500} />
        </div>
        <p className="mute">Weather as of {z(briefing.generatedAt)} ({local(briefing.generatedAt)}).</p>
      </>}
      {tab === "release" && (f.release ? <ReleaseView f={f} ac={ac} b={briefing} pilot={pilot} onSign={(name) => set(addLog({ ...f, signedBy: name, signedAt: new Date().toISOString() }, "system", `Release signed by PIC ${name}.`))} onRerun={() => run("release")} busy={!!busy} /> : (
        <div className="panel">No release yet. Fill in the plan, then press <b>Run dispatch</b>.<div className="row" style={{ marginTop: 10 }}><button onClick={() => setTab("plan")}>Go to plan</button></div></div>
      ))}

      {tab === "weather" && <WeatherView b={briefing} />}
      {tab === "numbers" && <NumbersView b={briefing} />}
      {tab === "following" && <Following f={f} busy={!!busy} onDepart={(atd, fuel) => { const n = addLog({ ...f, status: "airborne", atdUtc: atd }, "checkin", `Departed ${z(atd)}, ${fuel} gal on board.`); setF(n); onChange(n); }}
        onCheckin={(text) => { const n = addLog(f, "checkin", text); setF(n); onChange(n); }} onRefresh={() => run("follow")} onDivert={(pos) => run("divert", pos)}
        onLanded={() => { const n = addLog({ ...f, status: "landed" }, "system", "Landed. Flight following closed."); setF(n); onChange(n); }} />}
    </>
  );
}

function CallBanner({ r }: { r: Release }) {
  return <div className={`call ${callClass(r.call)}`}><b>{r.call}</b><div><div style={{ fontWeight: 700 }}>{r.topReason}</div><div>Risk {r.risk} · Dispatcher {r.dispatcherConcurs ? "concurs" : "does NOT concur"}</div></div></div>;
}

function ReleaseView({ f, ac, b, pilot, onSign, onRerun, busy }: { f: Flight; ac?: Aircraft; b: any; pilot: Pilot; onSign: (n: string) => void; onRerun: () => void; busy: boolean }) {
  const r = f.release!;
  const [name, setName] = useState(pilot.name);
  const fu = b?.fuel, leg = b?.leg;
  const lines = [
    `DISPATCH RELEASE (advisory)   ${ac?.tail ?? ""} ${ac?.type ?? ""}   ${new Date(f.etdUtc).toISOString().slice(0, 10)}`,
    `DEP ${f.dep}  ETD ${z(f.etdUtc)}    DEST ${f.dest}  ETA ${z(b?.flight?.etaUtc)}    ALTN ${r.alternates.map((a) => a.icao).join(" / ") || "none"}`,
    `ROUTE ${f.route || "DCT"}   ALT ${f.altitude}   TAS ${ac?.cruiseTas ?? "—"}   GS ${leg?.gs ?? "—"}   DIST ${leg?.distanceNm ?? "—"} NM   ETE ${leg ? `${Math.floor(leg.eteMin / 60)}:${String(leg.eteMin % 60).padStart(2, "0")}` : "—"}`,
    fu ? `FUEL (gal)  TAXI ${fu.taxi}  TRIP ${fu.trip}  ALTN ${fu.alternate}  RES ${fu.reserve}  CONT ${fu.contingency}  = REQ ${fu.required} / ON BOARD ${fu.onBoard}  EXTRA ${fu.extra}  ENDUR ${Math.floor(fu.enduranceMin / 60)}:${String(fu.enduranceMin % 60).padStart(2, "0")}` : "FUEL  (run dispatch to load numbers)",
    `WX  DEP ${r.weatherSummary.dep}`, `    DEST ${r.weatherSummary.dest}`, `    ALTN ${r.weatherSummary.altn}`, `    ENRT ${r.weatherSummary.enroute}`,
    `NOTAMs  ${r.notams.length ? r.notams.join(" | ") : "none noted"}`,
    `MX/MEL  ${r.maintenance}`,
    `DUTY  ${b?.duty?.text ?? "—"}`,
    `RISK  ${r.risk}`,
    `DISPATCHER  ${r.dispatcherConcurs ? "CONCURS" : "DOES NOT CONCUR"}`,
    `PIC  ${f.signedBy ? `${f.signedBy}  ${z(f.signedAt)}` : "__________________"}`,
  ];
  return (
    <>
      <div className="panel"><div className="release">{lines.join("\n")}</div></div>
      <div className="panel">
        <h3>Top threats</h3>
        <table><tbody>{r.threats.map((t, i) => <tr key={i}><td><b>{t.threat}</b></td><td>{t.mitigation}</td></tr>)}</tbody></table>
        <h3>Altitude</h3><p>{r.altitudeAdvice}</p>
        <h3>Alternates</h3><ul>{r.alternates.map((a) => <li key={a.icao}><b>{a.icao}</b>: {a.why}</li>)}</ul>
        <h3>Release is void if</h3><ul>{r.voidIf.map((v, i) => <li key={i}>{v}</li>)}</ul>
        {r.notes && <><h3>Notes</h3><p>{r.notes}</p></>}
        <p className="mute">Prepared {z(r.createdAt)} ({local(r.createdAt)}).</p>
      </div>
      <div className="panel row">
        {f.signedAt ? <span>Signed by PIC <b>{f.signedBy}</b> at {z(f.signedAt)}.</span> : <>
          <label>PIC name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button disabled={!name} onClick={() => onSign(name)}>PIC sign</button>
        </>}
        <button className="ghost" disabled={busy} onClick={onRerun}>New release</button>
        <button className="ghost" onClick={() => window.print()}>Print</button>
      </div>
    </>
  );
}

function NeedRun() { return <div className="panel mute">Press Run dispatch (or New release) to load live data.</div>; }

function WeatherView({ b }: { b: any }) {
  if (!b) return <NeedRun />;
  const aps = Object.values(b.airports) as any[];
  return (
    <>
      {b.sources.failed.length > 0 && <div className="panel warn">Not checked: {b.sources.failed.join("; ")}</div>}
      {aps.map((a) => (
        <div className="panel" key={a.icao}>
          <h3>{a.icao} · {a.name} <span className="mute">elev {a.elevFt} ft{a.density ? ` · density altitude ${a.density.densityAlt} ft` : ""}</span></h3>
          <pre>{a.metar?.rawOb ?? "No METAR"}</pre>
          <pre>{a.taf?.rawTAF ?? "No TAF"}</pre>
          {a.runwayWinds.length > 0 && <div className="scroll"><table><thead><tr><th>Runway</th><th className="num">Head (+) / tail (−)</th><th className="num">Crosswind</th><th className="num">With gusts</th></tr></thead>
            <tbody>{a.runwayWinds.map((r: any) => <tr key={r.end}><td>{r.end}</td><td className="num">{r.head}</td><td className="num">{r.cross}</td><td className="num">{r.gustCross}</td></tr>)}</tbody></table></div>}
        </div>
      ))}
      <div className="panel">
        <h3>TFRs on the route</h3>{(b.hazards.tfrs ?? []).length ? b.hazards.tfrs.map((t: any) => <div key={t.id}><b>{t.id} · {t.type}</b> {t.title} {t.top != null ? `· ${t.base ?? 0} ${t.baseRef ?? ""} to ${t.top} ft ${t.topRef ?? ""}` : ""} <a href={t.link} target="_blank" rel="noreferrer">FAA page</a>{t.text && <pre>{t.text}</pre>}</div>) : <p className="mute">No FAA TFRs within 5 NM of the route. Always confirm in your official briefing.</p>}
        <h3>SIGMETs on the route</h3>{b.hazards.sigmets.length ? b.hazards.sigmets.map((s: any, i: number) => <pre key={i}>{s.raw}</pre>) : <p className="mute">None crossing the route.</p>}
        <h3>G-AIRMETs on the route</h3>{b.hazards.gairmets.length ? <ul>{b.hazards.gairmets.map((g: any, i: number) => <li key={i}><b>{g.product} {g.hazard}</b> {g.dueTo ?? ""} {g.base != null || g.top != null ? `(${g.base ?? "SFC"} to ${g.top ?? "?"})` : ""} · valid {z(g.validTime)}</li>)}</ul> : <p className="mute">None crossing the route.</p>}
        <h3>Center Weather Advisories</h3>{b.hazards.cwas.length ? b.hazards.cwas.map((c: any, i: number) => <pre key={i}>{c.raw}</pre>) : <p className="mute">None on the route.</p>}
        <h3>PIREPs</h3>{Object.entries(b.pireps).map(([k, v]) => <div key={k}><b>Near {k}</b><pre>{(v as string) || "None in the last 3 hours."}</pre></div>)}
      </div>
    </>
  );
}

function NumbersView({ b }: { b: any }) {
  if (!b) return <NeedRun />;
  const { leg, fuel, weightBalance: wb, duty, winds } = b;
  const flags = [...b.currency, ...Object.entries(b.personalMinimums).flatMap(([k, v]) => (v as string[]).map((x) => `${k}: ${x}`)), ...b.crosswind, ...b.equipment];
  return (
    <>
      {flags.length > 0 && <div className="panel"><h3>Flags</h3><ul>{flags.map((x, i) => <li className="warn" key={i}>{x}</li>)}</ul></div>}
      <div className="panel"><h3>Leg</h3><table><tbody>
        <tr><td>Distance / true course</td><td className="num">{leg.distanceNm} NM / {leg.course}°</td></tr>
        <tr><td>Wind at altitude ({winds.level} hPa, GFS)</td><td className="num">{leg.windDir != null ? `${leg.windDir}° / ${leg.windSpd} kt` : "not available"}</td></tr>
        <tr><td>Headwind (+) / tailwind (−)</td><td className="num">{leg.headwind} kt</td></tr>
        <tr><td>Ground speed</td><td className="num">{leg.gs} kt</td></tr>
        <tr><td>Climb / cruise / descent</td><td className="num">{leg.climbMin} / {leg.cruiseMin} / {leg.descentMin} min</td></tr>
        <tr><td>ETE / ETA</td><td className="num">{leg.eteMin} min / {z(b.flight.etaUtc)} ({local(b.flight.etaUtc)})</td></tr>
      </tbody></table></div>
      <div className="panel"><h3>Fuel (gal)</h3><table><tbody>
        {[["Taxi", fuel.taxi], ["Trip", fuel.trip], ["Alternate", fuel.alternate], [`Reserve (${fuel.reserveRule})`, fuel.reserve], ["Contingency 10%", fuel.contingency], ["Required", fuel.required], ["On board", fuel.onBoard], ["Extra", fuel.extra], ["Landing fuel at destination", fuel.landing]].map(([k, v]) => <tr key={k as string}><td>{k}</td><td className="num">{v}</td></tr>)}
        <tr><td>Endurance after taxi</td><td className="num">{Math.floor(fuel.enduranceMin / 60)}:{String(fuel.enduranceMin % 60).padStart(2, "0")}</td></tr>
      </tbody></table>{!fuel.ok && <p className="warn">Fuel on board is below the required amount.</p>}</div>
      <div className="panel"><h3>Weight</h3><table><tbody>
        <tr><td>Payload</td><td className="num">{wb.payload} lb</td></tr><tr><td>Takeoff weight / max gross</td><td className="num">{wb.takeoff} / {wb.maxGross} lb</td></tr><tr><td>Landing weight</td><td className="num">{wb.landing} lb</td></tr>
      </tbody></table>{wb.overBy > 0 && <p className="warn">Over max gross by {wb.overBy} lb.</p>}<p className="mute">{wb.note}</p></div>
      <div className="panel"><h3>Alternate</h3><p>{b.alternateRule.required ? "Required. " : "Not required. "}{b.alternateRule.reason}</p>
        {b.alternateLegs.map((a: any) => <p key={a.icao}>{b.flight.dest} → {a.icao}: {a.distanceNm} NM, {a.eteMin} min, {a.tripGal} gal</p>)}</div>
      <div className="panel"><h3>Duty</h3><p>{duty.text}</p></div>
      <div className="panel"><h3>Winds aloft samples</h3><div className="scroll"><table><thead><tr><th>Point</th>{[850, 700, 500, 300].map((l) => <th key={l} className="num">{l} hPa</th>)}<th className="num">Freezing level</th></tr></thead>
        <tbody>{winds.samples.map((s: any, i: number) => <tr key={i}><td>{["Dep", "Mid", "Dest"][i]}</td>{s.levels.map((l: any) => <td key={l.hPa} className="num">{l.dir ?? "—"}°/{l.spd != null ? Math.round(l.spd) : "—"} {l.tempC != null ? `${Math.round(l.tempC)}°C` : ""}</td>)}<td className="num">{s.freezingLevelFt ?? "—"} ft</td></tr>)}</tbody></table></div>
        <p className="mute">850 hPa ≈ 5,000 ft, 700 ≈ 10,000, 500 ≈ 18,000, 300 ≈ 30,000. Model data: cross-check with your ForeFlight NavLog.</p></div>
    </>
  );
}

function Following({ f, busy, onDepart, onCheckin, onRefresh, onDivert, onLanded }: { f: Flight; busy: boolean; onDepart: (atd: string, fuel: number) => void; onCheckin: (t: string) => void; onRefresh: () => void; onDivert: (pos: unknown) => void; onLanded: () => void }) {
  const [fuel, setFuel] = useState(f.fuelOnBoard);
  const [note, setNote] = useState("");
  const [lat, setLat] = useState(""); const [lon, setLon] = useState("");
  const log = useMemo(() => [...f.log].reverse(), [f.log]);
  return (
    <>
      <div className="panel">
        {f.status !== "airborne" && f.status !== "landed" && <div className="row">
          {!f.signedAt && <span className="warn">The release isn't signed yet.</span>}
          <Num label="Fuel on board at takeoff (gal)" value={fuel} onChange={setFuel} />
          <button onClick={() => onDepart(new Date().toISOString(), fuel)}>Departed now</button>
        </div>}
        {f.status === "airborne" && <>
          <p>Airborne since {z(f.atdUtc)}. Weather is re-checked every 15 minutes while this page is open.</p>
          <div className="grid">
            <label>Check-in (position, fuel, what you see)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Over COS VOR, 9,500, 58 gal, light chop" /></label>
            <Txt label="Latitude (optional, for divert)" value={lat} onChange={setLat} />
            <Txt label="Longitude (optional)" value={lon} onChange={setLon} />
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button disabled={!note} onClick={() => { onCheckin(note); setNote(""); }}>Log check-in</button>
            <button disabled={busy} onClick={onRefresh}>Refresh weather now</button>
            <button disabled={busy} className="ghost" onClick={() => onDivert(lat && lon ? { lat: Number(lat), lon: Number(lon) } : { note: "Position not given; use destination area." })}>Hold / divert / delay advice</button>
            <button className="ghost" onClick={onLanded}>Landed</button>
          </div>
        </>}
        {f.status === "landed" && <p>Landed. Flight following is closed.</p>}
      </div>
      <div className="panel"><h3>Timeline</h3>{log.length ? <table><tbody>{log.map((l, i) => <tr key={i}><td className="mute">{z(l.at)}</td><td>{l.kind}</td><td>{l.text}</td></tr>)}</tbody></table> : <p className="mute">Nothing logged yet.</p>}</div>
    </>
  );
}

function PilotForm({ pilot, fleet, onChange }: { pilot: Pilot; fleet: Aircraft[]; onChange: (p: Pilot) => void }) {
  const set = (p: Partial<Pilot>) => onChange({ ...pilot, ...p });
  const m = (p: Partial<Pilot["mins"]>) => onChange({ ...pilot, mins: { ...pilot.mins, ...p } });
  return (
    <>
      <h2>Pilot</h2>
      <div className="panel grid">
        <Txt label="Name" value={pilot.name} onChange={(v) => set({ name: v })} />
        <Txt label="Home airport (ICAO)" value={pilot.homeAirport} upper onChange={(v) => set({ homeAirport: v })} />
        <Txt label="Certificate and ratings" value={pilot.certificate} onChange={(v) => set({ certificate: v })} />
        <Num label="Duty-day limit (hr)" value={pilot.dutyLimitHr} onChange={(v) => set({ dutyLimitHr: v })} />
        <Num label="Minimum rest (hr)" value={pilot.minRestHr} onChange={(v) => set({ minRestHr: v })} />
      </div>
      <Currency pilot={pilot} fleet={fleet} onChange={onChange} />
      <h3>Personal minimums</h3>
      <div className="panel grid">
        <Num label="Day VFR ceiling (ft)" value={pilot.mins.dayVfrCeil} onChange={(v) => m({ dayVfrCeil: v })} />
        <Num label="Day VFR visibility (SM)" value={pilot.mins.dayVfrVis} onChange={(v) => m({ dayVfrVis: v })} />
        <Num label="Night VFR ceiling (ft)" value={pilot.mins.nightVfrCeil} onChange={(v) => m({ nightVfrCeil: v })} />
        <Num label="Night VFR visibility (SM)" value={pilot.mins.nightVfrVis} onChange={(v) => m({ nightVfrVis: v })} />
        <Num label="IFR ceiling (ft)" value={pilot.mins.ifrCeil} onChange={(v) => m({ ifrCeil: v })} />
        <Num label="IFR visibility (SM)" value={pilot.mins.ifrVis} step={0.25} onChange={(v) => m({ ifrVis: v })} />
        <Num label="Max crosswind (kt)" value={pilot.mins.maxXwind} onChange={(v) => m({ maxXwind: v })} />
        <Num label="Max gust (kt)" value={pilot.mins.maxGust} onChange={(v) => m({ maxGust: v })} />
        <Chk label="I fly night IMC" value={pilot.mins.nightImc} onChange={(v) => m({ nightImc: v })} />
        <Chk label="I fly in known icing" value={pilot.mins.icing} onChange={(v) => m({ icing: v })} />
        <Chk label="I fly over mountains" value={pilot.mins.mountains} onChange={(v) => m({ mountains: v })} />
      </div>
    </>
  );
}

const CUR_LABEL: Record<CurItem["status"], string> = { current: "Current", soon: "Expiring soon", grace: "Lapsed (grace period)", lapsed: "Not current", missing: "No date", na: "n/a" };
const CUR_LEVEL: Record<CurItem["status"], string> = { current: "green", soon: "amber", grace: "red", lapsed: "red", missing: "amber", na: "green" };
const NEEDED: Record<CurItem["needed"], string> = { always: "Every flight as PIC", passengers: "Carrying passengers", "night passengers": "Passengers at night", IFR: "Flying IFR", aircraft: "This aircraft" };

function Currency({ pilot, fleet, onChange }: { pilot: Pilot; fleet: Aircraft[]; onChange: (p: Pilot) => void }) {
  const set = (p: Partial<Pilot>) => onChange({ ...pilot, ...p });
  const med = pilot.medical ?? { kind: "", examDate: "" };
  const setMed = (p: Partial<NonNullable<Pilot["medical"]>>) => set({ medical: { ...med, ...p } });
  const en = pilot.endorsements ?? {};
  const log = pilot.currencyLog ?? [];
  const setLog = (l: typeof log) => set({ currencyLog: l });
  const upd = (id: string, p: Partial<(typeof log)[number]>) => setLog(log.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const today = new Date().toISOString().slice(0, 10);
  const items = currencyItems(pilot, today, null);
  for (const a of fleet) for (const i of currencyItems(pilot, today, a).filter((x) => x.needed === "aircraft")) items.push({ ...i, label: `${i.label} (${a.tail})` });
  const n = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  return (
    <>
      <h3>Currency: where you stand today</h3>
      <div className="panel">
        <table className="cur"><thead><tr><th>Requirement</th><th>Needed for</th><th>Good through</th><th>Status</th></tr></thead><tbody>
          {items.map((i) => (
            <tr key={i.label} className={`lvl-${CUR_LEVEL[i.status]}`}>
              <td><b>{i.label}</b> <span className="mute">{i.rule}</span><div className="mute small">{i.detail}</div></td>
              <td>{NEEDED[i.needed]}</td>
              <td>{i.until ? <>{i.until}<div className="mute small">{i.until >= today ? `${daysBetween(today, i.until)} days left` : `${daysBetween(i.until, today)} days ago`}</div></> : i.needed === "aircraft" ? "No expiry" : "—"}</td>
              <td><span className={`chip ${CUR_LEVEL[i.status]}`}>{CUR_LABEL[i.status]}</span></td>
            </tr>))}
        </tbody></table>
        <p className="mute small">Calculated from what you enter here, using 14 CFR 61.23, 61.31, 61.56 and 61.57. Your logbook is the legal record. Every release checks these against the flight: passengers, night and IFR.</p>
      </div>
      <h3>Flight review, medical and endorsements</h3>
      <div className="panel grid">
        <Txt label="Last flight review, checkride or WINGS phase" type="date" value={pilot.flightReview} onChange={(v) => set({ flightReview: v })} />
        <Txt label="Date of birth (sets medical duration; stays in this browser)" type="date" value={pilot.birthDate ?? ""} onChange={(v) => set({ birthDate: v })} />
        <label>Privileges you use<select value={pilot.privileges ?? "private"} onChange={(e) => set({ privileges: e.target.value as Pilot["privileges"] })}><option value="private">Private (or student, recreational, sport)</option><option value="commercial">Commercial</option><option value="atp">ATP (airline captain)</option></select></label>
        <label>Medical<select value={med.kind} onChange={(e) => setMed({ kind: e.target.value as any })}><option value="">Not entered</option><option value="first">First class</option><option value="second">Second class</option><option value="third">Third class</option><option value="basicmed">BasicMed</option></select></label>
        {med.kind && <Txt label={med.kind === "basicmed" ? "BasicMed physician exam (CMEC) date" : "Medical exam date"} type="date" value={med.examDate} onChange={(v) => setMed({ examDate: v })} />}
        {med.kind === "basicmed" && <Txt label="BasicMed online course date" type="date" value={med.courseDate ?? ""} onChange={(v) => setMed({ courseDate: v })} />}
        {!med.kind && <Txt label="Or: medical expires" type="date" value={pilot.medicalExpires} onChange={(v) => set({ medicalExpires: v })} />}
        {!log.length && <Txt label="Or: IFR current until" type="date" value={pilot.ifrCurrentUntil} onChange={(v) => set({ ifrCurrentUntil: v })} />}
        <Chk label="High-performance endorsement" value={!!en.highPerformance} onChange={(v) => set({ endorsements: { ...en, highPerformance: v } })} />
        <Chk label="Complex endorsement" value={!!en.complex} onChange={(v) => set({ endorsements: { ...en, complex: v } })} />
        <Chk label="Tailwheel endorsement" value={!!en.tailwheel} onChange={(v) => set({ endorsements: { ...en, tailwheel: v } })} />
        <Chk label="High-altitude endorsement" value={!!en.highAltitude} onChange={(v) => set({ endorsements: { ...en, highAltitude: v } })} />
      </div>
      <h3>Recent flying (landings, approaches, IPC)</h3>
      <div className="panel">
        <p className="mute small">Add one row per flight or per day, in the same category and class (airplane single-engine land). Only the last 12 months matter. Night landings must be to a full stop and count as day landings too.</p>
        <div className="scroll"><table className="log"><thead><tr><th>Date</th><th>Day landings</th><th>Night landings (full stop)</th><th>All full stop</th><th>Approaches</th><th>Holding</th><th>Intercept / track</th><th>IPC</th><th></th></tr></thead><tbody>
          {[...log].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
            <tr key={e.id}>
              <td><input type="date" value={e.date} onChange={(x) => upd(e.id, { date: x.target.value })} /></td>
              <td><input type="number" min={0} value={e.dayLandings} onChange={(x) => upd(e.id, { dayLandings: n(x.target.value) })} /></td>
              <td><input type="number" min={0} value={e.nightLandings} onChange={(x) => upd(e.id, { nightLandings: n(x.target.value) })} /></td>
              <td><input type="checkbox" checked={e.fullStop} onChange={(x) => upd(e.id, { fullStop: x.target.checked })} /></td>
              <td><input type="number" min={0} value={e.approaches} onChange={(x) => upd(e.id, { approaches: n(x.target.value) })} /></td>
              <td><input type="checkbox" checked={e.holding} onChange={(x) => upd(e.id, { holding: x.target.checked })} /></td>
              <td><input type="checkbox" checked={e.tracking} onChange={(x) => upd(e.id, { tracking: x.target.checked })} /></td>
              <td><input type="checkbox" checked={e.ipc} onChange={(x) => upd(e.id, { ipc: x.target.checked })} /></td>
              <td><button className="ghost" onClick={() => setLog(log.filter((y) => y.id !== e.id))}>Remove</button></td>
            </tr>))}
        </tbody></table></div>
        <div className="row" style={{ marginTop: 10 }}><button onClick={() => setLog([...log, { id: newId(), date: today, dayLandings: 0, nightLandings: 0, fullStop: true, approaches: 0, holding: false, tracking: false, ipc: false }])}>Add flight</button></div>
      </div>
    </>
  );
}

function Fleet({ fleet, onChange }: { fleet: Aircraft[]; onChange: (a: Aircraft[]) => void }) {
  const upd = (id: string, p: Partial<Aircraft>) => onChange(fleet.map((a) => (a.id === id ? { ...a, ...p } : a)));
  return (
    <>
      <h2>Aircraft</h2>
      <div className="row" style={{ marginBottom: 12 }}><button onClick={() => onChange([...fleet, { ...sampleAircraft, id: newId(), tail: "N", type: "" }])}>Add aircraft</button></div>
      {fleet.length === 0 && <p className="mute">No aircraft yet.</p>}
      {fleet.map((a) => (
        <div className="panel" key={a.id}>
          <div className="grid">
            <Txt label="Tail number" value={a.tail} upper onChange={(v) => upd(a.id, { tail: v })} />
            <Txt label="Type" value={a.type} upper onChange={(v) => upd(a.id, { type: v })} />
            <Txt label="Equipment suffix" value={a.equipment} onChange={(v) => upd(a.id, { equipment: v })} />
            <Num label="Max gross (lb)" value={a.maxGross} onChange={(v) => upd(a.id, { maxGross: v })} />
            <Num label="Empty weight (lb)" value={a.emptyWeight} onChange={(v) => upd(a.id, { emptyWeight: v })} />
            <Num label="Usable fuel (gal)" value={a.usableFuel} onChange={(v) => upd(a.id, { usableFuel: v })} />
            <label>Fuel type<select value={a.fuelType} onChange={(e) => upd(a.id, { fuelType: e.target.value as Aircraft["fuelType"] })}><option>100LL</option><option>Jet-A</option></select></label>
            <Num label="Taxi fuel (gal)" value={a.taxiFuel} step={0.5} onChange={(v) => upd(a.id, { taxiFuel: v })} />
            <Num label="Climb burn (gph)" value={a.climbGph} step={0.5} onChange={(v) => upd(a.id, { climbGph: v })} />
            <Num label="Cruise burn (gph)" value={a.cruiseGph} step={0.5} onChange={(v) => upd(a.id, { cruiseGph: v })} />
            <Num label="Descent burn (gph)" value={a.descentGph} step={0.5} onChange={(v) => upd(a.id, { descentGph: v })} />
            <Num label="Cruise TAS (kt)" value={a.cruiseTas} onChange={(v) => upd(a.id, { cruiseTas: v })} />
            <Num label="Climb rate (fpm)" value={a.climbFpm} onChange={(v) => upd(a.id, { climbFpm: v })} />
            <Num label="Climb TAS (kt)" value={a.climbTas} onChange={(v) => upd(a.id, { climbTas: v })} />
            <Num label="Service ceiling (ft)" value={a.serviceCeiling} onChange={(v) => upd(a.id, { serviceCeiling: v })} />
            <Num label="Max demo crosswind (kt)" value={a.maxDemoXwind} onChange={(v) => upd(a.id, { maxDemoXwind: v })} />
            <Chk label="Approved for known icing (FIKI)" value={a.fiki} onChange={(v) => upd(a.id, { fiki: v })} />
            <Chk label="Oxygen on board" value={a.oxygen} onChange={(v) => upd(a.id, { oxygen: v })} />
            <Chk label="High performance (over 200 hp)" value={!!a.highPerformance} onChange={(v) => upd(a.id, { highPerformance: v })} />
            <Chk label="Complex (retractable gear, flaps, controllable prop)" value={!!a.complex} onChange={(v) => upd(a.id, { complex: v })} />
            <Chk label="Tailwheel" value={!!a.tailwheel} onChange={(v) => upd(a.id, { tailwheel: v })} />
            <Chk label="Pressurized" value={!!a.pressurized} onChange={(v) => upd(a.id, { pressurized: v })} />
          </div>
          <h3>Open squawks and inop items</h3>
          <textarea value={a.squawks} onChange={(e) => upd(a.id, { squawks: e.target.value })} placeholder="One per line, e.g. Autopilot inop, placarded (91.213(d))" />
          <div className="row" style={{ marginTop: 10 }}><button className="ghost" onClick={() => onChange(fleet.filter((x) => x.id !== a.id))}>Remove aircraft</button></div>
          <p className="mute">Use your POH and current weight and balance sheet. The sample numbers are typical values for the type, not your airplane.</p>
        </div>
      ))}
    </>
  );
}

function Settings() {
  const [code, setCode] = useState(store.code());
  return (
    <>
      <h2>Settings</h2>
      <div className="panel grid">
        <label>Access code (if the owner of this site set one)<input value={code} onChange={(e) => { setCode(e.target.value); store.setCode(e.target.value); }} /></label>
      </div>
      <div className="panel"><p>Your pilot profile, aircraft and flights are saved only in this browser. Clearing your browser data erases them.</p>
        <button className="ghost" onClick={() => { const blob = JSON.stringify({ pilot: store.pilot(), aircraft: store.aircraft(), flights: store.flights() }, null, 2); navigator.clipboard?.writeText(blob); }}>Copy a backup of my data</button></div>
    </>
  );
}
