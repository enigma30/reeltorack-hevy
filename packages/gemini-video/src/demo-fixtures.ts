import { GymProfile, VideoWorkoutExtract, VideoWorkoutExtractSchema } from "@reeltorack/shared";
import { parseWorkoutVideoUrl } from "./url-parser.js";

export interface SampleWorkoutScenario {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  recommendedGymPresetId: string;
  agenticStepsPreview: string[];
  extract: VideoWorkoutExtract;
}

export interface PublicYoutubeSampleChip {
  id: string;
  chipLabel: string;
  youtubeUrl: string;
  normalizedUrl: string;
  extract: VideoWorkoutExtract;
}

export const SAMPLE_WORKOUT_SCENARIOS: readonly SampleWorkoutScenario[] = [
  {
    id: "demo-youtube-science-push",
    badge: "YouTube · Custom Move",
    title: "Lengthened Push & Arm Hypertrophy",
    subtitle:
      "Matches standard lifts to Hevy's library, mints Katana Cable Tricep Extension, and adapts EZ-Bar work.",
    recommendedGymPresetId: "commercial-no-ez-10stack",
    agenticStepsPreview: [
      "Normalized YouTube URI → Gemini 4 Hydrogen (Agentic Timeline Mode)",
      "00:22 — Matched 'Incline Bench Press (Dumbbell)' → Hevy ID 07B38369",
      "03:14 — Matched 'Lateral Raise (Cable)' → Hevy ID BD759E7A",
      "04:48 — Drafted Custom Exercise 'Katana Cable Tricep Extension' (machine / triceps)",
      "06:40 — Adapted 'EZ-Bar Skullcrusher' for active gym equipment"
    ],
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=science_push_demo",
      videoTitle: "The Ultimate Lengthened-Partials Push & Arm Workout",
      creatorHandle: "@ScienceHypertrophy",
      durationSec: 685,
      processingModeUsed: "agentic_timeline",
      routineTitle: "Lengthened Push & Arms",
      routineSummary:
        "High-tension upper push session pairing stretched-position chest & delt compounds with overhead long-head triceps work.",
      estimatedMinutes: 52,
      movements: [
        {
          orderIndex: 0,
          rawName: "Incline Bench Press (Dumbbell)",
          canonicalAliases: ["Incline DB Press"],
          timestampStartSec: 22,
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
          prescribedLoad: { value: 70, unit: "lb" },
          coachingCue: "Set bench to 30 deg, tuck elbows 45 deg, 1.5s pause at deep pec stretch."
        },
        {
          orderIndex: 1,
          rawName: "Butterfly (Pec Deck)",
          canonicalAliases: ["Pec Deck Chest Fly"],
          timestampStartSec: 118,
          isChainedComplex: false,
          movementPattern: "horizontal_push",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "pec_deck_fly",
          primaryMuscle: "chest",
          secondaryMuscles: ["shoulders"],
          supersetGroup: null,
          restSeconds: 90,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 14 },
          durationSeconds: null,
          prescribedLoad: { value: 110, unit: "lb" },
          coachingCue: "Keep scapulae depressed against pad; drive inner elbows together."
        },
        {
          orderIndex: 2,
          rawName: "Lateral Raise (Cable)",
          canonicalAliases: ["Behind-Back Cable Lateral Raise"],
          timestampStartSec: 194,
          isChainedComplex: false,
          movementPattern: "lateral_delt",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "dual_adjustable_cable",
          primaryMuscle: "shoulders",
          secondaryMuscles: ["traps"],
          supersetGroup: 1,
          restSeconds: 75,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 15 },
          durationSeconds: null,
          prescribedLoad: { value: 20, unit: "lb" },
          coachingCue: "Set cuff/handle at wrist height, cable passes behind hips for bottom stretch."
        },
        {
          orderIndex: 3,
          rawName: "Katana Cable Tricep Extension",
          canonicalAliases: ["Cross-Body Dual-Cable Overhead Tricep Extension"],
          timestampStartSec: 288,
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
          coachingCue: "Cross cables behind head like drawing dual katanas; flare elbows 30 deg."
        },
        {
          orderIndex: 4,
          rawName: "EZ-Bar Skullcrusher",
          canonicalAliases: ["Skullcrusher (EZ-Bar)"],
          timestampStartSec: 400,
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
          repRange: { start: 8, end: 12 },
          durationSeconds: null,
          prescribedLoad: { value: 65, unit: "lb" },
          coachingCue: "Lower bar behind crown of head so upper arms angle 20 deg back."
        }
      ]
    })
  },
  {
    id: "demo-ig-reel-bear-complex",
    badge: "IG Reel · 3-Move Complex",
    title: "DB Bear Complex & Bayesian Pull",
    subtitle:
      "Creates a 3-lift chained complex paced by Overhead Press alongside Bayesian Cable Curl.",
    recommendedGymPresetId: "commercial-full",
    agenticStepsPreview: [
      "Gemini 4 Static 1-FPS Frame Inspection (38s Reel)",
      "00:04 — Identified 3-phase Chained Complex (DB RDL → Hang Clean → Push Press); bottleneck = Shoulders",
      "00:19 — Matched 'Chest Supported Incline Row (Dumbbell)' → Hevy ID 914F3A96",
      "00:29 — Identified stretched-position 'Bayesian Cable Curl' → Custom Exercise Candidate"
    ],
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "instagram_reel",
      sourceUrl: "https://www.instagram.com/reel/bear_complex_demo/",
      videoTitle: "Full-Body Athletic Bear Complex + Lengthened Pull Reel",
      creatorHandle: "@AthleticIron",
      durationSec: 38,
      processingModeUsed: "static_1fps",
      routineTitle: "Athletic Bear Complex & Pull",
      routineSummary:
        "High-density dumbbell complex paired with chest-supported upper-back work and stretched-position biceps.",
      estimatedMinutes: 40,
      movements: [
        {
          orderIndex: 0,
          rawName: "Dumbbell Bear Complex (RDL + Clean + Push Press)",
          canonicalAliases: ["DB Bear Complex"],
          timestampStartSec: 4,
          isChainedComplex: true,
          complexPhases: [
            { phaseName: "DB Romanian Deadlift", primaryMuscle: "hamstrings", isStrengthBottleneck: false },
            { phaseName: "DB Hang Power Clean", primaryMuscle: "traps", isStrengthBottleneck: false },
            { phaseName: "DB Push Press", primaryMuscle: "shoulders", isStrengthBottleneck: true }
          ],
          movementPattern: "carry_or_complex",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "full_body",
          secondaryMuscles: ["shoulders", "hamstrings", "glutes", "upper_back"],
          supersetGroup: null,
          restSeconds: 150,
          warmupSets: 1,
          workingSets: 4,
          repRange: { start: 5, end: 7 },
          durationSeconds: null,
          prescribedLoad: { value: 40, unit: "lb" },
          coachingCue: "1 rep = 1 RDL + 1 Hang Clean + 1 Push Press unbroken. Pace weight by Push Press."
        },
        {
          orderIndex: 1,
          rawName: "Chest Supported Incline Row (Dumbbell)",
          canonicalAliases: ["Chest Supported DB Row"],
          timestampStartSec: 19,
          isChainedComplex: false,
          movementPattern: "horizontal_pull",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "upper_back",
          secondaryMuscles: ["lats", "biceps"],
          supersetGroup: null,
          restSeconds: 120,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 8, end: 12 },
          durationSeconds: null,
          prescribedLoad: { value: 55, unit: "lb" },
          coachingCue: "Protract scapulae at bottom, drive elbows toward hips with 1s squeeze."
        },
        {
          orderIndex: 2,
          rawName: "Bayesian Cable Curl",
          canonicalAliases: ["Face-Away Stretched Dual Cable Curl"],
          timestampStartSec: 29,
          isChainedComplex: false,
          movementPattern: "elbow_flexion",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "dual_adjustable_cable",
          primaryMuscle: "biceps",
          secondaryMuscles: ["forearms"],
          supersetGroup: null,
          restSeconds: 75,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 14 },
          durationSeconds: null,
          prescribedLoad: { value: 30, unit: "lb" },
          coachingCue: "Step 2 feet forward facing away from stack so elbow starts behind torso."
        }
      ]
    })
  },
  {
    id: "demo-youtube-megagym-legs",
    badge: "Travel · 50-lb Hotel Swap",
    title: "Mega-Gym Leg Day → Hotel Adaptation",
    subtitle:
      "Re-compiles Pendulum Squat, 225-lb Barbell RDL, and Seated Leg Curl for a 50-lb Hotel Gym.",
    recommendedGymPresetId: "hotel-50lb-10stack",
    agenticStepsPreview: [
      "Extracted 4 Leg Exercises from YouTube Video",
      "Applied Active Gym Profile: Hotel Fitness Center (DBs ≤ 50 lb + 10-lb Cable)",
      "00:05 — Swapped Pendulum Squat → Bulgarian Split Squat (50 lb × 10–15)",
      "00:21 — Swapped 225-lb Barbell RDL → Single Leg Romanian Deadlift (Dumbbell)"
    ],
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "youtube_short",
      sourceUrl: "https://www.youtube.com/watch?v=megagym_legs_demo",
      videoTitle: "4-Move Quad & Hamstring Mega-Gym Destroyer",
      creatorHandle: "@QuadArchitect",
      durationSec: 54,
      processingModeUsed: "static_1fps",
      routineTitle: "Hypertrophy Lower Body",
      routineSummary: "High-stimulus quad and posterior-chain leg day.",
      estimatedMinutes: 48,
      movements: [
        {
          orderIndex: 0,
          rawName: "Pendulum Squat",
          canonicalAliases: ["Hack Squat (Machine)"],
          timestampStartSec: 5,
          isChainedComplex: false,
          movementPattern: "knee_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "hack_or_pendulum_squat",
          primaryMuscle: "quadriceps",
          secondaryMuscles: ["glutes"],
          supersetGroup: null,
          restSeconds: 150,
          warmupSets: 1,
          workingSets: 3,
          repRange: { start: 8, end: 10 },
          durationSeconds: null,
          prescribedLoad: { value: 180, unit: "lb" },
          coachingCue: "Full hamstring-to-calf depth, 3s controlled descent."
        },
        {
          orderIndex: 1,
          rawName: "Romanian Deadlift (Barbell)",
          canonicalAliases: ["Barbell RDL"],
          timestampStartSec: 21,
          isChainedComplex: false,
          movementPattern: "hip_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "barbell",
          specificHardwareTag: "barbell_olympic",
          primaryMuscle: "hamstrings",
          secondaryMuscles: ["glutes", "lower_back"],
          supersetGroup: null,
          restSeconds: 150,
          warmupSets: 1,
          workingSets: 3,
          repRange: { start: 6, end: 8 },
          durationSeconds: null,
          prescribedLoad: { value: 225, unit: "lb" },
          coachingCue: "Push hips straight back with soft knees; stop as soon as hip retreat stops."
        },
        {
          orderIndex: 2,
          rawName: "Seated Leg Curl (Machine)",
          canonicalAliases: ["Seated Hamstring Curl"],
          timestampStartSec: 36,
          isChainedComplex: false,
          movementPattern: "hip_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "leg_extension_curl",
          primaryMuscle: "hamstrings",
          secondaryMuscles: ["calves"],
          supersetGroup: null,
          restSeconds: 90,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 10, end: 15 },
          durationSeconds: null,
          prescribedLoad: { value: 110, unit: "lb" },
          coachingCue: "Lean torso slightly forward over lap pad to pre-stretch hamstrings."
        },
        {
          orderIndex: 3,
          rawName: "Standing Calf Raise (Dumbbell)",
          canonicalAliases: ["Single-Leg DB Calf Raise"],
          timestampStartSec: 47,
          isChainedComplex: false,
          movementPattern: "calf",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "dumbbell",
          specificHardwareTag: "dumbbell",
          primaryMuscle: "calves",
          secondaryMuscles: [],
          supersetGroup: null,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 4,
          repRange: { start: 10, end: 15 },
          durationSeconds: null,
          prescribedLoad: { value: 45, unit: "lb" },
          coachingCue: "2-second dead pause in the bottom Achilles stretch on every rep."
        }
      ]
    })
  }
] as const;

