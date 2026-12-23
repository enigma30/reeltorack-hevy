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

export function buildCustomExerciseDraft(
  movement: ExtractedMovement,
  overrideTitle?: string
): CreateCustomExerciseRequestBody {
  const equipmentCategory = normalizeToHevyEquipmentCategory(movement.requiredEquipmentCategory);
  const dedupedSecondary = Array.from(
    new Set(movement.secondaryMuscles.filter((m) => m !== movement.primaryMuscle))
  );
  return {
    exercise: {
      title: (overrideTitle ?? movement.rawName).trim().slice(0, 120),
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
  catalog: readonly HevyExerciseTemplate[]
): TemplateMatchResult {
  const customDraft = buildCustomExerciseDraft(movement);
  if (catalog.length === 0) {
    return {
      isNativeMatch: false,
      score: 0,
      bestTemplate: null,
      fallbackNativeTemplate: null,
      customDraft
    };
  }

  const candidatePhrases = [movement.rawName, ...movement.canonicalAliases];
  const rawLower = movement.rawName.toLowerCase();

  // Check if user already created an exact custom template with this title (deduplication!)
  const exactExisting = catalog.find(
    (t) => normalizeExerciseString(t.title) === normalizeExerciseString(movement.rawName)
  );
  if (exactExisting) {
    return {
      isNativeMatch: true,
      score: 1.0,
      bestTemplate: exactExisting,
      fallbackNativeTemplate: exactExisting,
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
    }
  }

  const isNativeMatch = !movement.isChainedComplex && bestScore >= NATIVE_MATCH_THRESHOLD;

  return {
    isNativeMatch,
    score: Math.max(0, bestScore),
    bestTemplate,
    fallbackNativeTemplate: bestMuscleNativeFallback ?? bestTemplate,
    customDraft
  };
}
