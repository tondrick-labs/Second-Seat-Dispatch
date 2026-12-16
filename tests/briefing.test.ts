// Offline end-to-end check of buildBriefing with real aviationweather.gov responses captured 16 Dec 2026 ~18Z.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildBriefing, clearCache, parseTfrXml } from "../lib/weather";
import { defaultPilot, sampleAircraft } from "../lib/store";
import type { Flight } from "../lib/types";
import fx from "./fixtures/awc-2026-12-16.json";
import { tilesFor } from "../app/components/Glance";

function mockFetch(url: string) {
  const u = new URL(url);
  const body = (b: unknown, text = false) => new Response(text ? (b as string) : JSON.stringify(b), { status: 200 });
  if (u.host === "api.open-meteo.com" && u.pathname.includes("elevation")) return body({ elevation: (u.searchParams.get("latitude") ?? "").split(",").map((_, i) => 1650 + (i % 7) * 40) });
  if (u.host === "api.open-meteo.com") return body(fx.openmeteo);
  const p = u.pathname.split("/").pop()!;
  const ids = (u.searchParams.get("ids") ?? "").split(",");
  if (p === "airport") return body(fx.airports.filter((a: any) => ids.includes(a.icaoId)));
  if (p === "metar") return body(fx.metars.filter((a: any) => ids.includes(a.icaoId)));
  if (p === "taf") return body(fx.tafs.filter((a: any) => ids.includes(a.icaoId)));
  if (p === "airsigmet") return body(fx.airsigmet);
  if (p === "gairmet") return body([]);
  if (p === "cwa") return new Response(null, { status: 204 });
  if (p === "pirep") return body(fx.pirep, true);
  if (u.host === "tfr.faa.gov" && u.pathname.includes("geoserver")) return body(TFR_WFS);
  if (u.host === "tfr.faa.gov" && u.pathname.includes("detail_6_5945")) return body(TFR_XML, true);
  return new Response("not found", { status: 404 });
}

const square = (lat: number, lon: number, d: number) => [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]];
const TFR_WFS = { type: "FeatureCollection", features: [
  { type: "Feature", id: "V_TFR_LOC.1", geometry: { type: "Polygon", coordinates: square(39.3, -104.72, 0.05) }, properties: { NOTAM_KEY: "6/5945-1-FDC-F", TITLE: "CASTLE ROCK, CO, Wednesday, December 16, 2026 Local", LEGAL: "SECURITY", STATE: "CO" } },
  { type: "Feature", id: "V_TFR_LOC.2", geometry: { type: "Polygon", coordinates: square(28.4, -80.6, 0.2) }, properties: { NOTAM_KEY: "6/1111-1-FDC-F", TITLE: "CAPE CANAVERAL, FL", LEGAL: "SPACE OPERATIONS", STATE: "FL" } },
] };
const TFR_XML = `<XNOTAM-Update><Group><Add><Not><dateEffective>2026-12-16T18:00:00</dateEffective><dateExpire>2026-12-16T23:00:00</dateExpire><codeTimeZone>UTC</codeTimeZone><txtDescrUSNS>CASTLE ROCK, CO. Temporary flight restrictions for VIP movement.</txtDescrUSNS>
<TFRAreaGroup><aseTFRArea><codeDistVerUpper>ALT</codeDistVerUpper><valDistVerUpper>17999</valDistVerUpper><uomDistVerUpper>FT</uomDistVerUpper><codeDistVerLower>HEI</codeDistVerLower><valDistVerLower>0</valDistVerLower><uomDistVerLower>FT</uomDistVerLower></aseTFRArea></TFRAreaGroup></Not></Add></Group></XNOTAM-Update>`;

afterEach(() => { vi.unstubAllGlobals(); clearCache(); });

