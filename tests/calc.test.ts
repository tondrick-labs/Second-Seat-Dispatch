import { describe, expect, it } from "vitest";
import * as C from "../lib/calc";
import { defaultPilot, sampleAircraft } from "../lib/store";
import type { Flight } from "../lib/types";

const DEN = { lat: 39.8466, lon: -104.6562, elev: 5433 }, COS = { lat: 38.8095, lon: -104.6887, elev: 6187 };

describe("geometry", () => {
  it("KDEN to KCOS is about 62 NM, heading south", () => {
    expect(C.distanceNm(DEN, COS)).toBeGreaterThan(60);
    expect(C.distanceNm(DEN, COS)).toBeLessThan(64);
    expect(Math.round(C.trueCourse(DEN, COS))).toBeGreaterThanOrEqual(180);
    expect(Math.round(C.trueCourse(DEN, COS))).toBeLessThanOrEqual(183);
  });
  it("wind components", () => {
    const w = C.windComponents(350, 350, 20); expect(w.head).toBeCloseTo(20); expect(w.cross).toBeCloseTo(0);
    const x = C.windComponents(360, 90, 10); expect(x.cross).toBeCloseTo(10); expect(Math.abs(x.head)).toBeLessThan(1e-9);
  });
  it("tailwind raises ground speed", () => {
    expect(C.groundSpeed(160, 180, 360, 30).gs).toBeCloseTo(190, 0);
    expect(C.groundSpeed(160, 180, 180, 30).gs).toBeCloseTo(130, 0);
  });
  it("point in polygon", () => {
    const sq = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }];
    expect(C.pointInPolygon({ lat: 0.5, lon: 0.5 }, sq)).toBe(true);
    expect(C.pointInPolygon({ lat: 1.5, lon: 0.5 }, sq)).toBe(false);
  });
});

describe("runways", () => {
  it("picks the runway most into the wind and computes gust crosswind", () => {
    const rw = C.runwayWinds([{ id: "17L/35R", alignment: 180 }, { id: "13/31", alignment: 135 }], 340, 21, 31);
    expect(rw[0].end).toBe("35R");
    expect(rw[0].cross).toBeCloseTo(7.2, 0);
    expect(rw[0].gustCross).toBeCloseTo(10.6, 0);
  });
});

describe("weather decode and rules", () => {
  it("visibility strings", () => { expect(C.visNum("6+")).toBe(6); expect(C.visNum("1 1/2")).toBe(1.5); expect(C.visNum("3/4")).toBe(0.75); });
  it("ceiling is the lowest BKN/OVC", () => {
    expect(C.ceilingOf([{ cover: "FEW", base: 800 }, { cover: "BKN", base: 1500 }, { cover: "OVC", base: 3000 }])).toBe(1500);
    expect(C.ceilingOf([{ cover: "SCT", base: 800 }])).toBeNull();
  });
  const taf: C.TafPeriod[] = [
    { timeFrom: 0, timeTo: 7200, fcstChange: null, wdir: 360, wspd: 15, wgst: 25, visib: "6+", clouds: [{ cover: "FEW", base: 10000 }] },
    { timeFrom: 0, timeTo: 3600, fcstChange: "TEMPO", wdir: 360, wspd: 22, wgst: 35, visib: "", clouds: [] },
    { timeFrom: 7200, timeTo: 14400, fcstChange: "FM", wdir: 30, wspd: 12, wgst: null, visib: "2", clouds: [{ cover: "OVC", base: 900 }] },
  ];
  it("worst case includes TEMPO gusts", () => { const w = C.tafWorst(taf, 0, 3600)!; expect(w.wgst).toBe(35); expect(w.ceiling).toBeNull(); expect(w.vis).toBe(6); });
  it("1-2-3 rule", () => {
    expect(C.alternateRequired(C.tafWorst(taf, 0, 3600)).required).toBe(false);
    expect(C.alternateRequired(C.tafWorst(taf, 3600, 10800)).required).toBe(true);
    expect(C.alternateRequired(null).required).toBe(true);
  });
  it("personal minimums", () => {
    const out = C.minimumsCheck({ ceiling: 600, vis: 1, wdir: 360, wspd: 20, wgst: 35 }, defaultPilot, "IFR", false);
    expect(out.length).toBe(3);
  });
  it("density altitude at a hot high field", () => {
    const d = C.densityAltitude(6187, 1013.25, 30);
    expect(d.densityAlt).toBeGreaterThan(9000);
  });
});

