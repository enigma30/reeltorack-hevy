import { GoogleGenAI } from "@google/genai";
import {
  normalizeToHevyEquipmentCategory,
  VideoWorkoutExtract,
  VideoWorkoutExtractSchema
} from "@reeltorack/shared";
import { fetchYoutubeOembedMetadata, parseWorkoutVideoUrl } from "./url-parser.js";

export const DEFAULT_GEMINI_VIDEO_MODEL = "gemini-4-hydrogen";

const WORKOUT_SYSTEM_INSTRUCTION = `You are an elite strength & hypertrophy biomechanics compiler for the Hevy workout app.
Watch the workout video (both visual movement frames, equipment/cable setup, grip, bench angle, on-screen text, and spoken coaching cues) and extract a structured playable workout routine.

Rules:
1. Preserve distinct biomechanical exercise names (e.g., "Katana Cable Tricep Extension", "Bayesian Cable Curl", "Meadows Row", "Pendulum Squat", "DB Bear Complex") in rawName while adding standard synonyms in canonicalAliases.
2. If an exercise chains multiple distinct lifts in each rep (e.g., "Deadlift -> Hang Clean -> Push Press"), set isChainedComplex=true and populate complexPhases (marking the weakest lift like Overhead Press with isStrengthBottleneck=true).
3. If two or more exercises are performed back-to-back as a superset or circuit, assign them the same integer supersetGroup (1, 2, ...); otherwise set supersetGroup to null.
4. Set confidence between 0.0 and 1.0 (use < 0.75 when sets, reps, or exact equipment had to be inferred rather than shown/stated).
5. Map requiredEquipmentCategory strictly to one of: none, barbell, dumbbell, kettlebell, machine, plate, resistance_band, suspension, other (use "machine" for cable machines and Smith machines).
6. Record timestampStartSec (in integer seconds from 0) where each exercise demonstration begins, and write a concise, actionable coachingCue (max 200 chars: setup angle, grip, tempo/pause, RIR).`;

export const WORKOUT_EXTRACT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["routineTitle", "routineSummary", "estimatedMinutes", "movements"],
  properties: {
    videoTitle: { type: "string" },
    creatorHandle: { type: "string", nullable: true },
    durationSec: { type: "number", nullable: true },
    routineTitle: { type: "string" },
    routineSummary: { type: "string" },
    estimatedMinutes: { type: "integer" },
    movements: {
      type: "array",
      minItems: 1,
      maxItems: 14,
      items: {
        type: "object",
        required: [
          "orderIndex",
          "rawName",
          "isChainedComplex",
          "movementPattern",
          "resistanceProfile",
          "exerciseType",
          "requiredEquipmentCategory",
          "specificHardwareTag",
          "primaryMuscle",
          "workingSets",
          "restSeconds",
          "coachingCue"
        ],
        properties: {
          orderIndex: { type: "integer" },
          rawName: { type: "string" },
          canonicalAliases: { type: "array", items: { type: "string" } },
          timestampStartSec: { type: "number", nullable: true },
          isChainedComplex: { type: "boolean" },
          complexPhases: {
            type: "array",
            items: {
              type: "object",
              required: ["phaseName", "primaryMuscle", "isStrengthBottleneck"],
              properties: {
                phaseName: { type: "string" },
                primaryMuscle: { type: "string" },
                isStrengthBottleneck: { type: "boolean" }
              }
            }
          },
          movementPattern: {
            type: "string",
            enum: [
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
            ]
          },
          resistanceProfile: {
            type: "string",
            enum: ["lengthened_biased", "mid_range", "shortened_biased", "constant_cable"]
          },
          exerciseType: {
            type: "string",
            enum: [
              "weight_reps",
              "reps_only",
              "bodyweight_reps",
              "bodyweight_assisted_reps",
              "duration",
              "weight_duration",
              "distance_duration",
              "short_distance_weight"
            ]
          },
          requiredEquipmentCategory: {
            type: "string",
            enum: [
              "none",
              "barbell",
              "dumbbell",
              "kettlebell",
              "machine",
              "plate",
              "resistance_band",
              "suspension",
              "other"
            ]
          },
          specificHardwareTag: {
            type: "string",
            enum: [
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
            ]
          },
          primaryMuscle: {
            type: "string",
            enum: [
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
            ]
          },
          secondaryMuscles: {
            type: "array",
            items: { type: "string" }
          },
          supersetGroup: { type: "integer", nullable: true },
          restSeconds: { type: "integer" },
          warmupSets: { type: "integer" },
          workingSets: { type: "integer" },
          repStart: { type: "integer", nullable: true },
          repEnd: { type: "integer", nullable: true },
          durationSeconds: { type: "integer", nullable: true },
          confidence: { type: "number" },
          coachingCue: { type: "string" }
        }
      }
    }
  }
};

