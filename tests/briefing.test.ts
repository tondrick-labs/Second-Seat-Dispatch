// Offline end-to-end check of buildBriefing with real aviationweather.gov responses captured 16 Dec 2026 ~18Z.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildBriefing, clearCache } from "../lib/weather";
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
  return new Response("not found", { status: 404 });
}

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
  });

  it("reports a failed source instead of inventing data", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("open-meteo") ? new Response("down", { status: 503 }) : mockFetch(url))));
    const flight = { id: "t2", aircraftId: "x", dep: "KDEN", dest: "KCOS", alternates: "", route: "DCT", altitude: 12500, etdUtc: "2026-12-16T22:00:00.000Z", rules: "VFR", night: false, people: [190], baggage: 0, fuelOnBoard: 60, dutyStartUtc: "", briefingText: "", status: "planned", log: [] } as Flight;
    const b = await buildBriefing(defaultPilot, sampleAircraft, flight);
    expect(b.sources.failed.join()).toMatch(/Winds aloft/);
    expect(b.leg.windDir).toBeNull();
  });
});
