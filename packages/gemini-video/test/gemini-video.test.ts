import { describe, expect, it } from "vitest";
import { GoogleGenAI } from "@google/genai";
import {
  DEMO_SCANNED_HOTEL_GYM,
  extractWorkoutFromTextDeterministic,
  extractWorkoutFromYoutubeUrl,
  getPublicYoutubeSampleById,
  getPublicYoutubeSampleByUrl,
  getSampleWorkoutScenarioById,
  NotAGymEnvironmentError,
  parseWorkoutVideoUrl,
  PUBLIC_YOUTUBE_SAMPLES,
  SAMPLE_WORKOUT_SCENARIOS,
  scanGymPhotosToProfile,
  validateGeminiApiKeyLive
} from "../src/index.js";

describe("@reeltorack/gemini-video URL parser, Interactions extractor & Sample Workout fixtures", () => {
  it("normalizes YouTube, Shorts, Instagram Reel, and TikTok URLs accurately", () => {
    expect(parseWorkoutVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=12")).toEqual({
      platform: "youtube",
      videoId: "dQw4w9WgXcQ",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      isShortFormHint: false
    });

    expect(parseWorkoutVideoUrl("https://www.youtube.com/shorts/abc123XYZ")).toEqual({
      platform: "youtube_short",
      videoId: "abc123XYZ",
      normalizedUrl: "https://www.youtube.com/watch?v=abc123XYZ",
      isShortFormHint: true
    });

    expect(parseWorkoutVideoUrl("https://www.instagram.com/reel/C9xYz123/?igsh=foo")).toEqual({
      platform: "instagram_reel",
      videoId: "C9xYz123",
      normalizedUrl: "https://www.instagram.com/reel/C9xYz123/",
      isShortFormHint: true
    });

    expect(parseWorkoutVideoUrl("https://www.tiktok.com/@lifter/video/7391283712")).toEqual({
      platform: "tiktok",
      videoId: "7391283712",
      normalizedUrl: "https://www.tiktok.com/@lifter/video/7391283712",
      isShortFormHint: true
    });
  });

  it("routes full YouTube videos to Gemini 4 processing='agentic' and Shorts to Static 1-FPS", async () => {
    const capturedCalls: unknown[] = [];
    const mockClient = {
      interactions: {
        create: async (req: unknown) => {
          capturedCalls.push(req);
          return {
            output_text: JSON.stringify({
              videoTitle: "Jeff Push Day",
              routineTitle: "Hypertrophy Push",
              routineSummary: "Chest and triceps.",
              estimatedMinutes: 45,
              movements: [
                {
                  orderIndex: 0,
                  rawName: "Katana Cable Tricep Extension",
                  canonicalAliases: [],
                  timestampStartSec: 65,
                  isChainedComplex: false,
                  movementPattern: "elbow_extension",
                  resistanceProfile: "lengthened_biased",
                  exerciseType: "weight_reps",
                  requiredEquipmentCategory: "machine",
                  specificHardwareTag: "dual_adjustable_cable",
                  primaryMuscle: "triceps",
                  secondaryMuscles: ["shoulders"],
                  restSeconds: 90,
                  warmupSets: 0,
                  workingSets: 3,
                  repStart: 10,
                  repEnd: 14,
                  coachingCue: "Cross cables overhead."
                }
              ]
            })
          };
        }
      }
    } as unknown as GoogleGenAI;

    // 1. Long YouTube /watch URL -> agentic_timeline
    const longRes = await extractWorkoutFromYoutubeUrl({
      apiKey: "test-key",
      youtubeUrl: "https://www.youtube.com/watch?v=longVid123",
      clientOverride: mockClient
    });
    expect(longRes.processingModeUsed).toBe("agentic_timeline");
    const firstReq = capturedCalls[0] as { input: Array<Record<string, unknown>> };
    expect(firstReq.input[0]?.processing).toBe("agentic");

    // 2. YouTube /shorts/ URL -> static_1fps
    const shortRes = await extractWorkoutFromYoutubeUrl({
      apiKey: "test-key",
      youtubeUrl: "https://www.youtube.com/shorts/shortVid99",
      clientOverride: mockClient
    });
    expect(shortRes.processingModeUsed).toBe("static_1fps");
    const secondReq = capturedCalls[1] as { input: Array<Record<string, unknown>> };
    expect(secondReq.input[0]?.processing).toBeUndefined();
  });

  it("provides 3 schema-valid sample workout scenarios and a scanned Hotel Gym fixture", () => {
    expect(SAMPLE_WORKOUT_SCENARIOS).toHaveLength(3);
    expect(getSampleWorkoutScenarioById("demo-ig-reel-bear-complex")?.extract.movements[0]?.isChainedComplex).toBe(true);
    expect(DEMO_SCANNED_HOTEL_GYM.increments.cableStackStep).toBe(10);
    expect(DEMO_SCANNED_HOTEL_GYM.increments.cableHasAddOnMicroWeight).toBe(false);
  });

  it("deterministically parses chained compound flows (DL -> Clean -> OHP) and Kettlebell Around the Worlds", () => {
    const complexExtract = extractWorkoutFromTextDeterministic({
      title: "Barbell Complex: Deadlift + Hang Power Clean + Shoulder to Overhead",
      descriptionOrCaption: "4x5 unbroken barbell complex",
      creatorHandle: "@BearFitness",
      sourcePlatform: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=DxghLH1-ajQ"
    });
    expect(complexExtract.movements[0]?.isChainedComplex).toBe(true);
    expect(complexExtract.movements[0]?.rawName).toBe("BB DL -> H.Clean -> OHP");
    expect(complexExtract.movements[0]?.complexPhases).toHaveLength(3);

    const reelFlow = extractWorkoutFromTextDeterministic({
      title: "Barbell DL -> Clean -> OHP 4x5; Kettlebell Around the World 3x10",
      descriptionOrCaption: "",
      sourcePlatform: "instagram_reel",
      sourceUrl: "https://www.instagram.com/reel/C9flow123/"
    });
    expect(reelFlow.movements).toHaveLength(2);
    expect(reelFlow.movements[0]?.isChainedComplex).toBe(true);
    expect(reelFlow.movements[1]?.rawName).toBe("KB Around the World");
    expect(reelFlow.movements[1]?.primaryMuscle).toBe("abdominals");
  });

  it("retains all 5 movements in multi-line Paste Text lists (including EZ Skullcrusher, Pushdowns, and timed Planks) and rejects non-workout titles", () => {
    const fiveLine = extractWorkoutFromTextDeterministic({
      title: "1. Incline DB Press 3x8-10",
      descriptionOrCaption: [
        "1. Incline DB Press 3x8-10",
        "2. EZ Bar Skullcrusher 3x12",
        "3. Katana Cable Tricep Extension 3x15",
        "4. Barbell Deadlift -> Hang Clean -> Overhead Press 4x5",
        "5. Plank 3x60s"
      ].join("\n"),
      sourcePlatform: "instagram_reel",
      sourceUrl: null,
      allowGenericFallback: false
    });

    expect(fiveLine.movements).toHaveLength(5);
    expect(fiveLine.routineTitle).not.toMatch(/^1\./);
    expect(fiveLine.movements[1]?.rawName).toBe("Skullcrusher (Barbell)");
    expect(fiveLine.movements[1]?.specificHardwareTag).toBe("ez_curl_bar");
    expect(fiveLine.movements[4]?.rawName).toBe("Plank");
    expect(fiveLine.movements[4]?.exerciseType).toBe("duration");
    expect(fiveLine.movements[4]?.durationSeconds).toBe(60);
    expect(fiveLine.movements[4]?.repRange).toBeNull();

    expect(() =>
      extractWorkoutFromTextDeterministic({
        title: "Me at the zoo",
        descriptionOrCaption: "The first video on YouTube.",
        sourcePlatform: "youtube",
        sourceUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
        allowGenericFallback: false
      })
    ).toThrow(/No workout exercises detected/);
  });

  it("ships 3 real pre-parsed public YouTube sample chips addressable by ID and normalized URL", () => {
    expect(PUBLIC_YOUTUBE_SAMPLES).toHaveLength(3);
    const complexSample = getPublicYoutubeSampleById("sample-yt-bb-complex");
    expect(complexSample?.extract.movements[0]?.isChainedComplex).toBe(true);
    expect(
      getPublicYoutubeSampleByUrl("https://youtu.be/DxghLH1-ajQ?si=share123")?.id
    ).toBe("sample-yt-bb-complex");
    expect(
      getPublicYoutubeSampleByUrl("https://www.youtube.com/watch?v=N4mMVG8S5Kg")?.id
    ).toBe("sample-yt-kb-orbit");
  });

  it("rejects non-gym bedroom photos via NotAGymEnvironmentError and inventories valid multi-photo gym scans", async () => {
    const bedroomMock = {
      interactions: {
        create: async () => ({
          output_text: JSON.stringify({
            isGymEnvironment: false,
            rejectionReason: "Photo shows a bedroom desk and bed with no fitness equipment.",
            availableCategories: ["none"],
            specificHardware: {
              barbell_olympic: false,
              ez_curl_bar: false,
              trap_bar: false,
              smith_machine: false,
              dual_adjustable_cable: false,
              lat_pulldown_station: false,
              seated_row_cable: false,
              leg_press: false,
              hack_or_pendulum_squat: false,
              leg_extension_curl: false,
              pec_deck_fly: false,
              pullup_bar: false,
              dip_bars: false,
              adjustable_bench: false
            },
            increments: {
              dumbbellMax: 0,
              dumbbellStep: 5,
              cableStackStep: 10,
              cableHasAddOnMicroWeight: false,
              barbellMinPlatePair: 5,
              machineStackStep: 10
            },
            scanNotes: []
          })
        })
      }
    } as unknown as GoogleGenAI;

    await expect(
      scanGymPhotosToProfile({
        apiKey: "AIzaSyTestKey123456789012345",
        photos: [{ base64Data: "dGVzdA==", mimeType: "image/jpeg" }],
        clientOverride: bedroomMock
      })
    ).rejects.toBeInstanceOf(NotAGymEnvironmentError);

    const validHotelMock = {
      interactions: {
        create: async () => ({
          output_text: JSON.stringify({
            isGymEnvironment: true,
            detectedGymLabel: "Hotel Fitness Room",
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
            detectedConfidences: {
              dumbbell: 0.96,
              dual_adjustable_cable: 0.91,
              pullup_bar: 0.85,
              adjustable_bench: 0.68
            },
            increments: {
              dumbbellMax: 50,
              dumbbellStep: 5,
              cableStackStep: 10,
              cableHasAddOnMicroWeight: false,
              barbellMinPlatePair: 5,
              machineStackStep: 10
            },
            scanNotes: ["Dumbbells up to 50 lb and dual cable pulley."]
          })
        })
      }
    } as unknown as GoogleGenAI;

    const scanned = await scanGymPhotosToProfile({
      apiKey: "AIzaSyTestKey123456789012345",
      photos: [
        { base64Data: "data:image/jpeg;base64,dGVzdDE=", mimeType: "image/jpeg" },
        { base64Data: "dGVzdDI=", mimeType: "image/jpeg" }
      ],
      gymName: "Hotel Gym",
      unitSystem: "lb",
      clientOverride: validHotelMock
    });
    expect(scanned.foundCount).toBe(4);
    expect(scanned.gym.increments.dumbbellMax).toBe(50);
    expect(scanned.detectedConfidences.adjustable_bench).toBe(0.68);
    expect(scanned.missingLabels).toContain("EZ-Bar");
    expect(scanned.missingLabels).toContain("Leg Press");
  });

  it("validates user BYOK Gemini API keys across ok, invalid, and quota states", async () => {
    const shortRes = await validateGeminiApiKeyLive("short");
    expect(shortRes.status).toBe("invalid");

    const okClient = {
      interactions: { create: async () => ({ output_text: "OK" }) }
    } as unknown as GoogleGenAI;
    const okRes = await validateGeminiApiKeyLive("AIzaSyValidUserKey1234567890", {
      clientOverride: okClient
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.status).toBe("ok");

    const quotaClient = {
      interactions: {
        create: async () => {
          throw new Error("429 RESOURCE_EXHAUSTED: Quota exceeded");
        }
      }
    } as unknown as GoogleGenAI;
    const quotaRes = await validateGeminiApiKeyLive("AIzaSyQuotaUserKey1234567890", {
      clientOverride: quotaClient
    });
    expect(quotaRes.ok).toBe(false);
    expect(quotaRes.status).toBe("quota");
  });
});
