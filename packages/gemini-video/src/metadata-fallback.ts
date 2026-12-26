import { GoogleGenAI } from "@google/genai";
import {
  ExtractedMovement,
  HevyEquipmentCategory,
  HevyMuscleGroup,
  VideoWorkoutExtract,
  VideoWorkoutExtractSchema
} from "@reeltorack/shared";
import { fetchYoutubeOembedMetadata } from "./url-parser.js";
import {
  DEFAULT_GEMINI_VIDEO_MODEL,
  WORKOUT_EXTRACT_JSON_SCHEMA
} from "./workout-extractor.js";

export class NoWorkoutDetectedError extends Error {
  constructor(
    message = "No workout exercises detected — paste the movement list or try a workout video link."
  ) {
    super(message);
    this.name = "NoWorkoutDetectedError";
  }
}

export type SplitPlanIntentFocus =
  | "push"
  | "pull"
  | "lower"
  | "upper"
  | "full_body"
  | "conditioning";

export interface SplitPlanIntent {
  focus: SplitPlanIntentFocus;
  durationMinutes: 30 | 45 | 60;
}

/**
 * Detects pure training-split requests like "chest workout", "45m pull day", "leg day",
 * or "core workout" when the user has not listed specific exercise lines.
 */
export function detectSplitPlanIntent(rawText: string): SplitPlanIntent | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.includes("\n") || trimmed.length > 52) return null;
  const lower = trimmed.toLowerCase();

  // Do not hijack explicit exercise names or set/rep schemes
  if (
    /\d\s*[x×]\s*\d|->|→|\b(bench|incline|squat|deadlift|rdl|clean|ohp|curl|extension|pushdown|pulldown|row|raise|plank|lunge|press|around the world|katana|bayesian|skullcrusher)\b/i.test(
      lower
    )
  ) {
    return null;
  }

  let durationMinutes: 30 | 45 | 60 = 45;
  if (/\b(20|25|30)\s*(?:m|min|mins|minute|minutes)?\b/.test(lower)) durationMinutes = 30;
  else if (/\b(60|1\s*h|1\s*hr|hour)\b/.test(lower)) durationMinutes = 60;

  if (/\b(chest|pec|pecs|push|shoulder|shoulders|tricep|triceps)\b/.test(lower)) {
    return { focus: "push", durationMinutes };
  }
  if (/\b(back|lat|lats|pull|bicep|biceps)\b/.test(lower)) {
    return { focus: "pull", durationMinutes };
  }
  if (/\b(leg|legs|lower|quad|quads|glute|glutes|hamstring|hamstrings|calf|calves)\b/.test(lower)) {
    return { focus: "lower", durationMinutes };
  }
  if (/\b(upper|arms)\b/.test(lower)) {
    return { focus: "upper", durationMinutes };
  }
  if (/\b(core|ab|abs|conditioning|cardio|hiit|flow)\b/.test(lower)) {
    return { focus: "conditioning", durationMinutes };
  }
  if (/\b(full[-\s]?body|total[-\s]?body)\b/.test(lower)) {
    return { focus: "full_body", durationMinutes };
  }
  return null;
}

export interface YoutubePublicMetadata {
  title: string;
  authorName: string | null;
  shortDescription: string;
}

export async function fetchYoutubePublicMetadata(
  youtubeUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<YoutubePublicMetadata> {
  const oembed = await fetchYoutubeOembedMetadata(youtubeUrl, fetchImpl);
  let shortDescription = "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetchImpl(youtubeUrl, {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ReelToRackBot/1.0)" },
      signal: controller.signal
    });
    if (res.ok) {
      const html = (await res.text()).slice(0, 320_000);
      const m = html.match(/"shortDescription":"((?:\\.|[^"])*)"/);
      if (m?.[1]) {
        try {
          shortDescription = JSON.parse(`"${m[1]}"`) as string;
        } catch {
          shortDescription = m[1].slice(0, 600);
        }
      }
      // Also extract YouTube chapter titles (macroMarkersListItemRenderer) and public caption track XML when present
      const chapterTitles: string[] = [];
      const chapRegex = /"macroMarkersListItemRenderer":\{"title":\{"simpleText":"((?:\\.|[^"])*)"/g;
      let cm: RegExpExecArray | null;
      while ((cm = chapRegex.exec(html)) !== null && chapterTitles.length < 14) {
        if (cm[1]) chapterTitles.push(cm[1]);
      }
      if (chapterTitles.length > 0) {
        shortDescription = `${shortDescription}\n${chapterTitles.join("\n")}`.trim();
      }
      const capMatch = html.match(/"captionTracks":\[\{"baseUrl":"((?:\\.|[^"])*)"/);
      if (capMatch?.[1] && shortDescription.length < 120) {
        try {
          const capUrl = JSON.parse(`"${capMatch[1]}"`) as string;
          const capRes = await fetchImpl(capUrl, { signal: controller.signal });
          if (capRes.ok) {
            const xml = (await capRes.text()).slice(0, 45_000);
            const spoken = Array.from(xml.matchAll(/<text[^>]*>([^<]+)<\/text>/g))
              .map((x) => x[1] ?? "")
              .join(" ")
              .replace(/&#39;/g, "'")
              .replace(/&quot;/g, '"')
              .slice(0, 1200);
            if (spoken) {
              shortDescription = `${shortDescription}\n${spoken}`.trim();
            }
          }
        } catch {
          // Ignore caption track fetch failure
        }
      }
    }
  } catch {
    // Best-effort description fetch
  } finally {
    clearTimeout(timer);
  }

  return {
    title: oembed?.title ?? "YouTube Workout",
    authorName: oembed?.authorName ?? null,
    shortDescription
  };
}

interface DetectedEquipment {
  category: HevyEquipmentCategory;
  tag: ExtractedMovement["specificHardwareTag"];
  shortTag: string;
  explicit: boolean;
}

