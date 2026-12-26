import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan } from "@reeltorack/compiler";
import { getGymPresetById, GymProfileSchema } from "@reeltorack/shared";
import { consumeEphemeralShareDraft } from "@/lib/share-drafts";
import { getAuthenticatedSession, resolveHevyClientForUser } from "@/lib/server-env";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const draft = consumeEphemeralShareDraft(id);
    if (!draft) {
      return NextResponse.json({ error: "Shared draft expired or not found." }, { status: 404 });
    }
    let gym = getGymPresetById("commercial-full");
    try {
      const body = (await req.json()) as { gymProfile?: unknown };
      if (body.gymProfile) {
        gym = GymProfileSchema.parse(body.gymProfile);
      }
    } catch {
      // Default gym
    }
    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const liveTemplates = resolved
      ? await resolved.client.getAllExerciseTemplates().catch(() => null)
      : null;
    const plan = compileWorkoutToHevyPlan(draft.extract, gym, {
      liveTemplates,
      useShortNames: true
    });
    return NextResponse.json({
      status: "READY",
      aiSource: draft.aiSource,
      extract: draft.extract,
      plan
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load shared draft.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
