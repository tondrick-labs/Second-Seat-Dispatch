"use client";
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export const CAT_COLOR: Record<string, string> = { VFR: "#1f9d55", MVFR: "#2b6cdf", IFR: "#d64545", LIFR: "#c026d3" };
const HAZ_COLOR = (h: any, kind: string) => kind === "sigmet" ? "#d64545" : kind === "cwa" ? "#8b5cf6" : h.product === "SIERRA" ? "#2b6cdf" : h.product === "TANGO" ? "#e08a00" : h.product === "ZULU" ? "#06b6d4" : "#888";

export default function RouteMap({ b }: { b: any }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current || !b) return;
    let map: any; let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, attribution: "© OpenStreetMap contributors" }).addTo(map);
      const add = (list: any[], kind: string) => list.forEach((h) => {
        if (!h.coords?.length) return;
        const c = HAZ_COLOR(h, kind);
        L.polygon(h.coords.map((p: any) => [p.lat, p.lon]), { color: c, weight: 2, fillOpacity: 0.12, dashArray: kind === "gairmet" ? "6 4" : undefined })
          .bindTooltip(`${kind === "sigmet" ? h.id : kind === "cwa" ? "CWA " + h.id : `G-AIRMET ${h.product}`} · ${h.hazard}${h.base != null || h.top != null ? ` · ${h.base ?? 0}–${h.top ?? "?"} ft` : ""}`).addTo(map);
      });
      (b.hazards.tfrs ?? []).forEach((t: any) => [t.coords, ...(t.extraRings ?? [])].forEach((ring: any[]) => ring?.length && L.polygon(ring.map((p: any) => [p.lat, p.lon]), { color: "#b91c1c", weight: 3, fillColor: "#b91c1c", fillOpacity: 0.3 })
        .bindTooltip(`TFR ${t.id} · ${t.type}${t.top != null ? ` · ${t.base ?? 0}–${t.top} ft ${t.topRef ?? ""}` : ""}<br>${String(t.title).replace(/[<>&]/g, "")}`).addTo(map)));
      add(b.hazards.gairmets, "gairmet"); add(b.hazards.cwas, "cwa"); add(b.hazards.sigmets, "sigmet");
      const route = (b.route ?? []).map((p: any) => [p.lat, p.lon]);
      if (route.length) L.polyline(route, { color: "#0b1620", weight: 5, opacity: 0.9 }).addTo(map);
      if (route.length) L.polyline(route, { color: "#5cc8ff", weight: 3 }).addTo(map);
      const dest = b.airports[b.flight.dest];
      const pts: [number, number][] = [...route];
      for (const a of Object.values(b.airports) as any[]) {
        const cat = b.categories?.[a.icao]?.atTime ?? b.categories?.[a.icao]?.now;
        const isAlt = b.flight.alternates.includes(a.icao);
        if (isAlt && dest) L.polyline([[dest.lat, dest.lon], [a.lat, a.lon]], { color: "#5a6b78", weight: 2, dashArray: "4 6" }).addTo(map);
        L.circleMarker([a.lat, a.lon], { radius: isAlt ? 7 : 10, color: "#fff", weight: 2, fillColor: CAT_COLOR[cat] ?? "#888", fillOpacity: 1 })
          .bindTooltip(`${a.icao} ${cat ?? ""}`, { permanent: true, direction: "right", className: "apt-label" }).addTo(map);
        pts.push([a.lat, a.lon]);
      }
      if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25));
    })();
    return () => { cancelled = true; map?.remove(); };
  }, [b]);
  return <div ref={el} className="map" role="img" aria-label="Route map with airports and weather advisory areas" />;
}
