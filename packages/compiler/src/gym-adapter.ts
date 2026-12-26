import {
  ExtractedMovement,
  GymProfile,
  HevyEquipmentCategory,
  SpecificHardwareTag
} from "@reeltorack/shared";

export interface GymAdaptationResult {
  adaptedMovement: ExtractedMovement;
  swapApplied: {
    fromHardware: SpecificHardwareTag;
    reason: string;
    swappedMovementName: string;
  } | null;
}

function isSpecificHardwareAvailable(tag: SpecificHardwareTag, gym: GymProfile): boolean {
  switch (tag) {
    case "bodyweight":
      return true;
    case "dumbbell":
      return gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0;
    case "kettlebell":
      return gym.availableCategories.includes("kettlebell");
    case "plate":
      return gym.availableCategories.includes("plate") || gym.specificHardware.barbell_olympic;
    case "resistance_band":
      return gym.availableCategories.includes("resistance_band");
    default:
      return Boolean(gym.specificHardware[tag]);
  }
}

function movementRequiresBench(movement: ExtractedMovement): boolean {
  const lower = `${movement.rawName} ${movement.canonicalAliases.join(" ")}`.toLowerCase();
  return /\b(bench|incline|chest[-\s]?supported|skull\s*crusher|skullcrusher|pullover|chest\s*fly\s*\(dumbbell\))\b/.test(
    lower
  );
}

function exceedsGymDumbbellCeiling(movement: ExtractedMovement, gym: GymProfile): boolean {
  if (movement.requiredEquipmentCategory !== "dumbbell") return false;
  if (!movement.prescribedLoad) {
    if (
      gym.increments.dumbbellMax <= 50 &&
      (movement.movementPattern === "knee_dominant" ||
        movement.movementPattern === "hip_dominant" ||
        movement.movementPattern === "horizontal_push") &&
      (movement.repRange?.end ?? 10) <= 8
    ) {
      return true;
    }
    return false;
  }
  const loadInGymUnit =
    movement.prescribedLoad.unit === gym.unitSystem
      ? movement.prescribedLoad.value
      : gym.unitSystem === "lb"
        ? movement.prescribedLoad.value * 2.20462262
        : movement.prescribedLoad.value * 0.45359237;
  return loadInGymUnit > gym.increments.dumbbellMax;
}

/**
 * Deterministic Biomechanical Gym-Swap & Load-Ceiling Engine (PROGRESSION.md Section 2).
 */
