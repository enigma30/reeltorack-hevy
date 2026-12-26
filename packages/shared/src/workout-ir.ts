import { z } from "zod";
import {
  CreateCustomExerciseRequestSchema,
  HevyCustomExerciseTypeSchema,
  HevyEquipmentCategorySchema,
  HevyExerciseTemplateSchema,
  HevyMuscleGroupSchema,
  PostRoutinesRequestSchema
} from "./hevy-schemas.js";

export const MovementPatternSchema = z.enum([
  "horizontal_push",
  "vertical_push",
  "horizontal_pull",
  "vertical_pull",
  "knee_dominant",
  "hip_dominant",
  "elbow_flexion",
  "elbow_extension",
  "lateral_delt",
  "rear_delt",
  "calf",
  "core",
  "carry_or_complex"
]);
export type MovementPattern = z.infer<typeof MovementPatternSchema>;

export const ResistanceProfileSchema = z.enum([
  "lengthened_biased",
  "mid_range",
  "shortened_biased",
  "constant_cable"
]);
export type ResistanceProfile = z.infer<typeof ResistanceProfileSchema>;

export const SpecificHardwareTagSchema = z.enum([
  "barbell_olympic",
  "ez_curl_bar",
  "trap_bar",
  "smith_machine",
  "dual_adjustable_cable",
  "lat_pulldown_station",
  "seated_row_cable",
  "leg_press",
  "hack_or_pendulum_squat",
  "leg_extension_curl",
  "pec_deck_fly",
  "pullup_bar",
  "dip_bars",
  "adjustable_bench",
  "dumbbell",
  "kettlebell",
  "plate",
  "resistance_band",
  "bodyweight"
]);
export type SpecificHardwareTag = z.infer<typeof SpecificHardwareTagSchema>;

export const ComplexPhaseSchema = z.object({
  phaseName: z.string().min(1),
  primaryMuscle: HevyMuscleGroupSchema,
  isStrengthBottleneck: z.boolean()
});

export const AiSourceSchema = z.enum([
  "sample_cache",
  "url_cache",
  "user_key",
  "free_pool",
  "parsed_text"
]);
export type AiSource = z.infer<typeof AiSourceSchema>;

export const ExtractedMovementSchema = z.object({
  orderIndex: z.number().int().nonnegative(),
  rawName: z.string().min(2).max(120),
  canonicalAliases: z.array(z.string()).default([]),
  timestampStartSec: z.number().nonnegative().nullable().default(null),
  isChainedComplex: z.boolean().default(false),
  complexPhases: z.array(ComplexPhaseSchema).optional(),
  movementPattern: MovementPatternSchema,
  resistanceProfile: ResistanceProfileSchema.default("mid_range"),
  exerciseType: HevyCustomExerciseTypeSchema.default("weight_reps"),
  requiredEquipmentCategory: HevyEquipmentCategorySchema,
  specificHardwareTag: SpecificHardwareTagSchema,
  primaryMuscle: HevyMuscleGroupSchema,
  secondaryMuscles: z.array(HevyMuscleGroupSchema).default([]),
  supersetGroup: z.number().int().nullable().default(null),
  restSeconds: z.number().int().min(15).max(600).default(90),
  warmupSets: z.number().int().min(0).max(4).default(0),
  workingSets: z.number().int().min(1).max(8).default(3),
  repRange: z
    .object({
      start: z.number().int().min(1).max(100),
      end: z.number().int().min(1).max(100)
    })
    .nullable()
    .default({ start: 8, end: 12 }),
  durationSeconds: z.number().int().min(5).max(3600).nullable().default(null),
  prescribedLoad: z
    .object({
      value: z.number().positive(),
      unit: z.enum(["lb", "kg"])
    })
    .nullable()
    .optional()
    .default(null),
  confidence: z.number().min(0).max(1).optional(),
  coachingCue: z.string().max(260).default("")
});
export type ExtractedMovement = z.infer<typeof ExtractedMovementSchema>;

