import { describe, expect, it } from "vitest";
import {
  getGymPresetById,
  HevyExerciseTemplate,
  PostRoutinesRequestSchema,
  VideoWorkoutExtract
} from "@reeltorack/shared";
import {
  buildYoutubeTimestampDeepLink,
  compileWorkoutToHevyPlan,
  formatShortCustomExerciseTitle,
  formatShortRoutineTitle,
  generateGymTailoredWorkoutPlan,
  matchMovementToCatalog,
  SEED_HEVY_TEMPLATES
} from "../src/index.js";

const SAMPLE_YOUTUBE_EXTRACT: VideoWorkoutExtract = {
  sourcePlatform: "youtube",
  sourceUrl: "https://www.youtube.com/watch?v=example123",
  videoTitle: "Science-Based Push & Arm Hypertrophy",
  creatorHandle: "@JeffNippard",
  durationSec: 210,
  processingModeUsed: "static_1fps",
  routineTitle: "Science Push & Arms",
  routineSummary: "Lengthened-biased upper push & arm specialization.",
  estimatedMinutes: 50,
  movements: [
    {
      orderIndex: 0,
      rawName: "Incline DB Press",
      canonicalAliases: ["Incline Dumbbell Bench Press"],
      timestampStartSec: 18,
      isChainedComplex: false,
      movementPattern: "horizontal_push",
      resistanceProfile: "lengthened_biased",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: "dumbbell",
      specificHardwareTag: "dumbbell",
      primaryMuscle: "chest",
      secondaryMuscles: ["shoulders", "triceps"],
      supersetGroup: null,
      restSeconds: 150,
      warmupSets: 1,
      workingSets: 3,
      repRange: { start: 8, end: 10 },
      durationSeconds: null,
      prescribedLoad: { value: 75, unit: "lb" },
      coachingCue: "30-degree bench angle, deep bottom pause."
    },
    {
      orderIndex: 1,
      rawName: "Katana Cable Tricep Extension",
      canonicalAliases: ["Cross-Body Dual Cable Overhead Extension"],
      timestampStartSec: 84,
      isChainedComplex: false,
      movementPattern: "elbow_extension",
      resistanceProfile: "lengthened_biased",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: "machine",
      specificHardwareTag: "dual_adjustable_cable",
      primaryMuscle: "triceps",
      secondaryMuscles: ["shoulders"],
      supersetGroup: 1,
      restSeconds: 90,
      warmupSets: 0,
      workingSets: 3,
      repRange: { start: 10, end: 14 },
      durationSeconds: null,
      prescribedLoad: { value: 30, unit: "lb" },
      coachingCue: "Set pulleys at wrist height, step forward, 2s full elbow-flexion stretch."
    },
    {
      orderIndex: 2,
      rawName: "EZ-Bar Skullcrusher",
      canonicalAliases: ["Skullcrusher (EZ-Bar)"],
      timestampStartSec: 142,
      isChainedComplex: false,
      movementPattern: "elbow_extension",
      resistanceProfile: "lengthened_biased",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: "barbell",
      specificHardwareTag: "ez_curl_bar",
      primaryMuscle: "triceps",
      secondaryMuscles: [],
      supersetGroup: 1,
      restSeconds: 90,
      warmupSets: 0,
      workingSets: 3,
      repRange: { start: 8, end: 12 },
      durationSeconds: null,
      prescribedLoad: null,
      coachingCue: "Lower behind crown of head to keep constant tension on long head."
    }
  ]
};

