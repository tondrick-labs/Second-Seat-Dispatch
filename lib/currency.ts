// FAA pilot currency and recency (14 CFR 61.23, 61.31, 61.56, 61.57, 61.113/68 BasicMed).
// Pure functions. Dates are YYYY-MM-DD strings, compared in UTC.
import type { Aircraft, CurrencyEntry, Pilot } from "./types";

export type CurStatus = "current" | "soon" | "grace" | "lapsed" | "missing" | "na";
export interface CurItem {
  key: string; label: string; rule: string; until: string | null; status: CurStatus; detail: string;
  /** When this item matters: every flight, passengers aboard, passengers at night, or IFR. */
  needed: "always" | "passengers" | "night passengers" | "IFR" | "aircraft";
}

const d0 = (s: string) => new Date(s + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Last day of the calendar month that is `n` months after the month of `s`. */
export function endOfCalMonth(s: string, n: number): string { const d = d0(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0))); }
export function addDays(s: string, n: number): string { const d = d0(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
export function addMonths(s: string, n: number): string { const d = d0(s); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return iso(d); }
export function ageOn(birth: string, on: string): number { const b = d0(birth), o = d0(on); let a = o.getUTCFullYear() - b.getUTCFullYear(); if (o.getUTCMonth() < b.getUTCMonth() || (o.getUTCMonth() === b.getUTCMonth() && o.getUTCDate() < b.getUTCDate())) a--; return a; }
export const daysBetween = (a: string, b: string) => Math.round((d0(b).getTime() - d0(a).getTime()) / 86400e3);

function status(until: string | null, on: string, soonDays = 30): CurStatus {
  if (!until) return "missing";
  if (until < on) return "lapsed";
  return daysBetween(on, until) <= soonDays ? "soon" : "current";
}

/** Newest-first walk until `count` is reached; returns the date of the entry that completed it. */
function nthNewest(entries: CurrencyEntry[], n: number, pick: (e: CurrencyEntry) => number): string | null {
  let sum = 0;
  for (const e of [...entries].filter((x) => x.date).sort((a, b) => b.date.localeCompare(a.date))) { sum += pick(e); if (sum >= n) return e.date; }
  return null;
}

/** 61.57(c): 6 approaches, holding, intercepting and tracking within the 6 calendar months before the month of the flight; or an IPC (61.57(d)). */
export function ifrBase(entries: CurrencyEntry[]): { month: string | null; via: "experience" | "IPC" | null; approaches: number } {
  const sorted = [...entries].filter((x) => x.date).sort((a, b) => b.date.localeCompare(a.date));
  let appr = 0, hold = false, track = false, exp: string | null = null;
  for (const e of sorted) { appr += e.approaches || 0; hold ||= !!e.holding; track ||= !!e.tracking; if (appr >= 6 && hold && track) { exp = e.date; break; } }
  const ipc = sorted.find((e) => e.ipc)?.date ?? null;
  const month = [exp, ipc].filter(Boolean).sort().pop() ?? null;
  return { month, via: month == null ? null : month === ipc ? "IPC" : "experience", approaches: sorted.reduce((s, e) => s + (e.approaches || 0), 0) };
}

/** Medical duration in calendar months for the privileges used, by class and age at exam (61.23(d)). */
export function medicalMonths(kind: string, privileges: string, age: number | null): number | null {
  const over40 = age == null ? true : age >= 40; // unknown age: use the shorter (safer) duration
  const priv = privileges || "private";
  if (kind === "first") return priv === "atp" ? (over40 ? 6 : 12) : priv === "commercial" ? 12 : over40 ? 24 : 60;
  if (kind === "second") return priv === "atp" ? null : priv === "commercial" ? 12 : over40 ? 24 : 60;
  if (kind === "third") return priv === "private" ? (over40 ? 24 : 60) : null;
  return null;
}

export function currencyItems(p: Pilot, on: string, ac?: Aircraft | null): CurItem[] {
  const log = p.currencyLog ?? [];
  const out: CurItem[] = [];

  // Flight review, 61.56
  const fr = p.flightReview ? endOfCalMonth(p.flightReview, 24) : null;
  out.push({ key: "fr", label: "Flight review", rule: "61.56", until: fr, status: status(fr, on, 60), needed: "always",
    detail: p.flightReview ? `Last done ${p.flightReview}. Good through the end of the 24th calendar month. A checkride, an added rating or a WINGS phase also counts.` : "Enter the date of your last flight review, checkride or WINGS phase." });

  // Medical, 61.23
  const med = p.medical;
  if (med?.kind === "basicmed") {
    const exam = med.examDate ? addMonths(med.examDate, 48) : null;
    const course = med.courseDate ? endOfCalMonth(med.courseDate, 24) : null;
    const until = [exam, course].every(Boolean) ? [exam!, course!].sort()[0] : null;
    out.push({ key: "med", label: "Medical (BasicMed)", rule: "61.23(c)(3), 61.113(i)", until, status: status(until, on, 60), needed: "always",
      detail: `Physician exam good to ${exam ?? "?"} (48 months), online course good to ${course ?? "?"} (24 calendar months). Limits: 6 occupants, 6,000 lb max gross, below 18,000 ft MSL, 250 kt, no flying for hire.` });
  } else if (med?.kind && med.examDate) {
    const age = p.birthDate ? ageOn(p.birthDate, med.examDate) : null;
    const months = medicalMonths(med.kind, p.privileges ?? "private", age);
    const until = months == null ? null : endOfCalMonth(med.examDate, months);
    out.push({ key: "med", label: `Medical (${med.kind} class)`, rule: "61.23(d)", until, status: months == null ? "lapsed" : status(until, on, 60), needed: "always",
      detail: months == null ? `A ${med.kind} class medical does not cover ${p.privileges} privileges.` : `Exam ${med.examDate}, ${age == null ? "age unknown, so the shorter duration is used" : `age ${age} at exam`}: ${months} calendar months for ${p.privileges ?? "private"} privileges.` });
  } else {
    const until = p.medicalExpires || null;
    out.push({ key: "med", label: "Medical", rule: "61.23", until, status: status(until, on, 60), needed: "always", detail: until ? "Entered expiry date. Add the exam date and class to have it calculated." : "Enter your medical class and exam date, or BasicMed dates." });
  }

  // Passenger currency, 61.57(a) and (b)
  const tail = !!ac?.tailwheel;
  const day = nthNewest(log, 3, (e) => (tail && !e.fullStop ? 0 : (e.dayLandings || 0) + (e.nightLandings || 0)));
  const dayUntil = day ? addDays(day, 90) : null;
  out.push({ key: "day", label: "Passengers, day", rule: "61.57(a)", until: dayUntil, status: status(dayUntil, on, 14), needed: "passengers",
    detail: `3 takeoffs and landings in the last 90 days${tail ? ", to a full stop (tailwheel)" : ""}, same category and class. Night landings count too.${day ? ` The 3rd most recent was ${day}.` : " Log your landings below."}` });
  const night = nthNewest(log, 3, (e) => e.nightLandings || 0);
  const nightUntil = night ? addDays(night, 90) : null;
  out.push({ key: "night", label: "Passengers, night", rule: "61.57(b)", until: nightUntil, status: status(nightUntil, on, 14), needed: "night passengers",
    detail: `3 takeoffs and landings to a full stop between 1 hr after sunset and 1 hr before sunrise, in the last 90 days.${night ? ` The 3rd most recent was ${night}.` : ""}` });

  // Instrument currency, 61.57(c)/(d)
  const ifr = ifrBase(log);
  let ifrUntil: string | null = ifr.month ? endOfCalMonth(ifr.month, 6) : null;
  let ifrDetail = "Log approaches, holding, and intercepting and tracking courses, or an IPC.";
  let ifrStatus: CurStatus;
  if (!ifr.month && p.ifrCurrentUntil) { ifrUntil = p.ifrCurrentUntil; ifrDetail = "Entered date. Log your approaches below to have it calculated."; }
  ifrStatus = status(ifrUntil, on, 30);
  if (ifr.month) {
    const grace = endOfCalMonth(ifr.month, 12);
    ifrDetail = `Based on ${ifr.via === "IPC" ? `your IPC on ${ifr.month}` : `6 approaches, holding and tracking going back to ${ifr.month}`}. Good through the end of the 6th calendar month.`;
    if (ifrStatus === "lapsed") {
      if (on <= grace) { ifrStatus = "grace"; ifrDetail += ` Lapsed: you can't file IFR as PIC, but until ${grace} you can catch up with a safety pilot, sim or instructor.`; }
      else ifrDetail += ` More than 12 calendar months: you need an IPC (61.57(d)).`;
    }
  }
  out.push({ key: "ifr", label: "Instrument (IFR)", rule: "61.57(c)", until: ifrUntil, status: ifrStatus, needed: "IFR", detail: ifrDetail });

  // One-time endorsements, 61.31, for the aircraft flown
  const en = p.endorsements ?? {};
  const need: [keyof NonNullable<Pilot["endorsements"]>, keyof Aircraft, string, string][] = [
    ["highPerformance", "highPerformance", "High-performance endorsement", "61.31(f)"],
    ["complex", "complex", "Complex endorsement", "61.31(e)"],
    ["tailwheel", "tailwheel", "Tailwheel endorsement", "61.31(i)"],
    ["highAltitude", "pressurized", "High-altitude endorsement", "61.31(g)"],
  ];
  for (const [pk, ak, label, rule] of need) {
    if (!ac?.[ak]) continue;
    out.push({ key: pk, label, rule, until: null, status: en[pk] ? "current" : "lapsed", needed: "aircraft",
      detail: en[pk] ? `Required for ${ac.tail}. On file, does not expire.` : `${ac.tail} needs this one-time endorsement. Check it on the Pilot tab once it is in your logbook.` });
  }
  return out;
}

/** Problems that make the planned flight illegal, and items that expire within 30 days of it. */
export function currencyForFlight(p: Pilot, etdIso: string, f: { rules: "VFR" | "IFR"; night: boolean; people: number[]; altitude: number }, ac?: Aircraft | null) {
  const on = etdIso.slice(0, 10);
  const items = currencyItems(p, on, ac);
  const pax = f.people.length > 1;
  const applies = (i: CurItem) => i.needed === "always" || i.needed === "aircraft" || (i.needed === "passengers" && pax) || (i.needed === "night passengers" && pax && f.night) || (i.needed === "IFR" && f.rules === "IFR");
  const blocks: string[] = [], watch: string[] = [];
  for (const i of items.filter(applies)) {
    if (i.status === "lapsed" || i.status === "grace") blocks.push(`${i.label} is not current (${i.rule}).${i.until ? ` Lapsed ${i.until}.` : ""}`);
    else if (i.status === "missing" && (p.currencyLog ?? []).length && ["passengers", "night passengers", "IFR"].includes(i.needed)) blocks.push(`${i.label}: your log doesn't show the required experience (${i.rule}).`);
    else if (i.status === "missing") watch.push(`${i.label}: no date entered (${i.rule}).`);
    else if (i.status === "soon") watch.push(`${i.label} runs out ${i.until} (${i.rule}).`);
  }
  if (p.medical?.kind === "basicmed" && ac) {
    if (ac.maxGross > 6000) blocks.push("BasicMed: aircraft over 6,000 lb max gross.");
    if (f.people.length > 6) blocks.push("BasicMed: more than 6 occupants.");
    if (f.altitude >= 18000) blocks.push("BasicMed: at or above 18,000 ft MSL.");
  }
  return { items, blocks, watch };
}
