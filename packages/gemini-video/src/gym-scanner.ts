import { GoogleGenAI } from "@google/genai";
import { GymProfile, GymProfileSchema } from "@reeltorack/shared";
import { DEFAULT_GEMINI_VIDEO_MODEL } from "./workout-extractor.js";

export class NotAGymEnvironmentError extends Error {
  constructor(
    message = "No gym equipment found in these photos — try a wider shot showing weights or machines."
  ) {
    super(message);
    this.name = "NotAGymEnvironmentError";
  }
}

export interface GymPhotoScanResult {
  gym: GymProfile;
  detectedConfidences: Record<string, number>;
  foundCount: number;
  missingLabels: string[];
}

const GYM_SCAN_SYSTEM_INSTRUCTION = `You are an expert gym hardware inventory computer-vision agent.
Inspect the provided image(s) or walkthrough video carefully and determine:
1. FIRST check whether the scene actually shows fitness/gym equipment (dumbbells, barbells, kettlebells, benches, racks, cable stations, exercise machines, pull-up bars, etc.). If the image(s) show a bedroom, desk, selfie, kitchen, outdoor street, or room with NO gym equipment visible, you MUST set isGymEnvironment=false and explain briefly in rejectionReason.
2. When gym equipment IS visible (isGymEnvironment=true), mark ONLY equipment that is visibly present or part of a visible multi-station rack:
   - specificHardware booleans (barbell_olympic, ez_curl_bar, trap_bar, smith_machine, dual_adjustable_cable, lat_pulldown_station, seated_row_cable, leg_press, hack_or_pendulum_squat, leg_extension_curl, pec_deck_fly, pullup_bar, dip_bars, adjustable_bench).
   - availableCategories (include "dumbbell" if dumbbells are visible, "kettlebell" if kettlebells are visible, "barbell" if barbells are visible, "machine" if cable/stack/plate machines are visible, plus "none" for bodyweight).
3. Estimate the maximum dumbbell weight visible on the rack (e.g., 50 lb in a hotel gym vs 100 lb in a commercial gym; 0 if no dumbbells) and cable stack pin step (e.g., 10 lb or 5 kg).
4. Populate detectedConfidences (0.0 to 1.0) for each item you positively identified.`;

export const GYM_SCAN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: [
    "isGymEnvironment",
    "availableCategories",
    "specificHardware",
    "increments",
    "scanNotes"
  ],
  properties: {
    isGymEnvironment: { type: "boolean" },
    rejectionReason: { type: "string", nullable: true },
    detectedGymLabel: { type: "string" },
    availableCategories: {
      type: "array",
      items: {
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
      }
    },
    specificHardware: {
      type: "object",
      required: [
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
        "adjustable_bench"
      ],
      properties: {
        barbell_olympic: { type: "boolean" },
        ez_curl_bar: { type: "boolean" },
        trap_bar: { type: "boolean" },
        smith_machine: { type: "boolean" },
        dual_adjustable_cable: { type: "boolean" },
        lat_pulldown_station: { type: "boolean" },
        seated_row_cable: { type: "boolean" },
        leg_press: { type: "boolean" },
        hack_or_pendulum_squat: { type: "boolean" },
        leg_extension_curl: { type: "boolean" },
        pec_deck_fly: { type: "boolean" },
        pullup_bar: { type: "boolean" },
        dip_bars: { type: "boolean" },
        adjustable_bench: { type: "boolean" }
      }
    },
    detectedConfidences: {
      type: "object",
      properties: {
        dumbbell: { type: "number" },
        kettlebell: { type: "number" },
        barbell_olympic: { type: "number" },
        ez_curl_bar: { type: "number" },
        trap_bar: { type: "number" },
        adjustable_bench: { type: "number" },
        dual_adjustable_cable: { type: "number" },
        lat_pulldown_station: { type: "number" },
        seated_row_cable: { type: "number" },
        smith_machine: { type: "number" },
        leg_press: { type: "number" },
        hack_or_pendulum_squat: { type: "number" },
        leg_extension_curl: { type: "number" },
        pec_deck_fly: { type: "number" },
        pullup_bar: { type: "number" },
        dip_bars: { type: "number" }
      }
    },
    increments: {
      type: "object",
      required: [
        "dumbbellMax",
        "dumbbellStep",
        "cableStackStep",
        "cableHasAddOnMicroWeight",
        "barbellMinPlatePair",
        "machineStackStep"
      ],
      properties: {
        dumbbellMax: { type: "number" },
        dumbbellStep: { type: "number" },
        cableStackStep: { type: "number" },
        cableHasAddOnMicroWeight: { type: "boolean" },
        barbellMinPlatePair: { type: "number" },
        machineStackStep: { type: "number" }
      }
    },
    scanNotes: {
      type: "array",
      items: { type: "string" }
    }
  }
};

