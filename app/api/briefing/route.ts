import { buildBriefing } from "../../../lib/weather";
import { guard } from "../_guard";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = guard(req); if (denied) return denied;
  try {
    const { pilot, aircraft, flight } = await req.json();
    return Response.json(await buildBriefing(pilot, aircraft, flight));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
