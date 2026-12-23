import {
  GymProfile,
  HevyRoutineExerciseWrite,
  HevyWorkout,
  PostRoutinesRequestBody,
  PutRoutinesRequestBody,
  PutRoutinesRequestSchema
} from "@reeltorack/shared";
import { hevyKgToGymDisplay, quantizeLoadToHevyKg } from "./quantizer.js";

export interface ExerciseProgressionRule {
  exerciseTemplateId: string;
  exerciseTitle: string;
  stepInGymUnit: number;
  baseRepFloor: number;
  baseRepCeiling: number;
  complexMultiplier: number; // 1 for standard lifts, K >= 2 for K-phase chained complexes
  maxLoadInGymUnit?: number;
}

export interface ExerciseProgressionDecision {
  exerciseTemplateId: string;
  exerciseTitle: string;
  action: "LEVEL_UP_PIN" | "ADVANCE_REP_TARGET" | "HOLD_OR_DELOAD" | "NO_CHANGE";
  previousDisplayLoad: number | null;
  nextDisplayLoad: number | null;
  unit: "lb" | "kg";
  bridgeRepCeiling: number;
  nextRepTarget: number | null;
  mechanicalTonnageKg: number;
  summary: string;
}

export interface RoutineProgressionResult {
  updated: boolean;
  decisions: ExerciseProgressionDecision[];
  totalMechanicalTonnageKg: number;
  putRoutinePayload: PutRoutinesRequestBody;
}

/**
 * Computes the dynamic Epley bridge rep ceiling R_bridge required before jumping
 * from W1 to W2 = W1 + step so the lifter lands safely at baseRepFloor on the heavier pin.
 */
export function computeBridgeRepCeiling(params: {
  currentDisplayLoad: number;
  stepInGymUnit: number;
  baseRepFloor: number;
  baseRepCeiling: number;
  isChainedComplex?: boolean;
}): number {
  const { currentDisplayLoad, stepInGymUnit, baseRepFloor, baseRepCeiling, isChainedComplex } = params;
  if (isChainedComplex) {
    // Cap complex rep ceiling at 6-8 reps to avoid systemic/grip breakdown
    return Math.min(8, Math.max(baseRepFloor + 1, baseRepCeiling));
  }
  if (currentDisplayLoad <= 0 || stepInGymUnit <= 0) {
    return baseRepCeiling;
  }
  const nextLoad = currentDisplayLoad + stepInGymUnit;
  const epleyRequired = 30 * ((nextLoad / currentDisplayLoad) * (1 + baseRepFloor / 30) - 1);
  const rounded = Math.ceil(Number(epleyRequired.toFixed(4)));
  return Math.max(baseRepCeiling, Math.min(20, rounded));
}

function stripPreviousProgressionBanner(existingNotes: string | null | undefined): string {
  if (!existingNotes) return "";
  return existingNotes
    .replace(/^(📈|🎯|🛡️)\s[^|]+\|\s*/u, "")
    .trim();
}

/**
 * Evaluates a completed Hevy workout against a managed routine and produces
 * a validated PutRoutinesRequestBody (without folder_id!) + human-readable progression receipts.
 */