describe("buildBriefing", () => {
  it("assembles KDEN→KCOS with the Front Range turbulence SIGMET", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => mockFetch(url)));
    const flight: Flight = {
      id: "t", aircraftId: sampleAircraft.id, dep: "KDEN", dest: "KCOS", alternates: "KPUB", route: "DCT", altitude: 10500,
      etdUtc: "2026-12-16T19:00:00.000Z", rules: "IFR", night: false, people: [190, 160], baggage: 40, fuelOnBoard: 70,
      dutyStartUtc: "2026-12-16T15:00:00.000Z", briefingText: "", status: "planned", log: [],
    };
    const b = await buildBriefing({ ...defaultPilot, name: "Test" }, sampleAircraft, flight);
    expect(b.sources.failed).toEqual([]);
    expect(b.leg.distanceNm).toBeGreaterThan(60);
    expect(b.leg.windSpd).toBeGreaterThan(0);
    expect(b.hazards.sigmets.map((s) => s.id)).toContain("SIGMET XRAY 9");
    expect(b.hazards.sigmets.map((s) => s.id)).not.toContain("SIGMET ROMEO 11");
    expect(b.airports.KCOS.runwayWinds[0].end).toMatch(/35/);
    expect(b.alternateRule.required).toBe(false);
    expect(b.fuel.ok).toBe(true);
    expect(b.alternateLegs[0].icao).toBe("KPUB");
    expect(b.crosswind.length).toBeGreaterThanOrEqual(0);
    expect(b.personalMinimums.KDEN.join(" ")).toMatch(/Gusts/);
    // picture data
    expect(b.categories.KDEN.now).toBe("VFR");
    expect(b.route.length).toBeGreaterThan(2);
    expect(b.terrain.length).toBe(b.route.length > 60 ? 60 : Math.min(b.route.length, 60));
    expect(b.terrain[0].elevFt).toBeGreaterThan(5000);
    expect(b.hazards.sigmets[0].top).toBe(18000);
    // at-a-glance tiles
    const tiles = tilesFor(b, flight, { ...defaultPilot, name: "Test" }, sampleAircraft);
    const byLabel = Object.fromEntries(tiles.map((t) => [t.label, t]));
    expect(byLabel["Hazards on route"].level).toBe("red");
    expect(byLabel["Departure KDEN"].level).toBe("red"); // gusts over the 25 kt personal limit
    expect(byLabel["Fuel"].level).not.toBe("red");
    expect(byLabel["Not checked"].sub).toMatch(/NOTAMs/);
    // TFRs: only the one near the route, with its altitudes
    expect(b.hazards.tfrs.map((t) => t.id)).toEqual(["6/5945"]);
    expect(b.hazards.tfrs[0].top).toBe(17999);
    expect(b.hazards.tfrs[0].baseRef).toBe("AGL");
    expect(b.hazards.tfrs[0].text).toMatch(/VIP/);
    expect(byLabel["TFRs on route"].level).toBe("red");
  });

  it("parses an FAA TFR detail XML", () => {
    const d = parseTfrXml(TFR_XML);
    expect(d.top).toEqual({ ft: 17999, ref: "MSL" });
    expect(d.bottom).toEqual({ ft: 0, ref: "AGL" });
    expect(d.expires).toBe("2026-12-16T23:00:00");
  });

  it("reports a failed source instead of inventing data", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("open-meteo") ? new Response("down", { status: 503 }) : mockFetch(url))));
    const flight = { id: "t2", aircraftId: "x", dep: "KDEN", dest: "KCOS", alternates: "", route: "DCT", altitude: 12500, etdUtc: "2026-12-16T22:00:00.000Z", rules: "VFR", night: false, people: [190], baggage: 0, fuelOnBoard: 60, dutyStartUtc: "", briefingText: "", status: "planned", log: [] } as Flight;
    const b = await buildBriefing(defaultPilot, sampleAircraft, flight);
    expect(b.sources.failed.join()).toMatch(/Winds aloft/);
    expect(b.leg.windDir).toBeNull();
  });
});