const HARDWARE_LABELS: Record<string, string> = {
  dumbbell: "Dumbbells",
  kettlebell: "Kettlebells",
  barbell_olympic: "Barbell",
  ez_curl_bar: "EZ-Bar",
  trap_bar: "Trap Bar",
  adjustable_bench: "Bench",
  dual_adjustable_cable: "Cables",
  lat_pulldown_station: "Lat Pulldown",
  seated_row_cable: "Cable Row",
  smith_machine: "Smith",
  leg_press: "Leg Press",
  hack_or_pendulum_squat: "Hack Squat",
  leg_extension_curl: "Leg Ext / Curl",
  pec_deck_fly: "Pec Deck",
  pullup_bar: "Pull-Up Bar",
  dip_bars: "Dip Bars"
};

function parseVisionGymResponse(
  rawJson: string,
  params: { gymName?: string; unitSystem: "lb" | "kg"; defaultLabel: string }
): GymPhotoScanResult {
  const raw = JSON.parse(rawJson) as Record<string, unknown>;
  if (raw.isGymEnvironment === false) {
    const reason =
      typeof raw.rejectionReason === "string" && raw.rejectionReason.trim().length >= 8
        ? raw.rejectionReason.trim()
        : "No gym equipment found in these photos — try a wider shot showing weights or machines.";
    throw new NotAGymEnvironmentError(reason);
  }

  const inc = (raw.increments ?? {}) as Record<string, unknown>;
  const catsRaw = Array.isArray(raw.availableCategories)
    ? raw.availableCategories.map((c) => String(c))
    : ["none", "dumbbell", "machine"];
  const cats = Array.from(new Set(["none", ...catsRaw]));
  const hw = (raw.specificHardware ?? {}) as Record<string, boolean>;

  // Double-guard: if Gemini marked isGymEnvironment=true yet found 0 hardware AND no free weights, reject!
  const anyHardwareTrue = Object.values(hw).some(Boolean);
  const anyFreeWeights =
    cats.includes("dumbbell") || cats.includes("kettlebell") || cats.includes("barbell");
  if (!anyHardwareTrue && !anyFreeWeights) {
    throw new NotAGymEnvironmentError(
      "No recognizable gym stations or weights detected — try a clearer photo of the equipment."
    );
  }

  const hasDb = cats.includes("dumbbell");
  const defaultDbMax = hasDb ? (params.unitSystem === "lb" ? 50 : 25) : 0;

  const gym = GymProfileSchema.parse({
    id: `scanned-${Date.now().toString(36)}`,
    name: (params.gymName?.trim() || String(raw.detectedGymLabel ?? params.defaultLabel)).slice(
      0,
      80
    ),
    source: "video_scan",
    unitSystem: params.unitSystem,
    availableCategories: cats,
    specificHardware: {
      barbell_olympic: Boolean(hw.barbell_olympic),
      ez_curl_bar: Boolean(hw.ez_curl_bar),
      trap_bar: Boolean(hw.trap_bar),
      smith_machine: Boolean(hw.smith_machine),
      dual_adjustable_cable: Boolean(hw.dual_adjustable_cable),
      lat_pulldown_station: Boolean(hw.lat_pulldown_station),
      seated_row_cable: Boolean(hw.seated_row_cable),
      leg_press: Boolean(hw.leg_press),
      hack_or_pendulum_squat: Boolean(hw.hack_or_pendulum_squat),
      leg_extension_curl: Boolean(hw.leg_extension_curl),
      pec_deck_fly: Boolean(hw.pec_deck_fly),
      pullup_bar: Boolean(hw.pullup_bar),
      dip_bars: Boolean(hw.dip_bars),
      adjustable_bench: Boolean(hw.adjustable_bench)
    },
    increments: {
      dumbbellMax: hasDb ? Math.max(5, Number(inc.dumbbellMax ?? defaultDbMax)) : 0,
      dumbbellStep: Math.max(1, Number(inc.dumbbellStep ?? (params.unitSystem === "lb" ? 5 : 2.5))),
      cableStackStep: Math.max(
        2.5,
        Number(inc.cableStackStep ?? (params.unitSystem === "lb" ? 10 : 5))
      ),
      cableHasAddOnMicroWeight: Boolean(inc.cableHasAddOnMicroWeight),
      barbellMinPlatePair: Math.max(
        1,
        Number(inc.barbellMinPlatePair ?? (params.unitSystem === "lb" ? 5 : 2.5))
      ),
      machineStackStep: Math.max(
        2.5,
        Number(inc.machineStackStep ?? (params.unitSystem === "lb" ? 10 : 5))
      )
    },
    scanNotes: Array.isArray(raw.scanNotes)
      ? raw.scanNotes.map((s) => String(s)).slice(0, 6)
      : []
  });

  const rawConf = (raw.detectedConfidences ?? {}) as Record<string, unknown>;
  const detectedConfidences: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawConf)) {
    if (typeof v === "number" && Number.isFinite(v)) {
      detectedConfidences[k] = Math.min(1, Math.max(0, Number(v.toFixed(2))));
    }
  }

  let foundCount = 0;
  const missingLabels: string[] = [];
  if (gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0) {
    foundCount += 1;
    if (detectedConfidences.dumbbell == null) detectedConfidences.dumbbell = 0.9;
  } else {
    missingLabels.push(HARDWARE_LABELS.dumbbell!);
  }
  if (gym.availableCategories.includes("kettlebell")) {
    foundCount += 1;
    if (detectedConfidences.kettlebell == null) detectedConfidences.kettlebell = 0.9;
  } else {
    missingLabels.push(HARDWARE_LABELS.kettlebell!);
  }
  for (const [hwKey, present] of Object.entries(gym.specificHardware)) {
    if (present) {
      foundCount += 1;
      if (detectedConfidences[hwKey] == null) detectedConfidences[hwKey] = 0.9;
    } else if (HARDWARE_LABELS[hwKey]) {
      missingLabels.push(HARDWARE_LABELS[hwKey]!);
    }
  }

  return {
    gym,
    detectedConfidences,
    foundCount,
    missingLabels
  };
}