function sanitizeAndParseExtract(
  rawJsonText: string,
  meta: {
    sourcePlatform: VideoWorkoutExtract["sourcePlatform"];
    sourceUrl: string | null;
    fallbackTitle: string;
    fallbackCreator: string | null;
    processingModeUsed: VideoWorkoutExtract["processingModeUsed"];
  }
): VideoWorkoutExtract {
  const raw = JSON.parse(rawJsonText) as Record<string, unknown>;
  const rawMovements = Array.isArray(raw.movements) ? raw.movements : [];

  const normalizedMovements = rawMovements.map((item, idx) => {
    const m = item as Record<string, unknown>;
    const repStart = typeof m.repStart === "number" ? m.repStart : null;
    const repEnd = typeof m.repEnd === "number" ? m.repEnd : repStart;
    const existingRepRange =
      m.repRange && typeof m.repRange === "object" ? (m.repRange as { start?: number; end?: number }) : null;

    const repRange =
      existingRepRange?.start != null
        ? {
            start: Math.max(1, Math.round(existingRepRange.start)),
            end: Math.max(1, Math.round(existingRepRange.end ?? existingRepRange.start))
          }
        : repStart != null
          ? { start: Math.max(1, Math.round(repStart)), end: Math.max(1, Math.round(repEnd ?? repStart)) }
          : m.durationSeconds != null
            ? null
            : { start: 8, end: 12 };

    return {
      orderIndex: typeof m.orderIndex === "number" ? m.orderIndex : idx,
      rawName: String(m.rawName ?? `Exercise ${idx + 1}`).slice(0, 120),
      canonicalAliases: Array.isArray(m.canonicalAliases)
        ? m.canonicalAliases.map((a) => String(a))
        : [],
      timestampStartSec:
        typeof m.timestampStartSec === "number" && m.timestampStartSec >= 0
          ? Math.round(m.timestampStartSec)
          : null,
      isChainedComplex: Boolean(m.isChainedComplex),
      complexPhases: Array.isArray(m.complexPhases) ? m.complexPhases : undefined,
      movementPattern: m.movementPattern ?? "horizontal_push",
      resistanceProfile: m.resistanceProfile ?? "mid_range",
      exerciseType: m.exerciseType ?? "weight_reps",
      requiredEquipmentCategory: normalizeToHevyEquipmentCategory(
        String(m.requiredEquipmentCategory ?? "other")
      ),
      specificHardwareTag: m.specificHardwareTag ?? "dumbbell",
      primaryMuscle: m.primaryMuscle ?? "other",
      secondaryMuscles: Array.isArray(m.secondaryMuscles) ? m.secondaryMuscles : [],
      supersetGroup: typeof m.supersetGroup === "number" ? m.supersetGroup : null,
      restSeconds:
        typeof m.restSeconds === "number"
          ? Math.min(600, Math.max(15, Math.round(m.restSeconds)))
          : 90,
      warmupSets:
        typeof m.warmupSets === "number" ? Math.min(4, Math.max(0, Math.round(m.warmupSets))) : 0,
      workingSets:
        typeof m.workingSets === "number" ? Math.min(8, Math.max(1, Math.round(m.workingSets))) : 3,
      repRange,
      durationSeconds: typeof m.durationSeconds === "number" ? Math.round(m.durationSeconds) : null,
      prescribedLoad: null,
      confidence:
        typeof m.confidence === "number" && Number.isFinite(m.confidence)
          ? Math.min(1, Math.max(0.1, Number(m.confidence.toFixed(2))))
          : 0.9,
      coachingCue: String(m.coachingCue ?? "").slice(0, 260)
    };
  });

  return VideoWorkoutExtractSchema.parse({
    sourcePlatform: meta.sourcePlatform,
    sourceUrl: meta.sourceUrl,
    videoTitle: String(raw.videoTitle ?? meta.fallbackTitle).slice(0, 160),
    creatorHandle:
      raw.creatorHandle != null ? String(raw.creatorHandle) : meta.fallbackCreator,
    durationSec: typeof raw.durationSec === "number" ? raw.durationSec : null,
    processingModeUsed: meta.processingModeUsed,
    routineTitle: String(raw.routineTitle ?? meta.fallbackTitle).slice(0, 120),
    routineSummary: String(raw.routineSummary ?? "").slice(0, 400),
    estimatedMinutes:
      typeof raw.estimatedMinutes === "number"
        ? Math.min(180, Math.max(5, Math.round(raw.estimatedMinutes)))
        : 45,
    movements: normalizedMovements
  });
}