export function evaluatePostWorkoutProgression(params: {
  currentRoutine: PostRoutinesRequestBody["routine"] | PutRoutinesRequestBody["routine"];
  loggedWorkout: HevyWorkout;
  rulesByTemplateId: Record<string, ExerciseProgressionRule>;
  gym: GymProfile;
}): RoutineProgressionResult {
  const { currentRoutine, loggedWorkout, rulesByTemplateId, gym } = params;
  const decisions: ExerciseProgressionDecision[] = [];
  let anyUpdated = false;
  let totalMechanicalTonnageKg = 0;

  // Compute total mechanical tonnage across all logged exercises
  for (const loggedEx of loggedWorkout.exercises) {
    const mult = rulesByTemplateId[loggedEx.exercise_template_id]?.complexMultiplier ?? 1;
    for (const s of loggedEx.sets) {
      if (s.type === "warmup") continue;
      const w = s.weight_kg ?? 0;
      const r = s.reps ?? 0;
      totalMechanicalTonnageKg += mult * w * r;
    }
  }
  totalMechanicalTonnageKg = Number(totalMechanicalTonnageKg.toFixed(1));

  const nextExercises: HevyRoutineExerciseWrite[] = currentRoutine.exercises.map((routineEx) => {
    const loggedEx = loggedWorkout.exercises.find(
      (e) => e.exercise_template_id === routineEx.exercise_template_id
    );
    const rule = rulesByTemplateId[routineEx.exercise_template_id];
    if (!loggedEx || !rule) {
      return routineEx;
    }

    const workingLogged = loggedEx.sets.filter(
      (s) => (s.type === "normal" || s.type === "failure") && (s.reps ?? 0) > 0
    );
    const workingRoutineSets = routineEx.sets.filter((s) => s.type !== "warmup");
    if (workingLogged.length === 0 || workingRoutineSets.length === 0) {
      return routineEx;
    }

    const sampleWeightKg =
      workingLogged[0]?.weight_kg ?? workingRoutineSets[0]?.weight_kg ?? null;
    const isComplex = rule.complexMultiplier > 1;
    const repFloor = isComplex ? Math.min(rule.baseRepFloor, 6) : rule.baseRepFloor;

    let loggedMechTonnage = 0;
    for (const s of workingLogged) {
      loggedMechTonnage += rule.complexMultiplier * (s.weight_kg ?? 0) * (s.reps ?? 0);
    }
    loggedMechTonnage = Number(loggedMechTonnage.toFixed(1));

    if (sampleWeightKg == null || sampleWeightKg <= 0) {
      return routineEx;
    }

    const currentDisplayLoad = hevyKgToGymDisplay(
      sampleWeightKg,
      gym.unitSystem,
      rule.stepInGymUnit
    );
    const bridgeCeiling = computeBridgeRepCeiling({
      currentDisplayLoad,
      stepInGymUnit: rule.stepInGymUnit,
      baseRepFloor: repFloor,
      baseRepCeiling: rule.baseRepCeiling,
      isChainedComplex: isComplex
    });

    const completedReps = workingLogged.map((s) => s.reps ?? 0);
    const minReps = Math.min(...completedReps);
    const firstSetReps = completedReps[0] ?? 0;
    const maxRpe = Math.max(...workingLogged.map((s) => s.rpe ?? 8));
    const currentTargetReps = workingRoutineSets[0]?.reps ?? repFloor;
    const baseNote = stripPreviousProgressionBanner(routineEx.notes);

    // 1. Cleared Bridge Rep Ceiling across all working sets -> Level Up Pin!
    const atHardwareCeiling =
      rule.maxLoadInGymUnit != null && currentDisplayLoad + rule.stepInGymUnit > rule.maxLoadInGymUnit;

    if (minReps >= bridgeCeiling && maxRpe <= 9.5 && !atHardwareCeiling) {
      const nextLoad = quantizeLoadToHevyKg({
        rawLoad: currentDisplayLoad + rule.stepInGymUnit,
        rawUnit: gym.unitSystem,
        gymUnitSystem: gym.unitSystem,
        stepInGymUnit: rule.stepInGymUnit,
        maxInGymUnit: rule.maxLoadInGymUnit
      });

      anyUpdated = true;
      const banner = `📈 Progressed ${currentDisplayLoad}->${nextLoad.displayValue} ${gym.unitSystem} (cleared ${bridgeCeiling}-rep ${rule.stepInGymUnit}-${gym.unitSystem} jump). Aim for ${repFloor}+ clean reps`;
      const updatedNotes = baseNote ? `${banner} | ${baseNote}` : banner;

      decisions.push({
        exerciseTemplateId: routineEx.exercise_template_id,
        exerciseTitle: rule.exerciseTitle,
        action: "LEVEL_UP_PIN",
        previousDisplayLoad: currentDisplayLoad,
        nextDisplayLoad: nextLoad.displayValue,
        unit: gym.unitSystem,
        bridgeRepCeiling: bridgeCeiling,
        nextRepTarget: repFloor,
        mechanicalTonnageKg: loggedMechTonnage,
        summary: `${rule.exerciseTitle}: ${currentDisplayLoad} -> ${nextLoad.displayValue} ${gym.unitSystem} x ${repFloor} reps`
      });

      return {
        ...routineEx,
        notes: updatedNotes.slice(0, 950),
        sets: routineEx.sets.map((s) =>
          s.type === "warmup"
            ? { ...s, weight_kg: Number((nextLoad.weightKg * 0.6).toFixed(2)) }
            : {
                ...s,
                weight_kg: nextLoad.weightKg,
                reps: repFloor,
                rep_range: { start: repFloor, end: bridgeCeiling }
              }
        )
      };
    }

    // 2. Overshoot / Stall Protection when Set 1 falls strictly below repFloor - 1
    if (firstSetReps < repFloor - 1 && currentDisplayLoad > rule.stepInGymUnit) {
      const prevPin = quantizeLoadToHevyKg({
        rawLoad: currentDisplayLoad - rule.stepInGymUnit,
        rawUnit: gym.unitSystem,
        gymUnitSystem: gym.unitSystem,
        stepInGymUnit: rule.stepInGymUnit
      });
      const rebuildReps = Math.max(repFloor, bridgeCeiling - 1);
      anyUpdated = true;
      const banner = `🛡️ Reset to ${prevPin.displayValue} ${gym.unitSystem} x ${rebuildReps} to rebuild momentum cleanly`;
      const updatedNotes = baseNote ? `${banner} | ${baseNote}` : banner;

      decisions.push({
        exerciseTemplateId: routineEx.exercise_template_id,
        exerciseTitle: rule.exerciseTitle,
        action: "HOLD_OR_DELOAD",
        previousDisplayLoad: currentDisplayLoad,
        nextDisplayLoad: prevPin.displayValue,
        unit: gym.unitSystem,
        bridgeRepCeiling: bridgeCeiling,
        nextRepTarget: rebuildReps,
        mechanicalTonnageKg: loggedMechTonnage,
        summary: `${rule.exerciseTitle}: stepped back to ${prevPin.displayValue} ${gym.unitSystem} x ${rebuildReps}`
      });

      return {
        ...routineEx,
        notes: updatedNotes.slice(0, 950),
        sets: routineEx.sets.map((s) =>
          s.type === "warmup"
            ? s
            : {
                ...s,
                weight_kg: prevPin.weightKg,
                reps: rebuildReps,
                rep_range: { start: repFloor, end: bridgeCeiling }
              }
        )
      };
    }

    // 3. Micro-Rep Milestone Progression within current pin
    const nextRepTarget = Math.min(bridgeCeiling, Math.max(currentTargetReps, minReps + 1));
    if (nextRepTarget > currentTargetReps) {
      anyUpdated = true;
      const nextPinVal = currentDisplayLoad + rule.stepInGymUnit;
      const banner = atHardwareCeiling
        ? `🎯 At gym max (${currentDisplayLoad} ${gym.unitSystem}): push for ${nextRepTarget} controlled reps`
        : `🎯 Next session: hit ${nextRepTarget} reps across all sets (${bridgeCeiling} reps unlocks ${nextPinVal} ${gym.unitSystem})`;
      const updatedNotes = baseNote ? `${banner} | ${baseNote}` : banner;

      decisions.push({
        exerciseTemplateId: routineEx.exercise_template_id,
        exerciseTitle: rule.exerciseTitle,
        action: "ADVANCE_REP_TARGET",
        previousDisplayLoad: currentDisplayLoad,
        nextDisplayLoad: currentDisplayLoad,
        unit: gym.unitSystem,
        bridgeRepCeiling: bridgeCeiling,
        nextRepTarget,
        mechanicalTonnageKg: loggedMechTonnage,
        summary: `${rule.exerciseTitle}: holding ${currentDisplayLoad} ${gym.unitSystem}, rep target ${currentTargetReps} -> ${nextRepTarget} (bridge ${bridgeCeiling})`
      });

      return {
        ...routineEx,
        notes: updatedNotes.slice(0, 950),
        sets: routineEx.sets.map((s) =>
          s.type === "warmup"
            ? s
            : {
                ...s,
                reps: nextRepTarget,
                rep_range: { start: repFloor, end: bridgeCeiling }
              }
        )
      };
    }

    decisions.push({
      exerciseTemplateId: routineEx.exercise_template_id,
      exerciseTitle: rule.exerciseTitle,
      action: "NO_CHANGE",
      previousDisplayLoad: currentDisplayLoad,
      nextDisplayLoad: currentDisplayLoad,
      unit: gym.unitSystem,
      bridgeRepCeiling: bridgeCeiling,
      nextRepTarget: currentTargetReps,
      mechanicalTonnageKg: loggedMechTonnage,
      summary: `${rule.exerciseTitle}: keep ${currentDisplayLoad} ${gym.unitSystem} x ${currentTargetReps}`
    });
    return routineEx;
  });

  // Explicitly strip folder_id for PUT /v1/routines/{routineId} OpenAPI compliance!
  const putRoutinePayload = PutRoutinesRequestSchema.parse({
    routine: {
      title: currentRoutine.title,
      notes: currentRoutine.notes ?? null,
      exercises: nextExercises
    }
  });

  return {
    updated: anyUpdated,
    decisions,
    totalMechanicalTonnageKg,
    putRoutinePayload
  };
}
