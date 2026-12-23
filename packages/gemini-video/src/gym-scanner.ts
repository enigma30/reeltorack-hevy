import { GoogleGenAI } from "@google/genai";
import { GymProfile, GymProfileSchema } from "@reeltorack/shared";
import { DEFAULT_GEMINI_VIDEO_MODEL } from "./workout-extractor.js";

const GYM_SCAN_SYSTEM_INSTRUCTION = `You are an expert gym hardware inventory computer-vision agent.
Inspect the 10-30 second gym walkthrough video carefully and determine:
1. Which racks, bars (standard Olympic barbell vs EZ zig-zag curl bar vs trap bar), benches, cable stations, and leg/chest machines are present.
2. The maximum dumbbell weight visible on the rack (e.g., 50 lb in a hotel gym vs 100+ lb in a commercial gym) and step size (usually 5 lb or 2.5 kg).
3. Cable & machine weight-stack pin increments (e.g., 10-lb pin jumps) and whether 5-lb / 2.5-lb add-on micro-weights are visible on top of the stack.
4. Concise human-readable observations in scanNotes.`;

export const GYM_SCAN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["availableCategories", "specificHardware", "increments", "scanNotes"],
  properties: {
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

    const raw = JSON.parse(interaction.output_text) as Record<string, unknown>;
    const inc = (raw.increments ?? {}) as Record<string, unknown>;

    return GymProfileSchema.parse({
      id: `scanned-${Date.now().toString(36)}`,
      name: (params.gymName?.trim() || String(raw.detectedGymLabel ?? "Scanned Gym")).slice(0, 80),
      source: "video_scan",
      unitSystem,
      availableCategories: Array.isArray(raw.availableCategories)
        ? raw.availableCategories
        : ["none", "dumbbell", "machine"],
      specificHardware: raw.specificHardware,
      increments: {
        dumbbellMax: Math.max(0, Number(inc.dumbbellMax ?? (unitSystem === "lb" ? 50 : 25))),
        dumbbellStep: Math.max(1, Number(inc.dumbbellStep ?? (unitSystem === "lb" ? 5 : 2.5))),
        cableStackStep: Math.max(2.5, Number(inc.cableStackStep ?? (unitSystem === "lb" ? 10 : 5))),
        cableHasAddOnMicroWeight: Boolean(inc.cableHasAddOnMicroWeight),
        barbellMinPlatePair: Math.max(
          1,
          Number(inc.barbellMinPlatePair ?? (unitSystem === "lb" ? 5 : 2.5))
        ),
        machineStackStep: Math.max(2.5, Number(inc.machineStackStep ?? (unitSystem === "lb" ? 10 : 5)))
      },
      scanNotes: Array.isArray(raw.scanNotes)
        ? raw.scanNotes.map((s) => String(s)).slice(0, 6)
        : []
    });
  } finally {
    if (uploaded.name) {
      await client.files.delete({ name: uploaded.name }).catch(() => undefined);
    }
  }
}
