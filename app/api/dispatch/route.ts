import { makeRelease, makeUpdate } from "../../../lib/dispatcher";
import { buildBriefing, nearby } from "../../../lib/weather";
import { guard } from "../_guard";
import Anthropic from "@anthropic-ai/sdk";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  const denied = guard(req); if (denied) return denied;
  try {
    const { mode, pilot, aircraft, flight, position } = await req.json();
    const briefing = await buildBriefing(pilot, aircraft, flight);
    if (mode === "release") return Response.json({ briefing, release: await makeRelease(briefing, flight.briefingText) });
    let extra: unknown = { position };
    if (mode === "divert" && position?.lat != null) extra = { position, nearby: (await nearby(position.lat, position.lon, 75)).list };
    if (mode === "divert" && position?.lat == null) {
      const d = briefing.airports[briefing.flight.dest];
      extra = { position, nearbyDestination: (await nearby(d.lat, d.lon, 75)).list };
    }
    return Response.json({ briefing, update: await makeUpdate(mode, flight.release, briefing, flight.log, extra) });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return Response.json({ error: "The server has no valid ANTHROPIC_API_KEY." }, { status: 500 });
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: "Dispatcher is busy (rate limited). Try again in a minute." }, { status: 429 });
    if (e instanceof Anthropic.APIError) return Response.json({ error: `Claude API error: ${e.message}` }, { status: 502 });
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