describe("fuel and weight", () => {
  const f = { rules: "IFR", night: false, fuelOnBoard: 70, people: [190, 160], baggage: 40 } as unknown as Flight;
  it("plans a leg and fuel, rounding against the pilot", () => {
    const leg = C.planLeg(sampleAircraft, DEN, COS, 10500, { dir: 350, spd: 30 });
    expect(leg.gs).toBeGreaterThan(sampleAircraft.cruiseTas); // tailwind southbound
    expect(leg.tripGal).toBeGreaterThan(5); expect(leg.tripGal).toBeLessThan(15);
    const fp = C.fuelPlan(sampleAircraft, f, leg.tripGal, 4);
    expect(fp.reserve).toBeCloseTo(12.8, 1); // 45 min at 17 gph, rounded up
    expect(fp.required).toBeGreaterThan(fp.trip + fp.reserve);
    expect(fp.ok).toBe(true);
  });
  it("flags low fuel", () => { const fp = C.fuelPlan(sampleAircraft, { ...f, fuelOnBoard: 20 }, 15, 6); expect(fp.ok).toBe(false); });
  it("weight totals", () => { const wb = C.weightBalance(sampleAircraft, f, 10); expect(wb.takeoff).toBe(2250 + 390 + 420 - 12); expect(wb.overBy).toBe(0); });
  it("short leg climb/descent fits the distance", () => {
    const leg = C.planLeg(sampleAircraft, DEN, { lat: 39.57, lon: -104.85, elev: 5885 }, 12500, null);
    expect(leg.cruiseMin).toBeGreaterThanOrEqual(0);
    expect(leg.eteMin).toBeGreaterThan(0);
  });
});

describe("winds", () => {
  it("averages vectors", () => { const a = C.averageWind([{ dir: 350, spd: 20 }, { dir: 10, spd: 20 }])!; expect(a.dir === 0 || a.dir === 360).toBe(true); expect(a.spd).toBe(20); });
  it("nearest level", () => { expect(C.nearestLevel(9500)).toBe(700); expect(C.nearestLevel(4500)).toBe(850); });
});

describe("route vs advisory area", () => {
  const sq = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }, { lat: 0, lon: 0 }];
  it("counts a route that skirts the edge within the buffer", () => {
    expect(C.routeCrosses([{ lat: 0.5, lon: 1.2 }], sq, 25)).toBe(true); // 12 NM east of the edge
    expect(C.routeCrosses([{ lat: 0.5, lon: 2 }], sq, 25)).toBe(false);  // 60 NM away
  });
});

describe("picture helpers", () => {
  it("flight category", () => {
    expect(C.flightCategory(null, 10)).toBe("VFR");
    expect(C.flightCategory(2500, 10)).toBe("MVFR");
    expect(C.flightCategory(800, 10)).toBe("IFR");
    expect(C.flightCategory(3000, 0.5)).toBe("LIFR");
  });
  it("altitude parsing", () => { expect(C.altFt("FL180")).toBe(18000); expect(C.altFt(180)).toBe(18000); expect(C.altFt("SFC")).toBe(0); expect(C.altFt(12000)).toBe(12000); expect(C.altFt(null)).toBeNull(); });
  it("thin keeps ends", () => { const t = C.thin([...Array(100).keys()], 5); expect(t[0]).toBe(0); expect(t[4]).toBe(99); expect(t.length).toBe(5); });
});
