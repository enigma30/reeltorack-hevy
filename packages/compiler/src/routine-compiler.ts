import {
  BRAND,
  CompiledExerciseSlot,
  CompiledRoutinePlan,
  CreateCustomExerciseRequestBody,
  GymProfile,
  HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
  HevyExerciseTemplate,
  HevyRoutineExerciseWrite,
  HevyRoutineSetWrite,
  PostRoutinesRequestBody,
  VideoWorkoutExtract
} from "@reeltorack/shared";
import { mergeTemplateCatalogs } from "./catalog-seed.js";
import { adaptMovementForGym } from "./gym-adapter.js";
import { matchMovementToCatalog } from "./matcher.js";

const LB_TO_KG = 0.45359237;
const KG_TO_LB = 2.20462262;

export function extractYoutubeIdFromUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    let candidate: string | null = null;
    if (host === "youtu.be") {
      candidate = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (host.endsWith("youtube.com")) {
      if (parsed.pathname.startsWith("/shorts/") || parsed.pathname.startsWith("/embed/")) {
        candidate = parsed.pathname.split("/").filter(Boolean)[1] ?? null;
      } else {
        candidate = parsed.searchParams.get("v");
      }
    }
    return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function buildYoutubeTimestampDeepLink(
  sourceUrl: string | null | undefined,
  seconds: number | null | undefined
): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const videoId = extractYoutubeIdFromUrl(sourceUrl);
  if (!videoId) return null;
  return `https://youtu.be/${videoId}?t=${Math.floor(seconds)}`;
}

