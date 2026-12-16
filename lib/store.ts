"use client";
// Each pilot's data stays in their own browser (localStorage). Nothing personal is stored on the server.
import type { Aircraft, Flight, Pilot } from "./types";

export const defaultPilot: Pilot = {
  name: "", homeAirport: "", certificate: "Private, Instrument", flightReview: "", medicalExpires: "", ifrCurrentUntil: "",
  privileges: "private", medical: { kind: "", examDate: "" }, endorsements: {}, currencyLog: [],
  mins: { dayVfrCeil: 3000, dayVfrVis: 5, nightVfrCeil: 5000, nightVfrVis: 5, ifrCeil: 800, ifrVis: 2, maxXwind: 15, maxGust: 25, nightImc: false, icing: false, mountains: true },
  dutyLimitHr: 12, minRestHr: 10,
};

export const sampleAircraft: Aircraft = {
  id: "sample-pa32", tail: "N1218W", type: "PA-32-301XTC", equipment: "/G", fiki: false, oxygen: false,
  maxGross: 3600, emptyWeight: 2250, usableFuel: 102, fuelType: "100LL", taxiFuel: 2, climbGph: 28, cruiseGph: 17, descentGph: 12,
  cruiseTas: 160, climbFpm: 700, climbTas: 110, serviceCeiling: 20000, maxDemoXwind: 17, squawks: "", highPerformance: true,
};

export const newId = () => Math.random().toString(36).slice(2, 10);

export function blankFlight(pilot: Pilot, aircraftId: string): Flight {
  const etd = new Date(Date.now() + 2 * 3600e3); etd.setUTCMinutes(0, 0, 0);
  return {
    id: newId(), aircraftId, dep: pilot.homeAirport || "", dest: "", alternates: "", route: "DCT", altitude: 9500,
    etdUtc: etd.toISOString(), rules: "IFR", night: false, people: [190], baggage: 20, fuelOnBoard: 80,
    dutyStartUtc: new Date().toISOString(), briefingText: "", status: "planned", log: [],
  };
}

function read<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } }
function write(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

export const store = {
  pilot: () => ({ ...defaultPilot, ...read<Pilot>("ssd.pilot", defaultPilot) }),
  setPilot: (p: Pilot) => write("ssd.pilot", p),
  aircraft: () => read<Aircraft[]>("ssd.aircraft", []),
  setAircraft: (a: Aircraft[]) => write("ssd.aircraft", a),
  flights: () => read<Flight[]>("ssd.flights", []),
  setFlights: (f: Flight[]) => write("ssd.flights", f),
  code: () => read<string>("ssd.code", ""),
  setCode: (c: string) => write("ssd.code", c),
};
