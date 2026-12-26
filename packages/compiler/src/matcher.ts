import {
  CreateCustomExerciseRequestBody,
  ExtractedMovement,
  HevyEquipmentCategory,
  HevyExerciseTemplate,
  normalizeToHevyEquipmentCategory
} from "@reeltorack/shared";

export const NATIVE_MATCH_THRESHOLD = 0.82;

/**
 * Biomechanically distinct modifiers: if an extracted movement contains one of these
 * and the candidate Hevy template title does NOT, we veto a high native match so the move
 * is preserved as a Custom Exercise Candidate instead of collapsing into a generic lift.
 */
const SIGNATURE_BIOMECHANICS_MODIFIERS = [
  "katana",
  "bayesian",
  "meadows",
  "jefferson",
  "jm press",
  "lu raise",
  "zottman",
  "sissy",
  "pendulum",
  "bear complex",
  "man maker",
  "devil press",
  "around the world",
  "1.5 rep",
  "1.5-rep",
  "poliquin",
  "copenhagen",
  "nordic",
  "seal row",
  "helms row",
  "kelso",
  "y raise",
  "y-raise",
  "egyptian",
  "drag curl",
  "spider curl"
] as const;

const CANONICAL_SYNONYMS: Record<string, string> = {
  "incline db bench": "incline bench press (dumbbell)",
  "incline db press": "incline bench press (dumbbell)",
  "incline dumbbell press": "incline bench press (dumbbell)",
  "flat db press": "bench press (dumbbell)",
  "flat dumbbell bench press": "bench press (dumbbell)",
  "barbell bench": "bench press (barbell)",
  "bb bench press": "bench press (barbell)",
  "pec deck": "butterfly (pec deck)",
  "pec deck fly": "butterfly (pec deck)",
  "machine chest fly": "butterfly (pec deck)",
  "cable fly": "chest fly (cable)",
  "cable crossover": "chest fly (cable)",
  "db lateral raise": "lateral raise (dumbbell)",
  "dumbbell side lateral raise": "lateral raise (dumbbell)",
  "cable lateral raise": "lateral raise (cable)",
  "cable side raise": "lateral raise (cable)",
  "rope tricep pushdown": "triceps rope pushdown",
  "cable rope pushdown": "triceps rope pushdown",
  "tricep pushdown": "triceps pushdown",
  "cable overhead tricep extension": "overhead triceps extension (cable)",
  "cable rope overhead extension": "overhead triceps extension (cable)",
  "seated overhead dumbbell extension": "triceps extension (dumbbell)",
  "overhead db tricep extension": "triceps extension (dumbbell)",
  "ez bar skullcrusher": "skullcrusher (barbell)",
  "barbell skull crusher": "skullcrusher (barbell)",
  "db skullcrusher": "skullcrusher (dumbbell)",
  "ez bar curl": "ez bar biceps curl",
  "ez curl": "ez bar biceps curl",
  "cable rope curl": "bicep curl (cable)",
  "cable bicep curl": "bicep curl (cable)",
  "incline dumbbell curl": "incline curl (dumbbell)",
  "incline 45 degree dumbbell curl": "incline curl (dumbbell)",
  "db hammer curl": "hammer curl (dumbbell)",
  "lat pulldown": "lat pulldown (cable)",
  "seated cable row": "seated cable row - bar grip",
  "chest supported db row": "chest supported incline row (dumbbell)",
  "one arm db row": "dumbbell row",
  "barbell back squat": "squat (barbell)",
  "smith machine heel elevated squat": "squat (smith machine)",
  "smith squat": "squat (smith machine)",
  "heel elevated goblet squat": "goblet squat",
  "db goblet squat": "goblet squat",
  "barbell rdl": "romanian deadlift (barbell)",
  "db rdl": "romanian deadlift (dumbbell)",
  "dumbbell rdl": "romanian deadlift (dumbbell)",
  "single leg db rdl": "single leg romanian deadlift (dumbbell)",
  "rear delt cable fly": "rear delt reverse fly (cable)",
  "cross body cable rear delt fly": "rear delt reverse fly (cable)",
  "reverse pec deck": "rear delt reverse fly (machine)",
  "rear delt db fly": "rear delt reverse fly (dumbbell)"
};

const STOP_WORDS = new Set(["the", "with", "and", "for", "on", "to", "a", "an", "of"]);
const GENERIC_LIFT_TOKENS = new Set([
  "press",
  "curl",
  "extension",
  "raise",
  "row",
  "squat",
  "fly",
  "deadlift",
  "pull",
  "barbell",
  "dumbbell",
  "cable",
  "machine"
]);