function detectEquipment(textLower: string): DetectedEquipment {
  if (/\b(ez[-\s]?bar|ez[-\s]?curl)\b/.test(textLower)) {
    return { category: "barbell", tag: "ez_curl_bar", shortTag: "EZ-Bar", explicit: true };
  }
  if (/\b(trap[-\s]?bar|hex[-\s]?bar)\b/.test(textLower)) {
    return { category: "barbell", tag: "trap_bar", shortTag: "Trap Bar", explicit: true };
  }
  if (/\b(kettlebell|kb)\b/.test(textLower)) {
    return { category: "kettlebell", tag: "kettlebell", shortTag: "KB", explicit: true };
  }
  if (/\b(plate|bumper)\b/.test(textLower)) {
    return { category: "plate", tag: "plate", shortTag: "Plate", explicit: true };
  }
  if (/\b(dumbbell|dumbbells|db|dbs)\b/.test(textLower)) {
    return { category: "dumbbell", tag: "dumbbell", shortTag: "DB", explicit: true };
  }
  if (/\b(smith)\b/.test(textLower)) {
    return { category: "machine", tag: "smith_machine", shortTag: "Smith", explicit: true };
  }
  if (/\b(pec[-\s]?deck|butterfly)\b/.test(textLower)) {
    return { category: "machine", tag: "pec_deck_fly", shortTag: "Machine", explicit: true };
  }
  if (/\b(hack[-\s]?squat|pendulum)\b/.test(textLower)) {
    return { category: "machine", tag: "hack_or_pendulum_squat", shortTag: "Machine", explicit: true };
  }
  if (/\b(leg[-\s]?press)\b/.test(textLower)) {
    return { category: "machine", tag: "leg_press", shortTag: "Machine", explicit: true };
  }
  if (/\b(leg[-\s]?extension|leg[-\s]?curl|hamstring[-\s]?curl)\b/.test(textLower)) {
    return { category: "machine", tag: "leg_extension_curl", shortTag: "Machine", explicit: true };
  }
  if (/\b(lat[-\s]?pulldown)\b/.test(textLower)) {
    return { category: "machine", tag: "lat_pulldown_station", shortTag: "Cable", explicit: true };
  }
  if (/\b(seated[-\s]?(?:cable[-\s]?)?row|cable[-\s]?row)\b/.test(textLower)) {
    return { category: "machine", tag: "seated_row_cable", shortTag: "Cable", explicit: true };
  }
  if (/\b(cable|pulley|rope|pushdown|katana|bayesian|face[-\s]?pull)\b/.test(textLower)) {
    return { category: "machine", tag: "dual_adjustable_cable", shortTag: "Cable", explicit: true };
  }
  if (/\b(machine)\b/.test(textLower)) {
    return { category: "machine", tag: "leg_press", shortTag: "Machine", explicit: true };
  }
  if (/\b(band|banded)\b/.test(textLower)) {
    return { category: "resistance_band", tag: "resistance_band", shortTag: "Band", explicit: true };
  }
  if (/\b(barbell|bb|olympic|power clean|hang clean|deadlift|thruster|jerk|pendlay)\b/.test(textLower)) {
    return { category: "barbell", tag: "barbell_olympic", shortTag: "BB", explicit: true };
  }
  if (/\b(bodyweight|bw)\b/.test(textLower)) {
    return { category: "none", tag: "bodyweight", shortTag: "BW", explicit: true };
  }
  return { category: "dumbbell", tag: "dumbbell", shortTag: "DB", explicit: false };
}

interface PhasePattern {
  regex: RegExp;
  phaseName: string;
  shortName: string;
  primaryMuscle: HevyMuscleGroup;
  isBottleneck: boolean;
}

const COMPLEX_PHASE_PATTERNS: readonly PhasePattern[] = [
  {
    regex: /\b(romanian deadlift|rdl)\b/i,
    phaseName: "Romanian Deadlift",
    shortName: "RDL",
    primaryMuscle: "hamstrings",
    isBottleneck: false
  },
  {
    regex: /\b(?<!romanian\s)(deadlift|dl)\b/i,
    phaseName: "Deadlift",
    shortName: "DL",
    primaryMuscle: "hamstrings",
    isBottleneck: false
  },
  {
    regex: /\b(bent[-\s]?over row|barbell row|pendlay row|row)\b/i,
    phaseName: "Bent Over Row",
    shortName: "Row",
    primaryMuscle: "upper_back",
    isBottleneck: false
  },
  {
    regex: /\b(hang power clean|hang clean)\b/i,
    phaseName: "Hang Clean",
    shortName: "H.Clean",
    primaryMuscle: "full_body",
    isBottleneck: false
  },
  {
    regex: /\b(?<!hang\s)(?<!hang power\s)(power clean|clean)\b/i,
    phaseName: "Power Clean",
    shortName: "Clean",
    primaryMuscle: "full_body",
    isBottleneck: false
  },
  {
    regex: /\b(front squat|squat)\b/i,
    phaseName: "Front Squat",
    shortName: "Squat",
    primaryMuscle: "quadriceps",
    isBottleneck: false
  },
  {
    regex: /\b(thruster)\b/i,
    phaseName: "Thruster",
    shortName: "Thruster",
    primaryMuscle: "full_body",
    isBottleneck: true
  },
  {
    regex: /\b(shoulder to overhead|s2oh|overhead press|military press|push press|push jerk|press|ohp)\b/i,
    phaseName: "Overhead Press",
    shortName: "OHP",
    primaryMuscle: "shoulders",
    isBottleneck: true
  },
  {
    regex: /\b(snatch)\b/i,
    phaseName: "Snatch",
    shortName: "Snatch",
    primaryMuscle: "shoulders",
    isBottleneck: true
  }
];

interface ParsedScheme {
  workingSets: number;
  repRange: { start: number; end: number } | null;
  durationSeconds: number | null;
  prescribedLoad: { value: number; unit: "lb" | "kg" } | null;
}