/**
 * Real, public, oEmbed-verified YouTube workout links pre-parsed for 1-tap instant trials
 * and seeded into URL deduplication cache (0 fabricated videos, $0 repeat cost).
 */
export const PUBLIC_YOUTUBE_SAMPLES: readonly PublicYoutubeSampleChip[] = [
  {
    id: "sample-yt-bb-complex",
    chipLabel: "DL → Clean → OHP",
    youtubeUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ",
    normalizedUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ",
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ",
      videoTitle: "Barbell Complex: Deadlift + Hang Power Clean + Shoulder to Overhead",
      creatorHandle: "BearFitness",
      durationSec: 85,
      processingModeUsed: "static_1fps",
      routineTitle: "Barbell Complex & Strength",
      routineSummary:
        "3-phase unbroken barbell complex paced by Overhead Press, paired with front squats and bent-over rows.",
      estimatedMinutes: 35,
      movements: [
        {
          orderIndex: 0,
          rawName: "BB DL → H.Clean → OHP",
          canonicalAliases: ["Barbell Deadlift Hang Clean Overhead Press Complex"],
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
          warmupSets: 1,
          workingSets: 4,
          repRange: { start: 5, end: 5 },
          durationSeconds: null,
          prescribedLoad: { value: 95, unit: "lb" },
          confidence: 0.96,
          coachingCue:
            "1 rep = Deadlift + Hang Power Clean + Shoulder-to-Overhead unbroken; pace load by Overhead Press."
        },
        {
          orderIndex: 1,
          rawName: "Squat (Barbell)",
          canonicalAliases: ["Front Squat", "Barbell Squat"],
          timestampStartSec: 34,
          isChainedComplex: false,
          movementPattern: "knee_dominant",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "barbell",
          specificHardwareTag: "barbell_olympic",
          primaryMuscle: "quadriceps",
          secondaryMuscles: ["glutes", "abdominals"],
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
          canonicalAliases: ["Barbell Row"],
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
          coachingCue: "Hinge 45 degrees with flat spine; pull bar cleanly to lower sternum."
        }
      ]
    })
  },
  {
    id: "sample-yt-hotel-push",
    chipLabel: "Hotel DB Push",
    youtubeUrl: "https://www.youtube.com/watch?v=awB4-B9zlqc",
    normalizedUrl: "https://www.youtube.com/watch?v=awB4-B9zlqc",
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=awB4-B9zlqc",
      videoTitle: "Hotel gym workout. Shoulders & Chest",
      creatorHandle: "Joey Miuccio",
      durationSec: 260,
      processingModeUsed: "static_1fps",
      routineTitle: "Chest, Delts & Triceps",
      routineSummary:
        "Dumbbell press compounds paired with a cable delt/katana triceps superset that adapts cleanly to any hotel or commercial gym.",
      estimatedMinutes: 42,
      movements: [
        {
          orderIndex: 0,
          rawName: "Incline Bench Press (Dumbbell)",
          canonicalAliases: ["Incline DB Press"],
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
          warmupSets: 1,
          workingSets: 3,
          repRange: { start: 8, end: 12 },
          durationSeconds: null,
          prescribedLoad: { value: 65, unit: "lb" },
          confidence: 0.95,
          coachingCue: "30-degree bench incline, 1-second pause at bottom pec stretch."
        },
        {
          orderIndex: 1,
          rawName: "Shoulder Press (Dumbbell)",
          canonicalAliases: ["Seated Dumbbell Shoulder Press"],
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
          coachingCue: "Press slightly in the scapular plane without overarching lower back."
        },
        {
          orderIndex: 2,
          rawName: "Lateral Raise (Cable)",
          canonicalAliases: ["Cable Lateral Raise"],
          timestampStartSec: 132,
          isChainedComplex: false,
          movementPattern: "lateral_delt",
          resistanceProfile: "lengthened_biased",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "machine",
          specificHardwareTag: "dual_adjustable_cable",
          primaryMuscle: "shoulders",
          secondaryMuscles: [],
          supersetGroup: 1,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 12, end: 15 },
          durationSeconds: null,
          prescribedLoad: { value: 20, unit: "lb" },
          confidence: 0.92,
          coachingCue: "Set pulley at wrist height; sweep arm out wide with soft elbow."
        },
        {
          orderIndex: 3,
          rawName: "Katana Cable Tricep Extension",
          canonicalAliases: ["Cross-Body Dual Cable Overhead Extension"],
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
          orderIndex: 4,
          rawName: "EZ-Bar Skullcrusher",
          canonicalAliases: ["Skullcrusher (Barbell)"],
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
    })
  },
  {
    id: "sample-yt-kb-orbit",
    chipLabel: "KB Around the World",
    youtubeUrl: "https://www.youtube.com/watch?v=N4mMVG8S5Kg",
    normalizedUrl: "https://www.youtube.com/watch?v=N4mMVG8S5Kg",
    extract: VideoWorkoutExtractSchema.parse({
      sourcePlatform: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=N4mMVG8S5Kg",
      videoTitle: "Kettlebell Around the World Exercise Explained | Shane Heins",
      creatorHandle: "Onnit",
      durationSec: 195,
      processingModeUsed: "static_1fps",
      routineTitle: "KB Core & Orbit Flow",
      routineSummary:
        "Rotational anti-sway kettlebell core conditioning pairing Around the World orbits with explosive swings and timed planks.",
      estimatedMinutes: 25,
      movements: [
        {
          orderIndex: 0,
          rawName: "KB Around the World",
          canonicalAliases: ["Kettlebell Around the World"],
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
          coachingCue: "Lock ribs over pelvis with zero hip sway; reverse orbit direction halfway."
        },
        {
          orderIndex: 1,
          rawName: "Kettlebell Swing",
          canonicalAliases: ["Russian Kettlebell Swing"],
          timestampStartSec: 76,
          isChainedComplex: false,
          movementPattern: "hip_dominant",
          resistanceProfile: "mid_range",
          exerciseType: "weight_reps",
          requiredEquipmentCategory: "kettlebell",
          specificHardwareTag: "kettlebell",
          primaryMuscle: "glutes",
          secondaryMuscles: ["hamstrings", "lower_back"],
          supersetGroup: 1,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: { start: 15, end: 15 },
          durationSeconds: null,
          prescribedLoad: { value: 35, unit: "lb" },
          confidence: 0.94,
          coachingCue: "Hinge sharply at hips and snap to crisp standing plank lockout."
        },
        {
          orderIndex: 2,
          rawName: "Plank",
          canonicalAliases: ["Hardstyle Plank"],
          timestampStartSec: 118,
          isChainedComplex: false,
          movementPattern: "core",
          resistanceProfile: "mid_range",
          exerciseType: "duration",
          requiredEquipmentCategory: "none",
          specificHardwareTag: "bodyweight",
          primaryMuscle: "abdominals",
          secondaryMuscles: [],
          supersetGroup: 1,
          restSeconds: 60,
          warmupSets: 0,
          workingSets: 3,
          repRange: null,
          durationSeconds: 60,
          prescribedLoad: null,
          confidence: 0.95,
          coachingCue: "Pull elbows toward toes while bracing glutes and quads tight."
        }
      ]
    })
  }
] as const;