export function normalizeExerciseString(input: string): string {
  return input
    .toLowerCase()
    .replace(/\bez[-\s]?bar\b/g, "ez bar")
    .replace(/\bdb\b/g, "dumbbell")
    .replace(/\bbb\b/g, "barbell")
    .replace(/\bkb\b/g, "kettlebell")
    .replace(/\brdl\b/g, "romanian deadlift")
    .replace(/\bohp\b/g, "overhead press")
    .replace(/\btricep\b/g, "triceps")
    .replace(/\bbiceps\b/g, "bicep")
    .replace(/[()[\],/+-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(norm: string): string[] {
  return norm.split(" ").filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok));
}

function tokenWeight(token: string): number {
  return GENERIC_LIFT_TOKENS.has(token) ? 0.6 : 1.35;
}

function weightedTokenJaccard(aNorm: string, bNorm: string): number {
  const aTokens = new Set(tokenize(aNorm));
  const bTokens = new Set(tokenize(bNorm));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;

  const union = new Set([...aTokens, ...bTokens]);
  let interWeight = 0;
  let unionWeight = 0;
  for (const tok of union) {
    const w = tokenWeight(tok);
    unionWeight += w;
    if (aTokens.has(tok) && bTokens.has(tok)) {
      interWeight += w;
    }
  }
  return unionWeight === 0 ? 0 : interWeight / unionWeight;
}

function hasUnmatchedSignatureModifier(rawLower: string, templateTitleLower: string): boolean {
  for (const mod of SIGNATURE_BIOMECHANICS_MODIFIERS) {
    if (rawLower.includes(mod) && !templateTitleLower.includes(mod)) {
      return true;
    }
  }
  return false;
}

function equipmentSimilarity(a: HevyEquipmentCategory, b: HevyEquipmentCategory): number {
  if (a === b) return 1.0;
  const freeWeights = new Set<HevyEquipmentCategory>(["barbell", "dumbbell", "kettlebell", "plate"]);
  if (freeWeights.has(a) && freeWeights.has(b)) return 0.4;
  return 0.0;
}

export interface TemplateMatchResult {
  isNativeMatch: boolean;
  score: number;
  bestTemplate: HevyExerciseTemplate | null;
  fallbackNativeTemplate: HevyExerciseTemplate | null;
  customDraft: CreateCustomExerciseRequestBody;
}

function equipmentShortPrefix(cat: HevyEquipmentCategory): string {
  switch (cat) {
    case "barbell":
      return "BB";
    case "dumbbell":
      return "DB";
    case "kettlebell":
      return "KB";
    case "plate":
      return "Plate";
    case "machine":
      return "Cable";
    case "resistance_band":
      return "Band";
    default:
      return "";
  }
}

function shortenPhaseToken(phaseName: string): string {
  const lower = phaseName.trim().toLowerCase();
  if (lower.includes("romanian deadlift") || /\brdl\b/.test(lower)) return "RDL";
  if (lower.includes("deadlift") || /\bdl\b/.test(lower)) return "DL";
  if (lower.includes("hang") && lower.includes("clean")) return "H.Clean";
  if (lower.includes("clean")) return "Clean";
  if (
    lower.includes("shoulder to overhead") ||
    lower.includes("s2oh") ||
    lower.includes("overhead press") ||
    lower.includes("military press") ||
    lower.includes("push press") ||
    lower.includes("push jerk") ||
    /\bohp\b/.test(lower)
  ) {
    return "OHP";
  }
  if (lower.includes("thruster")) return "Thruster";
  if (lower.includes("overhead squat")) return "OH Squat";
  if (lower.includes("front squat")) return "F.Squat";
  if (lower.includes("squat")) return "Squat";
  if (lower.includes("snatch")) return "Snatch";
  if (lower.includes("row")) return "Row";
  if (lower.includes("lunge")) return "Lunge";
  return phaseName.trim().slice(0, 12);
}

/**
 * Produces a concise mobile-friendly Hevy Custom Exercise title (<= 34 chars)
 * so compound flows like "Barbell Deadlift -> Hang Power Clean -> Shoulder to Overhead"
 * display cleanly as "BB DL -> H.Clean -> OHP" without truncating on phone screens.
 */
export function formatShortCustomExerciseTitle(movement: ExtractedMovement): string {
  const eq = normalizeToHevyEquipmentCategory(movement.requiredEquipmentCategory);
  const eqPrefix = equipmentShortPrefix(eq);
  const rawTrimmed = movement.rawName.trim();

  if (movement.isChainedComplex) {
    // Keep famous short named complexes or already-shortened prefixed chains intact
    if (
      (rawTrimmed.length <= 26 && /bear complex|man maker|devil press/i.test(rawTrimmed)) ||
      (rawTrimmed.length <= 32 && /^(DB|BB|KB)\s+/i.test(rawTrimmed) && /->|→/.test(rawTrimmed))
    ) {
      return rawTrimmed
        .replace(/^dumbbell\b/i, "DB")
        .replace(/^barbell\b/i, "BB")
        .replace(/^kettlebell\b/i, "KB")
        .replace(/\s*→\s*/g, " -> ")
        .trim();
    }
    if (movement.complexPhases && movement.complexPhases.length >= 2) {
      const phases = movement.complexPhases.map((p) => shortenPhaseToken(p.phaseName));
      const dedupedPhases = phases.filter((p, idx) => idx === 0 || p !== phases[idx - 1]);
      const chain = dedupedPhases.join(" -> ");
      const withPrefix = eqPrefix && !chain.toUpperCase().startsWith(eqPrefix.toUpperCase())
        ? `${eqPrefix} ${chain}`
        : chain;
      return withPrefix.slice(0, 36);
    }
  }

  // Keep existing concise custom names <= 30 chars untouched (preserves exact deduplication!)
  if (rawTrimmed.length <= 30 && !/shoulder catch|demonstration|tutorial/i.test(rawTrimmed)) {
    return rawTrimmed
      .replace(/^Kettlebell\s+/i, "KB ")
      .replace(/^Dumbbell\s+/i, "DB ")
      .replace(/^Barbell\s+/i, "BB ");
  }

  let shortened = rawTrimmed
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\bKettlebell\b/gi, "KB")
    .replace(/\bDumbbell\b/gi, "DB")
    .replace(/\bBarbell\b/gi, "BB")
    .replace(/\bOverhead Press\b/gi, "OHP")
    .replace(/\bShoulder to Overhead\b/gi, "OHP")
    .replace(/\bRomanian Deadlift\b/gi, "RDL")
    .replace(/\bDeadlift\b/gi, "DL")
    .replace(/\bExtension\b/gi, "Ext")
    .replace(/\bShoulder Catch\b/gi, "Catch")
    .replace(/\s+/g, " ")
    .trim();

  if (shortened.length > 36) {
    shortened = shortened.slice(0, 36).trim();
  }
  return shortened;
}