/**
 * Extracts a structured workout routine directly from a public YouTube or YouTube Shorts URL
 * using @google/genai (>= 3.8.0) Interactions API:
 * - Shorts / short clips (<= 5 min): Static 1-FPS single-pass for lowest latency (~5s)
 * - Long-form YouTube breakdowns (> 5 min): Agentic video understanding (processing: "agentic")
 */
export async function extractWorkoutFromYoutubeUrl(params: {
  apiKey: string;
  youtubeUrl: string;
  forceProcessingMode?: "static" | "agentic";
  model?: string;
  clientOverride?: GoogleGenAI;
}): Promise<VideoWorkoutExtract> {
  const parsedUrl = parseWorkoutVideoUrl(params.youtubeUrl);
  if (parsedUrl.platform !== "youtube" && parsedUrl.platform !== "youtube_short") {
    throw new Error(`Not a valid YouTube URL: ${params.youtubeUrl}`);
  }

  const oembed = await fetchYoutubeOembedMetadata(parsedUrl.normalizedUrl);
  const useAgentic =
    params.forceProcessingMode === "agentic" ||
    (params.forceProcessingMode !== "static" && !parsedUrl.isShortFormHint);

  const client = params.clientOverride ?? new GoogleGenAI({ apiKey: params.apiKey });
  const videoInputBlock: Record<string, unknown> = {
    type: "video",
    uri: parsedUrl.normalizedUrl,
    ...(useAgentic ? { processing: "agentic" } : {})
  };

  const contextHint = oembed
    ? `Video Title: "${oembed.title}" by ${oembed.authorName ?? "Creator"}. `
    : "";

  const interaction = await client.interactions.create({
    model: params.model ?? DEFAULT_GEMINI_VIDEO_MODEL,
    system_instruction: WORKOUT_SYSTEM_INSTRUCTION,
    input: [
      videoInputBlock as never,
      {
        type: "text",
        text: `${contextHint}Extract every workout exercise, set count, rep range, rest period, and timestamped biomechanics form cue into JSON.`
      }
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: WORKOUT_EXTRACT_JSON_SCHEMA
    }
  });

  if (!interaction.output_text) {
    throw new Error("Gemini 4 returned an empty workout extraction response.");
  }

  return sanitizeAndParseExtract(interaction.output_text, {
    sourcePlatform: parsedUrl.platform,
    sourceUrl: parsedUrl.normalizedUrl,
    fallbackTitle: oembed?.title ?? "YouTube Workout",
    fallbackCreator: oembed?.authorName ?? null,
    processingModeUsed: useAgentic ? "agentic_timeline" : "static_1fps"
  });
}

