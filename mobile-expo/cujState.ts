/**
 * Self-contained CUJ & state-honesty helpers for mobile-expo (zero monorepo workspace dependency
 * so standalone EAS cloud builds archive mobile-expo cleanly). Kept in 1:1 parity with
 * `@reeltorack/shared/cuj-state`.
 */

export type MobileAiKeyMode = "mine" | "free_pool" | "off";
export type MobileSyncMode = "create" | "append" | "replace";

export const DEFAULT_DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

export function shouldRestorePersistedDraft(params: {
  draft: {
    extract?: unknown;
    plan?: unknown;
    updatedAtMs?: number | null;
    savedAtIso?: string | null;
  } | null | undefined;
  isReturningFromOAuth: boolean;
  nowMs?: number;
  maxAgeMs?: number;
}): boolean {
  const {
    draft,
    isReturningFromOAuth,
    nowMs = Date.now(),
    maxAgeMs = DEFAULT_DRAFT_MAX_AGE_MS
  } = params;
  if (!draft || !draft.extract || !draft.plan) return false;
  if (draft.savedAtIso) return false;
  if (isReturningFromOAuth) return true;
  if (typeof draft.updatedAtMs !== "number" || !Number.isFinite(draft.updatedAtMs)) {
    return false;
  }
  const age = nowMs - draft.updatedAtMs;
  return age >= -60_000 && age <= maxAgeMs;
}

export const IMPORT_PROGRESS_STAGES: Readonly<
  Record<"video" | "scan" | "plan", readonly string[]>
> = {
  video: [
    "Reading video…",
    "Matching Hevy exercises…",
    "Adapting to your gym…"
  ],
  scan: [
    "Reading gym photos…",
    "Checking racks, benches & cables…"
  ],
  plan: [
    "Checking your gym equipment…",
    "Building workout preview…"
  ]
};

export function getImportStageLabel(
  kind: "video" | "scan" | "plan",
  stageIndex: number
): string {
  const list = IMPORT_PROGRESS_STAGES[kind];
  const clamped = Math.max(0, Math.min(list.length - 1, Math.floor(stageIndex)));
  return list[clamped]!;
}

export interface QuickGymPresetOption {
  id: "commercial" | "hotel" | "home" | "office";
  chipLabel: string;
  gymName: string;
  presetKey: "commercial" | "hotel" | "home";
}

export const QUICK_GYM_PRESET_OPTIONS: readonly QuickGymPresetOption[] = [
  { id: "commercial", chipLabel: "Commercial", gymName: "Commercial Gym", presetKey: "commercial" },
  { id: "hotel", chipLabel: "Hotel", gymName: "Hotel Gym", presetKey: "hotel" },
  { id: "home", chipLabel: "Home", gymName: "Home Gym", presetKey: "home" },
  { id: "office", chipLabel: "Office", gymName: "Office Gym", presetKey: "hotel" }
];

function cleanArrowGlyphs(text: string): string {
  return text.replace(/\s*->\s*/g, " → ");
}

export function summarizeGymAdaptations(plan: {
  gymProfileName: string;
  slots: ReadonlyArray<{
    slotIndex: number;
    originalMovementName: string;
    finalDisplayName: string;
    gymSwapApplied?: { reason: string } | null;
  }>;
}): {
  gymName: string;
  changeCount: number;
  headline: string | null;
  changes: Array<{
    slotIndex: number;
    slotNumber: string;
    fromName: string;
    toName: string;
    reason: string;
  }>;
} {
  const changes = plan.slots
    .filter((s) => Boolean(s.gymSwapApplied))
    .map((s) => ({
      slotIndex: s.slotIndex,
      slotNumber: String(s.slotIndex + 1).padStart(2, "0"),
      fromName: cleanArrowGlyphs(s.originalMovementName),
      toName: cleanArrowGlyphs(s.finalDisplayName),
      reason: cleanArrowGlyphs(s.gymSwapApplied?.reason ?? "")
    }));
  const changeCount = changes.length;
  return {
    gymName: plan.gymProfileName,
    changeCount,
    headline:
      changeCount > 0
        ? `Adapted for ${plan.gymProfileName} · ${changeCount} ${changeCount === 1 ? "change" : "changes"}`
        : null,
    changes
  };
}