export function buildCustomExerciseDraft(
  movement: ExtractedMovement,
  options?: { overrideTitle?: string; useShortNames?: boolean }
): CreateCustomExerciseRequestBody {
  const equipmentCategory = normalizeToHevyEquipmentCategory(movement.requiredEquipmentCategory);
  const dedupedSecondary = Array.from(
    new Set(movement.secondaryMuscles.filter((m) => m !== movement.primaryMuscle))
  );
  const baseTitle =
    options?.overrideTitle ??
    (options?.useShortNames !== false
      ? formatShortCustomExerciseTitle(movement)
      : movement.rawName);
  return {
    exercise: {
      title: baseTitle.trim().slice(0, 120),
      exercise_type: movement.exerciseType,
      equipment_category: equipmentCategory,
      muscle_group: movement.primaryMuscle,
      other_muscles: dedupedSecondary
    }
  };
}

/**
 * Deterministic Native-First Hevy ExerciseTemplate Matcher (PROGRESSION.md Section 1).
 */
export function matchMovementToCatalog(
  movement: ExtractedMovement,
  catalog: readonly HevyExerciseTemplate[],
  options?: {
    useShortNames?: boolean;
    excludeFallbackTemplateIds?: ReadonlySet<string>;
  }
): TemplateMatchResult {
  const customDraft = buildCustomExerciseDraft(movement, {
    useShortNames: options?.useShortNames
  });
  if (catalog.length === 0) {
    return {
      isNativeMatch: false,
      score: 0,
      bestTemplate: null,
      fallbackNativeTemplate: null,
      customDraft
    };
  }

  const shortTitle = formatShortCustomExerciseTitle(movement);
  const candidatePhrases = [movement.rawName, shortTitle, ...movement.canonicalAliases];
  const rawLower = movement.rawName.toLowerCase();

  // Check if user already created an exact custom template with either full or short title (deduplication!)
  const normRaw = normalizeExerciseString(movement.rawName);
  const normShort = normalizeExerciseString(shortTitle);
  const normDraft = normalizeExerciseString(customDraft.exercise.title);
  const exactExisting = catalog.find((t) => {
    const nt = normalizeExerciseString(t.title);
    const titleMatches = nt === normRaw || nt === normShort || nt === normDraft;
    if (!titleMatches) return false;
    // Standing KB/Plate Around the World (core/shoulders) must NOT collapse into supine DB Around the World (chest)!
    if (
      rawLower.includes("around the world") &&
      t.primary_muscle_group === "chest" &&
      movement.primaryMuscle !== "chest"
    ) {
      return false;
    }
    return true;
  });
  if (exactExisting) {
    const officialFallback = exactExisting.is_custom
      ? (catalog.find(
          (t) =>
            !t.is_custom &&
            t.primary_muscle_group === movement.primaryMuscle &&
            !options?.excludeFallbackTemplateIds?.has(t.id)
        ) ?? exactExisting)
      : exactExisting;
    return {
      isNativeMatch: true,
      score: 1.0,
      bestTemplate: exactExisting,
      fallbackNativeTemplate: officialFallback,
      customDraft
    };
  }

  // Resolve curated synonym targets
  const synonymTargets = new Set<string>();
  for (const phrase of candidatePhrases) {
    const cleaned = phrase.trim().toLowerCase().replace(/\s+/g, " ");
    const mapped = CANONICAL_SYNONYMS[cleaned] ?? CANONICAL_SYNONYMS[normalizeExerciseString(phrase)];
    if (mapped) synonymTargets.add(normalizeExerciseString(mapped));
  }

  let bestTemplate: HevyExerciseTemplate | null = null;
  let bestScore = -1;
  let bestMuscleNativeFallback: HevyExerciseTemplate | null = null;
  let bestFallbackScore = -1;
  let bestDistinctMuscleFallback: HevyExerciseTemplate | null = null;
  let bestDistinctFallbackScore = -1;
  const excludedIds = options?.excludeFallbackTemplateIds;

  for (const template of catalog) {
    const tTitleLower = template.title.toLowerCase();
    const tNorm = normalizeExerciseString(template.title);

    // Exact synonym hit (unless vetoed by a signature modifier or chained complex)
    const veto = movement.isChainedComplex || hasUnmatchedSignatureModifier(rawLower, tTitleLower);

    if (!veto && synonymTargets.has(tNorm)) {
      return {
        isNativeMatch: true,
        score: 1.0,
        bestTemplate: template,
        fallbackNativeTemplate: template,
        customDraft
      };
    }

    let maxJaccard = 0;
    for (const phrase of candidatePhrases) {
      const pNorm = normalizeExerciseString(phrase);
      if (!veto && pNorm === tNorm && template.equipment === movement.requiredEquipmentCategory) {
        return {
          isNativeMatch: true,
          score: 1.0,
          bestTemplate: template,
          fallbackNativeTemplate: template,
          customDraft
        };
      }
      const j = weightedTokenJaccard(pNorm, tNorm);
      if (j > maxJaccard) maxJaccard = j;
    }

    if (veto && maxJaccard > 0.45) {
      maxJaccard = 0.45;
    }

    const muscleScore =
      template.primary_muscle_group === movement.primaryMuscle
        ? 1.0
        : movement.secondaryMuscles.includes(template.primary_muscle_group)
          ? 0.5
          : 0.0;

    const equipScore = equipmentSimilarity(movement.requiredEquipmentCategory, template.equipment);

    const composite = Number((0.45 * maxJaccard + 0.3 * muscleScore + 0.25 * equipScore).toFixed(4));

    if (composite > bestScore) {
      bestScore = composite;
      bestTemplate = template;
    }

    if (!template.is_custom && template.primary_muscle_group === movement.primaryMuscle) {
      if (composite > bestFallbackScore) {
        bestFallbackScore = composite;
        bestMuscleNativeFallback = template;
      }
      if (!excludedIds?.has(template.id) && composite > bestDistinctFallbackScore) {
        bestDistinctFallbackScore = composite;
        bestDistinctMuscleFallback = template;
      }
    }
  }

  const isNativeMatch = !movement.isChainedComplex && bestScore >= NATIVE_MATCH_THRESHOLD;

  return {
    isNativeMatch,
    score: Math.max(0, bestScore),
    bestTemplate,
    fallbackNativeTemplate:
      bestDistinctMuscleFallback ?? bestMuscleNativeFallback ?? bestTemplate,
    customDraft
  };
}
