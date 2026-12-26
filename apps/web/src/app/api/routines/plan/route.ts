import { NextRequest, NextResponse } from "next/server";
import {
  compileWorkoutToHevyPlan,
  generateGymTailoredWorkoutPlan,
  GymPlanFocus
} from "@reeltorack/compiler";
import { GymProfileSchema } from "@reeltorack/shared";
import { getAuthenticatedSession, resolveHevyClientForUser } from "@/lib/server-env";

const VALID_FOCUSES = new Set<GymPlanFocus>([
  "full_body",
  "upper",
  "lower",
  "push",
  "pull",
  "conditioning"
]);

/**
 * Generates a balanced, hardware-verified workout routine tailored specifically
 * to the user's selected/scanned gym ("Office Gym", "Regular Gym", "Temp Hotel Gym").
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      gymProfile: unknown;
      focus?: string;
      durationMinutes?: number;
      useShortNames?: boolean;
    };

    const gym = GymProfileSchema.parse(body.gymProfile);
    const focus: GymPlanFocus = VALID_FOCUSES.has(body.focus as GymPlanFocus)
      ? (body.focus as GymPlanFocus)
      : "full_body";
    const durationMinutes: 30 | 45 | 60 =
      body.durationMinutes === 30 ? 30 : body.durationMinutes === 60 ? 60 : 45;

    const extract = generateGymTailoredWorkoutPlan({
      gym,
      focus,
      durationMinutes
    });

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const liveTemplates = resolved
      ? await resolved.client.getAllExerciseTemplates().catch(() => null)
      : null;

    const plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      useShortNames: body.useShortNames ?? true
    });

    return NextResponse.json({
      ok: true,
      aiSource: "parsed_text",
      extract,
      plan,
      agenticSteps: [
        `Selected equipment strictly available in "${gym.name}" (Max DB: ${gym.increments.dumbbellMax} ${gym.unitSystem})`,
        `Prepared ${plan.slots.length}-exercise ${durationMinutes}-min routine matched to Hevy templates`
      ]
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate gym workout plan.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