export const VideoWorkoutExtractSchema = z.object({
  sourcePlatform: z.enum(["youtube", "youtube_short", "instagram_reel", "tiktok", "upload", "demo"]),
  sourceUrl: z.string().nullable().default(null),
  videoTitle: z.string().min(2).max(160),
  creatorHandle: z.string().nullable().default(null),
  durationSec: z.number().nonnegative().nullable().default(null),
  processingModeUsed: z.enum(["static_1fps", "agentic_timeline", "demo_cached"]),
  routineTitle: z.string().min(2).max(120),
  routineSummary: z.string().max(400).default(""),
  estimatedMinutes: z.number().int().min(5).max(180).default(45),
  movements: z.array(ExtractedMovementSchema).min(1)
});
export type VideoWorkoutExtract = z.infer<typeof VideoWorkoutExtractSchema>;

export const GymProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(80),
  source: z.enum(["preset", "video_scan", "custom"]),
  unitSystem: z.enum(["lb", "kg"]),
  availableCategories: z.array(HevyEquipmentCategorySchema),
  specificHardware: z.object({
    barbell_olympic: z.boolean(),
    ez_curl_bar: z.boolean(),
    trap_bar: z.boolean(),
    smith_machine: z.boolean(),
    dual_adjustable_cable: z.boolean(),
    lat_pulldown_station: z.boolean(),
    seated_row_cable: z.boolean(),
    leg_press: z.boolean(),
    hack_or_pendulum_squat: z.boolean(),
    leg_extension_curl: z.boolean(),
    pec_deck_fly: z.boolean(),
    pullup_bar: z.boolean(),
    dip_bars: z.boolean(),
    adjustable_bench: z.boolean()
  }),
  increments: z.object({
    dumbbellMax: z.number().nonnegative(),
    dumbbellStep: z.number().positive(),
    cableStackStep: z.number().positive(),
    cableHasAddOnMicroWeight: z.boolean(),
    barbellMinPlatePair: z.number().positive(),
    machineStackStep: z.number().positive()
  }),
  scanNotes: z.array(z.string()).default([])
});
export type GymProfile = z.infer<typeof GymProfileSchema>;

export const CompiledExerciseSlotSchema = z.object({
  slotIndex: z.number().int().nonnegative(),
  originalMovementName: z.string(),
  finalDisplayName: z.string(),
  resolution: z.enum(["NATIVE_MATCH", "CUSTOM_MINT", "NATIVE_FALLBACK"]),
  matchScore: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1).default(0.9),
  lowConfidenceReview: z.boolean().default(false),
  reusesExistingCustom: z.boolean().default(false),
  isChainedComplex: z.boolean().default(false),
  complexPhases: z.array(ComplexPhaseSchema).optional(),
  supersetGroup: z.number().int().nullable().default(null),
  matchedTemplate: HevyExerciseTemplateSchema.nullable(),
  fallbackNativeTemplate: HevyExerciseTemplateSchema.nullable(),
  customDraft: CreateCustomExerciseRequestSchema.nullable(),
  gymSwapApplied: z
    .object({
      fromHardware: SpecificHardwareTagSchema,
      reason: z.string(),
      swappedMovementName: z.string()
    })
    .nullable()
    .default(null),
  formattedTimestamp: z.string().nullable(),
  pinnedExerciseNotes: z.string(),
  quantizedDisplayLoad: z
    .object({
      value: z.number(),
      unit: z.enum(["lb", "kg"]),
      weightKg: z.number()
    })
    .nullable(),
  hardwareStepInGymUnit: z.number().positive(),
  complexMultiplier: z.number().int().min(1).default(1)
});
export type CompiledExerciseSlot = z.infer<typeof CompiledExerciseSlotSchema>;

export const CompiledRoutinePlanSchema = z.object({
  extract: VideoWorkoutExtractSchema,
  gymProfileId: z.string(),
  gymProfileName: z.string(),
  existingCustomCount: z.number().int().nonnegative(),
  newCustomMintCount: z.number().int().nonnegative(),
  freeTierCustomCapWarning: z.boolean(),
  slots: z.array(CompiledExerciseSlotSchema).min(1),
  hevyPostRoutinePayload: PostRoutinesRequestSchema,
  hevyCustomExercisePayloads: z.array(CreateCustomExerciseRequestSchema)
});
export type CompiledRoutinePlan = z.infer<typeof CompiledRoutinePlanSchema>;
