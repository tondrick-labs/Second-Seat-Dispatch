import { describe, expect, it } from "vitest";
import { currencyForFlight, currencyItems, endOfCalMonth, ifrBase, medicalMonths } from "../lib/currency";
import { defaultPilot, sampleAircraft } from "../lib/store";
import type { CurrencyEntry, Pilot } from "../lib/types";

const e = (date: string, p: Partial<CurrencyEntry> = {}): CurrencyEntry => ({ id: date + Math.random(), date, dayLandings: 0, nightLandings: 0, fullStop: true, approaches: 0, holding: false, tracking: false, ipc: false, ...p });
const by = (p: Pilot, on: string, key: string) => currencyItems(p, on, sampleAircraft).find((i) => i.key === key)!;

describe("pilot currency", () => {
  it("flight review runs to the end of the 24th calendar month", () => {
    expect(endOfCalMonth("2025-03-10", 24)).toBe("2027-03-31");
    expect(by({ ...defaultPilot, flightReview: "2025-03-10" }, "2026-12-16", "fr").until).toBe("2027-03-31");
  });
  it("day passenger currency is 90 days from the 3rd most recent landing; night counts for day", () => {
    const p = { ...defaultPilot, currencyLog: [e("2026-12-01", { dayLandings: 2 }), e("2026-11-20", { nightLandings: 3 }), e("2026-06-01", { dayLandings: 5 })] };
    expect(by(p, "2026-12-16", "day").until).toBe("2027-02-18");
    expect(by(p, "2026-12-16", "night").until).toBe("2027-02-18");
    expect(by(p, "2027-03-01", "day").status).toBe("lapsed");
  });
  it("IFR: 6 approaches, holding and tracking; 6 calendar months, then a 6-month grace, then IPC", () => {
    const log = [e("2026-09-14", { approaches: 4, holding: true }), e("2026-07-02", { approaches: 2, tracking: true })];
    expect(ifrBase(log).month).toBe("2026-07-02");
    const p = { ...defaultPilot, currencyLog: log };
    expect(by(p, "2026-12-16", "ifr").until).toBe("2027-01-31");
    expect(by(p, "2027-03-01", "ifr").status).toBe("grace");
    expect(by(p, "2027-08-01", "ifr").detail).toMatch(/IPC/);
    const withIpc = { ...p, currencyLog: [...log, e("2026-11-03", { ipc: true })] };
    expect(by(withIpc, "2026-12-16", "ifr").until).toBe("2027-05-31");
  });
  it("medical duration by class, privileges and age at exam", () => {
    expect(medicalMonths("third", "private", 35)).toBe(60);
    expect(medicalMonths("third", "private", 45)).toBe(24);
    expect(medicalMonths("second", "commercial", 30)).toBe(12);
    expect(medicalMonths("first", "atp", 41)).toBe(6);
    const p: Pilot = { ...defaultPilot, birthDate: "1980-05-01", medical: { kind: "third", examDate: "2025-02-10" } };
    expect(by(p, "2026-12-16", "med").until).toBe("2027-02-28");
  });
  it("BasicMed: 48-month exam and 24-calendar-month course, whichever comes first", () => {
    const p: Pilot = { ...defaultPilot, medical: { kind: "basicmed", examDate: "2024-01-15", courseDate: "2025-06-01" } };
    expect(by(p, "2026-12-16", "med").until).toBe("2027-06-30");
  });
  it("blocks the release only for what this flight needs", () => {
    const p: Pilot = { ...defaultPilot, flightReview: "2026-01-01", medicalExpires: "2028-01-01", endorsements: { highPerformance: true },
      currencyLog: [e("2026-12-01", { dayLandings: 3 })] };
    const solo = currencyForFlight(p, "2026-12-16T19:00:00Z", { rules: "VFR", night: true, people: [190], altitude: 9500 }, sampleAircraft);
    expect(solo.blocks).toEqual([]);
    const nightPax = currencyForFlight(p, "2026-12-16T19:00:00Z", { rules: "IFR", night: true, people: [190, 160], altitude: 9500 }, sampleAircraft);
    expect(nightPax.blocks.join(" ")).toMatch(/night/);
    expect(nightPax.blocks.join(" ")).toMatch(/Instrument/);
    const noHp = currencyForFlight({ ...p, endorsements: {} }, "2026-12-16T19:00:00Z", { rules: "VFR", night: false, people: [190], altitude: 9500 }, sampleAircraft);
    expect(noHp.blocks.join(" ")).toMatch(/High-performance/);
  });
});