export async function scanGymVideoToProfile(params: {
  apiKey: string;
  filePath: string;
  mimeType: string;
  gymName?: string;
  unitSystem?: "lb" | "kg";
  model?: string;
  clientOverride?: GoogleGenAI;
}): Promise<GymProfile> {
  const unitSystem = params.unitSystem ?? "lb";
  const client = params.clientOverride ?? new GoogleGenAI({ apiKey: params.apiKey });

  let uploaded = await client.files.upload({
    file: params.filePath,
    config: { mimeType: params.mimeType }
  });

  try {
    let attempts = 0;
    while (uploaded.state === "PROCESSING" && attempts < 25) {
      await new Promise((r) => setTimeout(r, 2000));
      uploaded = await client.files.get({ name: uploaded.name ?? "" });
      attempts += 1;
    }
    if (uploaded.state === "FAILED" || !uploaded.uri) {
      throw new Error("Gemini Files API failed to process gym scan video.");
    }

    const interaction = await client.interactions.create({
      model: params.model ?? DEFAULT_GEMINI_VIDEO_MODEL,
      system_instruction: GYM_SCAN_SYSTEM_INSTRUCTION,
      input: [
        {
          type: "video",
          uri: uploaded.uri,
          mime_type: (uploaded.mimeType ?? params.mimeType) as "video/mp4"
        },
        {
          type: "text",
          text: `Inventory all visible gym equipment and weight increments using "${unitSystem}" units.`
        }
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: GYM_SCAN_JSON_SCHEMA
      }
    });

    if (!interaction.output_text) {
      throw new Error("Gemini 4 returned empty output for gym video scan.");
    }

    return parseVisionGymResponse(interaction.output_text, {
      gymName: params.gymName,
      unitSystem,
      defaultLabel: "Scanned Gym"
    }).gym;
  } finally {
    if (uploaded.name) {
      await client.files.delete({ name: uploaded.name }).catch(() => undefined);
    }
  }
}