export function adaptMovementForGym(
  movement: ExtractedMovement,
  gym: GymProfile
): GymAdaptationResult {
  const hasBench = gym.specificHardware.adjustable_bench;
  const needsBenchButMissing = !hasBench && movementRequiresBench(movement);
  const categoryOk =
    movement.requiredEquipmentCategory === "none" ||
    gym.availableCategories.includes(movement.requiredEquipmentCategory);
  const hardwareOk = isSpecificHardwareAvailable(movement.specificHardwareTag, gym);
  const dbOverCap = exceedsGymDumbbellCeiling(movement, gym);

  if (categoryOk && hardwareOk && !dbOverCap && !needsBenchButMissing) {
    return { adaptedMovement: movement, swapApplied: null };
  }

  const hasCable = gym.specificHardware.dual_adjustable_cable;
  const hasDb = gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0;
  const hasKb = gym.availableCategories.includes("kettlebell");
  const hasBb = gym.specificHardware.barbell_olympic;
  const hasSmith = gym.specificHardware.smith_machine;
  const hasPullup = gym.specificHardware.pullup_bar;
  const hasDip = gym.specificHardware.dip_bars;
  const isHotelLightDb = gym.increments.dumbbellMax > 0 && gym.increments.dumbbellMax <= 55;

  const cloneWith = (
    patch: Partial<ExtractedMovement>,
    reason: string,
    fromTag: SpecificHardwareTag = movement.specificHardwareTag
  ): GymAdaptationResult => {
    const next: ExtractedMovement = {
      ...movement,
      ...patch
    };
    return {
      adaptedMovement: next,
      swapApplied: {
        fromHardware: fromTag,
        reason,
        swappedMovementName: next.rawName
      }
    };
  };

  // 0. Bodyweight-only fallback when neither Barbells, Dumbbells, Kettlebells, nor Cables exist
  if (!hasDb && !hasBb && !hasCable && !hasKb && movement.requiredEquipmentCategory !== "none") {
    if (
      movement.movementPattern === "horizontal_push" ||
      movement.movementPattern === "vertical_push" ||
      movement.movementPattern === "elbow_extension"
    ) {
      return cloneWith(
        hasDip && movement.movementPattern !== "vertical_push"
          ? {
              rawName: "Chest Dip",
              canonicalAliases: ["chest dip"],
              exerciseType: "bodyweight_reps",
              requiredEquipmentCategory: "none",
              specificHardwareTag: "dip_bars",
              prescribedLoad: null
            }
          : {
              rawName: "Push Up",
              canonicalAliases: ["push up"],
              exerciseType: "bodyweight_reps",
              requiredEquipmentCategory: "none",
              specificHardwareTag: "bodyweight",
              prescribedLoad: null,
              repRange: { start: 12, end: 20 }
            },
        `No free weights or cables in ${gym.name}`
      );
    }
    if (
      movement.movementPattern === "vertical_pull" ||
      movement.movementPattern === "horizontal_pull" ||
      movement.movementPattern === "elbow_flexion"
    ) {
      if (hasPullup) {
        return cloneWith(
          {
            rawName: movement.movementPattern === "elbow_flexion" ? "Chin Up" : "Pull Up",
            canonicalAliases: [movement.movementPattern === "elbow_flexion" ? "chin up" : "pull up"],
            exerciseType: "bodyweight_reps",
            requiredEquipmentCategory: "none",
            specificHardwareTag: "pullup_bar",
            prescribedLoad: null
          },
          `No free weights or cables in ${gym.name}`
        );
      }
      return cloneWith(
        {
          rawName: "Plank",
          canonicalAliases: ["plank"],
          exerciseType: "duration",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "bodyweight",
          repRange: null,
          durationSeconds: 60,
          prescribedLoad: null
        },
        `No pull station or weights in ${gym.name}`
      );
    }
    if (
      movement.movementPattern === "knee_dominant" ||
      movement.movementPattern === "hip_dominant" ||
      movement.movementPattern === "calf"
    ) {
      return cloneWith(
        {
          rawName: "Bulgarian Split Squat",
          canonicalAliases: ["bulgarian split squat"],
          exerciseType: "bodyweight_reps",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "bodyweight",
          prescribedLoad: null,
          repRange: { start: 15, end: 20 }
        },
        `No weights or leg machines in ${gym.name}`
      );
    }
    return cloneWith(
      {
        rawName: "Plank",
        canonicalAliases: ["plank"],
        exerciseType: "duration",
        requiredEquipmentCategory: "none",
        specificHardwareTag: "bodyweight",
        repRange: null,
        durationSeconds: 60,
        prescribedLoad: null
      },
      `No equipment enabled in ${gym.name}`
    );
  }

  // 0b. Missing Kettlebell
  if (movement.specificHardwareTag === "kettlebell" && !hasKb) {
    if (/around the world/i.test(movement.rawName) && hasDb) {
      return cloneWith(
        {
          rawName: "DB Around the World",
          canonicalAliases: ["db around the world"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell"
        },
        `No Kettlebells in ${gym.name}`,
        "kettlebell"
      );
    }
    if (hasDb) {
      return cloneWith(
        {
          rawName: "Romanian Deadlift (Dumbbell)",
          canonicalAliases: ["romanian deadlift (dumbbell)"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell"
        },
        `No Kettlebells in ${gym.name}`,
        "kettlebell"
      );
    }
  }

  // 0c. Missing Adjustable Bench (swap incline/bench-supported movements to standing/floor/cable equivalents)
  if (needsBenchButMissing) {
    if (movement.movementPattern === "horizontal_push") {
      if (hasCable) {
        return cloneWith(
          {
            rawName: "Chest Fly (Cable)",
            canonicalAliases: ["chest fly (cable)"],
            requiredEquipmentCategory: "machine",
            specificHardwareTag: "dual_adjustable_cable"
          },
          `No Bench enabled in ${gym.name}`,
          "adjustable_bench"
        );
      }
      return cloneWith(
        {
          rawName: "Push Up",
          canonicalAliases: ["push up"],
          exerciseType: "bodyweight_reps",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "bodyweight",
          prescribedLoad: null,
          repRange: { start: 12, end: 20 }
        },
        `No Bench enabled in ${gym.name}`,
        "adjustable_bench"
      );
    }
    if (movement.movementPattern === "horizontal_pull") {
      if (hasCable) {
        return cloneWith(
          {
            rawName: "Seated Cable Row - Bar Grip",
            canonicalAliases: ["seated cable row - bar grip"],
            requiredEquipmentCategory: "machine",
            specificHardwareTag: "dual_adjustable_cable"
          },
          `No Bench enabled in ${gym.name}`,
          "adjustable_bench"
        );
      }
      if (hasBb) {
        return cloneWith(
          {
            rawName: "Bent Over Row (Barbell)",
            canonicalAliases: ["bent over row (barbell)"],
            requiredEquipmentCategory: "barbell",
            specificHardwareTag: "barbell_olympic"
          },
          `No Bench enabled in ${gym.name}`,
          "adjustable_bench"
        );
      }
      return cloneWith(
        {
          rawName: "Dumbbell Row",
          canonicalAliases: ["dumbbell row"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          coachingCue: "Staggered hinge stance, brace non-working forearm on thigh."
        },
        `No Bench enabled in ${gym.name}`,
        "adjustable_bench"
      );
    }
    if (movement.movementPattern === "elbow_flexion") {
      return cloneWith(
        {
          rawName: hasCable ? "Bicep Curl (Cable)" : "Bicep Curl (Dumbbell)",
          canonicalAliases: [hasCable ? "bicep curl (cable)" : "bicep curl (dumbbell)"],
          requiredEquipmentCategory: hasCable ? "machine" : "dumbbell",
          specificHardwareTag: hasCable ? "dual_adjustable_cable" : "dumbbell"
        },
        `No Bench enabled in ${gym.name}`,
        "adjustable_bench"
      );
    }
    if (movement.movementPattern === "elbow_extension") {
      return cloneWith(
        {
          rawName: hasCable ? "Overhead Triceps Extension (Cable)" : "Triceps Extension (Dumbbell)",
          canonicalAliases: [
            hasCable ? "overhead triceps extension (cable)" : "triceps extension (dumbbell)"
          ],
          requiredEquipmentCategory: hasCable ? "machine" : "dumbbell",
          specificHardwareTag: hasCable ? "dual_adjustable_cable" : "dumbbell"
        },
        `No Bench enabled in ${gym.name}`,
        "adjustable_bench"
      );
    }
  }

  // 1. Missing EZ-Curl Bar
  if (movement.specificHardwareTag === "ez_curl_bar") {
    if (movement.movementPattern === "elbow_extension") {
      if (hasCable) {
        return cloneWith(
          {
            rawName: "Overhead Triceps Extension (Cable)",
            canonicalAliases: ["Cable Rope Overhead Extension"],
            requiredEquipmentCategory: "machine",
            specificHardwareTag: "dual_adjustable_cable",
            coachingCue: `${movement.coachingCue} [Adapted: Rope attachment protects wrists without EZ-bar]`.trim()
          },
          `No EZ-Curl Bar in ${gym.name}`
        );
      }
      return cloneWith(
        hasBench && hasDb
          ? {
              rawName: "Skullcrusher (Dumbbell)",
              canonicalAliases: ["Neutral-Grip DB Skullcrusher"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell",
              coachingCue: `${movement.coachingCue} [Adapted: Neutral DB grip matches EZ-bar wrist angle]`.trim()
            }
          : {
              rawName: "Triceps Extension (Dumbbell)",
              canonicalAliases: ["triceps extension (dumbbell)"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            },
        `No EZ-Curl Bar in ${gym.name}`
      );
    }

    if (hasCable) {
      return cloneWith(
        {
          rawName: "Bicep Curl (Cable)",
          canonicalAliases: ["Cable Rope Curl"],
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "dual_adjustable_cable"
        },
        `No EZ-Curl Bar in ${gym.name}`
      );
    }
    return cloneWith(
      {
        rawName: "Bicep Curl (Dumbbell)",
        canonicalAliases: ["Supinated Dumbbell Curl"],
        requiredEquipmentCategory: "dumbbell",
        specificHardwareTag: "dumbbell"
      },
      `No EZ-Curl Bar in ${gym.name}`
    );
  }

  // 2. Missing Pendulum / Hack Squat or Leg Press
  if (
    movement.specificHardwareTag === "hack_or_pendulum_squat" ||
    movement.specificHardwareTag === "leg_press"
  ) {
    if (hasSmith) {
      return cloneWith(
        {
          rawName: "Squat (Smith Machine)",
          canonicalAliases: ["Smith Machine Heel Elevated Squat"],
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "smith_machine",
          coachingCue: "Place feet slightly forward with heels elevated on 10-lb plates for quad bias."
        },
        `No Pendulum/Hack Squat in ${gym.name}`
      );
    }
    if (hasBb) {
      return cloneWith(
        {
          rawName: "Squat (Barbell)",
          canonicalAliases: ["Heel-Elevated Barbell Squat"],
          requiredEquipmentCategory: "barbell",
          specificHardwareTag: "barbell_olympic"
        },
        `No Pendulum/Hack Squat in ${gym.name}`
      );
    }
    if (hasDb) {
      return cloneWith(
        {
          rawName: isHotelLightDb ? "Bulgarian Split Squat" : "Goblet Squat",
          canonicalAliases: isHotelLightDb ? ["Rear-Foot Elevated DB Split Squat"] : ["Heel-Elevated Goblet Squat"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          repRange: isHotelLightDb ? { start: 10, end: 15 } : movement.repRange,
          coachingCue: isHotelLightDb
            ? "3s slow eccentric + deep front-knee flexion to maximize quad tension with <=50 lb DBs."
            : "Elevate heels 1.5 in, torso upright, pause 1s at bottom."
        },
        `No Squat Machine in ${gym.name}`
      );
    }
  }

  // 3. Missing Dual Adjustable Cable
  if (movement.specificHardwareTag === "dual_adjustable_cable" && !hasCable) {
    if (movement.movementPattern === "elbow_flexion") {
      return cloneWith(
        hasBench
          ? {
              rawName: "Incline Curl (Dumbbell)",
              canonicalAliases: ["Incline 45-Degree Dumbbell Curl"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell",
              coachingCue: "Set bench to 45-60 deg to replicate Bayesian cable stretched-biceps tension."
            }
          : {
              rawName: "Bicep Curl (Dumbbell)",
              canonicalAliases: ["bicep curl (dumbbell)"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            },
        `No Cable Station in ${gym.name}`
      );
    }
    if (movement.movementPattern === "elbow_extension") {
      return cloneWith(
        {
          rawName: "Triceps Extension (Dumbbell)",
          canonicalAliases: ["Seated Overhead Dumbbell Extension"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          coachingCue: "Full overhead shoulder flexion to replicate Katana/cable long-head stretch."
        },
        `No Cable Station in ${gym.name}`
      );
    }
    if (movement.movementPattern === "horizontal_push") {
      return cloneWith(
        hasBench
          ? {
              rawName: "Chest Fly (Dumbbell)",
              canonicalAliases: ["Deep-Stretch Dumbbell Fly"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell",
              coachingCue: "Pause 2s in bottom pec stretch; stop 15 deg shy of top lockout to keep constant tension."
            }
          : {
              rawName: "Push Up",
              canonicalAliases: ["push up"],
              exerciseType: "bodyweight_reps",
              requiredEquipmentCategory: "none",
              specificHardwareTag: "bodyweight",
              prescribedLoad: null
            },
        `No Cable Station in ${gym.name}`
      );
    }
    if (movement.movementPattern === "lateral_delt") {
      return cloneWith(
        {
          rawName: "Lateral Raise (Dumbbell)",
          canonicalAliases: ["Lean-In Dumbbell Lateral Raise"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell"
        },
        `No Cable Station in ${gym.name}`
      );
    }
    if (movement.movementPattern === "rear_delt") {
      return cloneWith(
        {
          rawName: "Rear Delt Reverse Fly (Dumbbell)",
          canonicalAliases: ["Chest-Supported DB Rear Delt Fly"],
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell"
        },
        `No Cable Station in ${gym.name}`
      );
    }
  }

  // 4. Missing Pec Deck / Rear Delt Machine
  if (movement.specificHardwareTag === "pec_deck_fly") {
    if (movement.movementPattern === "rear_delt") {
      return cloneWith(
        hasCable
          ? {
              rawName: "Rear Delt Reverse Fly (Cable)",
              canonicalAliases: ["Cross-Body Cable Rear Delt Fly"],
              requiredEquipmentCategory: "machine",
              specificHardwareTag: "dual_adjustable_cable"
            }
          : {
              rawName: "Rear Delt Reverse Fly (Dumbbell)",
              canonicalAliases: ["Incline DB Rear Delt Raise"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            },
        `No Pec Deck / Rear Delt Machine in ${gym.name}`
      );
    }
    return cloneWith(
      hasCable
        ? {
            rawName: "Chest Fly (Cable)",
            canonicalAliases: ["Seated/Standing Dual Cable Fly"],
            requiredEquipmentCategory: "machine",
            specificHardwareTag: "dual_adjustable_cable"
          }
        : hasBench
          ? {
              rawName: "Chest Fly (Dumbbell)",
              canonicalAliases: ["Flat Dumbbell Chest Fly"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            }
          : {
              rawName: "Push Up",
              canonicalAliases: ["push up"],
              exerciseType: "bodyweight_reps",
              requiredEquipmentCategory: "none",
              specificHardwareTag: "bodyweight",
              prescribedLoad: null
            },
      `No Pec Deck Machine in ${gym.name}`
    );
  }

  // 5. Missing Lat Pulldown / Seated Row
  if (movement.specificHardwareTag === "lat_pulldown_station") {
    if (hasPullup) {
      return cloneWith(
        {
          rawName: "Pull Up",
          canonicalAliases: ["Pronated Pull-Up"],
          exerciseType: "bodyweight_reps",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "pullup_bar"
        },
        `No Lat Pulldown Machine in ${gym.name}`
      );
    }
    if (hasDb) {
      return cloneWith(
        hasBench
          ? {
              rawName: "Pullover (Dumbbell)",
              canonicalAliases: ["Bench Dumbbell Lat Pullover"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            }
          : {
              rawName: "Dumbbell Row",
              canonicalAliases: ["dumbbell row"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            },
        `No Lat Pulldown or Pull-up Bar in ${gym.name}`
      );
    }
  }

  if (movement.specificHardwareTag === "seated_row_cable" && !gym.specificHardware.seated_row_cable) {
    if (hasCable) {
      return cloneWith(
        {
          rawName: "Seated Cable Row - Bar Grip",
          canonicalAliases: ["Half-Kneeling Dual Cable Row"],
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "dual_adjustable_cable"
        },
        `Using Functional Dual Cable in ${gym.name}`
      );
    }
    if (hasDb) {
      return cloneWith(
        hasBench
          ? {
              rawName: "Chest Supported Incline Row (Dumbbell)",
              canonicalAliases: ["Incline Bench Supported DB Row"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            }
          : {
              rawName: "Dumbbell Row",
              canonicalAliases: ["dumbbell row"],
              requiredEquipmentCategory: "dumbbell",
              specificHardwareTag: "dumbbell"
            },
        `No Seated Cable Row in ${gym.name}`
      );
    }
  }

  // 6. Missing Olympic Barbell OR Heavy Load Exceeding Hotel Dumbbell Ceiling (<= 50 lb)
  if ((movement.specificHardwareTag === "barbell_olympic" && !hasBb) || dbOverCap) {
    const fallbackCat: HevyEquipmentCategory = hasDb ? "dumbbell" : "none";
    if (movement.movementPattern === "carry_or_complex" || movement.isChainedComplex) {
      if (hasDb) {
        const dbTitle = movement.rawName
          .replace(/^BB\s+/i, "DB ")
          .replace(/\bBarbell\b/gi, "DB")
          .replace(/\bDL\b/, "RDL");
        const perDbLoad = movement.prescribedLoad
          ? Math.min(
              gym.increments.dumbbellMax,
              Math.max(
                gym.increments.dumbbellStep * 2,
                Math.round((movement.prescribedLoad.value * 0.4) / gym.increments.dumbbellStep) *
                  gym.increments.dumbbellStep
              )
            )
          : Math.min(gym.increments.dumbbellMax, gym.unitSystem === "kg" ? 15 : 35);
        return cloneWith(
          {
            rawName: dbTitle,
            requiredEquipmentCategory: "dumbbell",
            specificHardwareTag: "dumbbell",
            prescribedLoad: { value: perDbLoad, unit: gym.unitSystem },
            complexPhases: movement.complexPhases?.map((p) => ({
              ...p,
              phaseName: p.phaseName.replace(/^Deadlift$/i, "DB RDL")
            }))
          },
          dbOverCap
            ? `Load exceeds ${gym.increments.dumbbellMax} ${gym.unitSystem} DB cap in ${gym.name}`
            : `No Olympic Barbell in ${gym.name}`
        );
      }
    }
    if (movement.movementPattern === "hip_dominant") {
      return cloneWith(
        {
          rawName: isHotelLightDb ? "Single Leg Romanian Deadlift (Dumbbell)" : "Romanian Deadlift (Dumbbell)",
          canonicalAliases: isHotelLightDb ? ["B-Stance / Single-Leg DB RDL"] : ["Dumbbell RDL"],
          requiredEquipmentCategory: fallbackCat,
          specificHardwareTag: hasDb ? "dumbbell" : "bodyweight",
          repRange: isHotelLightDb ? { start: 10, end: 15 } : movement.repRange,
          prescribedLoad: dbOverCap
            ? { value: gym.increments.dumbbellMax, unit: gym.unitSystem }
            : movement.prescribedLoad,
          coachingCue: isHotelLightDb
            ? "Unilateral stance doubles effective hamstring/glute load per leg within 50-lb DB limit."
            : movement.coachingCue
        },
        dbOverCap
          ? `Load exceeds ${gym.increments.dumbbellMax} ${gym.unitSystem} DB cap in ${gym.name}`
          : `No Olympic Barbell in ${gym.name}`
      );
    }
    if (movement.movementPattern === "knee_dominant") {
      return cloneWith(
        {
          rawName: "Bulgarian Split Squat",
          canonicalAliases: ["Dumbbell Bulgarian Split Squat"],
          requiredEquipmentCategory: fallbackCat,
          specificHardwareTag: hasDb ? "dumbbell" : "bodyweight",
          repRange: { start: 10, end: 15 },
          prescribedLoad: dbOverCap
            ? { value: gym.increments.dumbbellMax, unit: gym.unitSystem }
            : movement.prescribedLoad
        },
        dbOverCap
          ? `Load exceeds ${gym.increments.dumbbellMax} ${gym.unitSystem} DB cap in ${gym.name}`
          : `No Olympic Barbell in ${gym.name}`
      );
    }
    if (movement.movementPattern === "horizontal_push") {
      return cloneWith(
        {
          rawName: hasDb && hasBench ? "Bench Press (Dumbbell)" : "Push Up",
          canonicalAliases: hasDb && hasBench ? ["1.5-Rep Pause Dumbbell Press"] : ["Deficit Push Up"],
          exerciseType: hasDb && hasBench ? "weight_reps" : "bodyweight_reps",
          requiredEquipmentCategory: hasDb && hasBench ? fallbackCat : "none",
          specificHardwareTag: hasDb && hasBench ? "dumbbell" : "bodyweight",
          repRange: isHotelLightDb ? { start: 10, end: 15 } : movement.repRange,
          prescribedLoad:
            hasDb && hasBench && dbOverCap
              ? { value: gym.increments.dumbbellMax, unit: gym.unitSystem }
              : hasDb && hasBench
                ? movement.prescribedLoad
                : null,
          coachingCue: isHotelLightDb
            ? "2s bottom pec pause to maximize stimulus within 50-lb hotel dumbbell limit."
            : movement.coachingCue
        },
        dbOverCap
          ? `Load exceeds ${gym.increments.dumbbellMax} ${gym.unitSystem} DB cap in ${gym.name}`
          : `No Olympic Barbell in ${gym.name}`
      );
    }
    if (movement.movementPattern === "vertical_push") {
      return cloneWith(
        {
          rawName: hasDb ? "Shoulder Press (Dumbbell)" : "Push Up",
          canonicalAliases: [hasDb ? "Seated Dumbbell Overhead Press" : "push up"],
          exerciseType: hasDb ? "weight_reps" : "bodyweight_reps",
          requiredEquipmentCategory: fallbackCat,
          specificHardwareTag: hasDb ? "dumbbell" : "bodyweight"
        },
        `No Olympic Barbell in ${gym.name}`
      );
    }
    if (movement.movementPattern === "horizontal_pull") {
      return cloneWith(
        {
          rawName: hasBench ? "Chest Supported Incline Row (Dumbbell)" : "Dumbbell Row",
          canonicalAliases: ["Dumbbell Row"],
          requiredEquipmentCategory: fallbackCat,
          specificHardwareTag: hasDb ? "dumbbell" : "bodyweight"
        },
        `No Olympic Barbell in ${gym.name}`
      );
    }
  }

  // 7. Generic fallback for leg_extension_curl when missing
  if (movement.specificHardwareTag === "leg_extension_curl" && hasDb) {
    return cloneWith(
      movement.primaryMuscle === "hamstrings"
        ? {
            rawName: "Romanian Deadlift (Dumbbell)",
            canonicalAliases: ["DB Hamstring RDL"],
            requiredEquipmentCategory: "dumbbell",
            specificHardwareTag: "dumbbell"
          }
        : {
            rawName: "Goblet Squat",
            canonicalAliases: ["Heel-Elevated Quad Goblet Squat"],
            requiredEquipmentCategory: "dumbbell",
            specificHardwareTag: "dumbbell"
          },
      `No Leg Extension/Curl Machine in ${gym.name}`
    );
  }

  return { adaptedMovement: movement, swapApplied: null };
}