export function formatGymStationsChip(
  gymName: string,
  enabledStations: number,
  totalStations = 16
): string {
  const safeEnabled = Math.max(0, Math.min(totalStations, Math.round(enabledStations)));
  return `${gymName} · ${safeEnabled} of ${totalStations} stations`;
}

export function repairAiKeyModeOnBoot(
  savedMode: string | null | undefined,
  savedKey: string | null | undefined
): { mode: MobileAiKeyMode; repairedFromEmptyMine: boolean } {
  const hasKey = Boolean(savedKey && savedKey.trim().length > 0);
  if (savedMode === "mine") {
    return hasKey
      ? { mode: "mine", repairedFromEmptyMine: false }
      : { mode: "free_pool", repairedFromEmptyMine: true };
  }
  if (savedMode === "off") return { mode: "off", repairedFromEmptyMine: false };
  if (savedMode === "free_pool") return { mode: "free_pool", repairedFromEmptyMine: false };
  return { mode: hasKey ? "mine" : "free_pool", repairedFromEmptyMine: false };
}

export function resolveSetupChecklist(input: {
  isConnected: boolean;
  gymConfirmedAt: string | null | undefined;
  keyMode: MobileAiKeyMode;
  hasPersonalKey: boolean;
  keyCheckStatus?: "idle" | "checking" | "ok" | "invalid" | "quota";
  serverGeminiConfigured?: boolean;
  freePoolCooldown?: boolean;
  isNativeApp?: boolean;
  isNativeShareTargetApp?: boolean;
  isStandalonePwa?: boolean;
  hasReceivedShareIntent?: boolean;
}): {
  step1Connected: boolean;
  step2GymConfirmed: boolean;
  step3AiReady: boolean;
  step4ShareReady: boolean;
  completedCount: number;
  totalCount: 4;
  progressLabel: string;
} {
  const step1Connected = Boolean(input.isConnected);
  const step2GymConfirmed = Boolean(input.gymConfirmedAt);
  const step3AiReady =
    input.keyMode === "mine"
      ? Boolean(input.hasPersonalKey) && input.keyCheckStatus !== "invalid"
      : input.keyMode === "free_pool"
        ? input.serverGeminiConfigured !== false && !input.freePoolCooldown
        : false;
  const nativeShareReady =
    input.isNativeShareTargetApp !== undefined
      ? Boolean(input.isNativeShareTargetApp)
      : Boolean(input.isNativeApp);
  const step4ShareReady = Boolean(
    nativeShareReady || input.isStandalonePwa || input.hasReceivedShareIntent
  );
  const completedCount = [
    step1Connected,
    step2GymConfirmed,
    step3AiReady,
    step4ShareReady
  ].filter(Boolean).length;
  return {
    step1Connected,
    step2GymConfirmed,
    step3AiReady,
    step4ShareReady,
    completedCount,
    totalCount: 4,
    progressLabel: `${completedCount} of 4 done`
  };
}

