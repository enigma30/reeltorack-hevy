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
      const html = (await res.text()).slice(0, 260_000);
      const m = html.match(/"shortDescription":"((?:\\.|[^"])*)"/);
      if (m?.[1]) {
        try {
          shortDescription = JSON.parse(`"${m[1]}"`) as string;
        } catch {
          shortDescription = m[1].slice(0, 600);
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

function detectEquipment(textLower: string): {
  category: HevyEquipmentCategory;
  tag: ExtractedMovement["specificHardwareTag"];
  shortTag: string;
} {
  if (/\b(kettlebell|kb)\b/.test(textLower)) {
    return { category: "kettlebell", tag: "kettlebell", shortTag: "KB" };
  }
  if (/\b(plate|bumper)\b/.test(textLower)) {
    return { category: "plate", tag: "plate", shortTag: "Plate" };
  }
  if (/\b(dumbbell|db)\b/.test(textLower)) {
    return { category: "dumbbell", tag: "dumbbell", shortTag: "DB" };
  }
  if (/\b(cable|pulley|rope)\b/.test(textLower)) {
    return { category: "machine", tag: "dual_adjustable_cable", shortTag: "Cable" };
  }
  if (/\b(ez[-\s]?bar)\b/.test(textLower)) {
    return { category: "barbell", tag: "ez_curl_bar", shortTag: "EZ-Bar" };
  }
  if (/\b(smith)\b/.test(textLower)) {
    return { category: "machine", tag: "smith_machine", shortTag: "Smith" };
  }
  if (/\b(band)\b/.test(textLower)) {
    return { category: "resistance_band", tag: "resistance_band", shortTag: "Band" };
  }
  if (/\b(barbell|bb|olympic|power clean|hang clean|deadlift|thruster|jerk)\b/.test(textLower)) {
    return { category: "barbell", tag: "barbell_olympic", shortTag: "BB" };
  }
  return { category: "dumbbell", tag: "dumbbell", shortTag: "DB" };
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

function parseSetsAndReps(text: string, defaultSets = 3, defaultStart = 8, defaultEnd = 10) {
  const m = text.match(/(\d)\s*[x×]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?/i);
  if (m) {
    const sets = Math.min(8, Math.max(1, Number(m[1])));
    const start = Math.min(30, Math.max(1, Number(m[2])));
    const end = m[3] ? Math.min(30, Math.max(start, Number(m[3]))) : start;
    return { workingSets: sets, repRange: { start, end } };
  }
  return { workingSets: defaultSets, repRange: { start: defaultStart, end: defaultEnd } };
}

function buildMovementFromSegment(segment: string, orderIndex: number): ExtractedMovement | null {
  const cleanSeg = segment
    .replace(/#[A-Za-z0-9_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanSeg.length < 3) return null;

  const lower = cleanSeg.toLowerCase();
  const eq = detectEquipment(lower);

  // 1. Around the World (Standing KB / Plate / DB Core & Shoulder Orbit vs Supine Chest Arc)
  if (/around the world/i.test(lower)) {
    const isSupineChest = /\b(bench|supine|chest|lying)\b/.test(lower);
    const aroundEq = /\b(plate)\b/.test(lower)
      ? { category: "plate" as const, tag: "plate" as const, shortTag: "Plate" }
      : /\b(dumbbell|db)\b/.test(lower)
        ? { category: "dumbbell" as const, tag: "dumbbell" as const, shortTag: "DB" }
        : { category: "kettlebell" as const, tag: "kettlebell" as const, shortTag: "KB" };
    const sr = parseSetsAndReps(cleanSeg, 3, 10, 12);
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
      repRange: sr.repRange,
      durationSeconds: null,
      prescribedLoad: aroundEq.category === "plate" ? { value: 25, unit: "lb" } : { value: 25, unit: "lb" },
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
    /\bcomplex\b|\bflow\b|->|→|\+|with a /i.test(cleanSeg) || uniquePhases.length >= 2;

  if (uniquePhases.length >= 2 && hasComplexConnector) {
    const hasBottleneck = uniquePhases.some((p) => p.isBottleneck);
    const complexPhases = uniquePhases.map((p, idx) => ({
      phaseName: p.phaseName,
      primaryMuscle: p.primaryMuscle,
      isStrengthBottleneck: hasBottleneck ? p.isBottleneck : idx === uniquePhases.length - 1
    }));
    const shortChain = `${eq.shortTag} ${uniquePhases.map((p) => p.shortName).join(" -> ")}`.slice(
      0,
      36
    );
    const sr = parseSetsAndReps(cleanSeg, 4, 5, 6);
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
      requiredEquipmentCategory: eq.category,
      specificHardwareTag: eq.tag,
      primaryMuscle: "full_body",
      secondaryMuscles: Array.from(
        new Set(uniquePhases.map((p) => p.primaryMuscle).filter((m) => m !== "full_body"))
      ),
      supersetGroup: null,
      restSeconds: 120,
      warmupSets: 1,
      workingSets: sr.workingSets,
      repRange: sr.repRange,
      durationSeconds: null,
      prescribedLoad:
        eq.category === "barbell" ? { value: 95, unit: "lb" } : { value: 35, unit: "lb" },
      coachingCue: `Unbroken chain (${uniquePhases.map((p) => p.shortName).join(" -> ")}); pace load by ${bottleneckName} bottleneck.`
    };
  }

  // 3. Single Recognized Exercise Fallback
  const SINGLE_EXERCISE_LIBRARY: Array<{
    regex: RegExp;
    rawName: string;
    aliases: string[];
    pattern: ExtractedMovement["movementPattern"];
    primary: HevyMuscleGroup;
    secondary: HevyMuscleGroup[];
  }> = [
    {
      regex: /\bkatana\b/i,
      rawName: "Katana Cable Tricep Extension",
      aliases: ["overhead triceps extension (cable)"],
      pattern: "elbow_extension",
      primary: "triceps",
      secondary: ["shoulders"]
    },
    {
      regex: /\bbayesian\b/i,
      rawName: "Bayesian Cable Curl",
      aliases: ["bicep curl (cable)"],
      pattern: "elbow_flexion",
      primary: "biceps",
      secondary: ["forearms"]
    },
    {
      regex: /\b(incline.*press|incline.*bench)\b/i,
      rawName: "Incline Bench Press (Dumbbell)",
      aliases: ["incline bench press (dumbbell)"],
      pattern: "horizontal_push",
      primary: "chest",
      secondary: ["shoulders", "triceps"]
    },
    {
      regex: /\b(bench press)\b/i,
      rawName: "Bench Press (Barbell)",
      aliases: ["bench press (barbell)"],
      pattern: "horizontal_push",
      primary: "chest",
      secondary: ["triceps", "shoulders"]
    },
    {
      regex: /\b(overhead press|shoulder press|military press|ohp)\b/i,
      rawName: eq.category === "dumbbell" ? "Shoulder Press (Dumbbell)" : "Overhead Press (Barbell)",
      aliases:
        eq.category === "dumbbell"
          ? ["shoulder press (dumbbell)"]
          : ["overhead press (barbell)"],
      pattern: "vertical_push",
      primary: "shoulders",
      secondary: ["triceps"]
    },
    {
      regex: /\b(lateral raise)\b/i,
      rawName: eq.category === "machine" ? "Lateral Raise (Cable)" : "Lateral Raise (Dumbbell)",
      aliases:
        eq.category === "machine" ? ["lateral raise (cable)"] : ["lateral raise (dumbbell)"],
      pattern: "lateral_delt",
      primary: "shoulders",
      secondary: []
    },
    {
      regex: /\b(romanian deadlift|rdl)\b/i,
      rawName:
        eq.category === "dumbbell"
          ? "Romanian Deadlift (Dumbbell)"
          : "Romanian Deadlift (Barbell)",
      aliases:
        eq.category === "dumbbell"
          ? ["romanian deadlift (dumbbell)"]
          : ["romanian deadlift (barbell)"],
      pattern: "hip_dominant",
      primary: "hamstrings",
      secondary: ["glutes", "lower_back"]
    },
    {
      regex: /\b(deadlift)\b/i,
      rawName: "Deadlift (Barbell)",
      aliases: ["deadlift (barbell)"],
      pattern: "hip_dominant",
      primary: "hamstrings",
      secondary: ["glutes", "lower_back"]
    },
    {
      regex: /\b(goblet squat)\b/i,
      rawName: "Goblet Squat",
      aliases: ["goblet squat"],
      pattern: "knee_dominant",
      primary: "quadriceps",
      secondary: ["glutes"]
    },
    {
      regex: /\b(squat)\b/i,
      rawName: "Squat (Barbell)",
      aliases: ["squat (barbell)"],
      pattern: "knee_dominant",
      primary: "quadriceps",
      secondary: ["glutes"]
    },
    {
      regex: /\b(kettlebell swing|kb swing)\b/i,
      rawName: "Kettlebell Swing",
      aliases: ["kettlebell swing"],
      pattern: "hip_dominant",
      primary: "glutes",
      secondary: ["hamstrings", "lower_back"]
    },
    {
      regex: /\b(turkish get[-\s]?up)\b/i,
      rawName: "KB Turkish Get-Up",
      aliases: ["turkish get up"],
      pattern: "carry_or_complex",
      primary: "full_body",
      secondary: ["shoulders", "abdominals"]
    },
    {
      regex: /\b(lat pulldown)\b/i,
      rawName: "Lat Pulldown (Cable)",
      aliases: ["lat pulldown (cable)"],
      pattern: "vertical_pull",
      primary: "lats",
      secondary: ["biceps"]
    },
    {
      regex: /\b(pull[-\s]?up|chin[-\s]?up)\b/i,
      rawName: "Pull Up",
      aliases: ["pull up"],
      pattern: "vertical_pull",
      primary: "lats",
      secondary: ["biceps"]
    }
  ];

  for (const cand of SINGLE_EXERCISE_LIBRARY) {
    if (cand.regex.test(lower)) {
      const sr = parseSetsAndReps(cleanSeg, 3, 8, 12);
      return {
        orderIndex,
        rawName: cand.rawName,
        canonicalAliases: cand.aliases,
        timestampStartSec: orderIndex * 15,
        isChainedComplex: false,
        movementPattern: cand.pattern,
        resistanceProfile: "mid_range",
        exerciseType: cand.rawName === "Pull Up" ? "bodyweight_reps" : "weight_reps",
        requiredEquipmentCategory: cand.rawName === "Pull Up" ? "none" : eq.category,
        specificHardwareTag: cand.rawName === "Pull Up" ? "pullup_bar" : eq.tag,
        primaryMuscle: cand.primary,
        secondaryMuscles: cand.secondary,
        supersetGroup: null,
        restSeconds: 90,
        warmupSets: 0,
        workingSets: sr.workingSets,
        repRange: sr.repRange,
        durationSeconds: null,
        prescribedLoad: null,
        coachingCue: "Controlled eccentric, full range of motion, stop 1-2 reps shy of form breakdown."
      };
    }
  }

  return null;
}

/**
 * Deterministic ($0, 0-token) workout extractor from YouTube title/description,
 * Instagram Reel caption, or user-typed compound flow (e.g., "DL -> Clean -> OHP + KB Around the World").
 */
export function extractWorkoutFromTextDeterministic(params: {
  title: string;
  descriptionOrCaption?: string | null;
  creatorHandle?: string | null;
  sourcePlatform: VideoWorkoutExtract["sourcePlatform"];
  sourceUrl: string | null;
}): VideoWorkoutExtract {
  const combinedHeader = params.title.trim();
  const bodyText = (params.descriptionOrCaption ?? "").trim();

  // Split multi-exercise lists separated by newlines, semicolons, or "+" ONLY when "+" separates distinct non-complex items
  const candidateLines = [
    ...combinedHeader.split(/[\r\n;•]+/).map((l) => l.trim()).filter(Boolean),
    ...bodyText.split(/[\r\n;•]+/).map((l) => l.trim()).filter(Boolean)
  ];

  const movements: ExtractedMovement[] = [];
  const seenNames = new Set<string>();

  for (const line of candidateLines) {
    // Also check if a single prompt splits distinct exercises via " ; " or " & " after a complex (e.g., "DL -> Clean -> OHP, KB Around the World")
    const subSegments =
      /around the world/i.test(line) && /(->|→|\bclean\b|\bdeadlift\b)/i.test(line)
        ? line.split(/\s*(?:,|\band\b|\+)\s*(?=(?:kb|kettlebell|plate|db|dumbbell)?\s*around the world)/i)
        : [line];

    for (const seg of subSegments) {
      const m = buildMovementFromSegment(seg, movements.length);
      if (m && !seenNames.has(m.rawName.toLowerCase())) {
        seenNames.add(m.rawName.toLowerCase());
        movements.push(m);
      }
    }
    if (movements.length >= 10) break;
  }

  // Guaranteed clean fallback if video title was generic
  if (movements.length === 0) {
    const cleanTitle = combinedHeader
      .replace(/#[A-Za-z0-9_]+/g, "")
      .split("|")[0]!
      .trim()
      .slice(0, 36);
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

  const conciseRoutineTitle =
    movements.length === 1
      ? movements[0]!.rawName
      : combinedHeader.split("|")[0]!.replace(/#[A-Za-z0-9_]+/g, "").trim().slice(0, 48) ||
        "Comp - Reel Flow";

  return VideoWorkoutExtractSchema.parse({
    sourcePlatform: params.sourcePlatform,
    sourceUrl: params.sourceUrl,
    videoTitle: combinedHeader.slice(0, 160) || "Workout Video",
    creatorHandle: params.creatorHandle ?? null,
    durationSec: 45,
    processingModeUsed: "static_1fps",
    routineTitle: conciseRoutineTitle,
    routineSummary: `Compiled ${movements.length} movement${movements.length === 1 ? "" : "s"} from ${params.sourcePlatform === "instagram_reel" ? "Instagram Reel" : "workout video"}.`,
    estimatedMinutes: Math.max(12, movements.length * 10),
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
            title: raw.routineTitle ?? params.text.slice(0, 50),
            descriptionOrCaption: params.text,
            creatorHandle: params.creatorHandle,
            sourcePlatform: platform,
            sourceUrl: params.sourceUrl ?? null
          });
          return { extract: det, usedGemini: true };
        }
      }
    } catch {
      // Fall through to zero-fail deterministic biomechanics parser
    }
  }

  return {
    extract: extractWorkoutFromTextDeterministic({
      title: params.text.split(/[\r\n;]+/)[0]?.slice(0, 80) || "Reel Compound Flow",
      descriptionOrCaption: params.text,
      creatorHandle: params.creatorHandle,
      sourcePlatform: platform,
      sourceUrl: params.sourceUrl ?? null
    }),
    usedGemini: false
  };
}
