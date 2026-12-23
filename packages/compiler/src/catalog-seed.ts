import { HevyExerciseTemplate } from "@reeltorack/shared";

/**
 * Curated canonical Hevy exercise template seed catalog for offline / preview compilation
 * and fallback matching. When a user connects Hevy OAuth, live GET /v1/exercise_templates
 * merges cleanly over this seed via mergeTemplateCatalogs().
 */
export const SEED_HEVY_TEMPLATES: readonly HevyExerciseTemplate[] = [
  // Chest
  { id: "79D0BB3A", title: "Bench Press (Barbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["triceps", "shoulders"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "3601968B", title: "Bench Press (Dumbbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["triceps", "shoulders"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "07B38369", title: "Incline Bench Press (Dumbbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders", "triceps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "50DFDFAB", title: "Incline Bench Press (Barbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders", "triceps"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "651F844C", title: "Chest Fly (Cable)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "12017185", title: "Chest Fly (Dumbbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "9DCE2D64", title: "Butterfly (Pec Deck)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "6FCD7755", title: "Chest Dip", type: "bodyweight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["triceps", "shoulders"], equipment: "none", is_custom: false, thumbnail_url: null },
  { id: "392887AA", title: "Push Up", type: "bodyweight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["triceps", "shoulders"], equipment: "none", is_custom: false, thumbnail_url: null },

  // Shoulders
  { id: "7B8D84E8", title: "Overhead Press (Barbell)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["triceps", "upper_back"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "6AC96645", title: "Shoulder Press (Dumbbell)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["triceps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "422B08F1", title: "Lateral Raise (Dumbbell)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["traps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "BE289E45", title: "Lateral Raise (Cable)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["traps"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "E5988A0A", title: "Rear Delt Reverse Fly (Dumbbell)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["upper_back", "traps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "C315DC2A", title: "Rear Delt Reverse Fly (Cable)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["upper_back", "traps"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "D8281C62", title: "Rear Delt Reverse Fly (Machine)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["upper_back", "traps"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "BE640BA0", title: "Face Pull", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["upper_back", "traps"], equipment: "machine", is_custom: false, thumbnail_url: null },

  // Triceps
  { id: "93A552C6", title: "Triceps Pushdown", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "94B7239B", title: "Triceps Rope Pushdown", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "B5EFBF9C", title: "Overhead Triceps Extension (Cable)", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "378F1F82", title: "Triceps Extension (Dumbbell)", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "875F585F", title: "Skullcrusher (Barbell)", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "68F8A292", title: "Skullcrusher (Dumbbell)", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "dumbbell", is_custom: false, thumbnail_url: null },

  // Biceps
  { id: "A5AC6449", title: "Bicep Curl (Barbell)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "01A35BF9", title: "EZ Bar Biceps Curl", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "37FCC2BB", title: "Bicep Curl (Dumbbell)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "7E3BC8B6", title: "Hammer Curl (Dumbbell)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "8BAB2735", title: "Incline Curl (Dumbbell)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "ADA8623C", title: "Bicep Curl (Cable)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "4F942934", title: "Preacher Curl (Machine)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: ["forearms"], equipment: "machine", is_custom: false, thumbnail_url: null },

  // Back / Lats / Upper Back
  { id: "6A6C31A5", title: "Lat Pulldown (Cable)", type: "weight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["biceps", "upper_back"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "1B2B1E7C", title: "Pull Up", type: "bodyweight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["biceps", "upper_back"], equipment: "none", is_custom: false, thumbnail_url: null },
  { id: "29083183", title: "Chin Up", type: "bodyweight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["biceps", "upper_back"], equipment: "none", is_custom: false, thumbnail_url: null },
  { id: "0393F233", title: "Seated Cable Row - Bar Grip", type: "weight_reps", primary_muscle_group: "upper_back", secondary_muscle_groups: ["lats", "biceps"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "55E6546F", title: "Bent Over Row (Barbell)", type: "weight_reps", primary_muscle_group: "upper_back", secondary_muscle_groups: ["lats", "biceps", "lower_back"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "F1E57334", title: "Dumbbell Row", type: "weight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["upper_back", "biceps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "914F3A96", title: "Chest Supported Incline Row (Dumbbell)", type: "weight_reps", primary_muscle_group: "upper_back", secondary_muscle_groups: ["lats", "biceps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "67280085", title: "Pullover (Dumbbell)", type: "weight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["chest", "triceps"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },

  // Legs — Quads, Hamstrings, Glutes, Calves
  { id: "D04AC939", title: "Squat (Barbell)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes", "hamstrings", "lower_back"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "DDCC3821", title: "Squat (Smith Machine)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes", "hamstrings"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "3D0C7C75", title: "Goblet Squat", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "B5D3A742", title: "Bulgarian Split Squat", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes", "hamstrings"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "1E42FD5F", title: "Hack Squat (Machine)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "C7973E0E", title: "Leg Press (Machine)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes", "hamstrings"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "75A4F6C4", title: "Leg Extension (Machine)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "11A123F3", title: "Seated Leg Curl (Machine)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["calves"], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "2B4B7310", title: "Romanian Deadlift (Barbell)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["glutes", "lower_back"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "72CF200C", title: "Romanian Deadlift (Dumbbell)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["glutes", "lower_back"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "93472AC1", title: "Single Leg Romanian Deadlift (Dumbbell)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["glutes", "lower_back"], equipment: "dumbbell", is_custom: false, thumbnail_url: null },
  { id: "C6272009", title: "Deadlift (Barbell)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["glutes", "lower_back", "upper_back", "traps"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "D57C2EC7", title: "Hip Thrust (Barbell)", type: "weight_reps", primary_muscle_group: "glutes", secondary_muscle_groups: ["hamstrings"], equipment: "barbell", is_custom: false, thumbnail_url: null },
  { id: "06745E58", title: "Standing Calf Raise (Machine)", type: "weight_reps", primary_muscle_group: "calves", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "47B9DF13", title: "Standing Calf Raise (Dumbbell)", type: "weight_reps", primary_muscle_group: "calves", secondary_muscle_groups: [], equipment: "dumbbell", is_custom: false, thumbnail_url: null },

  // Core / Full Body
  { id: "F8356514", title: "Hanging Leg Raise", type: "bodyweight_reps", primary_muscle_group: "abdominals", secondary_muscle_groups: [], equipment: "none", is_custom: false, thumbnail_url: null },
  { id: "23A48484", title: "Cable Crunch", type: "weight_reps", primary_muscle_group: "abdominals", secondary_muscle_groups: [], equipment: "machine", is_custom: false, thumbnail_url: null },
  { id: "C6C9B8A0", title: "Plank", type: "duration", primary_muscle_group: "abdominals", secondary_muscle_groups: [], equipment: "none", is_custom: false, thumbnail_url: null },
  { id: "50257B27", title: "Kettlebell Swing", type: "weight_reps", primary_muscle_group: "glutes", secondary_muscle_groups: ["hamstrings", "lower_back"], equipment: "kettlebell", is_custom: false, thumbnail_url: null }
] as const;

export function mergeTemplateCatalogs(
  liveTemplates?: readonly HevyExerciseTemplate[] | null
): HevyExerciseTemplate[] {
  if (!liveTemplates || liveTemplates.length === 0) {
    return [...SEED_HEVY_TEMPLATES];
  }
  const byId = new Map<string, HevyExerciseTemplate>();
  for (const t of liveTemplates) {
    byId.set(t.id, t);
  }
  const existingTitles = new Set(liveTemplates.map((t) => t.title.trim().toLowerCase()));
  for (const seed of SEED_HEVY_TEMPLATES) {
    if (!byId.has(seed.id) && !existingTitles.has(seed.title.trim().toLowerCase())) {
      byId.set(seed.id, seed);
    }
  }
  return Array.from(byId.values());
}