export function buildSavePreflightSummary(input: {
  title: string;
  moveCount: number;
  setCount: number;
  newCustomCount: number;
  existingCustomCount: number;
  customCap?: number;
  syncMode: MobileSyncMode;
  existingRoutineCount: number;
  targetRoutine?: {
    title: string;
    exerciseCount: number;
    totalSets?: number;
  } | null;
  maxSetsPerRoutine?: number;
  alreadySaved?: boolean;
}): {
  headline: string;
  customLine: string;
  capWarningLine: string | null;
  duplicateWarningLine: string | null;
  exceedsSetCap: boolean;
} {
  const customCap = input.customCap ?? 7;
  const maxSets = input.maxSetsPerRoutine ?? 150;
  const headline = `${input.title} · ${input.moveCount} ${input.moveCount === 1 ? "move" : "moves"} · ${input.setCount} sets`;

  let customLine: string;
  if (input.newCustomCount <= 0) {
    customLine = "Matches existing Hevy exercises · Train & log sets in Hevy";
  } else {
    const remainingSlots = Math.max(0, customCap - input.existingCustomCount);
    if (input.newCustomCount > remainingSlots) {
      const fallbackCount = input.newCustomCount - remainingSlots;
      customLine =
        remainingSlots > 0
          ? `Creates ${remainingSlots} custom ${remainingSlots === 1 ? "exercise" : "exercises"} (${input.existingCustomCount}/${customCap} used → ${fallbackCount} uses closest Hevy exercise)`
          : `Custom slots full (${input.existingCustomCount}/${customCap} used → ${fallbackCount} ${fallbackCount === 1 ? "move uses" : "moves use"} closest Hevy exercise)`;
    } else {
      const afterUsed = input.existingCustomCount + input.newCustomCount;
      customLine = `Creates ${input.newCustomCount} new custom ${input.newCustomCount === 1 ? "exercise" : "exercises"} (${afterUsed}/${customCap} Free slots used) · Log sets in Hevy`;
    }
  }

  let capWarningLine: string | null = null;
  let exceedsSetCap = false;

  if (input.setCount > maxSets) {
    exceedsSetCap = true;
    capWarningLine = `Exceeds Hevy's ${maxSets}-set limit (${input.setCount}/${maxSets} sets) — trim sets before saving.`;
  } else if (input.syncMode === "create" && input.existingRoutineCount >= 4) {
    capWarningLine = `Hevy has ${input.existingRoutineCount} routines (Free limit is 4 — add to or replace one if prompted).`;
  } else if (input.syncMode === "append" && input.targetRoutine) {
    const currentSets = input.targetRoutine.totalSets ?? 0;
    const projectedSets = currentSets + input.setCount;
    if (projectedSets > maxSets) {
      exceedsSetCap = true;
      capWarningLine = `"${input.targetRoutine.title}" would reach ${projectedSets}/${maxSets} sets (exceeds Hevy's ${maxSets}-set cap) — pick another routine.`;
    } else {
      capWarningLine = `Adds ${input.setCount} sets to "${input.targetRoutine.title}" (${projectedSets}/${maxSets} sets · 1-tap Undo ready).`;
    }
  } else if (input.syncMode === "replace" && input.targetRoutine) {
    capWarningLine = `Replaces "${input.targetRoutine.title}" (saves 1-tap Undo backup first).`;
  }

  const duplicateWarningLine = input.alreadySaved
    ? "Already saved to Hevy — confirm below to save another copy."
    : null;

  return {
    headline,
    customLine,
    capWarningLine,
    duplicateWarningLine,
    exceedsSetCap
  };
}

export type MobileRecoveryActionKind =
  | "reconnect_hevy"
  | "open_ai_settings"
  | "paste_text"
  | "retry"
  | "none";

