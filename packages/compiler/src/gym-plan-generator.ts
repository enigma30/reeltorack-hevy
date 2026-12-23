import {
  ExtractedMovement,
  GymProfile,
  VideoWorkoutExtract,
  VideoWorkoutExtractSchema
} from "@reeltorack/shared";

export type GymPlanFocus =
  | "full_body"
  | "upper"
  | "lower"
  | "push"
  | "pull"
  | "conditioning";

const FOCUS_LABELS: Record<GymPlanFocus, string> = {
  full_body: "Full Body",
  upper: "Upper Body",
  lower: "Lower Body",
  push: "Push",
  pull: "Pull",
  conditioning: "Core & Conditioning"
};

function clampDb(targetLb: number, gym: GymProfile): { value: number; unit: "lb" | "kg" } {
  const maxLb = gym.unitSystem === "lb" ? gym.increments.dumbbellMax : gym.increments.dumbbellMax * 2.2;
  const cappedLb = Math.min(targetLb, maxLb > 0 ? maxLb : targetLb);
  if (gym.unitSystem === "kg") {
    const step = gym.increments.dumbbellStep || 2.5;
    return {
      value: Math.max(step, Math.round((cappedLb * 0.45359237) / step) * step),
      unit: "kg"
    };
  }
  const step = gym.increments.dumbbellStep || 5;
  return {
    value: Math.max(step, Math.round(cappedLb / step) * step),
    unit: "lb"
  };
}

/**
 * Deterministically prepares a balanced, hardware-verified workout routine tailored
 * specifically to the stations and weight increments available in `gym`
 * (e.g. "Office Gym", "Regular Gym", "Temp Hotel Gym").
 */
