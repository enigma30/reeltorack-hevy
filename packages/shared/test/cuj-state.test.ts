import { describe, expect, it } from "vitest";
import {
  applyDisableHardwareToGym,
  buildOfflineWorkoutFallback,
  buildPresetGymForUnit,
  buildSavePreflightSummary,
  extractYoutubeVideoId,
  formatGymStationsChip,
  formatPlainAiSourceLabel,
  getImportStageLabel,
  inferDefaultUnitSystemFromLocale,
  mapErrorToRecoveryAction,
  recommendGymExerciseAlternatives,
  repairAiKeyModeOnBoot,
  resolveMovementHardwareDisableOption,
  resolveSetupChecklist,
  scalePrescribedLoadForAlternative,
  shouldRestorePersistedDraft,
  summarizeGymAdaptations,
  swapSlotIndexList,
  swapSlotIndexRecord
} from "../src/index.js";
import * as mobileCuj from "../../../mobile-expo/cujState.js";

describe("v1.3 CUJ & state-honesty helpers (T-043 .. T-057)", () => {
  it("T-043 & T-044: restores unsaved drafts on OAuth return or within 30m, but drops saved or stale drafts", () => {
    const now = 1_700_000_000_000;
    const base = { extract: { movements: [] }, plan: { slots: [] } };

    // Saved drafts never auto-restore on cold boot or OAuth
    expect(
      shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: now - 10_000, savedAtIso: "2027-01-01T00:00:00Z" },
        isReturningFromOAuth: true,
        nowMs: now
      })
    ).toBe(false);

    // Returning from OAuth restores even if user took >30m in browser
    expect(
      shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: now - 45 * 60_000 },
        isReturningFromOAuth: true,
        nowMs: now
      })
    ).toBe(true);

    // Cold launch restores fresh unsaved draft (<30m), drops stale (>30m) or legacy timestamp-less draft
    expect(
      shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: now - 10 * 60_000 },
        isReturningFromOAuth: false,
        nowMs: now
      })
    ).toBe(true);
    expect(
      shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: now - 35 * 60_000 },
        isReturningFromOAuth: false,
        nowMs: now
      })
    ).toBe(false);
    expect(
      shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: null },
        isReturningFromOAuth: false,
        nowMs: now
      })
    ).toBe(false);

    // Mobile parity check
    expect(
      mobileCuj.shouldRestorePersistedDraft({
        draft: { ...base, updatedAtMs: now - 35 * 60_000 },
        isReturningFromOAuth: false,
        nowMs: now
      })
    ).toBe(false);
  });

  it("T-046: cycles staged import progress messages safely within bounds", () => {
    expect(getImportStageLabel("video", 0)).toBe("Reading video…");
    expect(getImportStageLabel("video", 1)).toBe("Matching Hevy exercises…");
    expect(getImportStageLabel("video", 2)).toBe("Adapting to your gym…");
    expect(getImportStageLabel("video", 9)).toBe("Adapting to your gym…");
    expect(mobileCuj.getImportStageLabel("scan", 1)).toBe("Checking racks, benches & cables…");
  });

  it("T-048 & T-049: summarizes gym adaptations cleanly and formats plain-language station chips", () => {
    const hotel = buildPresetGymForUnit("hotel", "lb");
    const offline = buildOfflineWorkoutFallback({
      sampleId: "sample-yt-bb-complex",
      gym: hotel
    });
    const summary = summarizeGymAdaptations(offline.plan);
    expect(summary.changeCount).toBe(3);
    expect(summary.headline).toBe("Adapted for Hotel Gym · 3 changes");
    expect(summary.changes[0]).toMatchObject({
      slotNumber: "01",
      fromName: "BB DL → H.Clean → OHP",
      toName: "DB RDL → H.Clean → OHP"
    });

    expect(formatGymStationsChip("Hotel Gym", 4, 16)).toBe("Hotel Gym · 4 of 16 stations");
    expect(formatGymStationsChip("Commercial Gym", 16, 16)).toBe(
      "Commercial Gym · 16 of 16 stations"
    );
    expect(formatGymStationsChip("Hotel Gym", 4)).not.toContain("off");
  });

  it("T-050 & T-051: self-repairs empty 'mine' key mode and resolves 6-state Setup & Guide ticks", () => {
    expect(repairAiKeyModeOnBoot("mine", "")).toEqual({
      mode: "free_pool",
      repairedFromEmptyMine: true
    });
    expect(repairAiKeyModeOnBoot("mine", "AIzaSyTest123")).toEqual({
      mode: "mine",
      repairedFromEmptyMine: false
    });
    expect(repairAiKeyModeOnBoot("off", "")).toEqual({
      mode: "off",
      repairedFromEmptyMine: false
    });

    // 1. Brand-new web tab (free pool active, nothing confirmed yet) -> 1 of 4
    expect(
      resolveSetupChecklist({
        isConnected: false,
        gymConfirmedAt: null,
        keyMode: "free_pool",
        hasPersonalKey: false,
        serverGeminiConfigured: true,
        freePoolCooldown: false,
        isStandalonePwa: false
      })
    ).toMatchObject({
      step1Connected: false,
      step2GymConfirmed: false,
      step3AiReady: true,
      step4ShareReady: false,
      completedCount: 1,
      progressLabel: "1 of 4 done"
    });

    // 2. Full 16/16 Commercial Gym explicitly confirmed -> Step 2 is ✓!
    expect(
      resolveSetupChecklist({
        isConnected: false,
        gymConfirmedAt: "2027-01-01T01:00:00Z",
        keyMode: "free_pool",
        hasPersonalKey: false,
        serverGeminiConfigured: true
      }).step2GymConfirmed
    ).toBe(true);

    // 3. Invalid personal key -> Step 3 is unchecked
    expect(
      resolveSetupChecklist({
        isConnected: true,
        gymConfirmedAt: "2027-01-01T01:00:00Z",
        keyMode: "mine",
        hasPersonalKey: true,
        keyCheckStatus: "invalid"
      }).step3AiReady
    ).toBe(false);

    // 4. All 4 steps complete on installed PWA or native app -> 4 of 4 done
    expect(
      resolveSetupChecklist({
        isConnected: true,
        gymConfirmedAt: "2027-01-01T01:00:00Z",
        keyMode: "mine",
        hasPersonalKey: true,
        keyCheckStatus: "ok",
        isStandalonePwa: true
      })
    ).toMatchObject({
      completedCount: 4,
      progressLabel: "4 of 4 done"
    });
  });

  it("T-053: computes cap-aware pre-flight summaries for 7/7 custom slots, 4/4 routines, and 150-set append", () => {
    // 7/7 custom cap overflow (6 used, 2 new -> 1 created, 1 fallback)
    const customOverflow = buildSavePreflightSummary({
      title: "BB Complex + Strength",
      moveCount: 3,
      setCount: 10,
      newCustomCount: 2,
      existingCustomCount: 6,
      syncMode: "create",
      existingRoutineCount: 2
    });
    expect(customOverflow.customLine).toContain("Creates 1 custom exercise (6/7 used → 1 uses closest Hevy exercise)");
    expect(customOverflow.exceedsSetCap).toBe(false);

    // 4/4 Free routine warning
    const routineCap = buildSavePreflightSummary({
      title: "Hotel Push",
      moveCount: 4,
      setCount: 12,
      newCustomCount: 0,
      existingCustomCount: 2,
      syncMode: "create",
      existingRoutineCount: 4
    });
    expect(routineCap.capWarningLine).toContain("Free limit is 4");

    // 150-set append overflow
    const setCapOverflow = buildSavePreflightSummary({
      title: "Legs",
      moveCount: 5,
      setCount: 25,
      newCustomCount: 0,
      existingCustomCount: 0,
      syncMode: "append",
      existingRoutineCount: 3,
      targetRoutine: { title: "Upper A", exerciseCount: 12, totalSets: 132 }
    });
    expect(setCapOverflow.exceedsSetCap).toBe(true);
    expect(setCapOverflow.capWarningLine).toContain("157/150 sets");

    // Duplicate save guard
    const dup = buildSavePreflightSummary({
      title: "Legs",
      moveCount: 3,
      setCount: 9,
      newCustomCount: 0,
      existingCustomCount: 0,
      syncMode: "create",
      existingRoutineCount: 1,
      alreadySaved: true
    });
    expect(dup.duplicateWarningLine).toContain("Already saved to Hevy");
  });

  it("T-054: maps auth expiry, quota cooldown, offline, and 5xx errors to actionable recovery controls", () => {
    expect(
      mapErrorToRecoveryAction({
        status: 401,
        reasonCode: "HEVY_AUTH_EXPIRED"
      })
    ).toMatchObject({
      action: "reconnect_hevy",
      actionLabel: "Reconnect Hevy"
    });

    expect(
      mapErrorToRecoveryAction({
        status: 429,
        reasonCode: "FREE_POOL_COOLDOWN",
        allowPasteTextFallback: true
      })
    ).toMatchObject({
      action: "open_ai_settings",
      actionLabel: "Use my key",
      secondaryAction: "paste_text",
      secondaryActionLabel: "Paste text"
    });

    expect(
      mapErrorToRecoveryAction({
        isOffline: true,
        canRetry: true
      })
    ).toMatchObject({
      action: "retry",
      actionLabel: "Retry"
    });

    expect(
      mapErrorToRecoveryAction({
        status: 503,
        canRetry: true
      })
    ).toMatchObject({
      action: "retry",
      actionLabel: "Retry"
    });
  });

  it("T-056 & T-057: uses plain-language provenance copy and infers metric/imperial units from locale", () => {
    expect(formatPlainAiSourceLabel("free_pool")).toBe("AI · shared");
    expect(formatPlainAiSourceLabel("user_key")).toBe("AI · your key");
    expect(inferDefaultUnitSystemFromLocale("en-US")).toBe("lb");
    expect(inferDefaultUnitSystemFromLocale("en-GB")).toBe("kg");
    expect(inferDefaultUnitSystemFromLocale("de-DE")).toBe("kg");
    expect(inferDefaultUnitSystemFromLocale("en-IN")).toBe("kg");
    expect(mobileCuj.inferDefaultUnitSystemFromLocale("fr-FR")).toBe("kg");
  });

  it("v1.3.1: differentiates Android native Share Sheet vs iOS Paste/Photos readiness and supports offline recompile + skipGymAdaptationSlots", () => {
    // Android native has OS intentFilters -> Step 4 ready out of the box
    expect(
      resolveSetupChecklist({
        isConnected: false,
        gymConfirmedAt: null,
        keyMode: "free_pool",
        hasPersonalKey: false,
        isNativeShareTargetApp: true,
        hasReceivedShareIntent: false
      }).step4ShareReady
    ).toBe(true);

    // iOS native has no OS Share Extension in v1 -> Step 4 unchecked until Paste/Photos/How-to used
    expect(
      mobileCuj.resolveSetupChecklist({
        isConnected: false,
        gymConfirmedAt: null,
        keyMode: "free_pool",
        hasPersonalKey: false,
        isNativeShareTargetApp: false,
        hasReceivedShareIntent: false
      }).step4ShareReady
    ).toBe(false);
    expect(
      mobileCuj.resolveSetupChecklist({
        isConnected: false,
        gymConfirmedAt: null,
        keyMode: "free_pool",
        hasPersonalKey: false,
        isNativeShareTargetApp: false,
        hasReceivedShareIntent: true
      }).step4ShareReady
    ).toBe(true);

    // Offline recompile: start on Commercial (lb), switch to Hotel (kg), and toggle skipGymAdaptationSlots
    const commercialLb = buildPresetGymForUnit("commercial", "lb");
    const initial = buildOfflineWorkoutFallback({
      sampleId: "sample-yt-bb-complex",
      gym: commercialLb
    });
    expect(initial.plan.slots[0]?.finalDisplayName).toBe("BB DL → H.Clean → OHP");

    const hotelKg = buildPresetGymForUnit("hotel", "kg");
    const recompiledHotel = buildOfflineWorkoutFallback({
      existingExtract: initial.extract,
      gym: hotelKg,
      customRoutineTitle: "Hotel Complex"
    });
    expect(recompiledHotel.plan.hevyPostRoutinePayload.routine.title).toBe("Hotel Complex");
    expect(recompiledHotel.plan.slots[0]?.finalDisplayName).toBe("DB RDL → H.Clean → OHP");
    expect(recompiledHotel.plan.slots[0]?.quantizedDisplayLoad?.unit).toBe("kg");

    // Keep original hardware on slot 0 even in Hotel Gym
    const keptOriginal = buildOfflineWorkoutFallback({
      existingExtract: initial.extract,
      gym: hotelKg,
      skipGymAdaptationSlots: [0]
    });
    expect(keptOriginal.plan.slots[0]?.finalDisplayName).toBe("BB DL → H.Clean → OHP");
    expect(keptOriginal.plan.slots[0]?.gymSwapApplied).toBeNull();
    expect(keptOriginal.plan.slots[1]?.finalDisplayName).toBe("Goblet Squat (Dumbbell)");

    // Mobile offline recompile parity
    const mobileInitial = mobileCuj.buildMobileOfflineFallback({
      sampleId: "sample-yt-bb-complex",
      gym: commercialLb
    });
    const mobileRecompiled = mobileCuj.buildMobileOfflineFallback({
      existingExtract: mobileInitial.extract,
      gym: hotelKg,
      skipGymAdaptationSlots: [0]
    });
    expect(mobileRecompiled.plan.slots[0]?.finalDisplayName).toBe("BB DL → H.Clean → OHP");
    expect(mobileRecompiled.plan.slots[1]?.finalDisplayName).toBe("Goblet Squat (Dumbbell)");
  });

  it("T-059 (v1.4): recommends $0 equipment-filtered exercise alternatives and resolves 1-tap hardware disable options", () => {
    const commercial = buildPresetGymForUnit("commercial", "lb");
    const hotel = buildPresetGymForUnit("hotel", "lb");

    // 1. Regular/Commercial Gym user wants alternatives to Squat (Barbell) ("not their type" or rack busy)
    const commSquatAlts = recommendGymExerciseAlternatives({
      movement: {
        rawName: "Squat (Barbell)",
        movementPattern: "knee_dominant",
        primaryMuscle: "quadriceps"
      },
      currentDisplayName: "Squat (Barbell)",
      gym: commercial
    });
    expect(commSquatAlts.map((a) => a.title)).toEqual([
      "Goblet Squat",
      "Bulgarian Split Squat",
      "Leg Press (Machine)",
      "Hack Squat (Machine)"
    ]);

    // 2. Hotel Gym user (only DBs + Cable, no Leg Press / Hack Squat / Barbell) only gets Hotel-valid alternatives!
    const hotelSquatAlts = recommendGymExerciseAlternatives({
      movement: {
        rawName: "Squat (Barbell)",
        movementPattern: "knee_dominant",
        primaryMuscle: "quadriceps"
      },
      currentDisplayName: "Bulgarian Split Squat",
      gym: hotel
    });
    expect(hotelSquatAlts.map((a) => a.title)).toEqual(["Goblet Squat"]);

    // 3. Compound chained complex alternatives in Regular vs Hotel Gym ($0, zero AI tokens)
    const complexHotelAlts = recommendGymExerciseAlternatives({
      movement: {
        rawName: "BB DL → H.Clean → OHP",
        movementPattern: "carry_or_complex",
        isChainedComplex: true
      },
      currentDisplayName: "DB RDL → H.Clean → OHP",
      gym: hotel
    });
    expect(complexHotelAlts.map((a) => a.title)).toEqual([
      "DB Thruster + Row Flow",
      "Burpee + Squat + Push-Up Flow"
    ]);

    // 4. Inline 1-tap "No Olympic Barbell at Commercial Gym" hardware disable option
    const disableOpt = resolveMovementHardwareDisableOption({
      movement: {
        rawName: "Squat (Barbell)",
        specificHardwareTag: "barbell_olympic",
        requiredEquipmentCategory: "barbell"
      },
      currentDisplayName: "Squat (Barbell)",
      wasAdapted: false,
      gym: commercial
    });
    expect(disableOpt).toEqual({
      hardwareKey: "barbell_olympic",
      stationLabel: "Olympic Barbell",
      buttonLabel: "No Olympic Barbell at Commercial Gym"
    });

    const updatedGym = applyDisableHardwareToGym(commercial, "barbell_olympic");
    expect(updatedGym.specificHardware.barbell_olympic).toBe(false);
    // Once disabled, resolveMovementHardwareDisableOption no longer offers disabling Olympic Barbell
    expect(
      resolveMovementHardwareDisableOption({
        movement: {
          rawName: "Squat (Barbell)",
          specificHardwareTag: "barbell_olympic"
        },
        currentDisplayName: "Squat (Barbell)",
        gym: updatedGym
      })
    ).toBeNull();

    // Mobile parity check
    const mobileAlts = mobileCuj.recommendGymExerciseAlternatives({
      movement: { rawName: "EZ-Bar Skullcrusher", primaryMuscle: "triceps" },
      currentDisplayName: "EZ-Bar Skullcrusher",
      gym: hotel
    });
    expect(mobileAlts.some((a) => a.title === "Triceps Rope Pushdown")).toBe(true);
    expect(mobileAlts.some((a) => a.title.includes("Barbell"))).toBe(false);

    // 5. Cross-equipment swap (Barbell 135 lb -> Goblet Squat Dumbbell) scales load to 60 lb (< dumbbellMax)
    expect(
      scalePrescribedLoadForAlternative({
        previousLoad: { value: 135, unit: "lb" },
        previousEquipmentCategory: "barbell",
        nextAlternative: { equipmentCategory: "dumbbell", exerciseType: "weight_reps" },
        gym: commercial
      })
    ).toEqual({ value: 60, unit: "lb" });
  });

  it("T-062 & T-064 (v1.5): extracts YouTube video IDs for shareable ?v= links and swaps slot index state cleanly on ↑/↓ reorder", () => {
    expect(extractYoutubeVideoId("https://www.youtube.com/watch?v=DxghLH1-ajQ")).toBe(
      "DxghLH1-ajQ"
    );
    expect(extractYoutubeVideoId("https://youtu.be/awB4-B9zlqc?si=123")).toBe("awB4-B9zlqc");
    expect(mobileCuj.extractYoutubeVideoId("https://www.youtube.com/shorts/N4mMVG8S5Kg")).toBe(
      "N4mMVG8S5Kg"
    );
    expect(extractYoutubeVideoId("https://www.instagram.com/reel/abc")).toBeNull();

    expect(
      swapSlotIndexRecord({ 0: "CUSTOM_MINT", 2: "NATIVE_FALLBACK" }, 0, 1)
    ).toEqual({ 1: "CUSTOM_MINT", 2: "NATIVE_FALLBACK" });
    expect(swapSlotIndexList([0, 2], 0, 1)).toEqual([1, 2]);
    expect(mobileCuj.swapSlotIndexRecord({ 1: "My Move" }, 1, 0)).toEqual({ 0: "My Move" });
  });
});