export function mapErrorToRecoveryAction(params: {
  status?: number;
  reasonCode?: string;
  rawMessage?: string;
  isOffline?: boolean;
  canRetry?: boolean;
  allowPasteTextFallback?: boolean;
}): {
  message: string;
  action: MobileRecoveryActionKind;
  actionLabel?: string;
  secondaryAction?: "paste_text" | "open_ai_settings";
  secondaryActionLabel?: string;
} {
  const code = params.reasonCode ?? "";
  const raw = (params.rawMessage ?? "").trim();

  if (params.isOffline) {
    return {
      message: "You're offline — sample chips and Build Plan still work locally.",
      action: params.canRetry ? "retry" : "none",
      actionLabel: params.canRetry ? "Retry" : undefined
    };
  }

  if (
    params.status === 401 ||
    code === "HEVY_AUTH_EXPIRED" ||
    /hevy.*(expired|unauthorized|reconnect|401)/i.test(raw)
  ) {
    return {
      message: raw || "Your Hevy session expired — reconnect Hevy (your workout preview is kept).",
      action: "reconnect_hevy",
      actionLabel: "Reconnect Hevy"
    };
  }

  if (
    code === "FREE_POOL_COOLDOWN" ||
    code === "DAILY_SERVER_POOL_EXHAUSTED" ||
    code === "DAILY_USER_QUOTA_REACHED"
  ) {
    return {
      message: raw || "Shared AI is busy right now — use your free key or paste the workout text.",
      action: "open_ai_settings",
      actionLabel: "Use my key",
      secondaryAction: params.allowPasteTextFallback ? "paste_text" : undefined,
      secondaryActionLabel: params.allowPasteTextFallback ? "Paste text" : undefined
    };
  }

  if (
    code === "GEMINI_KEY_REQUIRED" ||
    code === "AUTH_OR_BYOK_REQUIRED" ||
    code === "INVALID_GEMINI_KEY"
  ) {
    return {
      message: raw || "AI access is needed for video or photo analysis.",
      action: "open_ai_settings",
      actionLabel: "AI access ⚙"
    };
  }

  if (params.canRetry && (!params.status || params.status >= 500 || params.status === 408)) {
    return {
      message: raw || "Connection interrupted — tap Retry.",
      action: "retry",
      actionLabel: "Retry"
    };
  }

  return {
    message: raw || "Something went wrong — please try again.",
    action: params.canRetry ? "retry" : "none",
    actionLabel: params.canRetry ? "Retry" : undefined
  };
}

export function formatPlainAiSourceLabel(
  src: "sample_cache" | "url_cache" | "user_key" | "free_pool" | "parsed_text" | null | undefined
): string | null {
  switch (src) {
    case "user_key":
      return "AI · your key";
    case "free_pool":
      return "AI · shared";
    case "sample_cache":
      return "Cached sample";
    case "url_cache":
      return "Cached";
    case "parsed_text":
      return "Parsed from text";
    default:
      return null;
  }
}

export function inferDefaultUnitSystemFromLocale(locale?: string | null): "lb" | "kg" {
  if (!locale || !locale.trim()) return "lb";
  const normalized = locale.trim().replace("_", "-");
  const parts = normalized.split("-");
  const region = (parts.length > 1 ? parts[parts.length - 1] : "")?.toUpperCase() ?? "";
  if (region === "US" || region === "LR" || region === "MM") {
    return "lb";
  }
  if (region.length === 2 || region.length === 3) {
    return "kg";
  }
  return "lb";
}

