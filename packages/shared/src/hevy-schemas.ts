import { z } from "zod";

/**
 * Verified against Hevy Public OpenAPI specification (api.hevyapp.com).
 * - Free Hevy accounts cap custom exercise templates at 7 (HTTP 403 exceeds-custom-exercise-limit).
 * - Free Hevy accounts cap saved routines at 4 (HTTP 403 routine-limit-exceeded).
 * - Both Free and Pro accounts cap routines/workouts at 150 total sets.
 */
export const HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT = 7;
export const HEVY_FREE_TIER_ROUTINE_LIMIT = 4;
export const HEVY_MAX_SETS_PER_ROUTINE = 150;

export const HevyMuscleGroupSchema = z.enum([
  "abdominals",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "calves",
  "glutes",
  "abductors",
  "adductors",
  "lats",
  "upper_back",
  "traps",
  "lower_back",
  "chest",
  "cardio",
  "neck",
  "full_body",
  "other"
]);
export type HevyMuscleGroup = z.infer<typeof HevyMuscleGroupSchema>;

/**
 * Note: "cable" is NOT a valid Hevy EquipmentCategory enum in OpenAPI.
 * Cable exercises map to "machine" (Hevy's native convention) or "other".
 */
export const HevyEquipmentCategorySchema = z.enum([
  "none",
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "plate",
  "resistance_band",
  "suspension",
  "other"
]);
export type HevyEquipmentCategory = z.infer<typeof HevyEquipmentCategorySchema>;

export function normalizeToHevyEquipmentCategory(raw: string): HevyEquipmentCategory {
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const parsed = HevyEquipmentCategorySchema.safeParse(cleaned);
  if (parsed.success) return parsed.data;
  if (cleaned.includes("cable") || cleaned.includes("pulley") || cleaned.includes("smith")) {
    return "machine";
  }
  if (cleaned.includes("ez") || cleaned.includes("trap_bar") || cleaned.includes("bar")) {
    return "barbell";
  }
  if (cleaned.includes("db")) return "dumbbell";
  if (cleaned.includes("kb")) return "kettlebell";
  if (cleaned.includes("band")) return "resistance_band";
  if (cleaned.includes("trx") || cleaned.includes("ring")) return "suspension";
  if (cleaned.includes("bodyweight") || cleaned === "bw") return "none";
  return "other";
}

export const HevyCustomExerciseTypeSchema = z.enum([
  "weight_reps",
  "reps_only",
  "bodyweight_reps",
  "bodyweight_assisted_reps",
  "duration",
  "weight_duration",
  "distance_duration",
  "short_distance_weight"
]);
export type HevyCustomExerciseType = z.infer<typeof HevyCustomExerciseTypeSchema>;

export const HevySetTypeSchema = z.enum(["warmup", "normal", "failure", "dropset"]);
export type HevySetType = z.infer<typeof HevySetTypeSchema>;

export const HevyExerciseTemplateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  type: z.string(),
  primary_muscle_group: HevyMuscleGroupSchema,
  secondary_muscle_groups: z.array(HevyMuscleGroupSchema).default([]),
  equipment: HevyEquipmentCategorySchema.default("other"),
  is_custom: z.boolean().default(false),
  thumbnail_url: z.string().nullable().optional()
});
export type HevyExerciseTemplate = z.infer<typeof HevyExerciseTemplateSchema>;

export const CreateCustomExerciseRequestSchema = z.object({
  exercise: z.object({
    title: z.string().trim().min(2).max(120),
    exercise_type: HevyCustomExerciseTypeSchema,
    equipment_category: HevyEquipmentCategorySchema,
    muscle_group: HevyMuscleGroupSchema,
    other_muscles: z.array(HevyMuscleGroupSchema).default([])
  })
});
export type CreateCustomExerciseRequestBody = z.infer<typeof CreateCustomExerciseRequestSchema>;

export const HevyRepRangeObjectSchema = z.object({
  start: z.number().int().positive().optional(),
  end: z.number().int().positive().optional()
});
export type HevyRepRangeObject = z.infer<typeof HevyRepRangeObjectSchema>;

export function normalizeHevyRepRange(val: unknown): HevyRepRangeObject | null {
  if (!val || typeof val !== "object") return null;
  const raw = val as { start?: unknown; end?: unknown };
  const start =
    typeof raw.start === "number" && Number.isFinite(raw.start) && raw.start > 0
      ? Math.round(raw.start)
      : undefined;
  const end =
    typeof raw.end === "number" && Number.isFinite(raw.end) && raw.end > 0
      ? Math.round(raw.end)
      : undefined;
  if (start === undefined && end === undefined) return null;
  return {
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {})
  };
}

export const HevyRepRangeSchema = z.preprocess(
  (val) => normalizeHevyRepRange(val),
  HevyRepRangeObjectSchema.nullable()
);

