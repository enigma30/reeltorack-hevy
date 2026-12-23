import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan } from "@reeltorack/compiler";
import { GymProfileSchema, VideoWorkoutExtractSchema } from "@reeltorack/shared";
import { getAuthenticatedSession, resolveHevyClientForUser } from "@/lib/server-env";

/**
 * Pure deterministic (<10ms, $0) re-compiler invoked whenever the user switches GymProfile,
 * toggles Mint Custom vs Native Fallback, or clicks Keep Original Hardware.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      extract: unknown;
      gymProfile: unknown;
      slotResolutionOverrides?: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
      skipGymAdaptationSlots?: number[];
      useShortNames?: boolean;
      customRoutineTitle?: string | null;
      customExerciseTitles?: Record<number, string>;
    };

    const extract = VideoWorkoutExtractSchema.parse(body.extract);
    const gym = GymProfileSchema.parse(body.gymProfile);

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const liveTemplates = resolved
      ? await resolved.client.getAllExerciseTemplates().catch(() => null)
      : null;

    const plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      slotResolutionOverrides: body.slotResolutionOverrides,
      skipGymAdaptationSlots: body.skipGymAdaptationSlots,
      useShortNames: body.useShortNames ?? true,
      customRoutineTitle: body.customRoutineTitle,
      customExerciseTitles: body.customExerciseTitles
    });

    return NextResponse.json({ plan });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Routine compilation error.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