/**
 * Extracts a structured workout routine from an uploaded video clip (saved IG Reel, TikTok, or camera roll)
 * via the Gemini Files API, cleaning up the remote uploaded file in `finally`.
 */
export async function extractWorkoutFromVideoFile(params: {
  apiKey: string;
  filePath: string;
  mimeType: string;
  sourcePlatform?: "instagram_reel" | "tiktok" | "upload";
  sourceUrl?: string | null;
  captionHint?: string | null;
  model?: string;
  clientOverride?: GoogleGenAI;
}): Promise<VideoWorkoutExtract> {
  const client = params.clientOverride ?? new GoogleGenAI({ apiKey: params.apiKey });
  let uploaded = await client.files.upload({
    file: params.filePath,
    config: { mimeType: params.mimeType }
  });

  try {
    let attempts = 0;
    while (uploaded.state === "PROCESSING" && attempts < 25) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      uploaded = await client.files.get({ name: uploaded.name ?? "" });
      attempts += 1;
    }
    if (uploaded.state === "FAILED" || !uploaded.uri) {
      throw new Error("Gemini Files API failed to process uploaded video clip.");
    }

    const hintText = params.captionHint
      ? `Social Caption Context: "${params.captionHint.slice(0, 500)}". `
      : "";

    const interaction = await client.interactions.create({
      model: params.model ?? DEFAULT_GEMINI_VIDEO_MODEL,
      system_instruction: WORKOUT_SYSTEM_INSTRUCTION,
      input: [
        {
          type: "video",
          uri: uploaded.uri,
          mime_type: (uploaded.mimeType ?? params.mimeType) as "video/mp4"
        },
        {
          type: "text",
          text: `${hintText}Extract every demonstrated workout exercise, set count, rep range, rest time, and form cue into JSON.`
        }
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: WORKOUT_EXTRACT_JSON_SCHEMA
      }
    });

    if (!interaction.output_text) {
      throw new Error("Gemini 4 returned empty output for uploaded workout video.");
    }

    return sanitizeAndParseExtract(interaction.output_text, {
      sourcePlatform: params.sourcePlatform ?? "upload",
      sourceUrl: params.sourceUrl ?? null,
      fallbackTitle: "Uploaded Reel Workout",
      fallbackCreator: null,
      processingModeUsed: "static_1fps"
    });
  } finally {
    if (uploaded.name) {
      await client.files.delete({ name: uploaded.name }).catch(() => undefined);
    }
  }
}

export async function validateGeminiApiKeyLive(
  apiKey: string,
  options?: { model?: string; clientOverride?: GoogleGenAI }
): Promise<{
  ok: boolean;
  status: "ok" | "invalid" | "quota";
  model: string;
  message: string;
}> {
  const trimmed = apiKey.trim();
  const model =
    options?.model?.trim() ||
    process.env.GEMINI_MODEL_DEFAULT?.trim() ||
    DEFAULT_GEMINI_VIDEO_MODEL;
  if (trimmed.length < 20) {
    return {
      ok: false,
      status: "invalid",
      model,
      message: "Enter a valid Google AI Studio key (starts with AIza...)."
    };
  }

  try {
    const client = options?.clientOverride ?? new GoogleGenAI({ apiKey: trimmed });
    await client.interactions.create({
      model,
      input: "Reply OK",
      generation_config: {
        max_output_tokens: 16,
        thinking_level: "low"
      }
    });
    return {
      ok: true,
      status: "ok",
      model,
      message: "Key works"
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (/\b(402|429|quota|rate[_\s-]?limit|resource_exhausted|credits|billing)\b/i.test(msg)) {
      return {
        ok: false,
        status: "quota",
        model,
        message: "Key recognized, but its current free quota or billing limit is reached."
      };
    }
    return {
      ok: false,
      status: "invalid",
      model,
      message: "Key was rejected by Google AI Studio — double-check and try again."
    };
  }
}