describe("@reeltorack/compiler Native-First Matcher & Gym-Swap Compiler", () => {
  it("matches standard lifts natively while preserving signature biomechanics moves as Custom Candidates", () => {
    const inclineMatch = matchMovementToCatalog(
      SAMPLE_YOUTUBE_EXTRACT.movements[0]!,
      SEED_HEVY_TEMPLATES
    );
    expect(inclineMatch.isNativeMatch).toBe(true);
    expect(inclineMatch.bestTemplate?.title).toBe("Incline Bench Press (Dumbbell)");

    const katanaMatch = matchMovementToCatalog(
      SAMPLE_YOUTUBE_EXTRACT.movements[1]!,
      SEED_HEVY_TEMPLATES
    );
    expect(katanaMatch.isNativeMatch).toBe(false);
    expect(katanaMatch.customDraft.exercise.title).toBe("Katana Cable Tricep Extension");
    expect(katanaMatch.customDraft.exercise.equipment_category).toBe("machine");
    expect(katanaMatch.fallbackNativeTemplate?.primary_muscle_group).toBe("triceps");
  });

  it("adapts missing equipment and dumbbell load ceilings for Hotel 50-lb + 10-lb Stack Gym", () => {
    const hotelGym = getGymPresetById("hotel-50lb-10stack");
    const plan = compileWorkoutToHevyPlan(SAMPLE_YOUTUBE_EXTRACT, hotelGym);

    // Slot 0: 75-lb Incline DB Press exceeds 50-lb hotel cap -> adapted to 50-lb 1.5-Rep Pause Press (10-15 reps)
    expect(plan.slots[0]?.gymSwapApplied).not.toBeNull();
    expect(plan.slots[0]?.quantizedDisplayLoad?.value).toBe(50);
    expect(plan.slots[0]?.quantizedDisplayLoad?.weightKg).toBe(22.68);

    // Slot 1: Hotel HAS dual_adjustable_cable -> Katana Cable Tricep Extension stays intact and mints Custom!
    expect(plan.slots[1]?.resolution).toBe("CUSTOM_MINT");
    expect(plan.slots[1]?.formattedTimestamp).toBe("01:24");
    expect(plan.slots[1]?.pinnedExerciseNotes).toContain("🎥 01:24");
    expect(plan.hevyCustomExercisePayloads).toHaveLength(1);

    // Slot 2: Hotel lacks EZ-Curl Bar, HAS Dual Cable -> swaps EZ Skullcrusher to Overhead Triceps Extension (Cable)
    expect(plan.slots[2]?.gymSwapApplied?.fromHardware).toBe("ez_curl_bar");
    expect(plan.slots[2]?.finalDisplayName).toBe("Overhead Triceps Extension (Cable)");

    // Generated routine payload validates strictly against Hevy OpenAPI schema
    expect(() => PostRoutinesRequestSchema.parse(plan.hevyPostRoutinePayload)).not.toThrow();
  });

  it("protects Free-tier users at the 7-custom-exercise limit by auto-falling back to native + variant note", () => {
    const sevenExistingCustoms: HevyExerciseTemplate[] = Array.from({ length: 7 }, (_, idx) => ({
      id: `custom-${idx}`,
      title: `My Existing Custom ${idx}`,
      type: "weight_reps",
      primary_muscle_group: "chest",
      secondary_muscle_groups: [],
      equipment: "dumbbell",
      is_custom: true,
      thumbnail_url: null
    }));

    const commercialGym = getGymPresetById("commercial-full");
    const plan = compileWorkoutToHevyPlan(SAMPLE_YOUTUBE_EXTRACT, commercialGym, {
      liveTemplates: [...SEED_HEVY_TEMPLATES, ...sevenExistingCustoms],
      isHevyPro: false
    });

    // Katana slot automatically falls back to native triceps template with [Custom Variant: ...] note!
    expect(plan.existingCustomCount).toBe(7);
    expect(plan.newCustomMintCount).toBe(0);
    expect(plan.slots[1]?.resolution).toBe("NATIVE_FALLBACK");
    expect(plan.slots[1]?.pinnedExerciseNotes).toContain(
      "[Custom Variant: Katana Cable Tricep Extension]"
    );
  });

  it("shortens compound complex and routine titles cleanly for Hevy mobile screens", () => {
    const complexShort = formatShortCustomExerciseTitle({
      orderIndex: 0,
      rawName: "Barbell Complex: Deadlift + Hang Power Clean + Shoulder to Overhead",
      canonicalAliases: [],
      timestampStartSec: 0,
      isChainedComplex: true,
      complexPhases: [
        { phaseName: "Deadlift", primaryMuscle: "hamstrings", isStrengthBottleneck: false },
        { phaseName: "Hang Power Clean", primaryMuscle: "full_body", isStrengthBottleneck: false },
        { phaseName: "Shoulder to Overhead", primaryMuscle: "shoulders", isStrengthBottleneck: true }
      ],
      movementPattern: "carry_or_complex",
      resistanceProfile: "mid_range",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: "barbell",
      specificHardwareTag: "barbell_olympic",
      primaryMuscle: "full_body",
      secondaryMuscles: ["shoulders", "hamstrings"],
      supersetGroup: null,
      restSeconds: 120,
      warmupSets: 1,
      workingSets: 4,
      repRange: { start: 5, end: 6 },
      durationSeconds: null,
      prescribedLoad: { value: 95, unit: "lb" },
      coachingCue: "Pace load by OHP bottleneck."
    });
    expect(complexShort).toBe("BB DL -> H.Clean -> OHP");

    const hotelGym = getGymPresetById("hotel-50lb-10stack");
    const shortRoutine = formatShortRoutineTitle(
      "Science-Based Push & Arm Hypertrophy Workout | Creator",
      hotelGym,
      2
    );
    expect(shortRoutine.length).toBeLessThanOrEqual(34);
    expect(shortRoutine).toContain("[Hotel]");
  });

  it("generates hardware-accurate workout plans for Office/Hotel gyms and supports inline exercise renaming", () => {
    const officeGym = {
      ...getGymPresetById("hotel-50lb-10stack"),
      id: "gym-office",
      name: "Office Gym"
    };
    const extract = generateGymTailoredWorkoutPlan({
      gym: officeGym,
      focus: "full_body",
      durationMinutes: 30
    });
    expect(extract.routineTitle).toBe("Office Gym — Full Body");
    expect(extract.movements).toHaveLength(3);
    // Office Gym lacks Olympic Barbell -> zero barbell movements selected!
    expect(extract.movements.every((m) => m.requiredEquipmentCategory !== "barbell")).toBe(true);

    const plan = compileWorkoutToHevyPlan(SAMPLE_YOUTUBE_EXTRACT, officeGym, {
      customExerciseTitles: { 1: "My Short Katana Ext" }
    });
    expect(plan.slots[1]?.finalDisplayName).toBe("My Short Katana Ext");
    expect(plan.hevyCustomExercisePayloads[0]?.exercise.title).toBe("My Short Katana Ext");
  });

  it("enforces disabled Bench, Dumbbells, and Kettlebells in Build Plan without wrong-split leaks or duplicate rows", () => {
    const base = getGymPresetById("commercial-full");
    const bodyweightOnlyGym = {
      ...base,
      id: "hotel-room-bw",
      name: "Hotel Room",
      availableCategories: ["none"] as const,
      specificHardware: {
        barbell_olympic: false,
        ez_curl_bar: false,
        trap_bar: false,
        smith_machine: false,
        dual_adjustable_cable: false,
        lat_pulldown_station: false,
        seated_row_cable: false,
        leg_press: false,
        hack_or_pendulum_squat: false,
        leg_extension_curl: false,
        pec_deck_fly: false,
        pullup_bar: false,
        dip_bars: false,
        adjustable_bench: false
      },
      increments: { ...base.increments, dumbbellMax: 0 }
    };

    // 1. Push with Bench + all weights OFF -> never prescribes Incline Bench Press, never duplicates rows
    const pushExtract = generateGymTailoredWorkoutPlan({
      gym: { ...bodyweightOnlyGym, availableCategories: [...bodyweightOnlyGym.availableCategories] },
      focus: "push",
      durationMinutes: 60
    });
    const pushPlan = compileWorkoutToHevyPlan(pushExtract, {
      ...bodyweightOnlyGym,
      availableCategories: [...bodyweightOnlyGym.availableCategories]
    });
    const pushNames = pushPlan.slots.map((s) => s.finalDisplayName);
    expect(pushNames.some((n) => /bench|incline/i.test(n))).toBe(false);
    expect(new Set(pushNames).size).toBe(pushNames.length);

    // 2. Legs (60m) -> never leaks upper-body Dumbbell Row / Seated Cable Row
    const legsExtract = generateGymTailoredWorkoutPlan({
      gym: base,
      focus: "lower",
      durationMinutes: 60
    });
    expect(legsExtract.movements).toHaveLength(5);
    expect(legsExtract.movements.some((m) => /\brow\b/i.test(m.rawName))).toBe(false);

    // 3. Core & Flow without Kettlebells -> includes real core work and never prescribes KB Around the World
    const noKbGym = {
      ...base,
      availableCategories: base.availableCategories.filter((c) => c !== "kettlebell")
    };
    const coreExtract = generateGymTailoredWorkoutPlan({
      gym: noKbGym,
      focus: "conditioning",
      durationMinutes: 30
    });
    expect(coreExtract.movements.some((m) => m.primaryMuscle === "abdominals")).toBe(true);
    expect(coreExtract.movements.some((m) => /^KB /i.test(m.rawName))).toBe(false);
  });

  it("propagates low-confidence flags, superset groups, and reuses existing user custom exercises without duplicates", () => {
    const existingKatanaCustom: HevyExerciseTemplate = {
      id: "user-custom-katana-99",
      title: "Katana Cable Tricep Extension",
      type: "weight_reps",
      primary_muscle_group: "triceps",
      secondary_muscle_groups: ["shoulders"],
      equipment: "machine",
      is_custom: true,
      thumbnail_url: null
    };

    const extractWithLowConf: VideoWorkoutExtract = {
      ...SAMPLE_YOUTUBE_EXTRACT,
      movements: SAMPLE_YOUTUBE_EXTRACT.movements.map((m, idx) =>
        idx === 2 ? { ...m, confidence: 0.65 } : { ...m, confidence: 0.94 }
      )
    };

    const commercialGym = getGymPresetById("commercial-full");
    const plan = compileWorkoutToHevyPlan(extractWithLowConf, commercialGym, {
      liveTemplates: [...SEED_HEVY_TEMPLATES, existingKatanaCustom]
    });

    // Existing custom Katana is reused directly (0 new custom mints!)
    expect(plan.newCustomMintCount).toBe(0);
    expect(plan.slots[1]?.resolution).toBe("NATIVE_MATCH");
    expect(plan.slots[1]?.reusesExistingCustom).toBe(true);
    expect(plan.hevyPostRoutinePayload.routine.exercises[1]?.exercise_template_id).toBe(
      "user-custom-katana-99"
    );

    // Superset group 1 preserved on slots 1 and 2 + Hevy payload superset_id
    expect(plan.slots[1]?.supersetGroup).toBe(1);
    expect(plan.slots[2]?.supersetGroup).toBe(1);
    expect(plan.hevyPostRoutinePayload.routine.exercises[1]?.superset_id).toBe(1);
    expect(plan.hevyPostRoutinePayload.routine.exercises[2]?.superset_id).toBe(1);

    // Slot 2 (confidence 0.65) flagged for lowConfidenceReview
    expect(plan.slots[2]?.lowConfidenceReview).toBe(true);
    expect(plan.slots[0]?.lowConfidenceReview).toBe(false);
  });

  it("adapts Barbell Chained Complexes (BB DL -> H.Clean -> OHP) to Dumbbell Complexes in Hotel gyms without barbells", () => {
    const hotelGym = getGymPresetById("hotel-50lb-10stack");
    const bbComplexExtract: VideoWorkoutExtract = {
      ...SAMPLE_YOUTUBE_EXTRACT,
      movements: [
        {
          orderIndex: 0,
          rawName: "BB DL -> H.Clean -> OHP",
          canonicalAliases: [],
          timestampStartSec: 8,
          isChainedComplex: true,
          complexPhases: [
            { phaseName: "Deadlift", primaryMuscle: "hamstrings", isStrengthBottleneck: false },
            { phaseName: "Hang Clean", primaryMuscle: "full_body", isStrengthBottleneck: false },
            { phaseName: "Overhead Press", primaryMuscle: "shoulders", isStrengthBottleneck: true }
          ],
          movementPattern: "carry_or_complex",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "barbell",
          specificHardwareTag: "barbell_olympic",
          primaryMuscle: "full_body",
          secondaryMuscles: ["shoulders", "hamstrings"],
          supersetGroup: null,
          restSeconds: 150,
          warmupSets: 0,
          workingSets: 4,
          repRange: { start: 5, end: 5 },
          durationSeconds: null,
          prescribedLoad: { value: 95, unit: "lb" },
          coachingCue: "Pace load by OHP."
        }
      ]
    };

    const adaptedPlan = compileWorkoutToHevyPlan(bbComplexExtract, hotelGym);
    expect(adaptedPlan.slots[0]?.gymSwapApplied?.fromHardware).toBe("barbell_olympic");
    expect(adaptedPlan.slots[0]?.finalDisplayName).toBe("DB RDL -> H.Clean -> OHP");
    expect(adaptedPlan.slots[0]?.customDraft?.exercise.equipment_category).toBe("dumbbell");
    expect(adaptedPlan.slots[0]?.quantizedDisplayLoad?.value).toBeLessThanOrEqual(50);
  });

  it("injects clickable youtu.be/<id>?t=<sec> timestamp deep-links into Hevy exercise notes", () => {
    expect(
      buildYoutubeTimestampDeepLink("https://www.youtube.com/watch?v=DxghLH1-ajQ", 74)
    ).toBe("https://youtu.be/DxghLH1-ajQ?t=74");
    expect(
      buildYoutubeTimestampDeepLink("https://www.youtube.com/shorts/awB4-B9zlqc", 18)
    ).toBe("https://youtu.be/awB4-B9zlqc?t=18");
    expect(buildYoutubeTimestampDeepLink("https://instagram.com/reel/xyz", 18)).toBeNull();

    const commercialGym = getGymPresetById("commercial-full");
    const ytExtract: VideoWorkoutExtract = {
      ...SAMPLE_YOUTUBE_EXTRACT,
      sourceUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ"
    };
    const plan = compileWorkoutToHevyPlan(ytExtract, commercialGym);
    expect(plan.slots[0]?.pinnedExerciseNotes).toContain("https://youtu.be/DxghLH1-ajQ?t=");
    expect(plan.hevyPostRoutinePayload.routine.exercises[0]?.notes).toContain(
      "https://youtu.be/DxghLH1-ajQ?t="
    );
  });
});