function parseSetsRepsDurationLoad(
  text: string,
  defaultSets = 3,
  defaultStart = 8,
  defaultEnd = 12
): ParsedScheme {
  let prescribedLoad: { value: number; unit: "lb" | "kg" } | null = null;
  const loadMatch = text.match(/(?:@\s*|with\s+|\b)(\d{1,3}(?:\.\d)?)\s*(lbs?|pounds?|kgs?|kilograms?)\b/i);
  if (loadMatch) {
    const val = Number(loadMatch[1]);
    const unitRaw = loadMatch[2]!.toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      prescribedLoad = {
        value: val,
        unit: unitRaw.startsWith("k") ? "kg" : "lb"
      };
    }
  }

  // Timed scheme: e.g. "3x60s", "3 x 45 sec", "4x1min"
  const timedMatch = text.match(
    /(\d)\s*[x×]\s*(\d{1,3})\s*(s|sec|secs|second|seconds|min|mins|minute|minutes)\b/i
  );
  if (timedMatch) {
    const sets = Math.min(8, Math.max(1, Number(timedMatch[1])));
    const rawDur = Number(timedMatch[2]);
    const isMin = timedMatch[3]!.toLowerCase().startsWith("m");
    const durationSeconds = Math.min(3600, Math.max(5, isMin ? rawDur * 60 : rawDur));
    return {
      workingSets: sets,
      repRange: null,
      durationSeconds,
      prescribedLoad
    };
  }

  // Rep scheme: e.g. "3x8-10", "4x5", "3 sets of 12-15"
  const repMatch =
    text.match(/(\d)\s*[x×]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?(?!\s*(?:s|sec|min|lb|kg))/i) ??
    text.match(/(\d)\s*sets?\s*(?:of|[x×])\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?/i);
  if (repMatch) {
    const sets = Math.min(8, Math.max(1, Number(repMatch[1])));
    const start = Math.min(50, Math.max(1, Number(repMatch[2])));
    const end = repMatch[3] ? Math.min(50, Math.max(start, Number(repMatch[3]))) : start;
    return {
      workingSets: sets,
      repRange: { start, end },
      durationSeconds: null,
      prescribedLoad
    };
  }

  // Standalone duration on duration movements: e.g. "Plank 60s"
  const singleDur = text.match(/\b(\d{2,3})\s*(s|sec|secs|seconds)\b/i);
  if (singleDur && /\b(plank|hold|hang|wall sit|carry)\b/i.test(text)) {
    return {
      workingSets: defaultSets,
      repRange: null,
      durationSeconds: Math.min(3600, Math.max(10, Number(singleDur[1]))),
      prescribedLoad
    };
  }

  return {
    workingSets: defaultSets,
    repRange: { start: defaultStart, end: defaultEnd },
    durationSeconds: null,
    prescribedLoad
  };
}

