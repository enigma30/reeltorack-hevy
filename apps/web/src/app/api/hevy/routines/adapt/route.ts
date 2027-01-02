import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan, mergeTemplateCatalogs } from "@reeltorack/compiler";
import { HevyApiError } from "@reeltorack/hevy-client";
import {
  ExtractedMovement,
  GymProfileSchema,
  HevyEquipmentCategory,
  HevyMuscleGroup,
  MovementPattern,
  SpecificHardwareTag,
  VideoWorkoutExtract
} from "@reeltorack/shared";
import {
  getAuthenticatedSession,
  resolveHevyClientForUser
} from "@/lib/server-env";

function inferSpecificHardwareFromExercise(
  title: string,
  equipment: HevyEquipmentCategory
): SpecificHardwareTag {
  const lower = title.toLowerCase();
  if (/\bez[-\s]?bar|skull\s*crusher|skullcrusher\b/.test(lower) && equipment === "barbell") {
    return "ez_curl_bar";
  }
  if (/\bsmith\b/.test(lower)) return "smith_machine";
  if (/\bhack\s+squat|pendulum\b/.test(lower)) return "hack_or_pendulum_squat";
  if (/\bleg\s+press\b/.test(lower)) return "leg_press";
  if (/\bleg\s+(extension|curl)\b/.test(lower)) return "leg_extension_curl";
  if (/\bpec\s+deck|butterfly\b/.test(lower)) return "pec_deck_fly";
  if (/\blat\s+pulldown\b/.test(lower)) return "lat_pulldown_station";
  if (/\bseated\s+cable\s+row\b/.test(lower)) return "seated_row_cable";
  if (/\bcable|pushdown|face\s+pull|katana\b/.test(lower)) return "dual_adjustable_cable";
  if (/\bpull[-\s]?up|chin[-\s]?up|hanging\b/.test(lower)) return "pullup_bar";
  if (/\bdip\b/.test(lower)) return "dip_bars";
  switch (equipment) {
    case "barbell":
      return "barbell_olympic";
    case "dumbbell":
      return "dumbbell";
    case "kettlebell":
      return "kettlebell";
    case "plate":
      return "plate";
    case "resistance_band":
      return "resistance_band";
    case "machine":
      return "dual_adjustable_cable";
    default:
      return "bodyweight";
  }
}

function inferMovementPatternFromExercise(
  title: string,
  primaryMuscle: HevyMuscleGroup
): MovementPattern {
  const lower = title.toLowerCase();
  if (/→|->|\bcomplex\b|\bflow\b/.test(lower)) return "carry_or_complex";
  if (/lateral\s+raise/.test(lower)) return "lateral_delt";
  if (/rear\s+delt|face\s+pull|reverse\s+fly/.test(lower)) return "rear_delt";
  if (/pulldown|pull[-\s]?up|chin[-\s]?up|pullover/.test(lower)) return "vertical_pull";
  switch (primaryMuscle) {
    case "chest":
      return "horizontal_push";
    case "shoulders":
      return "vertical_push";
    case "triceps":
      return "elbow_extension";
    case "biceps":
    case "forearms":
      return "elbow_flexion";
    case "lats":
      return "vertical_pull";
    case "upper_back":
    case "traps":
      return "horizontal_pull";
    case "quadriceps":
      return "knee_dominant";
    case "hamstrings":
    case "glutes":
    case "lower_back":
      return "hip_dominant";
    case "calves":
      return "calf";
    case "abdominals":
      return "core";
    default:
      return "horizontal_push";
  }
}