export function generateGymTailoredWorkoutPlan(params: {
  gym: GymProfile;
  focus: GymPlanFocus;
  durationMinutes?: 30 | 45 | 60;
}): VideoWorkoutExtract {
  const { gym, focus } = params;
  const duration = params.durationMinutes ?? 45;
  const hw = gym.specificHardware;
  const hasBarbell = hw.barbell_olympic;
  const hasCable = hw.dual_adjustable_cable;
  const hasPulldown = hw.lat_pulldown_station || hasCable;
  const hasSeatedRow = hw.seated_row_cable || hasCable;
  const hasLegPress = hw.leg_press || hw.hack_or_pendulum_squat;
  const hasLegCurl = hw.leg_extension_curl;
  const hasPecDeck = hw.pec_deck_fly;
  const hasPullup = hw.pullup_bar;

  const targetCount = duration <= 30 ? 3 : duration <= 45 ? 4 : 5;
  const candidates: Array<Omit<ExtractedMovement, "orderIndex">> = [];

  const pushCompound: Omit<ExtractedMovement, "orderIndex"> = hasBarbell && focus === "push"
    ? {
        rawName: "Bench Press (Barbell)",
        canonicalAliases: ["bench press (barbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "horizontal_push",
        resistanceProfile: "mid_range",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "barbell_olympic",
        primaryMuscle: "chest",
        secondaryMuscles: ["triceps", "shoulders"],
        supersetGroup: null,
        restSeconds: 150,
        warmupSets: 1,
        workingSets: 3,
        repRange: { start: 6, end: 8 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 60 : 135, unit: gym.unitSystem },
        coachingCue: "Retract shoulder blades into bench, controlled touch to lower chest."
      }
    : {
        rawName: "Incline Bench Press (Dumbbell)",
        canonicalAliases: ["incline bench press (dumbbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "horizontal_push",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "chest",
        secondaryMuscles: ["shoulders", "triceps"],
        supersetGroup: null,
        restSeconds: 120,
        warmupSets: 1,
        workingSets: 3,
        repRange: { start: 8, end: 12 },
        durationSeconds: null,
        prescribedLoad: clampDb(50, gym),
        coachingCue: "30-degree incline, 45-degree elbow tuck, 1-second pause at bottom stretch."
      };

  const pullCompound: Omit<ExtractedMovement, "orderIndex"> = hasPulldown
    ? {
        rawName: "Lat Pulldown (Cable)",
        canonicalAliases: ["lat pulldown (cable)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "vertical_pull",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: hw.lat_pulldown_station
          ? "lat_pulldown_station"
          : "dual_adjustable_cable",
        primaryMuscle: "lats",
        secondaryMuscles: ["biceps", "upper_back"],
        supersetGroup: null,
        restSeconds: 120,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 8, end: 12 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 50 : 110, unit: gym.unitSystem },
        coachingCue: "Drive elbows down toward front pockets; let lats stretch fully at top."
      }
    : hasPullup
      ? {
          rawName: "Pull Up",
          canonicalAliases: ["pull up"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "vertical_pull",
          resistanceProfile: "mid_range",
          exerciseType: "bodyweight_reps",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "pullup_bar",
          primaryMuscle: "lats",
          secondaryMuscles: ["biceps", "upper_back"],
          supersetGroup: null,
          restSeconds: 120,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 6, end: 10 },
          durationSeconds: null,
          prescribedLoad: null,
          coachingCue: "Full dead hang to chin-over-bar; keep ribs stacked."
        }
      : {
          rawName: "Chest Supported Incline Row (Dumbbell)",
          canonicalAliases: ["chest supported incline row (dumbbell)"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "horizontal_pull",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "upper_back",
          secondaryMuscles: ["lats", "biceps"],
          supersetGroup: null,
          restSeconds: 90,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 12 },
          durationSeconds: null,
          prescribedLoad: clampDb(45, gym),
          coachingCue: "Chest glued to incline pad, sweep dumbbells back toward hips."
        };

  const rowMovement: Omit<ExtractedMovement, "orderIndex"> = hasSeatedRow
    ? {
        rawName: "Seated Cable Row - Bar Grip",
        canonicalAliases: ["seated cable row - bar grip"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "horizontal_pull",
        resistanceProfile: "mid_range",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: hw.seated_row_cable ? "seated_row_cable" : "dual_adjustable_cable",
        primaryMuscle: "upper_back",
        secondaryMuscles: ["lats", "biceps"],
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 8, end: 12 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 50 : 110, unit: gym.unitSystem },
        coachingCue: "Allow shoulder blades to protract forward on eccentric, squeeze 1s at torso."
      }
    : {
        rawName: "Dumbbell Row",
        canonicalAliases: ["dumbbell row"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "horizontal_pull",
        resistanceProfile: "mid_range",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "lats",
        secondaryMuscles: ["upper_back", "biceps"],
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 8, end: 12 },
        durationSeconds: null,
        prescribedLoad: clampDb(50, gym),
        coachingCue: "Brace hand on bench, pull dumbbell in an arc toward back hip."
      };

  const kneeCompound: Omit<ExtractedMovement, "orderIndex"> = hasBarbell
    ? {
        rawName: "Squat (Barbell)",
        canonicalAliases: ["squat (barbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "knee_dominant",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "barbell_olympic",
        primaryMuscle: "quadriceps",
        secondaryMuscles: ["glutes"],
        supersetGroup: null,
        restSeconds: 150,
        warmupSets: 1,
        workingSets: 3,
        repRange: { start: 6, end: 8 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 80 : 185, unit: gym.unitSystem },
        coachingCue: "Brace 360 degrees, sit knees forward over toes to full depth."
      }
    : hasLegPress
      ? {
          rawName: "Leg Press (Machine)",
          canonicalAliases: ["leg press (machine)"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "knee_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "leg_press",
          primaryMuscle: "quadriceps",
          secondaryMuscles: ["glutes"],
          supersetGroup: null,
          restSeconds: 120,
          warmupSets: 1,
          workingSets: 3,
          repRange: { start: 10, end: 12 },
          durationSeconds: null,
          prescribedLoad: { value: gym.unitSystem === "kg" ? 120 : 270, unit: gym.unitSystem },
          coachingCue: "Keep lower back pressed into pad at bottom of sled travel."
        }
      : {
          rawName: "Bulgarian Split Squat",
          canonicalAliases: ["bulgarian split squat"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "knee_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "quadriceps",
          secondaryMuscles: ["glutes"],
          supersetGroup: null,
          restSeconds: 90,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 8, end: 12 },
          durationSeconds: null,
          prescribedLoad: clampDb(35, gym),
          coachingCue: "Slight torso lean, 3-second controlled lowering per leg."
        };

  const hipCompound: Omit<ExtractedMovement, "orderIndex"> = hasBarbell
    ? {
        rawName: "Romanian Deadlift (Barbell)",
        canonicalAliases: ["romanian deadlift (barbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "hip_dominant",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "barbell_olympic",
        primaryMuscle: "hamstrings",
        secondaryMuscles: ["glutes", "lower_back"],
        supersetGroup: null,
        restSeconds: 120,
        warmupSets: 1,
        workingSets: 3,
        repRange: { start: 8, end: 10 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 70 : 155, unit: gym.unitSystem },
        coachingCue: "Shave bar down thighs, push hips straight back until hamstring stretch peaks."
      }
    : {
        rawName: "Romanian Deadlift (Dumbbell)",
        canonicalAliases: ["romanian deadlift (dumbbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "hip_dominant",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "hamstrings",
        secondaryMuscles: ["glutes", "lower_back"],
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 12 },
        durationSeconds: null,
        prescribedLoad: clampDb(45, gym),
        coachingCue: "Soft knees, hinge hips back with flat spine, 1s pause in stretch."
      };

  const lateralDelt: Omit<ExtractedMovement, "orderIndex"> = hasCable
    ? {
        rawName: "Lateral Raise (Cable)",
        canonicalAliases: ["lateral raise (cable)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "lateral_delt",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: "dual_adjustable_cable",
        primaryMuscle: "shoulders",
        secondaryMuscles: [],
        supersetGroup: 1,
        restSeconds: 60,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 12, end: 15 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 10 : 20, unit: gym.unitSystem },
        coachingCue: "Pulley at wrist height, sweep hand out away from body."
      }
    : {
        rawName: "Lateral Raise (Dumbbell)",
        canonicalAliases: ["lateral raise (dumbbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "lateral_delt",
        resistanceProfile: "mid_range",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "shoulders",
        secondaryMuscles: [],
        supersetGroup: 1,
        restSeconds: 60,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 12, end: 15 },
        durationSeconds: null,
        prescribedLoad: clampDb(20, gym),
        coachingCue: "Lead with pinkies slightly neutral in scapular plane."
      };

  const tricepsIso: Omit<ExtractedMovement, "orderIndex"> = hasCable
    ? {
        rawName: "Overhead Triceps Extension (Cable)",
        canonicalAliases: ["overhead triceps extension (cable)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "elbow_extension",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: "dual_adjustable_cable",
        primaryMuscle: "triceps",
        secondaryMuscles: [],
        supersetGroup: 1,
        restSeconds: 75,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 14 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 20 : 40, unit: gym.unitSystem },
        coachingCue: "Keep upper arms fixed overhead, full elbow flexion stretch."
      }
    : {
        rawName: "Triceps Extension (Dumbbell)",
        canonicalAliases: ["triceps extension (dumbbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "elbow_extension",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "triceps",
        secondaryMuscles: [],
        supersetGroup: 1,
        restSeconds: 75,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 14 },
        durationSeconds: null,
        prescribedLoad: clampDb(25, gym),
        coachingCue: "Lower slowly behind head, lock elbows cleanly at top."
      };

  const bicepsIso: Omit<ExtractedMovement, "orderIndex"> = hasCable
    ? {
        rawName: "Bicep Curl (Cable)",
        canonicalAliases: ["bicep curl (cable)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "elbow_flexion",
        resistanceProfile: "constant_cable",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: "dual_adjustable_cable",
        primaryMuscle: "biceps",
        secondaryMuscles: ["forearms"],
        supersetGroup: 1,
        restSeconds: 60,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 14 },
        durationSeconds: null,
        prescribedLoad: { value: gym.unitSystem === "kg" ? 15 : 30, unit: gym.unitSystem },
        coachingCue: "Pin elbows slightly behind torso for long-head stretch."
      }
    : {
        rawName: "Incline Curl (Dumbbell)",
        canonicalAliases: ["incline curl (dumbbell)"],
        timestampStartSec: null,
        isChainedComplex: false,
        movementPattern: "elbow_flexion",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell",
        primaryMuscle: "biceps",
        secondaryMuscles: ["forearms"],
        supersetGroup: 1,
        restSeconds: 60,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 14 },
        durationSeconds: null,
        prescribedLoad: clampDb(25, gym),
        coachingCue: "45-degree bench, supinate wrists as you curl."
      };

  switch (focus) {
    case "full_body":
      candidates.push(kneeCompound, pushCompound, pullCompound, hipCompound, lateralDelt);
      break;
    case "upper":
      candidates.push(pushCompound, pullCompound, rowMovement, lateralDelt, tricepsIso);
      break;
    case "lower":
      candidates.push(
        kneeCompound,
        hipCompound,
        hasLegCurl
          ? {
              rawName: "Seated Leg Curl (Machine)",
              canonicalAliases: ["seated leg curl (machine)"],
              timestampStartSec: null,
              isChainedComplex: false,
              movementPattern: "hip_dominant",
              resistanceProfile: "lengthened_biased",
              exerciseType: "weight_reps",
              requiredEquipmentCategory: "machine",
              specificHardwareTag: "leg_extension_curl",
              primaryMuscle: "hamstrings",
              secondaryMuscles: [],
              supersetGroup: null,
              restSeconds: 90,
              warmupSets: 0,
              workingSets: 3,
              repRange: { start: 10, end: 15 },
              durationSeconds: null,
              prescribedLoad: { value: gym.unitSystem === "kg" ? 45 : 100, unit: gym.unitSystem },
              coachingCue: "Lean slightly forward over lap pad for maximum hamstring stretch."
            }
          : {
              rawName: "Goblet Squat",
              canonicalAliases: ["goblet squat"],
              timestampStartSec: null,
              isChainedComplex: false,
              movementPattern: "knee_dominant",
              resistanceProfile: "lengthened_biased",
              exerciseType: "weight_reps",
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell",
              primaryMuscle: "quadriceps",
              secondaryMuscles: ["glutes"],
              supersetGroup: null,
              restSeconds: 75,
              warmupSets: 0,
              workingSets: 3,
              repRange: { start: 12, end: 15 },
              durationSeconds: null,
              prescribedLoad: clampDb(45, gym),
              coachingCue: "Elevate heels slightly, upright torso, pause 1s at bottom."
            },
        {
          rawName: "Standing Calf Raise (Dumbbell)",
          canonicalAliases: ["standing calf raise (dumbbell)"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "calf",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "calves",
          secondaryMuscles: [],
          supersetGroup: null,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 4,
          repRange: { start: 12, end: 15 },
          durationSeconds: null,
          prescribedLoad: clampDb(35, gym),
          coachingCue: "2-second pause in deep Achilles stretch on every rep."
        },
        rowMovement
      );
      break;
    case "push":
      candidates.push(
        pushCompound,
        hasPecDeck
          ? {
              rawName: "Butterfly (Pec Deck)",
              canonicalAliases: ["butterfly (pec deck)"],
              timestampStartSec: null,
              isChainedComplex: false,
              movementPattern: "horizontal_push",
              resistanceProfile: "mid_range",
              exerciseType: "weight_reps",
              requiredEquipmentCategory: "machine",
              specificHardwareTag: "pec_deck_fly",
              primaryMuscle: "chest",
              secondaryMuscles: ["shoulders"],
              supersetGroup: null,
              restSeconds: 90,
              warmupSets: 0,
              workingSets: 3,
              repRange: { start: 10, end: 14 },
              durationSeconds: null,
              prescribedLoad: { value: gym.unitSystem === "kg" ? 50 : 110, unit: gym.unitSystem },
              coachingCue: "Keep shoulders down against pad; squeeze inner elbows together."
            }
          : {
              rawName: "Shoulder Press (Dumbbell)",
              canonicalAliases: ["shoulder press (dumbbell)"],
              timestampStartSec: null,
              isChainedComplex: false,
              movementPattern: "vertical_push",
              resistanceProfile: "mid_range",
              exerciseType: "weight_reps",
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell",
              primaryMuscle: "shoulders",
              secondaryMuscles: ["triceps"],
              supersetGroup: null,
              restSeconds: 120,
              warmupSets: 0,
              workingSets: 3,
              repRange: { start: 8, end: 12 },
              durationSeconds: null,
              prescribedLoad: clampDb(40, gym),
              coachingCue: "High-incline back support, press slightly in scapular plane."
            },
        lateralDelt,
        tricepsIso,
        {
          ...tricepsIso,
          rawName: hasCable ? "Triceps Rope Pushdown" : "Push Up",
          canonicalAliases: [hasCable ? "triceps rope pushdown" : "push up"],
          exerciseType: hasCable ? "weight_reps" : "bodyweight_reps",
          requiredEquipmentCategory: hasCable ? "machine" : "none",
          specificHardwareTag: hasCable ? "dual_adjustable_cable" : "bodyweight",
          supersetGroup: null,
          prescribedLoad: hasCable
            ? { value: gym.unitSystem === "kg" ? 20 : 40, unit: gym.unitSystem }
            : null,
          coachingCue: hasCable
            ? "Spread rope ends apart at lockout without elbows drifting."
            : "Controlled 2-second lowering to floor."
        }
      );
      break;
    case "pull":
      candidates.push(
        pullCompound,
        rowMovement,
        {
          rawName: hasCable ? "Rear Delt Reverse Fly (Cable)" : "Rear Delt Reverse Fly (Dumbbell)",
          canonicalAliases: [
            hasCable ? "rear delt reverse fly (cable)" : "rear delt reverse fly (dumbbell)"
          ],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "rear_delt",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: hasCable ? "machine" : "dumbbell",
          specificHardwareTag: hasCable ? "dual_adjustable_cable" : "dumbbell",
          primaryMuscle: "shoulders",
          secondaryMuscles: ["upper_back"],
          supersetGroup: 1,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 12, end: 15 },
          durationSeconds: null,
          prescribedLoad: hasCable
            ? { value: gym.unitSystem === "kg" ? 7.5 : 15, unit: gym.unitSystem }
            : clampDb(15, gym),
          coachingCue: "Sweep arms wide at 45-degree rear-delt angle without shrugging."
        },
        bicepsIso,
        {
          rawName: "Hammer Curl (Dumbbell)",
          canonicalAliases: ["hammer curl (dumbbell)"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "elbow_flexion",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "biceps",
          secondaryMuscles: ["forearms"],
          supersetGroup: null,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 12 },
          durationSeconds: null,
          prescribedLoad: clampDb(25, gym),
          coachingCue: "Neutral thumb-up grip targeting brachialis and forearms."
        }
      );
      break;
    case "conditioning":
      candidates.push(
        {
          rawName: hasBarbell ? "BB DL → H.Clean → OHP" : "DB RDL → Clean → OHP",
          canonicalAliases: [],
          timestampStartSec: null,
          isChainedComplex: true,
          complexPhases: [
            {
              phaseName: hasBarbell ? "Deadlift" : "Romanian Deadlift",
              primaryMuscle: "hamstrings",
              isStrengthBottleneck: false
            },
            {
              phaseName: "Hang Clean",
              primaryMuscle: "full_body",
              isStrengthBottleneck: false
            },
            {
              phaseName: "Overhead Press",
              primaryMuscle: "shoulders",
              isStrengthBottleneck: true
            }
          ],
          movementPattern: "carry_or_complex",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: hasBarbell ? "barbell" : "dumbbell",
          specificHardwareTag: hasBarbell ? "barbell_olympic" : "dumbbell",
          primaryMuscle: "full_body",
          secondaryMuscles: ["shoulders", "hamstrings", "upper_back"],
          supersetGroup: null,
          restSeconds: 120,
          warmupSets: 1,
          workingSets: 4,
          repRange: { start: 5, end: 6 },
          durationSeconds: null,
          prescribedLoad: hasBarbell
            ? { value: gym.unitSystem === "kg" ? 40 : 95, unit: gym.unitSystem }
            : clampDb(30, gym),
          coachingCue: "Unbroken chain each rep; pace load strictly by Overhead Press."
        },
        {
          rawName: "KB Around the World",
          canonicalAliases: ["kettlebell around the world"],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "core",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "kettlebell",
          specificHardwareTag: "kettlebell",
          primaryMuscle: "abdominals",
          secondaryMuscles: ["shoulders", "forearms"],
          supersetGroup: null,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 12 },
          durationSeconds: null,
          prescribedLoad: clampDb(25, gym),
          coachingCue: "Brace core tight with zero hip sway; reverse orbit halfway."
        },
        pullCompound,
        kneeCompound
      );
      break;
  }

  const selected = candidates.slice(0, targetCount).map((m, idx) => ({
    ...m,
    orderIndex: idx
  }));

  const shortGymLabel = gym.name.split("(")[0]!.trim().slice(0, 16);
  const routineTitle = `${shortGymLabel} — ${FOCUS_LABELS[focus]}`.slice(0, 34);

  return VideoWorkoutExtractSchema.parse({
    sourcePlatform: "upload",
    sourceUrl: null,
    videoTitle: `${FOCUS_LABELS[focus]} Plan for ${gym.name}`,
    creatorHandle: null,
    durationSec: null,
    processingModeUsed: "static_1fps",
    routineTitle,
    routineSummary: `${duration}-min ${FOCUS_LABELS[focus].toLowerCase()} session built solely from equipment in ${gym.name}.`,
    estimatedMinutes: duration,
    movements: selected
  });
}