export const HevyRoutineSetWriteSchema = z.object({
  type: HevySetTypeSchema,
  weight_kg: z.number().nonnegative().nullable().default(null),
  reps: z.number().int().nonnegative().nullable().default(null),
  distance_meters: z.number().int().nonnegative().nullable().default(null),
  duration_seconds: z.number().int().nonnegative().nullable().default(null),
  custom_metric: z.number().nullable().default(null),
  rep_range: z
    .preprocess(
      (val) => normalizeHevyRepRange(val),
      HevyRepRangeObjectSchema.nullable()
    )
    .optional()
});
export type HevyRoutineSetWrite = z.infer<typeof HevyRoutineSetWriteSchema>;

/**
 * Live Hevy backend quirk on PUT /v1/routines/{routineId}:
 * Even though Hevy's OpenAPI spec marks PutRoutinesRequestSet.rep_range as `nullable: true`,
 * the live PUT validator rejects `"rep_range": null` with HTTP 400 `{"error":"Expected object, received null"}`.
 * On PUT requests, `rep_range` MUST be omitted completely whenever no range applies.
 */
export const HevyPutRoutineSetWriteSchema = z
  .object({
    type: HevySetTypeSchema,
    weight_kg: z.number().nonnegative().nullable().default(null),
    reps: z.number().int().nonnegative().nullable().default(null),
    distance_meters: z.number().int().nonnegative().nullable().default(null),
    duration_seconds: z.number().int().nonnegative().nullable().default(null),
    custom_metric: z.number().nullable().default(null),
    rep_range: z
      .preprocess(
        (val) => normalizeHevyRepRange(val) ?? undefined,
        HevyRepRangeObjectSchema.optional()
      )
      .optional()
  })
  .transform(({ rep_range, ...rest }) =>
    rep_range !== undefined ? { ...rest, rep_range } : rest
  );

export const HevyRoutineExerciseWriteSchema = z.object({
  exercise_template_id: z.string().min(1),
  superset_id: z.number().int().nullable().default(null),
  rest_seconds: z.number().int().min(0).max(900).nullable().default(90),
  notes: z.string().max(1000).nullable().default(null),
  sets: z.array(HevyRoutineSetWriteSchema).min(1)
});
export type HevyRoutineExerciseWrite = z.infer<typeof HevyRoutineExerciseWriteSchema>;

export const HevyPutRoutineExerciseWriteSchema = z.object({
  exercise_template_id: z.string().min(1),
  superset_id: z.number().int().nullable().default(null),
  rest_seconds: z.number().int().min(0).max(900).nullable().default(90),
  notes: z.string().max(1000).nullable().default(null),
  sets: z.array(HevyPutRoutineSetWriteSchema).min(1)
});

export const PostRoutinesRequestSchema = z.object({
  routine: z.object({
    title: z.string().trim().min(1).max(140),
    folder_id: z.number().int().nullable().default(null),
    notes: z.string().max(1500).optional().default(""),
    exercises: z.array(HevyRoutineExerciseWriteSchema).min(1)
  })
});
export type PostRoutinesRequestBody = z.infer<typeof PostRoutinesRequestSchema>;

/**
 * Important live Hevy API asymmetries on PUT /v1/routines/{routineId}:
 * 1. Does NOT accept folder_id (strip folder_id).
 * 2. Rejects `rep_range: null` with 400 `{"error":"Expected object, received null"}` (omit `rep_range` when null).
 */
export const PutRoutinesRequestSchema = z.object({
  routine: z.object({
    title: z.string().trim().min(1).max(140),
    notes: z.string().max(1500).nullable().default(null),
    exercises: z.array(HevyPutRoutineExerciseWriteSchema).min(1)
  })
});
export type PutRoutinesRequestBody = z.output<typeof PutRoutinesRequestSchema>;
export type PutRoutinesRequestInput = z.input<typeof PutRoutinesRequestSchema>;

export const PostRoutineFolderRequestSchema = z.object({
  routine_folder: z.object({
    title: z.string().trim().min(1).max(100)
  })
});

export const HevyLoggedSetSchema = z.object({
  index: z.number().int().nonnegative(),
  type: HevySetTypeSchema.catch("normal"),
  weight_kg: z.number().nullable().optional(),
  reps: z.number().int().nullable().optional(),
  distance_meters: z.number().nullable().optional(),
  duration_seconds: z.number().nullable().optional(),
  rpe: z.number().nullable().optional()
});
export type HevyLoggedSet = z.infer<typeof HevyLoggedSetSchema>;

export const HevyWorkoutExerciseSchema = z.object({
  index: z.number().int().nonnegative(),
  title: z.string(),
  notes: z.string().nullable().optional(),
  exercise_template_id: z.string(),
  superset_id: z.number().int().nullable().optional(),
  sets: z.array(HevyLoggedSetSchema)
});

export const HevyWorkoutSchema = z.object({
  id: z.string(),
  title: z.string(),
  routine_id: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  start_time: z.string(),
  end_time: z.string(),
  exercises: z.array(HevyWorkoutExerciseSchema)
});
export type HevyWorkout = z.infer<typeof HevyWorkoutSchema>;