/**
 * T-063 (v1.5): Deterministically ($0, <20ms, zero AI calls) converts an existing Hevy routine
 * into a gym-adapted Workout preview for the user's active gym (e.g. "Push Day" -> "Push Day [Hotel Gym]").
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      routineId?: string;
      gymProfile?: unknown;
    };
    const routineId = body.routineId?.trim();
    if (!routineId) {
      return NextResponse.json({ error: "routineId is required." }, { status: 400 });
    }
    const gym = GymProfileSchema.parse(body.gymProfile);

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    if (!resolved) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to adapt routines."
        },
        { status: 401 }
      );
    }

    const [currentRoutines, liveTemplates] = await Promise.all([
      resolved.client.listRoutines(3),
      resolved.client.getAllExerciseTemplates().catch(() => null)
    ]);

    const existing = currentRoutines.find((r) => r.id === routineId);
    if (!existing) {
      return NextResponse.json(
        { error: `Routine ${routineId} not found in your Hevy account.` },
        { status: 404 }
      );
    }

    if (
      existing.title.trim().toLowerCase() === "all" ||
      existing.exercises.length >= 25
    ) {
      return NextResponse.json(
        { error: `Routine "${existing.title}" is protected.` },
        { status: 403 }
      );
    }

    const catalog = mergeTemplateCatalogs(liveTemplates);
    const catalogById = new Map(catalog.map((t) => [t.id, t]));

    const movements: ExtractedMovement[] = existing.exercises.slice(0, 20).map((ex, idx) => {
      const tpl = catalogById.get(ex.exercise_template_id);
      const title = (ex.title || tpl?.title || "Exercise").trim();
      const equip: HevyEquipmentCategory = tpl?.equipment ?? "dumbbell";
      const primary: HevyMuscleGroup = tpl?.primary_muscle_group ?? "chest";
      const secondary: HevyMuscleGroup[] = (tpl?.secondary_muscle_groups ?? []).slice(0, 4);
      const warmupSets = (ex.sets ?? []).filter((s) => s.type === "warmup").length;
      const workingList = (ex.sets ?? []).filter((s) => s.type !== "warmup");
      const workingSets = Math.max(1, Math.min(8, workingList.length || ex.sets?.length || 3));
      const first = workingList[0] ?? ex.sets?.[0];
      const dur =
        first?.duration_seconds && first.duration_seconds > 0
          ? Math.min(600, Math.round(first.duration_seconds))
          : null;
      const startRep = first?.rep_range?.start ?? first?.reps ?? 8;
      const endRep = first?.rep_range?.end ?? first?.reps ?? startRep;
      const isComplex = /→|->|\bcomplex\b/i.test(title);
      const exType = dur
        ? "duration"
        : tpl?.type === "bodyweight_reps" || equip === "none"
          ? "bodyweight_reps"
          : "weight_reps";

      return {
        orderIndex: idx,
        rawName: title,
        canonicalAliases: [title.toLowerCase()],
        timestampStartSec: null,
        isChainedComplex: isComplex,
        movementPattern: inferMovementPatternFromExercise(title, primary),
        resistanceProfile: "mid_range",
        exerciseType: exType,
        requiredEquipmentCategory: equip,
        specificHardwareTag: inferSpecificHardwareFromExercise(title, equip),
        primaryMuscle: primary,
        secondaryMuscles: secondary,
        supersetGroup: ex.superset_id != null && ex.superset_id >= 0 ? ex.superset_id : null,
        restSeconds:
          typeof ex.rest_seconds === "number" && ex.rest_seconds >= 0
            ? Math.min(600, ex.rest_seconds)
            : 90,
        warmupSets: Math.min(4, warmupSets),
        workingSets,
        repRange: dur
          ? null
          : {
              start: Math.max(1, Math.min(50, startRep)),
              end: Math.max(Math.max(1, startRep), Math.min(50, endRep))
            },
        durationSeconds: dur,
        prescribedLoad:
          !dur && typeof first?.weight_kg === "number" && first.weight_kg > 0
            ? { value: Number(first.weight_kg.toFixed(2)), unit: "kg" }
            : null,
        confidence: 0.98,
        coachingCue: (ex.notes ?? "").slice(0, 280)
      };
    });

    const baseCleanTitle = existing.title.replace(/\s*\[[^\]]+\]\s*$/, "").trim() || existing.title;
    const adaptedRoutineTitle = `${baseCleanTitle} [${gym.name}]`.slice(0, 80);

    const extract: VideoWorkoutExtract = {
      sourcePlatform: "demo",
      sourceUrl: null,
      videoTitle: existing.title,
      creatorHandle: null,
      durationSec: null,
      processingModeUsed: "demo_cached",
      routineTitle: adaptedRoutineTitle,
      routineSummary: existing.notes || `Adapted from "${existing.title}" for ${gym.name}.`,
      estimatedMinutes: Math.max(20, Math.min(120, movements.length * 8)),
      movements
    };

    const plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      useShortNames: true,
      customRoutineTitle: adaptedRoutineTitle
    });

    return NextResponse.json({
      ok: true,
      sourceRoutineId: existing.id,
      sourceRoutineTitle: existing.title,
      extract,
      plan,
      aiSource: "parsed_text"
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to adapt routines."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to adapt routine.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