export function formatVideoTimestamp(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function resolveHardwareStepInGymUnit(
  equipmentCategory: string,
  specificTag: string,
  gym: GymProfile
): number {
  if (specificTag === "dual_adjustable_cable" || specificTag === "lat_pulldown_station" || specificTag === "seated_row_cable") {
    return gym.increments.cableHasAddOnMicroWeight
      ? gym.increments.cableStackStep / 2
      : gym.increments.cableStackStep;
  }
  if (equipmentCategory === "dumbbell") return gym.increments.dumbbellStep;
  if (equipmentCategory === "barbell") return gym.increments.barbellMinPlatePair;
  if (equipmentCategory === "machine") return gym.increments.machineStackStep;
  return gym.unitSystem === "lb" ? 5 : 2.5;
}

function quantizePrescribedLoad(
  prescribed: { value: number; unit: "lb" | "kg" } | null | undefined,
  stepInGymUnit: number,
  equipmentCategory: string,
  gym: GymProfile
): { value: number; unit: "lb" | "kg"; weightKg: number } | null {
  if (!prescribed || prescribed.value <= 0) return null;
  const rawInGymUnit =
    prescribed.unit === gym.unitSystem
      ? prescribed.value
      : gym.unitSystem === "lb"
        ? prescribed.value * KG_TO_LB
        : prescribed.value * LB_TO_KG;

  const minVal =
    equipmentCategory === "barbell" ? (gym.unitSystem === "lb" ? 45 : 20) : stepInGymUnit;
  const maxVal =
    equipmentCategory === "dumbbell" && gym.increments.dumbbellMax > 0
      ? gym.increments.dumbbellMax
      : 2000;

  let snapped = Math.round(rawInGymUnit / stepInGymUnit) * stepInGymUnit;
  snapped = Math.max(minVal, Math.min(maxVal, Number(snapped.toFixed(2))));

  const weightKg =
    gym.unitSystem === "kg"
      ? Number(snapped.toFixed(2))
      : Number((snapped * LB_TO_KG).toFixed(2));

  return {
    value: snapped,
    unit: gym.unitSystem,
    weightKg
  };
}

export interface CompileRoutineOptions {
  liveTemplates?: readonly HevyExerciseTemplate[] | null;
  isHevyPro?: boolean;
  folderId?: number | null;
  /** Per-slot resolution override from user UI toggle ("CUSTOM_MINT" | "NATIVE_FALLBACK") */
  slotResolutionOverrides?: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
  /** Slot indices where user clicked "Keep Original Hardware Anyway" */
  skipGymAdaptationSlots?: readonly number[];
  /** Map of custom exercise title (lowercase) -> created Hevy template ID after POST /v1/exercise_templates */
  mintedCustomTemplateIds?: Record<string, string>;
  /** Use concise mobile-friendly titles for routines & custom exercises (default: true) */
  useShortNames?: boolean;
  /** Explicit user-edited routine title override */
  customRoutineTitle?: string | null;
  /** Per-slot custom exercise title overrides edited inline by the user */
  customExerciseTitles?: Record<number, string>;
}

/**
 * Generates a concise mobile-friendly Hevy Routine title (<= 30 chars, e.g. "Push & Arms", "Comp - BB DL/Clean/OHP")
 * instead of verbose 80-char YouTube titles.
 */
export function formatShortRoutineTitle(
  rawTitle: string,
  gym: GymProfile,
  swapCount: number
): string {
  let clean = rawTitle
    .split("|")[0]!
    .replace(/#[A-Za-z0-9_]+/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\b\d+\s*[x×]\s*\d+(?:\s*[-–]\s*\d+)?\b/gi, "")
    .replace(/^(Science-Based|Saved IG Reel:|Uploaded Reel:|YouTube Short:)\s*/i, "")
    .replace(/\b(Workout|Exercise Demo|Demo|Tutorial|Breakdown|Routine|Explained)\b/gi, "")
    .replace(/\bKettlebell\b/gi, "KB")
    .replace(/\bDumbbell\b/gi, "DB")
    .replace(/\bBarbell\b/gi, "BB")
    .replace(/\bHypertrophy\b/gi, "Hyp")
    .replace(/\bConditioning\b/gi, "Cond")
    .replace(/\bShoulder to Overhead\b/gi, "OHP")
    .replace(/\bOverhead Press\b/gi, "OHP")
    .replace(/\bHang Power Clean\b/gi, "Clean")
    .replace(/\bPower Clean\b/gi, "Clean")
    .replace(/\bHang Clean\b/gi, "Clean")
    .replace(/\bDeadlift\b/gi, "DL")
    .replace(/\s+[+&-]\s+/g, " + ")
    .replace(/[:!]+/g, " -")
    .replace(/\s+/g, " ")
    .replace(/[\s-]+$/, "")
    .trim();

  if (!clean) clean = "R2R Session";
  if (clean.length > 28) {
    clean = clean.slice(0, 28).replace(/[\s+,-]+$/, "").trim();
  }

  if (swapCount > 0) {
    const shortGymTag = gym.id.includes("hotel")
      ? " [Hotel]"
      : gym.id.includes("home")
        ? " [Home]"
        : "";
    if (shortGymTag && clean.length + shortGymTag.length <= 34) {
      clean = `${clean}${shortGymTag}`;
    }
  }
  return clean;
}

/**
 * Deterministic end-to-end compiler:
 * VideoWorkoutExtract + GymProfile -> CompiledRoutinePlan (Hevy Routines + Custom Templates).
 */
export function compileWorkoutToHevyPlan(
  extract: VideoWorkoutExtract,
  gym: GymProfile,
  options: CompileRoutineOptions = {}
): CompiledRoutinePlan {
  const catalog = mergeTemplateCatalogs(options.liveTemplates);
  const existingCustomCount = catalog.filter((t) => t.is_custom).length;
  const skipSet = new Set(options.skipGymAdaptationSlots ?? []);

  let runningCustomMints = 0;
  const slots: CompiledExerciseSlot[] = [];
  const customPayloadsByTitle = new Map<string, CreateCustomExerciseRequestBody>();
  const hevyExercises: HevyRoutineExerciseWrite[] = [];

  const sortedMovements = [...extract.movements].sort((a, b) => a.orderIndex - b.orderIndex);

  // Pre-pass: collect adapted movements and reserve all NATIVE_MATCH template IDs so NATIVE_FALLBACK
  // slots automatically select a distinct exercise in the same muscle group instead of duplicating an adjacent slot!
  const adaptedPerSlot = sortedMovements.map((rawMovement, idx) =>
    skipSet.has(idx)
      ? { rawMovement, adaptedMovement: rawMovement, swapApplied: null }
      : { rawMovement, ...adaptMovementForGym(rawMovement, gym) }
  );

  const reservedNativeIds = new Set<string>();
  for (let i = 0; i < adaptedPerSlot.length; i++) {
    const preMatch = matchMovementToCatalog(adaptedPerSlot[i]!.adaptedMovement, catalog, {
      useShortNames: options.useShortNames ?? true
    });
    if (preMatch.isNativeMatch && !options.slotResolutionOverrides?.[i] && preMatch.bestTemplate) {
      reservedNativeIds.add(preMatch.bestTemplate.id);
    }
  }

  const usedTemplateIds = new Set<string>();

  for (let i = 0; i < adaptedPerSlot.length; i++) {
    const { rawMovement, adaptedMovement, swapApplied } = adaptedPerSlot[i]!;

    const match = matchMovementToCatalog(adaptedMovement, catalog, {
      useShortNames: options.useShortNames ?? true,
      excludeFallbackTemplateIds: new Set([...reservedNativeIds, ...usedTemplateIds])
    });
    if (match.fallbackNativeTemplate) {
      reservedNativeIds.add(match.fallbackNativeTemplate.id);
    }
    const userOverride = options.slotResolutionOverrides?.[i];

    let resolution: "NATIVE_MATCH" | "CUSTOM_MINT" | "NATIVE_FALLBACK";
    if (match.isNativeMatch && !userOverride) {
      resolution = "NATIVE_MATCH";
    } else if (userOverride) {
      resolution = userOverride;
    } else {
      const withinFreeCap =
        Boolean(options.isHevyPro) ||
        existingCustomCount + runningCustomMints + 1 <= HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT;
      resolution = withinFreeCap ? "CUSTOM_MINT" : "NATIVE_FALLBACK";
    }

    // Prevent post-adaptation duplicate native template collisions (e.g. 2 disabled-cable slots both adapting to Triceps Extension)
    let resolvedNativeTemplate: HevyExerciseTemplate | null =
      resolution === "NATIVE_MATCH"
        ? match.bestTemplate
        : resolution === "NATIVE_FALLBACK"
          ? (match.fallbackNativeTemplate ?? match.bestTemplate)
          : null;

    if (
      resolvedNativeTemplate &&
      usedTemplateIds.has(resolvedNativeTemplate.id) &&
      !options.customExerciseTitles?.[i]
    ) {
      const alt = catalog.find(
        (t) =>
          !t.is_custom &&
          !usedTemplateIds.has(t.id) &&
          t.primary_muscle_group === adaptedMovement.primaryMuscle &&
          (t.equipment === "none" ||
            (gym.availableCategories.includes(t.equipment) &&
              (t.equipment !== "machine" ||
                gym.specificHardware.dual_adjustable_cable ||
                gym.specificHardware.pec_deck_fly ||
                gym.specificHardware.leg_press ||
                gym.specificHardware.leg_extension_curl) &&
              (t.equipment !== "barbell" || gym.specificHardware.barbell_olympic) &&
              (gym.specificHardware.adjustable_bench ||
                !/\b(bench|incline|skullcrusher|pullover|chest fly \(dumbbell\))\b/i.test(t.title))))
      );
      if (alt) {
        resolvedNativeTemplate = alt;
      }
    }
    if (resolvedNativeTemplate) {
      usedTemplateIds.add(resolvedNativeTemplate.id);
    }

    const userCustomExTitle = options.customExerciseTitles?.[i]?.trim();
    const effectiveDraft =
      userCustomExTitle && match.customDraft
        ? {
            exercise: {
              ...match.customDraft.exercise,
              title: userCustomExTitle.slice(0, 120)
            }
          }
        : match.customDraft;

    if (resolution === "CUSTOM_MINT") {
      const key = effectiveDraft.exercise.title.trim().toLowerCase();
      if (!customPayloadsByTitle.has(key)) {
        runningCustomMints += 1;
        customPayloadsByTitle.set(key, effectiveDraft);
      }
    }

    const formattedTimestamp = formatVideoTimestamp(rawMovement.timestampStartSec);
    const stepInGymUnit = resolveHardwareStepInGymUnit(
      adaptedMovement.requiredEquipmentCategory,
      adaptedMovement.specificHardwareTag,
      gym
    );
    const quantizedLoad = quantizePrescribedLoad(
      adaptedMovement.prescribedLoad,
      stepInGymUnit,
      adaptedMovement.requiredEquipmentCategory,
      gym
    );

    const noteParts: string[] = [];
    const ytDeepLink = buildYoutubeTimestampDeepLink(
      extract.sourceUrl,
      rawMovement.timestampStartSec
    );
    if (formattedTimestamp) {
      noteParts.push(ytDeepLink ? `🎥 ${formattedTimestamp} (${ytDeepLink})` : `🎥 ${formattedTimestamp}`);
    }
    if (resolution === "NATIVE_FALLBACK") {
      noteParts.push(`[Custom Variant: ${adaptedMovement.rawName}]`);
    }
    if (swapApplied) {
      noteParts.push(`[${gym.name} Swap from ${rawMovement.rawName}]`);
    }
    if (adaptedMovement.isChainedComplex && adaptedMovement.complexPhases?.length) {
      const chain = adaptedMovement.complexPhases.map((p) => p.phaseName).join(" → ");
      noteParts.push(`[Complex: ${chain}]`);
    }
    if (adaptedMovement.coachingCue) {
      noteParts.push(adaptedMovement.coachingCue);
    }
    const pinnedExerciseNotes = noteParts.join(" — ").slice(0, 950);

    // Determine exercise_template_id for Hevy POST /v1/routines
    const customTitleKey = effectiveDraft.exercise.title.trim().toLowerCase();
    const mintedId = options.mintedCustomTemplateIds?.[customTitleKey];
    const templateId =
      resolution === "CUSTOM_MINT"
        ? (mintedId ?? `PENDING_CUSTOM:${effectiveDraft.exercise.title}`)
        : (resolvedNativeTemplate?.id ?? match.bestTemplate?.id ?? "PENDING_TEMPLATE");

    const finalDisplayName =
      resolution === "CUSTOM_MINT"
        ? effectiveDraft.exercise.title
        : (resolvedNativeTemplate?.title ?? adaptedMovement.rawName);

    const sets: HevyRoutineSetWrite[] = [];
    const defaultReps = adaptedMovement.repRange
      ? Math.round((adaptedMovement.repRange.start + adaptedMovement.repRange.end) / 2)
      : null;

    for (let w = 0; w < adaptedMovement.warmupSets; w++) {
      const warmupKg = quantizedLoad ? Number((quantizedLoad.weightKg * 0.6).toFixed(2)) : null;
      sets.push({
        type: "warmup",
        weight_kg: warmupKg,
        reps: adaptedMovement.repRange?.start ?? defaultReps,
        distance_meters: null,
        duration_seconds: adaptedMovement.durationSeconds,
        custom_metric: null,
        rep_range: null
      });
    }

    for (let s = 0; s < adaptedMovement.workingSets; s++) {
      sets.push({
        type: "normal",
        weight_kg: quantizedLoad ? quantizedLoad.weightKg : null,
        reps: adaptedMovement.durationSeconds ? null : (adaptedMovement.repRange?.start ?? defaultReps),
        distance_meters: null,
        duration_seconds: adaptedMovement.durationSeconds,
        custom_metric: null,
        rep_range: adaptedMovement.durationSeconds ? null : adaptedMovement.repRange
      });
    }

    hevyExercises.push({
      exercise_template_id: templateId,
      superset_id: adaptedMovement.supersetGroup,
      rest_seconds: adaptedMovement.restSeconds,
      notes: pinnedExerciseNotes || null,
      sets
    });

    slots.push({
      slotIndex: i,
      originalMovementName: rawMovement.rawName,
      finalDisplayName,
      resolution,
      matchScore: match.score,
      confidence: adaptedMovement.confidence ?? 0.9,
      lowConfidenceReview:
        (adaptedMovement.confidence ?? 0.9) < 0.75 ||
        (resolution === "NATIVE_MATCH" && match.score < 0.86),
      reusesExistingCustom: Boolean(resolvedNativeTemplate?.is_custom),
      isChainedComplex: Boolean(adaptedMovement.isChainedComplex),
      complexPhases: adaptedMovement.complexPhases,
      supersetGroup: adaptedMovement.supersetGroup ?? null,
      matchedTemplate: resolution === "NATIVE_MATCH" ? resolvedNativeTemplate : null,
      fallbackNativeTemplate:
        resolution === "NATIVE_FALLBACK" ? resolvedNativeTemplate : match.fallbackNativeTemplate,
      customDraft: resolution === "NATIVE_MATCH" ? null : effectiveDraft,
      gymSwapApplied: swapApplied,
      formattedTimestamp,
      pinnedExerciseNotes,
      quantizedDisplayLoad: quantizedLoad,
      hardwareStepInGymUnit: stepInGymUnit,
      complexMultiplier:
        adaptedMovement.isChainedComplex && adaptedMovement.complexPhases?.length
          ? adaptedMovement.complexPhases.length
          : 1
    });
  }

  const swapCount = slots.filter((s) => s.gymSwapApplied !== null).length;
  const useShort = options.useShortNames ?? true;
  const trimmedCustomTitle = options.customRoutineTitle?.trim();
  const routineTitle = trimmedCustomTitle
    ? trimmedCustomTitle.slice(0, 135)
    : useShort
      ? formatShortRoutineTitle(extract.routineTitle, gym, swapCount)
      : `${extract.routineTitle}${swapCount > 0 ? ` (${gym.name})` : ""}`.slice(0, 135);
  const attribution = [
    `Compiled by ${BRAND.name}`,
    extract.creatorHandle ? `Creator: ${extract.creatorHandle}` : null,
    extract.sourceUrl ? `Source: ${extract.sourceUrl}` : null,
    `Gym Profile: ${gym.name}`
  ]
    .filter(Boolean)
    .join(" · ");

  const hevyPostRoutinePayload: PostRoutinesRequestBody = {
    routine: {
      title: routineTitle,
      folder_id: options.folderId ?? null,
      notes: attribution,
      exercises: hevyExercises
    }
  };

  const hevyCustomExercisePayloads = Array.from(customPayloadsByTitle.values());

  return {
    extract,
    gymProfileId: gym.id,
    gymProfileName: gym.name,
    existingCustomCount,
    newCustomMintCount: hevyCustomExercisePayloads.length,
    freeTierCustomCapWarning:
      !options.isHevyPro &&
      existingCustomCount + hevyCustomExercisePayloads.length >= HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
    slots,
    hevyPostRoutinePayload,
    hevyCustomExercisePayloads
  };
}
