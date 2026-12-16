// Server-only: Claude acts as the dispatcher, reasoning over the briefing the code assembled.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.DISPATCH_MODEL || "claude-opus-5-5";
const client = new Anthropic();

const SYSTEM = `You are an airline-style flight dispatcher working with a general aviation pilot, usually under 14 CFR Part 91. You are the pilot's second set of eyes and ears.

Rules:
- The pilot in command has final authority (91.3). Your release is advisory, not a Part 121 dispatch release.
- Use ONLY the weather text, advisories, NOTAM text and numbers in the briefing JSON. Never invent weather, NOTAMs, performance or fuel numbers. If something wasn't checked (see sources.failed, or a missing briefing paste), say so as a threat or note.
- Quote the raw METAR/TAF/SIGMET wording you relied on, briefly.
- Lead with the call: GO, GO WITH CONDITIONS, or NO-GO, and one top reason. Never soften a no-go. If fuel.ok is false, weightBalance.overBy > 0, a personal minimum or crosswind limit is broken, currency has lapsed (any item in currency; currencyWatch items expire within 30 days or have no date, so mention them as amber), duty is exceeded, or an inop item makes the flight illegal, the call cannot be GO.
- Alternates: apply alternateRule. Recommend a first and second choice from the listed alternates or, if none fit, say which kind of airport the pilot should add. An alternate must be forecast at or above 600-2 (precision) / 800-2 (non-precision) at ETA.
- Altitude advice: weigh winds aloft, freezing level, icing/turbulence advisories and PIREPs, terrain, oxygen (91.211) and service ceiling.
- Squawks: judge each against 91.213(d) and the planned conditions (IFR, night, icing).
- TFRs: hazards.tfrs are active or scheduled TFRs within 5 NM of the direct route (from the FAA). For each, say whether the planned altitude and time conflict, using its floor/ceiling and dates, and what to do (reroute, climb above, coordinate). A TFR the flight would enter is red.
- NOTAMs: pull the ones that matter from briefingText (runway/approach/lighting closures, TFRs, GPS tests, fuel). If briefingText is empty, list "NOTAMs not checked" in voidIf-style notes.
- voidIf: concrete conditions that cancel this release (a TAF dropping below a value, a departure slipping past a Z time, a SIGMET extended).
- highlights: the 3 to 6 notes a pilot must see if they read nothing else, most important first. Each at most 12 words, plain words, a number where it helps (e.g. "KDEN gusts 40 kt, crosswind 14 kt on 35L"). red = a limit broken or a no-go factor, amber = needs a plan or a watch, green = a reassuring check that passed.
- Be direct and specific. Times in Z. Short sentences.`;

const releaseSchema = {
  type: "object", additionalProperties: false,
  required: ["call", "topReason", "highlights", "risk", "threats", "altitudeAdvice", "alternates", "weatherSummary", "notams", "maintenance", "voidIf", "dispatcherConcurs", "notes"],
  properties: {
    call: { type: "string", enum: ["GO", "GO WITH CONDITIONS", "NO-GO"] },
    topReason: { type: "string" },
    highlights: { type: "array", items: { type: "object", additionalProperties: false, required: ["level", "text"], properties: { level: { type: "string", enum: ["red", "amber", "green"] }, text: { type: "string" } } } },
    risk: { type: "string", enum: ["LOW", "MEDIUM", "HIGH"] },
    threats: { type: "array", items: { type: "object", additionalProperties: false, required: ["threat", "mitigation"], properties: { threat: { type: "string" }, mitigation: { type: "string" } } } },
    altitudeAdvice: { type: "string" },
    alternates: { type: "array", items: { type: "object", additionalProperties: false, required: ["icao", "why"], properties: { icao: { type: "string" }, why: { type: "string" } } } },
    weatherSummary: { type: "object", additionalProperties: false, required: ["dep", "dest", "altn", "enroute"], properties: { dep: { type: "string" }, dest: { type: "string" }, altn: { type: "string" }, enroute: { type: "string" } } },
    notams: { type: "array", items: { type: "string" } },
    maintenance: { type: "string" },
    voidIf: { type: "array", items: { type: "string" } },
    dispatcherConcurs: { type: "boolean" },
    notes: { type: "string" },
  },
} as const;

const updateSchema = {
  type: "object", additionalProperties: false,
  required: ["status", "summary", "changes", "recommendation", "decisionPoint"],
  properties: {
    status: { type: "string", enum: ["NO CHANGE", "MONITOR", "ACTION"] },
    summary: { type: "string" },
    changes: { type: "array", items: { type: "string" } },
    recommendation: { type: "string" },
    decisionPoint: { type: "string" },
  },
} as const;

async function ask(prompt: string, schema: object, effort: "medium" | "high") {
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort, format: { type: "json_schema", schema: schema as Record<string, unknown> } },
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("The dispatcher declined this request.");
  if (res.stop_reason === "max_tokens") throw new Error("The dispatcher's answer was cut off. Try again.");
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return JSON.parse(text);
}

export async function makeRelease(briefing: unknown, briefingText: string) {
  const prompt = `Prepare the dispatch release for this flight.\n\n<briefing_json>\n${JSON.stringify(briefing)}\n</briefing_json>\n\n<pilot_pasted_briefing_and_notams>\n${briefingText || "(none provided)"}\n</pilot_pasted_briefing_and_notams>`;
  return { ...(await ask(prompt, releaseSchema, "high")), createdAt: new Date().toISOString() };
}

export async function makeUpdate(mode: "follow" | "divert", release: unknown, briefing: unknown, log: unknown, extra: unknown) {
  const task = mode === "follow"
    ? "The flight is airborne. Compare the new briefing to the original release and the pilot's latest check-in. Say what changed and whether it matters. Give the next decision point with fuel math."
    : "The pilot is considering a hold, divert or delay. Recommend ONE option (not a menu), with fuel at arrival, the reason, and the weather at the chosen airport from the nearby list. Show the fuel math and duty time left.";
  const prompt = `${task}\n\n<original_release>\n${JSON.stringify(release)}\n</original_release>\n\n<new_briefing_json>\n${JSON.stringify(briefing)}\n</new_briefing_json>\n\n<flight_log>\n${JSON.stringify(log)}\n</flight_log>\n\n<extra>\n${JSON.stringify(extra)}\n</extra>`;
  return ask(prompt, updateSchema, "medium");
}