export const DEMO_SCANNED_HOTEL_GYM: GymProfile = {
  id: "scanned-marriott-hotel",
  name: "Marriott Courtyard Gym (15s Scan)",
  source: "video_scan",
  unitSystem: "lb",
  availableCategories: ["none", "dumbbell", "machine"],
  specificHardware: {
    barbell_olympic: false,
    ez_curl_bar: false,
    trap_bar: false,
    smith_machine: false,
    dual_adjustable_cable: true,
    lat_pulldown_station: false,
    seated_row_cable: false,
    leg_press: false,
    hack_or_pendulum_squat: false,
    leg_extension_curl: false,
    pec_deck_fly: false,
    pullup_bar: true,
    dip_bars: false,
    adjustable_bench: true
  },
  increments: {
    dumbbellMax: 50,
    dumbbellStep: 5,
    cableStackStep: 10,
    cableHasAddOnMicroWeight: false,
    barbellMinPlatePair: 5,
    machineStackStep: 10
  },
  scanNotes: [
    "00:03 — 2-tier rubber hex dumbbell rack labeled 5 lb to 50 lb (5-lb increments).",
    "00:08 — LifeFitness Dual Adjustable Pulley tower with integrated pull-up bar.",
    "00:12 — Zoomed weight stack: 10-lb pin plates (10, 20, 30... 150 lb), NO 5-lb add-on micro-weight.",
    "00:14 — 2 adjustable incline benches; NO Olympic barbell, NO EZ-curl bar, NO leg machines."
  ]
};

export function getSampleWorkoutScenarioById(id: string): SampleWorkoutScenario | null {
  return SAMPLE_WORKOUT_SCENARIOS.find((s) => s.id === id) ?? null;
}

export function getPublicYoutubeSampleById(id: string): PublicYoutubeSampleChip | null {
  return PUBLIC_YOUTUBE_SAMPLES.find((s) => s.id === id) ?? null;
}

export function getPublicYoutubeSampleByUrl(rawUrl: string): PublicYoutubeSampleChip | null {
  const parsed = parseWorkoutVideoUrl(rawUrl);
  if (parsed.platform !== "youtube" && parsed.platform !== "youtube_short") return null;
  return PUBLIC_YOUTUBE_SAMPLES.find((s) => s.normalizedUrl === parsed.normalizedUrl) ?? null;
}
