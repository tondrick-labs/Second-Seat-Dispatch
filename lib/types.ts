export type Rules = "91" | "135";

export interface Pilot {
  name: string;
  homeAirport: string;
  certificate: string;
  flightReview: string; // YYYY-MM-DD
  medicalExpires: string;
  ifrCurrentUntil: string;   // manual fallback when no log entries
  birthDate?: string;
  privileges?: "private" | "commercial" | "atp";
  medical?: { kind: "" | "first" | "second" | "third" | "basicmed"; examDate: string; courseDate?: string };
  endorsements?: { highPerformance?: boolean; complex?: boolean; tailwheel?: boolean; highAltitude?: boolean };
  currencyLog?: CurrencyEntry[];
  mins: {
    dayVfrCeil: number; dayVfrVis: number;
    nightVfrCeil: number; nightVfrVis: number;
    ifrCeil: number; ifrVis: number;
    maxXwind: number; maxGust: number;
    nightImc: boolean; icing: boolean; mountains: boolean;
  };
  dutyLimitHr: number;
  minRestHr: number;
}

export interface CurrencyEntry {
  id: string; date: string;
  dayLandings: number; nightLandings: number; fullStop: boolean;
  approaches: number; holding: boolean; tracking: boolean; ipc: boolean;
  note?: string;
}

export interface Aircraft {
  id: string;
  tail: string;
  type: string;
  equipment: string;
  fiki: boolean;
  oxygen: boolean;
  maxGross: number;     // lb
  emptyWeight: number;  // lb
  usableFuel: number;   // gal
  fuelType: "100LL" | "Jet-A";
  taxiFuel: number;     // gal
  climbGph: number;
  cruiseGph: number;
  descentGph: number;
  cruiseTas: number;    // kt
  climbFpm: number;
  climbTas: number;
  serviceCeiling: number;
  maxDemoXwind: number;
  squawks: string;      // one per line
  highPerformance?: boolean; complex?: boolean; tailwheel?: boolean; pressurized?: boolean;
}

export interface Flight {
  id: string;
  aircraftId: string;
  dep: string;
  dest: string;
  alternates: string;   // space/comma separated
  route: string;
  altitude: number;     // ft MSL
  etdUtc: string;       // ISO
  rules: "VFR" | "IFR";
  night: boolean;
  people: number[];     // lb each
  baggage: number;      // lb
  fuelOnBoard: number;  // gal at engine start
  dutyStartUtc: string; // ISO, when the pilot's duty day began
  briefingText: string; // pasted ForeFlight/FAA briefing incl NOTAMs
  status: "planned" | "released" | "airborne" | "landed";
  release?: Release;
  briefing?: unknown; // last briefing JSON, kept so the picture survives a reload
  signedBy?: string;
  signedAt?: string;
  atdUtc?: string;
  log: LogEntry[];
}

export interface LogEntry { at: string; kind: "note" | "checkin" | "update" | "system"; text: string; }

export interface Release {
  call: "GO" | "GO WITH CONDITIONS" | "NO-GO";
  topReason: string;
  highlights?: { level: "red" | "amber" | "green"; text: string }[];
  risk: "LOW" | "MEDIUM" | "HIGH";
  threats: { threat: string; mitigation: string }[];
  altitudeAdvice: string;
  alternates: { icao: string; why: string }[];
  weatherSummary: { dep: string; dest: string; altn: string; enroute: string };
  notams: string[];
  maintenance: string;
  voidIf: string[];
  dispatcherConcurs: boolean;
  notes: string;
  createdAt: string;
}
