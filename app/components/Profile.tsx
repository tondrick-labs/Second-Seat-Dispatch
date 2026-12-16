"use client";
import { useEffect, useRef, useState } from "react";
import { routeCrosses } from "../../lib/calc";

/** Side view of the flight: terrain, planned climb/cruise/descent, freezing level, and advisory altitude bands. */
export default function Profile({ b, climbFpm }: { b: any; climbFpm: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(700);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth || 700)); ro.observe(el); return () => ro.disconnect(); }, []);
  if (!b) return null;
  const H = 240, padL = 46, padR = 12, padT = 12, padB = 26;
  const D = b.leg.distanceNm || 1, alt = b.flight.altitude;
  const dep = b.airports[b.flight.dep], dest = b.airports[b.flight.dest];
  const terr: { elevFt: number }[] = b.terrain ?? [];
  const fz: number[] = (b.winds?.samples ?? []).map((s: any) => s.freezingLevelFt).filter((x: any) => x != null);
  const maxTerr = Math.max(dep.elevFt, dest.elevFt, ...terr.map((t) => t.elevFt));
  const top = Math.ceil((Math.max(alt + 3000, maxTerr + 3000, ...fz.map((x) => Math.min(x, alt + 6000)))) / 2000) * 2000;
  const X = (nm: number) => padL + (nm / D) * (w - padL - padR);
  const Y = (ft: number) => padT + (1 - ft / top) * (H - padT - padB);
  const t = b.leg; const ete = Math.max(t.eteMin, 1);
  const climbNm = D * (t.climbMin / ete), descNm = D * (t.descentMin / ete);
  const path = `M${X(0)},${Y(dep.elevFt)} L${X(climbNm)},${Y(alt)} L${X(D - descNm)},${Y(alt)} L${X(D)},${Y(dest.elevFt)}`;
  const terrPath = terr.length ? `M${X(0)},${Y(0)} ` + terr.map((p, i) => `L${X((i / (terr.length - 1)) * D)},${Y(p.elevFt)}`).join(" ") + ` L${X(D)},${Y(0)} Z` : "";
  const fzPath = fz.length >= 2 ? fz.map((v, i) => `${i ? "L" : "M"}${X((i / (fz.length - 1)) * D)},${Y(Math.min(v, top))}`).join(" ") : "";
  const route: any[] = b.route ?? [];
  const bands = [...(b.hazards.tfrs ?? []).map((h: any) => ({ ...h, kind: "TFR", hazard: h.type, color: "#b91c1c", base: h.base ?? 0, top: h.top ?? top })), ...b.hazards.sigmets.map((h: any) => ({ ...h, kind: "SIGMET", color: "#d64545" })), ...b.hazards.gairmets.map((h: any) => ({ ...h, kind: h.product, color: h.product === "TANGO" ? "#e08a00" : h.product === "ZULU" ? "#06b6d4" : "#2b6cdf" }))]
    .map((h: any) => {
      const idx = route.map((p, i) => (h.coords?.length && routeCrosses([p], h.coords, h.kind === "TFR" ? 3 : 25) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return null;
      const a = (idx[0] / Math.max(route.length - 1, 1)) * D, z = (idx[idx.length - 1] / Math.max(route.length - 1, 1)) * D;
      const base = h.kind === "ZULU" && h.base == null ? Math.min(...fz, alt) : h.base ?? 0;
      const tp = h.top ?? top;
      return { ...h, a, z: Math.max(z, a + D * 0.03), base, top: Math.min(tp, top) };
    }).filter(Boolean) as any[];
  const ticks = Array.from({ length: top / 2000 + 1 }, (_, i) => i * 2000);
  const oxy = alt > 12500;
  return (
    <figure className="profile">
      <svg ref={ref} width="100%" height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label="Side profile of the flight">
        {ticks.map((ft) => <g key={ft}><line x1={padL} x2={w - padR} y1={Y(ft)} y2={Y(ft)} stroke="currentColor" opacity={0.1} /><text x={padL - 6} y={Y(ft) + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity={0.7}>{ft / 1000}k</text></g>)}
        {bands.map((h, i) => <g key={i}><rect x={X(h.a)} width={X(h.z) - X(h.a)} y={Y(h.top)} height={Y(h.base) - Y(h.top)} fill={h.color} opacity={0.16} stroke={h.color} strokeDasharray="4 3" />
          <text x={X(h.a) + 4} y={Y(h.top) + 14 + i * 14} fontSize="11" fill={h.color} fontWeight={700}>{h.kind} {h.hazard}</text></g>)}
        {terrPath && <path d={terrPath} fill="#8a6f4d" opacity={0.55} />}
        {fzPath && <><path d={fzPath} fill="none" stroke="#06b6d4" strokeWidth={2} strokeDasharray="6 4" /><text x={w - padR - 4} y={Y(Math.min(fz[fz.length - 1], top)) - 5} textAnchor="end" fontSize="11" fill="#06b6d4">Freezing level</text></>}
        {oxy && <line x1={padL} x2={w - padR} y1={Y(12500)} y2={Y(12500)} stroke="#e08a00" strokeDasharray="2 3" />}
        <path d={path} fill="none" stroke="#0b1620" strokeWidth={5} strokeLinejoin="round" />
        <path d={path} fill="none" stroke="#5cc8ff" strokeWidth={3} strokeLinejoin="round" />
        <text x={X(D / 2)} y={Y(alt) - 7} textAnchor="middle" fontSize="12" fontWeight={700} fill="currentColor">{alt.toLocaleString()} ft · GS {t.gs} kt</text>
        <text x={X(0)} y={H - 8} fontSize="12" fontWeight={700} fill="currentColor">{dep.icao}</text>
        <text x={X(D)} y={H - 8} textAnchor="end" fontSize="12" fontWeight={700} fill="currentColor">{dest.icao}</text>
        <text x={X(D / 2)} y={H - 8} textAnchor="middle" fontSize="11" fill="currentColor" opacity={0.7}>{D} NM · {Math.floor(t.eteMin / 60)}:{String(t.eteMin % 60).padStart(2, "0")}</text>
      </svg>
      <figcaption className="mute">Brown: terrain under the direct line. Dashed blue: freezing level (GFS). Shaded boxes: advisory altitude bands where they cross the route.{oxy ? " Orange line: 12,500 ft (oxygen rules)." : ""} Climb and descent are drawn by time, so they're approximate.</figcaption>
    </figure>
  );
}