function stripListNoiseAndSchemes(raw: string): string {
  return raw
    .replace(/#[A-Za-z0-9_]+/g, " ")
    .replace(/^\s*(?:exercise\s*\d+|#\d+|\d{1,2}\s*[.):\-–]|[-•*▪▸►])\s*/i, "")
    .replace(/^\s*(?:\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:]?\s*/, "")
    .replace(/\b\d\s*[x×]\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:s|sec|secs|seconds|min|mins|reps?)?\b/gi, " ")
    .replace(/\b\d\s*sets?\s*(?:of\s*)?\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s*(?:reps?)?\b/gi, " ")
    .replace(/(?:@\s*|with\s+)\d{1,3}(?:\.\d)?\s*(?:lbs?|pounds?|kgs?|kilograms?)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|,]+|[\s\-–—:|,]+$/g, "")
    .trim();
}

interface SingleExerciseRule {
  regex: RegExp;
  resolveName: (eq: DetectedEquipment, lower: string) => string;
  aliases: string[];
  pattern: ExtractedMovement["movementPattern"];
  primary: HevyMuscleGroup;
  secondary: HevyMuscleGroup[];
  defaultCategory?: HevyEquipmentCategory;
  defaultTag?: ExtractedMovement["specificHardwareTag"];
  exerciseType?: ExtractedMovement["exerciseType"];
  defaultDurationSec?: number;
}

const SINGLE_EXERCISE_LIBRARY: readonly SingleExerciseRule[] = [
  // Signature custom / lengthened-biased moves
  {
    regex: /\bkatana\b/i,
    resolveName: () => "Katana Cable Tricep Extension",
    aliases: ["overhead triceps extension (cable)"],
    pattern: "elbow_extension",
    primary: "triceps",
    secondary: ["shoulders"],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },
  {
    regex: /\bbayesian\b/i,
    resolveName: () => "Bayesian Cable Curl",
    aliases: ["bicep curl (cable)"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },

  // Triceps
  {
    regex: /\b(skull\s*crusher|skullcrusher|lying triceps? extension|french press)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "dumbbell"
        ? "Skullcrusher (Dumbbell)"
        : "Skullcrusher (Barbell)",
    aliases: ["skullcrusher (barbell)", "ez bar skullcrusher"],
    pattern: "elbow_extension",
    primary: "triceps",
    secondary: [],
    defaultCategory: "barbell",
    defaultTag: "ez_curl_bar"
  },
  {
    regex: /\b(rope\s*(?:triceps?\s*)?push\s*down|triceps?\s*rope\s*push\s*down)\b/i,
    resolveName: () => "Triceps Rope Pushdown",
    aliases: ["triceps rope pushdown"],
    pattern: "elbow_extension",
    primary: "triceps",
    secondary: [],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },
  {
    regex: /\b(triceps?\s*push\s*down|cable\s*push\s*down|press\s*down|pushdown)\b/i,
    resolveName: () => "Triceps Pushdown",
    aliases: ["triceps pushdown"],
    pattern: "elbow_extension",
    primary: "triceps",
    secondary: [],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },
  {
    regex: /\b(overhead\s*triceps?\s*extension|triceps?\s*overhead\s*extension|triceps?\s*extension)\b/i,
    resolveName: (eq) =>
      eq.category === "machine"
        ? "Overhead Triceps Extension (Cable)"
        : "Triceps Extension (Dumbbell)",
    aliases: ["overhead triceps extension (cable)", "triceps extension (dumbbell)"],
    pattern: "elbow_extension",
    primary: "triceps",
    secondary: [],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },

  // Chest & Horizontal Push
  {
    regex: /\b(incline.*(?:press|bench))\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "barbell"
        ? "Incline Bench Press (Barbell)"
        : "Incline Bench Press (Dumbbell)",
    aliases: ["incline bench press (dumbbell)", "incline bench press (barbell)"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["shoulders", "triceps"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(pec[-\s]?deck|butterfly)\b/i,
    resolveName: () => "Butterfly (Pec Deck)",
    aliases: ["butterfly (pec deck)"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["shoulders"],
    defaultCategory: "machine",
    defaultTag: "pec_deck_fly"
  },
  {
    regex: /\b(chest\s*fly|cable\s*fly|cable\s*crossover|db\s*fly|dumbbell\s*fly)\b/i,
    resolveName: (eq) => (eq.category === "machine" ? "Chest Fly (Cable)" : "Chest Fly (Dumbbell)"),
    aliases: ["chest fly (cable)", "chest fly (dumbbell)"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["shoulders"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(flat\s*(?:db|dumbbell)\s*(?:bench|press)|(?:db|dumbbell)\s*bench\s*press)\b/i,
    resolveName: () => "Bench Press (Dumbbell)",
    aliases: ["bench press (dumbbell)"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["triceps", "shoulders"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(bench\s*press|barbell\s*bench)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "dumbbell"
        ? "Bench Press (Dumbbell)"
        : "Bench Press (Barbell)",
    aliases: ["bench press (barbell)"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["triceps", "shoulders"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(chest\s*dips?|weighted\s*dips?|triceps?\s*dips?|\bdips?\b)\b/i,
    resolveName: () => "Chest Dip",
    aliases: ["chest dip"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["triceps", "shoulders"],
    defaultCategory: "none",
    defaultTag: "dip_bars",
    exerciseType: "bodyweight_reps"
  },
  {
    regex: /\b(push[-\s]?ups?|deficit\s*push[-\s]?ups?)\b/i,
    resolveName: () => "Push Up",
    aliases: ["push up"],
    pattern: "horizontal_push",
    primary: "chest",
    secondary: ["triceps", "shoulders"],
    defaultCategory: "none",
    defaultTag: "bodyweight",
    exerciseType: "bodyweight_reps"
  },

  // Shoulders
  {
    regex: /\b(face[-\s]?pulls?)\b/i,
    resolveName: () => "Face Pull",
    aliases: ["face pull"],
    pattern: "rear_delt",
    primary: "shoulders",
    secondary: ["upper_back", "traps"],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },
  {
    regex: /\b(rear[-\s]?delt|reverse[-\s]?fly|reverse[-\s]?pec[-\s]?deck)\b/i,
    resolveName: (eq, lower) =>
      /pec[-\s]?deck|machine/.test(lower)
        ? "Rear Delt Reverse Fly (Machine)"
        : eq.category === "machine"
          ? "Rear Delt Reverse Fly (Cable)"
          : "Rear Delt Reverse Fly (Dumbbell)",
    aliases: ["rear delt reverse fly (dumbbell)", "rear delt reverse fly (cable)"],
    pattern: "rear_delt",
    primary: "shoulders",
    secondary: ["upper_back"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(lateral\s*raises?|side\s*raises?)\b/i,
    resolveName: (eq) =>
      eq.category === "machine" ? "Lateral Raise (Cable)" : "Lateral Raise (Dumbbell)",
    aliases: ["lateral raise (dumbbell)", "lateral raise (cable)"],
    pattern: "lateral_delt",
    primary: "shoulders",
    secondary: [],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(overhead\s*press|shoulder\s*press|military\s*press|arnold\s*press|\bohp\b)\b/i,
    resolveName: (eq, lower) =>
      (eq.explicit && eq.category === "dumbbell") || /shoulder\s*press|arnold/.test(lower)
        ? "Shoulder Press (Dumbbell)"
        : "Overhead Press (Barbell)",
    aliases: ["overhead press (barbell)", "shoulder press (dumbbell)"],
    pattern: "vertical_push",
    primary: "shoulders",
    secondary: ["triceps"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },

  // Biceps
  {
    regex: /\b(hammer\s*curls?)\b/i,
    resolveName: () => "Hammer Curl (Dumbbell)",
    aliases: ["hammer curl (dumbbell)"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(incline\s*(?:db\s*|dumbbell\s*)?curls?)\b/i,
    resolveName: () => "Incline Curl (Dumbbell)",
    aliases: ["incline curl (dumbbell)"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(preacher\s*curls?)\b/i,
    resolveName: () => "Preacher Curl (Machine)",
    aliases: ["preacher curl (machine)"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "machine",
    defaultTag: "ez_curl_bar"
  },
  {
    regex: /\b(ez[-\s]?bar\s*(?:biceps?\s*)?curls?|ez\s*curls?)\b/i,
    resolveName: () => "EZ Bar Biceps Curl",
    aliases: ["ez bar biceps curl"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "barbell",
    defaultTag: "ez_curl_bar"
  },
  {
    regex: /\b(biceps?\s*curls?|barbell\s*curls?|cable\s*curls?|dumbbell\s*curls?|db\s*curls?)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "barbell"
        ? "Bicep Curl (Barbell)"
        : eq.category === "machine"
          ? "Bicep Curl (Cable)"
          : "Bicep Curl (Dumbbell)",
    aliases: ["bicep curl (dumbbell)", "bicep curl (cable)", "bicep curl (barbell)"],
    pattern: "elbow_flexion",
    primary: "biceps",
    secondary: ["forearms"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },

  // Back
  {
    regex: /\b(lat\s*pull\s*downs?|pulldowns?)\b/i,
    resolveName: () => "Lat Pulldown (Cable)",
    aliases: ["lat pulldown (cable)"],
    pattern: "vertical_pull",
    primary: "lats",
    secondary: ["biceps", "upper_back"],
    defaultCategory: "machine",
    defaultTag: "lat_pulldown_station"
  },
  {
    regex: /\b(chin[-\s]?ups?)\b/i,
    resolveName: () => "Chin Up",
    aliases: ["chin up"],
    pattern: "vertical_pull",
    primary: "lats",
    secondary: ["biceps", "upper_back"],
    defaultCategory: "none",
    defaultTag: "pullup_bar",
    exerciseType: "bodyweight_reps"
  },
  {
    regex: /\b(pull[-\s]?ups?)\b/i,
    resolveName: () => "Pull Up",
    aliases: ["pull up"],
    pattern: "vertical_pull",
    primary: "lats",
    secondary: ["biceps", "upper_back"],
    defaultCategory: "none",
    defaultTag: "pullup_bar",
    exerciseType: "bodyweight_reps"
  },
  {
    regex: /\b(chest[-\s]?supported.*rows?|incline\s*(?:db|dumbbell)\s*rows?)\b/i,
    resolveName: () => "Chest Supported Incline Row (Dumbbell)",
    aliases: ["chest supported incline row (dumbbell)"],
    pattern: "horizontal_pull",
    primary: "upper_back",
    secondary: ["lats", "biceps"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(seated\s*(?:cable\s*)?rows?|cable\s*rows?)\b/i,
    resolveName: () => "Seated Cable Row - Bar Grip",
    aliases: ["seated cable row - bar grip"],
    pattern: "horizontal_pull",
    primary: "upper_back",
    secondary: ["lats", "biceps"],
    defaultCategory: "machine",
    defaultTag: "seated_row_cable"
  },
  {
    regex: /\b(bent[-\s]?over\s*rows?|barbell\s*rows?|pendlay\s*rows?)\b/i,
    resolveName: () => "Bent Over Row (Barbell)",
    aliases: ["bent over row (barbell)"],
    pattern: "horizontal_pull",
    primary: "upper_back",
    secondary: ["lats", "biceps", "lower_back"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(dumbbell\s*rows?|db\s*rows?|one[-\s]?arm\s*rows?|single[-\s]?arm\s*rows?)\b/i,
    resolveName: () => "Dumbbell Row",
    aliases: ["dumbbell row"],
    pattern: "horizontal_pull",
    primary: "lats",
    secondary: ["upper_back", "biceps"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(pullovers?)\b/i,
    resolveName: () => "Pullover (Dumbbell)",
    aliases: ["pullover (dumbbell)"],
    pattern: "vertical_pull",
    primary: "lats",
    secondary: ["chest", "triceps"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },

  // Legs
  {
    regex: /\b(single[-\s]?leg\s*(?:romanian\s*deadlifts?|rdls?)|b[-\s]?stance\s*rdls?)\b/i,
    resolveName: () => "Single Leg Romanian Deadlift (Dumbbell)",
    aliases: ["single leg romanian deadlift (dumbbell)"],
    pattern: "hip_dominant",
    primary: "hamstrings",
    secondary: ["glutes", "lower_back"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(romanian\s*deadlifts?|rdls?)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "dumbbell"
        ? "Romanian Deadlift (Dumbbell)"
        : "Romanian Deadlift (Barbell)",
    aliases: ["romanian deadlift (barbell)", "romanian deadlift (dumbbell)"],
    pattern: "hip_dominant",
    primary: "hamstrings",
    secondary: ["glutes", "lower_back"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(hip\s*thrusts?|glute\s*bridges?)\b/i,
    resolveName: () => "Hip Thrust (Barbell)",
    aliases: ["hip thrust (barbell)"],
    pattern: "hip_dominant",
    primary: "glutes",
    secondary: ["hamstrings"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(deadlifts?)\b/i,
    resolveName: () => "Deadlift (Barbell)",
    aliases: ["deadlift (barbell)"],
    pattern: "hip_dominant",
    primary: "hamstrings",
    secondary: ["glutes", "lower_back"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(bulgarian\s*split\s*squats?|split\s*squats?|walking\s*lunges?|lunges?)\b/i,
    resolveName: () => "Bulgarian Split Squat",
    aliases: ["bulgarian split squat"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes", "hamstrings"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(goblet\s*squats?)\b/i,
    resolveName: () => "Goblet Squat",
    aliases: ["goblet squat"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes"],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },
  {
    regex: /\b(hack\s*squats?|pendulum\s*squats?)\b/i,
    resolveName: (_eq, lower) => (/pendulum/.test(lower) ? "Pendulum Squat" : "Hack Squat (Machine)"),
    aliases: ["hack squat (machine)"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes"],
    defaultCategory: "machine",
    defaultTag: "hack_or_pendulum_squat"
  },
  {
    regex: /\b(leg\s*press)\b/i,
    resolveName: () => "Leg Press (Machine)",
    aliases: ["leg press (machine)"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes", "hamstrings"],
    defaultCategory: "machine",
    defaultTag: "leg_press"
  },
  {
    regex: /\b(leg\s*extensions?)\b/i,
    resolveName: () => "Leg Extension (Machine)",
    aliases: ["leg extension (machine)"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: [],
    defaultCategory: "machine",
    defaultTag: "leg_extension_curl"
  },
  {
    regex: /\b(leg\s*curls?|hamstring\s*curls?)\b/i,
    resolveName: () => "Seated Leg Curl (Machine)",
    aliases: ["seated leg curl (machine)"],
    pattern: "hip_dominant",
    primary: "hamstrings",
    secondary: ["calves"],
    defaultCategory: "machine",
    defaultTag: "leg_extension_curl"
  },
  {
    regex: /\b(smith\s*(?:machine\s*)?squats?)\b/i,
    resolveName: () => "Squat (Smith Machine)",
    aliases: ["squat (smith machine)"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes"],
    defaultCategory: "machine",
    defaultTag: "smith_machine"
  },
  {
    regex: /\b(squats?|back\s*squats?|front\s*squats?)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "dumbbell" ? "Goblet Squat" : "Squat (Barbell)",
    aliases: ["squat (barbell)"],
    pattern: "knee_dominant",
    primary: "quadriceps",
    secondary: ["glutes", "hamstrings"],
    defaultCategory: "barbell",
    defaultTag: "barbell_olympic"
  },
  {
    regex: /\b(calf\s*raises?)\b/i,
    resolveName: (eq) =>
      eq.explicit && eq.category === "machine"
        ? "Standing Calf Raise (Machine)"
        : "Standing Calf Raise (Dumbbell)",
    aliases: ["standing calf raise (dumbbell)", "standing calf raise (machine)"],
    pattern: "calf",
    primary: "calves",
    secondary: [],
    defaultCategory: "dumbbell",
    defaultTag: "dumbbell"
  },

  // Core & Conditioning
  {
    regex: /\b(hanging\s*(?:leg|knee)\s*raises?|leg\s*raises?)\b/i,
    resolveName: () => "Hanging Leg Raise",
    aliases: ["hanging leg raise"],
    pattern: "core",
    primary: "abdominals",
    secondary: [],
    defaultCategory: "none",
    defaultTag: "pullup_bar",
    exerciseType: "bodyweight_reps"
  },
  {
    regex: /\b(cable\s*crunch(?:es)?|rope\s*crunch(?:es)?|crunch(?:es)?|sit[-\s]?ups?)\b/i,
    resolveName: (eq, lower) =>
      eq.category === "machine" || /cable|rope/.test(lower) ? "Cable Crunch" : "Cable Crunch",
    aliases: ["cable crunch"],
    pattern: "core",
    primary: "abdominals",
    secondary: [],
    defaultCategory: "machine",
    defaultTag: "dual_adjustable_cable"
  },
  {
    regex: /\b(planks?|side\s*planks?|dead\s*bugs?|hollow\s*holds?)\b/i,
    resolveName: () => "Plank",
    aliases: ["plank"],
    pattern: "core",
    primary: "abdominals",
    secondary: [],
    defaultCategory: "none",
    defaultTag: "bodyweight",
    exerciseType: "duration",
    defaultDurationSec: 60
  },
  {
    regex: /\b(kettlebell\s*swings?|kb\s*swings?)\b/i,
    resolveName: () => "Kettlebell Swing",
    aliases: ["kettlebell swing"],
    pattern: "hip_dominant",
    primary: "glutes",
    secondary: ["hamstrings", "lower_back"],
    defaultCategory: "kettlebell",
    defaultTag: "kettlebell"
  },
  {
    regex: /\b(turkish\s*get[-\s]?ups?)\b/i,
    resolveName: () => "KB Turkish Get-Up",
    aliases: ["turkish get up"],
    pattern: "carry_or_complex",
    primary: "full_body",
    secondary: ["shoulders", "abdominals"],
    defaultCategory: "kettlebell",
    defaultTag: "kettlebell"
  }
];

function buildMovementFromSegment(segment: string, orderIndex: number): ExtractedMovement | null {
  const rawCollapsed = segment.replace(/#[A-Za-z0-9_]+/g, " ").replace(/\s+/g, " ").trim();
  if (rawCollapsed.length < 3) return null;

  const cleanTitleCandidate = stripListNoiseAndSchemes(rawCollapsed);
  if (cleanTitleCandidate.length < 2) return null;

  const lower = cleanTitleCandidate.toLowerCase();
  const eq = detectEquipment(lower);

  // 1. Around the World (Standing KB / Plate / DB Core & Shoulder Orbit vs Supine Chest Arc)
  if (/around the world/i.test(lower)) {
    const isSupineChest = /\b(bench|supine|chest|lying)\b/.test(lower);
    const aroundEq = /\b(plate)\b/.test(lower)
      ? { category: "plate" as const, tag: "plate" as const, shortTag: "Plate" }
      : /\b(dumbbell|db)\b/.test(lower)
        ? { category: "dumbbell" as const, tag: "dumbbell" as const, shortTag: "DB" }
        : { category: "kettlebell" as const, tag: "kettlebell" as const, shortTag: "KB" };
    const sr = parseSetsRepsDurationLoad(rawCollapsed, 3, 10, 12);
    const title = isSupineChest
      ? "Around the World (Dumbbell)"
      : `${aroundEq.shortTag} Around the World`;
    return {
      orderIndex,
      rawName: title,
      canonicalAliases: isSupineChest ? ["around the world (dumbbell)"] : [title.toLowerCase()],
      timestampStartSec: orderIndex * 12,
      isChainedComplex: false,
      movementPattern: isSupineChest ? "horizontal_push" : "core",
      resistanceProfile: "mid_range",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: aroundEq.category,
      specificHardwareTag: aroundEq.tag,
      primaryMuscle: isSupineChest ? "chest" : "abdominals",
      secondaryMuscles: isSupineChest ? ["shoulders"] : ["shoulders", "forearms"],
      supersetGroup: null,
      restSeconds: 60,
      warmupSets: 0,
      workingSets: sr.workingSets,
      repRange: sr.repRange ?? { start: 10, end: 12 },
      durationSeconds: null,
      prescribedLoad: sr.prescribedLoad ?? { value: 25, unit: "lb" },
      coachingCue: isSupineChest
        ? "Slight elbow bend, sweep dumbbells smoothly in a 180-degree halo on bench."
        : "Brace ribs down, pass weight smoothly around hips/torso with zero hip sway; reverse direction halfway."
    };
  }

  // 2. Chained Multi-Lift Complex (e.g., "DL -> Clean -> OHP", "Barbell Complex: Power Clean + Squat + Press")
  const matchedPhases: Array<{ idx: number; pat: PhasePattern }> = [];
  for (const pat of COMPLEX_PHASE_PATTERNS) {
    const m = pat.regex.exec(lower);
    if (m) {
      matchedPhases.push({ idx: m.index, pat });
    }
  }
  matchedPhases.sort((a, b) => a.idx - b.idx);
  const uniquePhases: PhasePattern[] = [];
  for (const item of matchedPhases) {
    if (!uniquePhases.some((u) => u.shortName === item.pat.shortName)) {
      uniquePhases.push(item.pat);
    }
  }

  const hasComplexConnector =
    /\bcomplex\b|\bflow\b|->|→|\+|with a /i.test(rawCollapsed) || uniquePhases.length >= 3;

  if (uniquePhases.length >= 2 && hasComplexConnector) {
    const complexEq: DetectedEquipment = eq.explicit
      ? eq
      : { category: "barbell", tag: "barbell_olympic", shortTag: "BB", explicit: false };
    const hasBottleneck = uniquePhases.some((p) => p.isBottleneck);
    const complexPhases = uniquePhases.map((p, idx) => ({
      phaseName: p.phaseName,
      primaryMuscle: p.primaryMuscle,
      isStrengthBottleneck: hasBottleneck ? p.isBottleneck : idx === uniquePhases.length - 1
    }));
    const shortChain = `${complexEq.shortTag} ${uniquePhases.map((p) => p.shortName).join(" -> ")}`.slice(
      0,
      36
    );
    const sr = parseSetsRepsDurationLoad(rawCollapsed, 4, 5, 6);
    const bottleneckName =
      complexPhases.find((p) => p.isStrengthBottleneck)?.phaseName ?? "Overhead Press";

    return {
      orderIndex,
      rawName: shortChain,
      canonicalAliases: [],
      timestampStartSec: orderIndex * 15,
      isChainedComplex: true,
      complexPhases,
      movementPattern: "carry_or_complex",
      resistanceProfile: "mid_range",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: complexEq.category,
      specificHardwareTag: complexEq.tag,
      primaryMuscle: "full_body",
      secondaryMuscles: Array.from(
        new Set(uniquePhases.map((p) => p.primaryMuscle).filter((m) => m !== "full_body"))
      ),
      supersetGroup: null,
      restSeconds: 120,
      warmupSets: 1,
      workingSets: sr.workingSets,
      repRange: sr.repRange ?? { start: 5, end: 6 },
      durationSeconds: null,
      prescribedLoad:
        sr.prescribedLoad ??
        (complexEq.category === "barbell" ? { value: 95, unit: "lb" } : { value: 35, unit: "lb" }),
      coachingCue: `Unbroken chain (${uniquePhases.map((p) => p.shortName).join(" -> ")}); pace load by ${bottleneckName} bottleneck.`
    };
  }

  // 3. Curated Single Exercise Library
  for (const cand of SINGLE_EXERCISE_LIBRARY) {
    if (cand.regex.test(lower)) {
      const sr = parseSetsRepsDurationLoad(rawCollapsed, 3, 8, 12);
      const resolvedName = cand.resolveName(eq, lower);
      const effectiveCategory: HevyEquipmentCategory =
        cand.exerciseType === "bodyweight_reps" || cand.exerciseType === "duration"
          ? "none"
          : eq.explicit
            ? eq.category
            : (cand.defaultCategory ?? eq.category);
      const effectiveTag: ExtractedMovement["specificHardwareTag"] =
        eq.explicit
          ? eq.tag
          : (cand.defaultTag ?? eq.tag);
      const isDuration = cand.exerciseType === "duration" || sr.durationSeconds != null;
      const durationSec = isDuration
        ? (sr.durationSeconds ?? cand.defaultDurationSec ?? 60)
        : null;

      return {
        orderIndex,
        rawName: resolvedName,
        canonicalAliases: cand.aliases,
        timestampStartSec: orderIndex * 15,
        isChainedComplex: false,
        movementPattern: cand.pattern,
        resistanceProfile: "mid_range",
        exerciseType: isDuration ? "duration" : (cand.exerciseType ?? "weight_reps"),
        requiredEquipmentCategory: effectiveCategory,
        specificHardwareTag: effectiveTag,
        primaryMuscle: cand.primary,
        secondaryMuscles: cand.secondary,
        supersetGroup: null,
        restSeconds: isDuration ? 60 : 90,
        warmupSets: 0,
        workingSets: sr.workingSets,
        repRange: isDuration ? null : (sr.repRange ?? { start: 8, end: 12 }),
        durationSeconds: durationSec,
        prescribedLoad: isDuration || cand.exerciseType === "bodyweight_reps" ? null : sr.prescribedLoad,
        coachingCue: isDuration
          ? "Brace ribs and pelvis neutral; breathe steadily throughout the hold."
          : "Controlled eccentric, full range of motion, stop 1-2 reps shy of form breakdown."
      };
    }
  }

  // 4. Generic Named Lift Catch-All (e.g., "Meadows Row 3x10", "JM Press 3x8", "Lu Raise 3x15")
  // Requires at least one genuine biomechanical movement keyword so non-workout sentences ("Me at the zoo") are rejected!
  const LIFT_ACTION_REGEX =
    /\b(press|curl|extension|pushdown|pulldown|row|squat|deadlift|rdl|lunge|raise|fly|flye|dip|pull[-\s]?up|chin[-\s]?up|push[-\s]?up|plank|crunch|sit[-\s]?up|thrust|bridge|clean|snatch|jerk|thruster|swing|carry|shrug|pullover)\b/i;
  if (LIFT_ACTION_REGEX.test(lower) && cleanTitleCandidate.length <= 56) {
    const sr = parseSetsRepsDurationLoad(rawCollapsed, 3, 8, 12);
    const primary: HevyMuscleGroup = /row|pulldown|pull[-\s]?up|chin/.test(lower)
      ? "upper_back"
      : /curl/.test(lower)
        ? "biceps"
        : /extension|pushdown|jm press/.test(lower)
          ? "triceps"
          : /squat|lunge/.test(lower)
            ? "quadriceps"
            : /deadlift|rdl|thrust|bridge|swing/.test(lower)
              ? "hamstrings"
              : /raise|shrug|clean|snatch|jerk/.test(lower)
                ? "shoulders"
                : /plank|crunch|sit[-\s]?up|carry/.test(lower)
                  ? "abdominals"
                  : "chest";
    const pattern: ExtractedMovement["movementPattern"] =
      primary === "upper_back"
        ? "horizontal_pull"
        : primary === "biceps"
          ? "elbow_flexion"
          : primary === "triceps"
            ? "elbow_extension"
            : primary === "quadriceps"
              ? "knee_dominant"
              : primary === "hamstrings"
                ? "hip_dominant"
                : primary === "shoulders"
                  ? "lateral_delt"
                  : primary === "abdominals"
                    ? "core"
                    : "horizontal_push";

    return {
      orderIndex,
      rawName: cleanTitleCandidate.slice(0, 48),
      canonicalAliases: [cleanTitleCandidate.toLowerCase()],
      timestampStartSec: orderIndex * 15,
      isChainedComplex: false,
      movementPattern: pattern,
      resistanceProfile: "mid_range",
      exerciseType: sr.durationSeconds ? "duration" : "weight_reps",
      requiredEquipmentCategory: sr.durationSeconds ? "none" : eq.category,
      specificHardwareTag: sr.durationSeconds ? "bodyweight" : eq.tag,
      primaryMuscle: primary,
      secondaryMuscles: [],
      supersetGroup: null,
      restSeconds: 90,
      warmupSets: 0,
      workingSets: sr.workingSets,
      repRange: sr.durationSeconds ? null : sr.repRange,
      durationSeconds: sr.durationSeconds,
      prescribedLoad: sr.prescribedLoad,
      confidence: 0.7,
      coachingCue: "Controlled eccentric, full range of motion, consistent tempo."
    };
  }

  return null;
}

function inferRoutineTitleFromMovements(
  movements: readonly ExtractedMovement[],
  rawHeader: string
): string {
  const cleanedHeader = stripListNoiseAndSchemes(rawHeader.split("|")[0] ?? "");
  // If rawHeader was just the first exercise line (e.g. "1. Incline DB Press 3x8-10") and there are multiple exercises,
  // infer a crisp split title rather than naming the whole routine after Exercise 1!
  if (movements.length === 1) {
    return movements[0]!.rawName.slice(0, 44);
  }
  const firstRawNorm = movements[0]!.rawName.toLowerCase();
  const headerLooksLikeSingleExercise =
    !cleanedHeader ||
    /^\d+\s*[.):\-]/.test(rawHeader.trim()) ||
    firstRawNorm.includes(cleanedHeader.toLowerCase()) ||
    cleanedHeader.toLowerCase().includes(firstRawNorm.split("(")[0]!.trim());

  if (!headerLooksLikeSingleExercise && cleanedHeader.length >= 4 && cleanedHeader.length <= 42) {
    return cleanedHeader;
  }

  const muscles = new Set(movements.map((m) => m.primaryMuscle));
  const hasComplex = movements.some((m) => m.isChainedComplex);
  const hasPush = muscles.has("chest") || muscles.has("shoulders") || muscles.has("triceps");
  const hasPull = muscles.has("lats") || muscles.has("upper_back") || muscles.has("biceps");
  const hasLegs =
    muscles.has("quadriceps") ||
    muscles.has("hamstrings") ||
    muscles.has("glutes") ||
    muscles.has("calves");

  if (hasPush && !hasPull && !hasLegs) return hasComplex ? "Push & Complex" : "Push Session";
  if (hasPull && !hasPush && !hasLegs) return "Pull Session";
  if (hasLegs && !hasPush && !hasPull) return "Leg Session";
  if (hasPush && hasPull && !hasLegs) return "Upper Session";
  if (hasComplex) return "Complex & Conditioning";
  return "Full Body Session";
}

/**
 * Deterministic ($0, 0-token) workout extractor from YouTube title/description,
 * Instagram Reel caption, or user-typed movement list.
 */
export function extractWorkoutFromTextDeterministic(params: {
  title: string;
  descriptionOrCaption?: string | null;
  creatorHandle?: string | null;
  sourcePlatform: VideoWorkoutExtract["sourcePlatform"];
  sourceUrl: string | null;
  /** Set false on live user URLs/prompts to throw NoWorkoutDetectedError instead of minting non-workout titles */
  allowGenericFallback?: boolean;
}): VideoWorkoutExtract {
  const combinedHeader = params.title.trim();
  const bodyText = (params.descriptionOrCaption ?? "").trim();

  // Deduplicate identical lines when title was derived from the first line of descriptionOrCaption
  const rawLines = [
    ...combinedHeader.split(/[\r\n;•]+/).map((l) => l.trim()).filter(Boolean),
    ...bodyText.split(/[\r\n;•]+/).map((l) => l.trim()).filter(Boolean)
  ];

  // Also split comma-separated exercise lists when a single line contains multiple schemes (e.g. "Bench Press 3x8, Incline DB Press 3x10")
  const candidateLines: string[] = [];
  for (const line of rawLines) {
    if (
      line.includes(",") &&
      !/->|→/.test(line) &&
      (line.match(/\d\s*[x×]\s*\d/g)?.length ?? 0) >= 2
    ) {
      candidateLines.push(
        ...line
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else {
      candidateLines.push(line);
    }
  }

  const movements: ExtractedMovement[] = [];
  const seenKeys = new Set<string>();

  for (const line of candidateLines) {
    const subSegments =
      /around the world/i.test(line) && /(->|→|\bclean\b|\bdeadlift\b)/i.test(line)
        ? line.split(
            /\s*(?:,|\band\b|\+)\s*(?=(?:kb|kettlebell|plate|db|dumbbell)?\s*around the world)/i
          )
        : [line];

    for (const seg of subSegments) {
      const m = buildMovementFromSegment(seg, movements.length);
      if (m) {
        const dedupeKey = `${m.rawName.toLowerCase()}::${m.specificHardwareTag}`;
        if (!seenKeys.has(dedupeKey)) {
          seenKeys.add(dedupeKey);
          movements.push(m);
        }
      }
    }
    if (movements.length >= 12) break;
  }

  if (movements.length === 0) {
    if (params.allowGenericFallback === false) {
      throw new NoWorkoutDetectedError();
    }
    const cleanTitle = stripListNoiseAndSchemes(combinedHeader.split("|")[0] ?? "").slice(0, 36);
    const eq = detectEquipment(`${combinedHeader} ${bodyText}`.toLowerCase());
    movements.push({
      orderIndex: 0,
      rawName: cleanTitle || "Custom Reel Movement",
      canonicalAliases: [],
      timestampStartSec: 0,
      isChainedComplex: false,
      movementPattern: "carry_or_complex",
      resistanceProfile: "mid_range",
      exerciseType: "weight_reps",
      requiredEquipmentCategory: eq.category,
      specificHardwareTag: eq.tag,
      primaryMuscle: "full_body",
      secondaryMuscles: ["abdominals", "shoulders"],
      supersetGroup: null,
      restSeconds: 90,
      warmupSets: 0,
      workingSets: 3,
      repRange: { start: 8, end: 12 },
      durationSeconds: null,
      prescribedLoad: null,
      coachingCue: "Maintain crisp control and consistent tempo throughout each rep."
    });
  }

  const conciseRoutineTitle = inferRoutineTitleFromMovements(movements, combinedHeader);

  return VideoWorkoutExtractSchema.parse({
    sourcePlatform: params.sourcePlatform,
    sourceUrl: params.sourceUrl,
    videoTitle: combinedHeader.slice(0, 160) || "Workout Video",
    creatorHandle: params.creatorHandle ?? null,
    durationSec: 45,
    processingModeUsed: "static_1fps",
    routineTitle: conciseRoutineTitle,
    routineSummary: `Compiled ${movements.length} movement${movements.length === 1 ? "" : "s"} from ${params.sourcePlatform === "instagram_reel" ? "Instagram Reel" : "workout video"}.`,
    estimatedMinutes: Math.max(12, movements.length * 9),
    movements
  });
}

/**
 * Attempts Gemini 4 text/caption extraction first when an active Gemini API key has quota,
 * falling back seamlessly to `extractWorkoutFromTextDeterministic` on 402/429/missing key.
 */
export async function extractWorkoutFromCaptionOrText(params: {
  apiKey?: string | null;
  text: string;
  sourcePlatform?: VideoWorkoutExtract["sourcePlatform"];
  sourceUrl?: string | null;
  creatorHandle?: string | null;
  allowGenericFallback?: boolean;
}): Promise<{ extract: VideoWorkoutExtract; usedGemini: boolean }> {
  const platform = params.sourcePlatform ?? "instagram_reel";
  if (params.apiKey?.trim()) {
    try {
      const client = new GoogleGenAI({ apiKey: params.apiKey.trim() });
      const interaction = await client.interactions.create({
        model: DEFAULT_GEMINI_VIDEO_MODEL,
        input: [
          {
            type: "text",
            text: `Compile this workout video caption/description into structured Hevy exercises (use concise short names <= 32 chars like "BB DL -> Clean -> OHP" or "KB Around the World"; mark multi-lift chains with isChainedComplex=true): "${params.text.slice(0, 1500)}"`
          }
        ],
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: WORKOUT_EXTRACT_JSON_SCHEMA
        }
      });
      if (interaction.output_text) {
        const raw = JSON.parse(interaction.output_text) as {
          routineTitle?: string;
          movements?: unknown[];
        };
        if (Array.isArray(raw.movements) && raw.movements.length > 0) {
          const det = extractWorkoutFromTextDeterministic({
            title: raw.routineTitle ?? params.text.split(/[\r\n;]+/)[0]?.slice(0, 50) ?? "Workout",
            descriptionOrCaption: params.text,
            creatorHandle: params.creatorHandle,
            sourcePlatform: platform,
            sourceUrl: params.sourceUrl ?? null,
            allowGenericFallback: params.allowGenericFallback
          });
          return { extract: det, usedGemini: true };
        }
      }
    } catch (err) {
      if (err instanceof NoWorkoutDetectedError) throw err;
      // Fall through to deterministic biomechanics parser on 402/429/network error
    }
  }

  return {
    extract: extractWorkoutFromTextDeterministic({
      title: params.text.split(/[\r\n;]+/)[0]?.slice(0, 80) || "Reel Compound Flow",
      descriptionOrCaption: params.text,
      creatorHandle: params.creatorHandle,
      sourcePlatform: platform,
      sourceUrl: params.sourceUrl ?? null,
      allowGenericFallback: params.allowGenericFallback
    }),
    usedGemini: false
  };
}