export function buildMobileOfflineFallback(params: {
  sampleId?: string;
  existingExtract?: {
    routineTitle: string;
    movements: Array<{
      orderIndex: number;
      rawName: string;
      workingSets: number;
      repRange: { start: number; end: number } | null;
      durationSeconds: number | null;
      exerciseType?: string;
      requiredEquipmentCategory?: string;
      specificHardwareTag?: string;
      primaryMuscle?: string;
      secondaryMuscles?: string[];
      prescribedLoad?: { value: number; unit: "lb" | "kg" } | null;
      isChainedComplex?: boolean;
      timestampStartSec?: number | null;
      [key: string]: unknown;
    }>;
    [key: string]: unknown;
  } | null;
  focus?: string;
  durationMinutes?: number;
  gym: {
    id: string;
    name: string;
    unitSystem: "lb" | "kg";
    availableCategories: string[];
    specificHardware: Record<string, boolean>;
    increments: { dumbbellMax: number; dumbbellStep: number };
  };
  customRoutineTitle?: string | null;
  customExerciseTitles?: Record<number, string>;
  skipGymAdaptationSlots?: readonly number[];
}) {
  const { gym } = params;
  const skipSet = new Set<number>(params.skipGymAdaptationSlots ?? []);
  const hasBarbell = Boolean(gym.specificHardware.barbell_olympic) && gym.availableCategories.includes("barbell");
  const hasEzBar = Boolean(gym.specificHardware.ez_curl_bar) && gym.availableCategories.includes("barbell");
  const hasCables = Boolean(gym.specificHardware.dual_adjustable_cable);
  const hasDb = gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0;
  const hasKb = gym.availableCategories.includes("kettlebell");

  const samples: Record<string, { title: string; moves: Array<{ rawName: string; tag: string; cat: string; muscle: string; sets: number; reps: [number, number] | null; dur: number | null; lb: number | null; ts: string | null; complex?: boolean }> }> = {
    "sample-yt-bb-complex": {
      title: "BB Complex + Strength",
      moves: [
        { rawName: "BB DL → H.Clean → OHP", tag: "barbell_olympic", cat: "barbell", muscle: "full_body", sets: 4, reps: [5, 5], dur: null, lb: 95, ts: "00:08", complex: true },
        { rawName: "Squat (Barbell)", tag: "barbell_olympic", cat: "barbell", muscle: "quadriceps", sets: 3, reps: [6, 8], dur: null, lb: 135, ts: "00:34" },
        { rawName: "Bent Over Row (Barbell)", tag: "barbell_olympic", cat: "barbell", muscle: "upper_back", sets: 3, reps: [8, 10], dur: null, lb: 115, ts: "00:54" }
      ]
    },
    "sample-yt-hotel-push": {
      title: "Chest, Delts + Triceps",
      moves: [
        { rawName: "Incline Bench Press (Dumbbell)", tag: "dumbbell", cat: "dumbbell", muscle: "chest", sets: 3, reps: [8, 12], dur: null, lb: 65, ts: "00:18" },
        { rawName: "Shoulder Press (Dumbbell)", tag: "dumbbell", cat: "dumbbell", muscle: "shoulders", sets: 3, reps: [8, 12], dur: null, lb: 45, ts: "01:14" },
        { rawName: "Katana Cable Tricep Extension", tag: "dual_adjustable_cable", cat: "machine", muscle: "triceps", sets: 3, reps: [10, 14], dur: null, lb: 30, ts: "02:58" },
        { rawName: "EZ-Bar Skullcrusher", tag: "ez_curl_bar", cat: "barbell", muscle: "triceps", sets: 3, reps: [10, 12], dur: null, lb: 60, ts: "03:40" }
      ]
    },
    "sample-yt-kb-orbit": {
      title: "KB Core + Orbit Flow",
      moves: [
        { rawName: "KB Around the World", tag: "kettlebell", cat: "kettlebell", muscle: "abdominals", sets: 3, reps: [10, 12], dur: null, lb: 25, ts: "00:14" },
        { rawName: "Plank", tag: "bodyweight", cat: "none", muscle: "abdominals", sets: 3, reps: null, dur: 60, lb: null, ts: "01:58" }
      ]
    }
  };

  const chosen = params.sampleId ? samples[params.sampleId] : undefined;
  const moveDefs = params.existingExtract?.movements?.length
    ? params.existingExtract.movements.map((m) => {
        const rawTag = typeof m.specificHardwareTag === "string" ? m.specificHardwareTag : "";
        const cat = m.requiredEquipmentCategory ?? "dumbbell";
        const inferredTag =
          rawTag ||
          (cat === "barbell"
            ? /ez|skull/i.test(m.rawName)
              ? "ez_curl_bar"
              : "barbell_olympic"
            : cat === "kettlebell"
              ? "kettlebell"
              : cat === "machine"
                ? "dual_adjustable_cable"
                : cat === "none"
                  ? "bodyweight"
                  : "dumbbell");
        const lbVal =
          m.prescribedLoad?.value != null
            ? m.prescribedLoad.unit === "kg"
              ? m.prescribedLoad.value * 2.20462262
              : m.prescribedLoad.value
            : null;
        return {
          rawName: m.rawName,
          tag: inferredTag,
          cat,
          muscle: m.primaryMuscle ?? "full_body",
          sets: m.workingSets,
          reps: m.repRange ? ([m.repRange.start, m.repRange.end] as [number, number]) : null,
          dur: m.durationSeconds ?? null,
          lb: lbVal,
          ts:
            typeof m.timestampStartSec === "number"
              ? `${String(Math.floor(m.timestampStartSec / 60)).padStart(2, "0")}:${String(
                  m.timestampStartSec % 60
                ).padStart(2, "0")}`
              : null,
          complex: Boolean(m.isChainedComplex || /→|->/.test(m.rawName))
        };
      })
    : chosen
      ? chosen.moves
      : [
        {
          rawName: hasDb ? "Incline Bench Press (Dumbbell)" : "Push Up",
          tag: hasDb ? "dumbbell" : "bodyweight",
          cat: hasDb ? "dumbbell" : "none",
          muscle: "chest",
          sets: 3,
          reps: [8, 12] as [number, number],
          dur: null,
          lb: hasDb ? 45 : null,
          ts: null
        },
        {
          rawName: "Plank",
          tag: "bodyweight",
          cat: "none",
          muscle: "abdominals",
          sets: 3,
          reps: null,
          dur: 60,
          lb: null,
          ts: null
        }
      ];

  let newCustomMintCount = 0;
  const slots = moveDefs.map((m, idx) => {
    let finalName = params.customExerciseTitles?.[idx]?.trim() || m.rawName;
    let swap: { reason: string } | null = null;
    let useDb = m.cat === "dumbbell";
    const skipAdapt = skipSet.has(idx);

    if (!skipAdapt && m.tag === "barbell_olympic" && !hasBarbell) {
      useDb = hasDb;
      finalName = m.complex
        ? hasDb
          ? "DB RDL → H.Clean → OHP"
          : "Bodyweight Squat Flow"
        : m.muscle === "quadriceps"
          ? hasDb
            ? "Goblet Squat (Dumbbell)"
            : "Bodyweight Squat"
          : hasDb
            ? "Chest Supported Row (Dumbbell)"
            : "Inverted Bodyweight Row";
      swap = { reason: `Adapted for ${gym.name} (no barbell) → ${finalName}` };
    } else if (!skipAdapt && m.tag === "ez_curl_bar" && !hasEzBar) {
      useDb = hasDb;
      finalName = hasDb ? "Overhead Triceps Extension (Dumbbell)" : "Diamond Push Up";
      swap = { reason: `Adapted for ${gym.name} (no EZ-bar) → ${finalName}` };
    } else if (!skipAdapt && m.tag === "dual_adjustable_cable" && !hasCables) {
      useDb = hasDb;
      finalName = hasDb ? "Overhead Triceps Extension (Dumbbell)" : "Bench Dip";
      swap = { reason: `Adapted for ${gym.name} (no cable station) → ${finalName}` };
    } else if (!skipAdapt && m.tag === "kettlebell" && !hasKb) {
      useDb = hasDb;
      finalName = hasDb ? "Dumbbell Halo Orbit" : "Dead Bug";
      swap = { reason: `Adapted for ${gym.name} (no kettlebell) → ${finalName}` };
    }
    if (params.customExerciseTitles?.[idx]?.trim()) {
      finalName = params.customExerciseTitles[idx]!.trim();
    }

    const isCustom = Boolean(m.complex || /katana|orbit/i.test(finalName));
    if (isCustom) newCustomMintCount += 1;

    const maxLb =
      useDb && gym.increments.dumbbellMax > 0
        ? gym.unitSystem === "kg"
          ? gym.increments.dumbbellMax * 2.20462262
          : gym.increments.dumbbellMax
        : 400;
    const cappedLb = m.lb ? Math.min(m.lb, maxLb) : null;
    const step = gym.unitSystem === "kg" ? 2.5 : 5;
    const dispVal = cappedLb
      ? gym.unitSystem === "kg"
        ? Math.max(2.5, Math.round((cappedLb * 0.45359237) / 2.5) * 2.5)
        : Math.max(5, Math.round(cappedLb / 5) * 5)
      : null;
    const wtKg = dispVal
      ? gym.unitSystem === "kg"
        ? dispVal
        : Math.round(dispVal * 0.45359237 * 100) / 100
      : null;

    return {
      slotIndex: idx,
      originalMovementName: m.rawName,
      finalDisplayName: finalName,
      resolution: (isCustom ? "CUSTOM_MINT" : "NATIVE_MATCH") as "CUSTOM_MINT" | "NATIVE_MATCH",
      isChainedComplex: Boolean(m.complex),
      complexPhases: m.complex
        ? [
            { phaseName: "RDL", primaryMuscle: "hamstrings", isStrengthBottleneck: false },
            { phaseName: "Hang Clean", primaryMuscle: "full_body", isStrengthBottleneck: false },
            { phaseName: "Overhead Press", primaryMuscle: "shoulders", isStrengthBottleneck: true }
          ]
        : undefined,
      formattedTimestamp: m.ts,
      pinnedExerciseNotes: "Offline cached workout preview.",
      hardwareStepInGymUnit: step,
      quantizedDisplayLoad: dispVal && wtKg ? { value: dispVal, unit: gym.unitSystem, weightKg: wtKg } : null,
      customDraft: isCustom
        ? {
            exercise: {
              title: finalName,
              equipment_category: useDb ? "dumbbell" : m.cat,
              muscle_group: m.muscle,
              other_muscles: []
            }
          }
        : null,
      gymSwapApplied: swap,
      setsWrite: Array.from({ length: m.sets }, () =>
        m.dur
          ? { type: "normal", weight_kg: null, reps: null, duration_seconds: m.dur, rep_range: null }
          : {
              type: "normal",
              weight_kg: wtKg,
              reps: m.reps?.[0] ?? 10,
              duration_seconds: null,
              rep_range: m.reps ? { start: m.reps[0], end: m.reps[1] } : null
            }
      )
    };
  });

  const routineTitle =
    params.customRoutineTitle?.trim() ||
    params.existingExtract?.routineTitle ||
    chosen?.title ||
    `${(params.focus ?? "Upper").toUpperCase()} (${params.durationMinutes ?? 45}m)`;

  return {
    aiSource: (chosen ? "sample_cache" : "parsed_text") as "sample_cache" | "parsed_text",
    extract: params.existingExtract
      ? {
          ...params.existingExtract,
          routineTitle
        }
      : {
          routineTitle,
          movements: moveDefs.map((m, idx) => ({
            orderIndex: idx,
            rawName: m.rawName,
            workingSets: m.sets,
            repRange: m.reps ? { start: m.reps[0], end: m.reps[1] } : null,
            durationSeconds: m.dur,
            exerciseType: m.dur ? "duration" : "weight_reps",
            requiredEquipmentCategory: m.cat,
            specificHardwareTag: m.tag,
            primaryMuscle: m.muscle,
            secondaryMuscles: [],
            isChainedComplex: Boolean(m.complex),
            prescribedLoad: m.lb ? { value: m.lb, unit: "lb" as const } : null
          }))
        },
    plan: {
      gymProfileId: gym.id,
      gymProfileName: gym.name,
      existingCustomCount: 0,
      newCustomMintCount,
      slots: slots.map(({ setsWrite: _s, ...rest }) => rest),
      hevyPostRoutinePayload: {
        routine: {
          title: routineTitle,
          notes: "Offline cached workout preview.",
          exercises: slots.map((s) => ({
            exercise_template_id: `offline-${s.slotIndex}`,
            notes: s.pinnedExerciseNotes,
            sets: s.setsWrite
          }))
        }
      }
    }
  };
}