/**
 * Multi-Photo Gym Equipment Scanner (1–6 photos):
 * Inspects up to 6 gym photos via Gemini 4 Vision, rejects non-gym scenes via
 * NotAGymEnvironmentError, and returns per-item detection metadata for user review.
 */
export async function scanGymPhotosToProfile(params: {
  apiKey: string;
  photos: ReadonlyArray<{ base64Data: string; mimeType?: string }>;
  gymName?: string;
  unitSystem?: "lb" | "kg";
  model?: string;
  clientOverride?: GoogleGenAI;
}): Promise<GymPhotoScanResult> {
  const unitSystem = params.unitSystem ?? "lb";
  const client = params.clientOverride ?? new GoogleGenAI({ apiKey: params.apiKey });

  const imageBlocks = params.photos.slice(0, 6).map((p) => {
    const clean = p.base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
    const mime =
      p.mimeType === "image/png" || p.mimeType === "image/webp" ? p.mimeType : "image/jpeg";
    return {
      type: "image" as const,
      data: clean,
      mime_type: mime as "image/jpeg" | "image/png" | "image/webp"
    };
  });

  const interaction = await client.interactions.create({
    model: params.model ?? DEFAULT_GEMINI_VIDEO_MODEL,
    system_instruction: GYM_SCAN_SYSTEM_INSTRUCTION,
    generation_config: {
      thinking_level: "low"
    },
    input: [
      ...imageBlocks,
      {
        type: "text",
        text: `Inspect ${imageBlocks.length} photo(s). First verify this is a real gym/fitness equipment scene (set isGymEnvironment=false if not). Otherwise inventory every visible station and weight increment in "${unitSystem}" units.`
      }
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: GYM_SCAN_JSON_SCHEMA
    }
  });

  if (!interaction.output_text) {
    throw new Error("Empty output from gym photo scan.");
  }

  return parseVisionGymResponse(interaction.output_text, {
    gymName: params.gymName,
    unitSystem,
    defaultLabel: "My Gym"
  });
}

export async function scanGymFramesToProfile(params: {
  apiKey: string;
  base64JpegFrames: string[];
  gymName?: string;
  unitSystem?: "lb" | "kg";
  model?: string;
  clientOverride?: GoogleGenAI;
}): Promise<GymProfile> {
  const res = await scanGymPhotosToProfile({
    apiKey: params.apiKey,
    photos: params.base64JpegFrames.slice(0, 6).map((b64) => ({
      base64Data: b64,
      mimeType: "image/jpeg"
    })),
    gymName: params.gymName,
    unitSystem: params.unitSystem,
    model: params.model,
    clientOverride: params.clientOverride
  });
  return res.gym;
}
