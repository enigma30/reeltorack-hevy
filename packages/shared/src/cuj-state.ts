import { GYM_PRESETS } from "./gym-presets.js";
import {
  HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
  HEVY_MAX_SETS_PER_ROUTINE
} from "./hevy-schemas.js";
import {
  AiSource,
  CompiledExerciseSlot,
  CompiledRoutinePlan,
  ExtractedMovement,
  GymProfile,
  VideoWorkoutExtract
} from "./workout-ir.js";

export type CujAiKeyMode = "mine" | "free_pool" | "off";
export type CujSyncMode = "create" | "append" | "replace";

export const DEFAULT_DRAFT_MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes

export interface DraftLifecycleCandidate {
  extract?: unknown;
  plan?: unknown;
  updatedAtMs?: number | null;
  savedAtIso?: string | null;
}

/**
 * T-044: Determines whether a persisted workout draft should be restored.
 * - Always restores unsaved drafts when returning directly from Hevy OAuth.
 * - On normal cold boot, only restores unsaved drafts younger than `maxAgeMs` (30m).
 * - Never restores drafts already saved to Hevy (`savedAtIso` present).
 */
export function shouldRestorePersistedDraft(params: {
  draft: DraftLifecycleCandidate | null | undefined;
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

/**
 * T-046: Staged progress messages for long-running multimodal imports and scans.
 */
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

/**
 * T-047: 4 quick first-run gym presets shown once inline on the first workout preview.
 */
export interface QuickGymPresetOption {
  id: "commercial" | "hotel" | "home" | "office";
  chipLabel: string;
  gymName: string;
  presetId: string;
  subtitleLb: string;
  subtitleKg: string;
}

export const QUICK_GYM_PRESET_OPTIONS: readonly QuickGymPresetOption[] = [
  {
    id: "commercial",
    chipLabel: "Commercial",
    gymName: "Commercial Gym",
    presetId: "commercial-full",
    subtitleLb: "16 of 16 stations",
    subtitleKg: "16 of 16 stations"
  },
  {
    id: "hotel",
    chipLabel: "Hotel",
    gymName: "Hotel Gym",
    presetId: "hotel-50lb-10stack",
    subtitleLb: "50 lb DBs + cable",
    subtitleKg: "25 kg DBs + cable"
  },
  {
    id: "home",
    chipLabel: "Home",
    gymName: "Home Gym",
    presetId: "garage-rack",
    subtitleLb: "Rack, barbell + DBs",
    subtitleKg: "Rack, barbell + DBs"
  },
  {
    id: "office",
    chipLabel: "Office",
    gymName: "Office Gym",
    presetId: "hotel-50lb-10stack",
    subtitleLb: "DBs + dual cable",
    subtitleKg: "DBs + dual cable"
  }
];

/**
 * T-048: Summarizes every gym equipment adaptation applied across a compiled workout preview.
 */
export interface GymAdaptationChangeItem {
  slotIndex: number;
  slotNumber: string;
  fromName: string;
  toName: string;
  reason: string;
}

export interface GymAdaptationSummary {
  gymName: string;
  changeCount: number;
  headline: string | null;
  changes: GymAdaptationChangeItem[];
}

function cleanArrowGlyphs(text: string): string {
  return text.replace(/\s*->\s*/g, " → ");
}

export function summarizeGymAdaptations(plan: {
  gymProfileName: string;
  slots: ReadonlyArray<{
    slotIndex: number;
    originalMovementName: string;
    finalDisplayName: string;
    gymSwapApplied?: {
      reason: string;
      swappedMovementName?: string;
    } | null;
  }>;
}): GymAdaptationSummary {
  const changes: GymAdaptationChangeItem[] = [];
  for (const slot of plan.slots) {
    if (!slot.gymSwapApplied) continue;
    changes.push({
      slotIndex: slot.slotIndex,
      slotNumber: String(slot.slotIndex + 1).padStart(2, "0"),
      fromName: cleanArrowGlyphs(slot.originalMovementName),
      toName: cleanArrowGlyphs(slot.finalDisplayName),
      reason: cleanArrowGlyphs(slot.gymSwapApplied.reason)
    });
  }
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

/**
 * T-049: Plain-language active gym chip label (replaces "12 off" jargon).
 */
export function formatGymStationsChip(
  gymName: string,
  enabledStations: number,
  totalStations = 16
): string {
  const safeEnabled = Math.max(0, Math.min(totalStations, Math.round(enabledStations)));
  return `${gymName} · ${safeEnabled} of ${totalStations} stations`;
}

/**
 * T-051: Self-repairs a saved `"mine"` AI key mode on boot when no personal key is stored,
 * preventing fresh or cleared sessions from getting stuck on an unchecked empty key mode.
 */
export function repairAiKeyModeOnBoot(
  savedMode: string | null | undefined,
  savedKey: string | null | undefined
): { mode: CujAiKeyMode; repairedFromEmptyMine: boolean } {
  const hasKey = Boolean(savedKey && savedKey.trim().length > 0);
  if (savedMode === "mine") {
    if (hasKey) {
      return { mode: "mine", repairedFromEmptyMine: false };
    }
    return { mode: "free_pool", repairedFromEmptyMine: true };
  }
  if (savedMode === "off") {
    return { mode: "off", repairedFromEmptyMine: false };
  }
  if (savedMode === "free_pool") {
    return { mode: "free_pool", repairedFromEmptyMine: false };
  }
  return { mode: hasKey ? "mine" : "free_pool", repairedFromEmptyMine: false };
}

/**
 * T-050: Accurate 4-step Setup & Guide checkmark resolver.
 */
export interface SetupChecklistInput {
  isConnected: boolean;
  gymConfirmedAt: string | null | undefined;
  keyMode: CujAiKeyMode;
  hasPersonalKey: boolean;
  keyCheckStatus?: "idle" | "checking" | "ok" | "invalid" | "quota";
  serverGeminiConfigured?: boolean;
  freePoolCooldown?: boolean;
  isNativeApp?: boolean;
  isNativeShareTargetApp?: boolean;
  isStandalonePwa?: boolean;
  hasReceivedShareIntent?: boolean;
}

export interface SetupChecklistResult {
  step1Connected: boolean;
  step2GymConfirmed: boolean;
  step3AiReady: boolean;
  step4ShareReady: boolean;
  completedCount: number;
  totalCount: 4;
  progressLabel: string;
}

export function resolveSetupChecklist(input: SetupChecklistInput): SetupChecklistResult {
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

/**
 * T-053: Cap-aware pre-flight summary lines shown inside the Save to Hevy sheet.
 */
export interface SavePreflightInput {
  title: string;
  moveCount: number;
  setCount: number;
  newCustomCount: number;
  existingCustomCount: number;
  customCap?: number;
  syncMode: CujSyncMode;
  existingRoutineCount: number;
  targetRoutine?: {
    title: string;
    exerciseCount: number;
    totalSets?: number;
  } | null;
  maxSetsPerRoutine?: number;
  alreadySaved?: boolean;
}

export interface SavePreflightSummary {
  headline: string;
  customLine: string;
  capWarningLine: string | null;
  duplicateWarningLine: string | null;
  exceedsSetCap: boolean;
}

export function buildSavePreflightSummary(input: SavePreflightInput): SavePreflightSummary {
  const customCap = input.customCap ?? HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT;
  const maxSets = input.maxSetsPerRoutine ?? HEVY_MAX_SETS_PER_ROUTINE;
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

/**
 * T-054: Maps API, auth, quota, and network failures to concrete 1-tap recovery actions.
 */
export type RecoveryActionKind =
  | "reconnect_hevy"
  | "open_ai_settings"
  | "paste_text"
  | "retry"
  | "none";

export interface ErrorRecoveryMapping {
  message: string;
  action: RecoveryActionKind;
  actionLabel?: string;
  secondaryAction?: "paste_text" | "open_ai_settings";
  secondaryActionLabel?: string;
}

export function mapErrorToRecoveryAction(params: {
  status?: number;
  reasonCode?: string;
  rawMessage?: string;
  isOffline?: boolean;
  canRetry?: boolean;
  allowPasteTextFallback?: boolean;
}): ErrorRecoveryMapping {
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

/**
 * T-056: Plain-language user-facing AI provenance labels ("Rack Sheet" -> "Workout preview", "Free pool" -> "Shared (free)").
 */
export function formatPlainAiSourceLabel(src: AiSource | null | undefined): string | null {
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

/**
 * T-057: Infers metric ("kg") vs imperial ("lb") default units from the device/browser locale on first run.
 * US, Liberia, and Myanmar default to "lb"; metric locales default to "kg".
 */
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

/**
 * T-055: Lightweight browser/mobile-safe offline fallback compiler for the 3 sample chips and Build Plan,
 * ensuring zero-network Airplane Mode still produces a real gym-adapted Workout preview.
 */
function lbToKg(lb: number): number {
  return Math.round(lb * 0.45359237 * 100) / 100;
}

function quantizeDisplayLoadForGym(
  baseLb: number | null,
  gym: GymProfile,
  isDumbbell: boolean
): { value: number; unit: "lb" | "kg"; weightKg: number } | null {
  if (!baseLb || baseLb <= 0) return null;
  const maxLb = isDumbbell && gym.increments.dumbbellMax > 0
    ? gym.unitSystem === "kg"
      ? gym.increments.dumbbellMax * 2.20462262
      : gym.increments.dumbbellMax
    : 400;
  const cappedLb = Math.min(baseLb, maxLb);
  if (gym.unitSystem === "kg") {
    const step = isDumbbell ? gym.increments.dumbbellStep || 2.5 : 2.5;
    const valKg = Math.max(step, Math.round((cappedLb * 0.45359237) / step) * step);
    return { value: valKg, unit: "kg", weightKg: valKg };
  }
  const step = isDumbbell ? gym.increments.dumbbellStep || 5 : 5;
  const valLb = Math.max(step, Math.round(cappedLb / step) * step);
  return { value: valLb, unit: "lb", weightKg: lbToKg(valLb) };
}

const OFFLINE_SAMPLE_BLUEPRINTS: Readonly<
  Record<string, { title: string; videoTitle: string; sourceUrl: string; movements: ExtractedMovement[] }>
> = {
  "sample-yt-bb-complex": {
    title: "BB Complex + Strength",
    videoTitle: "Barbell Complex: Deadlift + Hang Power Clean + Shoulder to Overhead",
    sourceUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ",
    movements: [
      {
        orderIndex: 0,
        rawName: "BB DL → H.Clean → OHP",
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
        secondaryMuscles: ["shoulders", "hamstrings", "upper_back"],
        supersetGroup: null,
        restSeconds: 150,
        warmupSets: 0,
        workingSets: 4,
        repRange: { start: 5, end: 5 },
        durationSeconds: null,
        prescribedLoad: { value: 95, unit: "lb" },
        confidence: 0.96,
        coachingCue: "1 rep = Deadlift + Hang Clean + Overhead Press unbroken; pace load by Overhead Press."
      },
      {
        orderIndex: 1,
        rawName: "Squat (Barbell)",
        canonicalAliases: [],
        timestampStartSec: 34,
        isChainedComplex: false,
        movementPattern: "knee_dominant",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "barbell_olympic",
        primaryMuscle: "quadriceps",
        secondaryMuscles: ["glutes"],
        supersetGroup: null,
        restSeconds: 120,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 6, end: 8 },
        durationSeconds: null,
        prescribedLoad: { value: 135, unit: "lb" },
        confidence: 0.92,
        coachingCue: "Keep elbows high and torso upright through full depth."
      },
      {
        orderIndex: 2,
        rawName: "Bent Over Row (Barbell)",
        canonicalAliases: [],
        timestampStartSec: 54,
        isChainedComplex: false,
        movementPattern: "horizontal_pull",
        resistanceProfile: "mid_range",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "barbell_olympic",
        primaryMuscle: "upper_back",
        secondaryMuscles: ["lats", "biceps"],
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 8, end: 10 },
        durationSeconds: null,
        prescribedLoad: { value: 115, unit: "lb" },
        confidence: 0.91,
        coachingCue: "Hinge 45 degrees with flat spine; pull cleanly to lower sternum."
      }
    ]
  },
  "sample-yt-hotel-push": {
    title: "Chest, Delts + Triceps",
    videoTitle: "Hotel gym workout. Shoulders & Chest",
    sourceUrl: "https://www.youtube.com/watch?v=awB4-B9zlqc",
    movements: [
      {
        orderIndex: 0,
        rawName: "Incline Bench Press (Dumbbell)",
        canonicalAliases: [],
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
        restSeconds: 120,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 8, end: 12 },
        durationSeconds: null,
        prescribedLoad: { value: 65, unit: "lb" },
        confidence: 0.95,
        coachingCue: "30-degree bench incline, 1-second pause at bottom stretch."
      },
      {
        orderIndex: 1,
        rawName: "Shoulder Press (Dumbbell)",
        canonicalAliases: [],
        timestampStartSec: 74,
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
        prescribedLoad: { value: 45, unit: "lb" },
        confidence: 0.94,
        coachingCue: "Press slightly in the scapular plane."
      },
      {
        orderIndex: 2,
        rawName: "Katana Cable Tricep Extension",
        canonicalAliases: [],
        timestampStartSec: 178,
        isChainedComplex: false,
        movementPattern: "elbow_extension",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "machine",
        specificHardwareTag: "dual_adjustable_cable",
        primaryMuscle: "triceps",
        secondaryMuscles: ["shoulders"],
        supersetGroup: 1,
        restSeconds: 75,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 14 },
        durationSeconds: null,
        prescribedLoad: { value: 30, unit: "lb" },
        confidence: 0.93,
        coachingCue: "Cross cables behind head for full overhead long-head stretch."
      },
      {
        orderIndex: 3,
        rawName: "EZ-Bar Skullcrusher",
        canonicalAliases: [],
        timestampStartSec: 220,
        isChainedComplex: false,
        movementPattern: "elbow_extension",
        resistanceProfile: "lengthened_biased",
        exerciseType: "weight_reps",
        requiredEquipmentCategory: "barbell",
        specificHardwareTag: "ez_curl_bar",
        primaryMuscle: "triceps",
        secondaryMuscles: [],
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: 3,
        repRange: { start: 10, end: 12 },
        durationSeconds: null,
        prescribedLoad: { value: 60, unit: "lb" },
        confidence: 0.71,
        coachingCue: "Keep upper arms angled slightly back behind crown of head."
      }
    ]
  },
  "sample-yt-kb-orbit": {
    title: "KB Core + Orbit Flow",
    videoTitle: "Kettlebell Around the World Exercise Explained",
    sourceUrl: "https://www.youtube.com/watch?v=N4mMVG8S5Kg",
    movements: [
      {
        orderIndex: 0,
        rawName: "KB Around the World",
        canonicalAliases: [],
        timestampStartSec: 14,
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
        prescribedLoad: { value: 25, unit: "lb" },
        confidence: 0.96,
        coachingCue: "Lock ribs over pelvis with zero hip sway."
      },
      {
        orderIndex: 1,
        rawName: "Plank",
        canonicalAliases: [],
        timestampStartSec: 118,
        isChainedComplex: false,
        movementPattern: "core",
        resistanceProfile: "mid_range",
        exerciseType: "duration",
        requiredEquipmentCategory: "none",
        specificHardwareTag: "bodyweight",
        primaryMuscle: "abdominals",
        secondaryMuscles: [],
        supersetGroup: null,
        restSeconds: 60,
        warmupSets: 0,
        workingSets: 3,
        repRange: null,
        durationSeconds: 60,
        prescribedLoad: null,
        confidence: 0.95,
        coachingCue: "Brace glutes and core tight."
      }
    ]
  }
};

export function buildOfflineWorkoutFallback(params: {
  sampleId?: string;
  existingExtract?: VideoWorkoutExtract | null;
  focus?: "push" | "pull" | "lower" | "upper" | "full_body" | "conditioning";
  durationMinutes?: 30 | 45 | 60;
  gym: GymProfile;
  customRoutineTitle?: string | null;
  customExerciseTitles?: Record<number, string>;
  skipGymAdaptationSlots?: readonly number[];
}): { extract: VideoWorkoutExtract; plan: CompiledRoutinePlan; aiSource: AiSource } {
  const { gym } = params;
  const skipSet = new Set<number>(params.skipGymAdaptationSlots ?? []);
  const hasBarbell = gym.specificHardware.barbell_olympic && gym.availableCategories.includes("barbell");
  const hasEzBar = gym.specificHardware.ez_curl_bar && gym.availableCategories.includes("barbell");
  const hasCables = gym.specificHardware.dual_adjustable_cable;
  const hasDb = gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0;
  const hasKb = gym.availableCategories.includes("kettlebell");

  const sample = params.sampleId ? OFFLINE_SAMPLE_BLUEPRINTS[params.sampleId] : undefined;
  const rawMovements: ExtractedMovement[] = params.existingExtract?.movements?.length
    ? params.existingExtract.movements
    : sample
      ? sample.movements
      : [
        {
          orderIndex: 0,
          rawName:
            params.focus === "lower"
              ? hasBarbell
                ? "Squat (Barbell)"
                : "Goblet Squat (Dumbbell)"
              : params.focus === "pull"
                ? hasBarbell
                  ? "Bent Over Row (Barbell)"
                  : "Single Arm Row (Dumbbell)"
                : hasDb
                  ? "Incline Bench Press (Dumbbell)"
                  : "Push Up",
          canonicalAliases: [],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern:
            params.focus === "lower"
              ? "knee_dominant"
              : params.focus === "pull"
                ? "horizontal_pull"
                : "horizontal_push",
          resistanceProfile: "mid_range",
          exerciseType: hasDb || hasBarbell ? "weight_reps" : "bodyweight_reps",
          requiredEquipmentCategory: hasBarbell && params.focus !== "push" ? "barbell" : hasDb ? "dumbbell" : "none",
          specificHardwareTag: hasBarbell && params.focus !== "push" ? "barbell_olympic" : hasDb ? "dumbbell" : "bodyweight",
          primaryMuscle:
            params.focus === "lower" ? "quadriceps" : params.focus === "pull" ? "upper_back" : "chest",
          secondaryMuscles: [],
          supersetGroup: null,
          restSeconds: 90,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 8, end: 12 },
          durationSeconds: null,
          prescribedLoad: hasDb || hasBarbell ? { value: 45, unit: "lb" } : null,
          confidence: 0.95,
          coachingCue: "Controlled tempo throughout full range of motion."
        },
        {
          orderIndex: 1,
          rawName: "Plank",
          canonicalAliases: [],
          timestampStartSec: null,
          isChainedComplex: false,
          movementPattern: "core",
          resistanceProfile: "mid_range",
          exerciseType: "duration",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "bodyweight",
          primaryMuscle: "abdominals",
          secondaryMuscles: [],
          supersetGroup: null,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: null,
          durationSeconds: 60,
          prescribedLoad: null,
          confidence: 0.95,
          coachingCue: "Brace core and glutes."
        }
      ];

  const extract: VideoWorkoutExtract = params.existingExtract
    ? {
        ...params.existingExtract,
        movements: rawMovements
      }
    : {
        sourcePlatform: sample ? "youtube" : "demo",
        sourceUrl: sample?.sourceUrl ?? null,
        videoTitle: sample?.videoTitle ?? `${gym.name} Offline Plan`,
        creatorHandle: null,
        durationSec: 120,
        processingModeUsed: "demo_cached",
        routineTitle:
          sample?.title ??
          `${(params.focus ?? "upper").replace("_", " ").toUpperCase()} (${params.durationMinutes ?? 45}m)`,
        routineSummary: "Offline cached workout preview.",
        estimatedMinutes: params.durationMinutes ?? 45,
        movements: rawMovements
      };
  const resolvedRoutineTitle = params.customRoutineTitle?.trim() || extract.routineTitle;

  let newCustomCount = 0;
  const customPayloads: CompiledRoutinePlan["hevyCustomExercisePayloads"] = [];
  const slots: CompiledExerciseSlot[] = rawMovements.map((m, idx) => {
    let finalName = params.customExerciseTitles?.[idx]?.trim() || m.rawName;
    let swap: CompiledExerciseSlot["gymSwapApplied"] = null;
    let useDb = m.requiredEquipmentCategory === "dumbbell";
    const skipAdapt = skipSet.has(idx);

    if (!skipAdapt && m.specificHardwareTag === "barbell_olympic" && !hasBarbell) {
      useDb = hasDb;
      finalName = m.isChainedComplex
        ? hasDb
          ? "DB RDL → H.Clean → OHP"
          : "Bodyweight Burpee Squat Flow"
        : m.movementPattern === "knee_dominant"
          ? hasDb
            ? "Goblet Squat (Dumbbell)"
            : "Bodyweight Squat"
          : hasDb
            ? "Chest Supported Row (Dumbbell)"
            : "Inverted Bodyweight Row";
      swap = {
        fromHardware: "barbell_olympic",
        reason: `Adapted for ${gym.name} (no Olympic barbell) → ${finalName}`,
        swappedMovementName: finalName
      };
    } else if (!skipAdapt && m.specificHardwareTag === "ez_curl_bar" && !hasEzBar) {
      useDb = hasDb;
      finalName = hasDb ? "Overhead Triceps Extension (Dumbbell)" : "Diamond Push Up";
      swap = {
        fromHardware: "ez_curl_bar",
        reason: `Adapted for ${gym.name} (no EZ-bar) → ${finalName}`,
        swappedMovementName: finalName
      };
    } else if (!skipAdapt && m.specificHardwareTag === "dual_adjustable_cable" && !hasCables) {
      useDb = hasDb;
      finalName = hasDb ? "Overhead Triceps Extension (Dumbbell)" : "Bench Dip";
      swap = {
        fromHardware: "dual_adjustable_cable",
        reason: `Adapted for ${gym.name} (no cable station) → ${finalName}`,
        swappedMovementName: finalName
      };
    } else if (!skipAdapt && m.specificHardwareTag === "kettlebell" && !hasKb) {
      useDb = hasDb;
      finalName = hasDb ? "Dumbbell Halo Orbit" : "Dead Bug";
      swap = {
        fromHardware: "kettlebell",
        reason: `Adapted for ${gym.name} (no kettlebell) → ${finalName}`,
        swappedMovementName: finalName
      };
    }
    if (params.customExerciseTitles?.[idx]?.trim()) {
      finalName = params.customExerciseTitles[idx]!.trim();
    }

    const isCustom = m.isChainedComplex || /katana|orbit/i.test(finalName);
    if (isCustom) newCustomCount += 1;
    const customDraft = isCustom
      ? {
          exercise: {
            title: finalName,
            exercise_type: m.exerciseType,
            equipment_category: (useDb ? "dumbbell" : m.requiredEquipmentCategory) as GymProfile["availableCategories"][number],
            muscle_group: m.primaryMuscle,
            other_muscles: m.secondaryMuscles
          }
        }
      : null;
    if (customDraft) customPayloads.push(customDraft);

    const prescribedLb =
      m.prescribedLoad?.value != null
        ? m.prescribedLoad.unit === "kg"
          ? m.prescribedLoad.value * 2.20462262
          : m.prescribedLoad.value
        : null;
    const qLoad = quantizeDisplayLoadForGym(prescribedLb, gym, useDb);
    const fmtTs =
      m.timestampStartSec != null
        ? `${String(Math.floor(m.timestampStartSec / 60)).padStart(2, "0")}:${String(
            m.timestampStartSec % 60
          ).padStart(2, "0")}`
        : null;

    return {
      slotIndex: idx,
      originalMovementName: m.rawName,
      finalDisplayName: finalName,
      resolution: isCustom ? "CUSTOM_MINT" : "NATIVE_MATCH",
      matchScore: isCustom ? 0.5 : 0.95,
      confidence: m.confidence ?? 0.92,
      lowConfidenceReview: (m.confidence ?? 0.92) < 0.75,
      reusesExistingCustom: false,
      isChainedComplex: m.isChainedComplex,
      complexPhases: m.complexPhases,
      supersetGroup: m.supersetGroup,
      matchedTemplate: isCustom
        ? null
        : {
            id: `offline-tpl-${idx}`,
            title: finalName,
            type: m.exerciseType,
            primary_muscle_group: m.primaryMuscle,
            secondary_muscle_groups: m.secondaryMuscles,
            equipment: useDb ? "dumbbell" : m.requiredEquipmentCategory,
            is_custom: false
          },
      fallbackNativeTemplate: null,
      customDraft,
      gymSwapApplied: swap,
      formattedTimestamp: fmtTs,
      pinnedExerciseNotes: m.coachingCue,
      quantizedDisplayLoad: qLoad,
      hardwareStepInGymUnit: gym.unitSystem === "kg" ? 2.5 : 5,
      complexMultiplier: m.isChainedComplex ? 3 : 1
    };
  });

  const plan: CompiledRoutinePlan = {
    extract,
    gymProfileId: gym.id,
    gymProfileName: gym.name,
    existingCustomCount: 0,
    newCustomMintCount: newCustomCount,
    freeTierCustomCapWarning: newCustomCount >= HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
    slots,
    hevyCustomExercisePayloads: customPayloads,
    hevyPostRoutinePayload: {
      routine: {
        title: resolvedRoutineTitle,
        folder_id: null,
        notes: extract.routineSummary,
        exercises: slots.map((s, idx) => {
          const mov = rawMovements[idx]!;
          return {
            exercise_template_id: s.matchedTemplate?.id ?? `custom-draft-${idx}`,
            superset_id: s.supersetGroup,
            rest_seconds: mov.restSeconds,
            notes: s.pinnedExerciseNotes,
            sets: Array.from({ length: mov.workingSets }, () =>
              mov.durationSeconds
                ? {
                    type: "normal" as const,
                    weight_kg: null,
                    reps: null,
                    rep_range: null,
                    distance_meters: null,
                    duration_seconds: mov.durationSeconds,
                    custom_metric: null
                  }
                : {
                    type: "normal" as const,
                    weight_kg: s.quantizedDisplayLoad?.weightKg ?? null,
                    reps: mov.repRange?.start ?? 10,
                    rep_range: mov.repRange
                      ? { start: mov.repRange.start, end: mov.repRange.end }
                      : null,
                    distance_meters: null,
                    duration_seconds: null,
                    custom_metric: null
                  }
            )
          };
        })
      }
    }
  };

  return {
    extract,
    plan,
    aiSource: sample ? "sample_cache" : "parsed_text"
  };
}

export function buildPresetGymForUnit(
  presetOptionId: QuickGymPresetOption["id"],
  unitSystem: "lb" | "kg",
  existingId?: string
): GymProfile {
  const opt =
    QUICK_GYM_PRESET_OPTIONS.find((o) => o.id === presetOptionId) ?? QUICK_GYM_PRESET_OPTIONS[0]!;
  const base = GYM_PRESETS.find((g) => g.id === opt.presetId) ?? GYM_PRESETS[0]!;
  const factor = unitSystem === "kg" ? 0.45359237 : 1;
  const dbStep = unitSystem === "kg" ? 2.5 : 5;
  const cableStep = unitSystem === "kg" ? 5 : 10;
  const rawMax = base.increments.dumbbellMax * factor;
  const snappedMax =
    unitSystem === "kg"
      ? rawMax <= 0
        ? 0
        : Math.max(15, Math.round(rawMax / 5) * 5)
      : base.increments.dumbbellMax;
  return {
    ...base,
    id: existingId ?? `gym-${opt.id}`,
    name: opt.gymName,
    source: "preset",
    unitSystem,
    availableCategories: [...base.availableCategories],
    specificHardware: { ...base.specificHardware },
    increments: {
      ...base.increments,
      dumbbellMax: snappedMax,
      dumbbellStep: dbStep,
      cableStackStep: cableStep,
      barbellMinPlatePair: dbStep,
      machineStackStep: cableStep
    },
    scanNotes: [...base.scanNotes]
  };
}
