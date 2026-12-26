import { describe, expect, it } from "vitest";
import {
  assertIsolatedCollection,
  BRAND,
  CreateCustomExerciseRequestSchema,
  evaluateCostShield,
  getGymPresetById,
  GYM_PRESETS,
  normalizeToHevyEquipmentCategory,
  PostRoutinesRequestSchema,
  PutRoutinesRequestSchema
} from "../src/index.js";

describe("@reeltorack/shared namespace & Hevy schema contracts", () => {
  it("enforces strict rtr_ Firestore namespace boundaries", () => {
    expect(assertIsolatedCollection("rtr_hevy_tokens")).toBe("rtr_hevy_tokens");
    expect(assertIsolatedCollection("rtr_video_cache")).toBe("rtr_video_cache");
    expect(() => assertIsolatedCollection("other_states")).toThrow(/Namespace violation/);
    expect(() => assertIsolatedCollection("users")).toThrow(/Namespace violation/);
    expect(BRAND.localStorageKey).toBe("reeltorack_hevy_state_v1");
  });

  it("normalizes non-OpenAPI equipment names (e.g. cable, EZ-bar) into valid Hevy enums", () => {
    expect(normalizeToHevyEquipmentCategory("cable")).toBe("machine");
    expect(normalizeToHevyEquipmentCategory("Dual Pulley Cable")).toBe("machine");
    expect(normalizeToHevyEquipmentCategory("EZ-Bar")).toBe("barbell");
    expect(normalizeToHevyEquipmentCategory("dumbbell")).toBe("dumbbell");
    expect(normalizeToHevyEquipmentCategory("bodyweight")).toBe("none");
  });

  it("validates CreateCustomExerciseRequestBody with exact Hevy wrapper and enums", () => {
    const valid = CreateCustomExerciseRequestSchema.parse({
      exercise: {
        title: "Katana Tricep Extension (Cable)",
        exercise_type: "weight_reps",
        equipment_category: "machine",
        muscle_group: "triceps",
        other_muscles: ["shoulders"]
      }
    });
    expect(valid.exercise.equipment_category).toBe("machine");

    expect(() =>
      CreateCustomExerciseRequestSchema.parse({
        exercise: {
          title: "Bad Cable Enum",
          exercise_type: "weight_reps",
          equipment_category: "cable",
          muscle_group: "triceps"
        }
      })
    ).toThrow();
  });

  it("handles POST vs PUT routine folder_id asymmetry", () => {
    const postPayload = PostRoutinesRequestSchema.parse({
      routine: {
        title: "Science Push",
        folder_id: 12,
        exercises: [
          {
            exercise_template_id: "05293BCA",
            sets: [{ type: "normal", weight_kg: 22.68, reps: 10, rep_range: { start: 8, end: 12 } }]
          }
        ]
      }
    });
    expect(postPayload.routine.folder_id).toBe(12);

    const putPayload = PutRoutinesRequestSchema.parse({
      routine: {
        title: "Science Push",
        notes: "Updated by webhook",
        exercises: postPayload.routine.exercises
      }
    });
    expect("folder_id" in putPayload.routine).toBe(false);
  });

  it("ships 4 validated gym presets including Hotel 50-lb + 10-lb stack profile", () => {
    expect(GYM_PRESETS.length).toBe(4);
    const hotel = getGymPresetById("hotel-50lb-10stack");
    expect(hotel.increments.dumbbellMax).toBe(50);
    expect(hotel.increments.cableStackStep).toBe(10);
    expect(hotel.increments.cableHasAddOnMicroWeight).toBe(false);
    expect(hotel.specificHardware.ez_curl_bar).toBe(false);
  });

  it("enforces all 6 layers of the Public Traffic Quota & Cost-Shield", () => {
    // Cached URL or sample -> always allowed, 0 server quota consumed
    expect(
      evaluateCostShield({
        isCachedOrDemo: true,
        todayGlobalServerCalls: 999,
        todayUserServerCalls: 99
      })
    ).toEqual({
      allowed: true,
      keySource: "cache_or_demo",
      consumeServerPoolQuota: false
    });

    // User BYOK key -> allowed even when server pool is full
    expect(
      evaluateCostShield({
        isCachedOrDemo: false,
        userByokGeminiKey: "AIzaSyExampleUserKey1234567890",
        todayGlobalServerCalls: 999,
        todayUserServerCalls: 99
      })
    ).toEqual({
      allowed: true,
      keySource: "user_byok",
      consumeServerPoolQuota: false
    });

    // Anonymous uncached request -> blocked until Hevy OAuth or BYOK
    const anon = evaluateCostShield({
      isCachedOrDemo: false,
      todayGlobalServerCalls: 10,
      todayUserServerCalls: 0
    });
    expect(anon.allowed).toBe(false);
    if (!anon.allowed) expect(anon.reasonCode).toBe("AUTH_OR_BYOK_REQUIRED");

    // Access pass token -> allowed without OAuth while under global cap
    expect(
      evaluateCostShield(
        {
          isCachedOrDemo: false,
          providedAccessCode: "rtr-preview-pass-2027",
          todayGlobalServerCalls: 10,
          todayUserServerCalls: 0
        },
        {
          maxDailyServerCalls: 150,
          maxDailyUserCalls: 3,
          maxUploadBytes: 25 * 1024 * 1024,
          maxYoutubeDurationSec: 1200,
          accessPassCode: "rtr-preview-pass-2027"
        }
      )
    ).toEqual({
      allowed: true,
      keySource: "server_access_pass",
      consumeServerPoolQuota: true
    });

    // Global circuit breaker -> trips at 150 calls/day
    const capped = evaluateCostShield({
      isCachedOrDemo: false,
      authenticatedHevyUserId: "user-123",
      todayGlobalServerCalls: 150,
      todayUserServerCalls: 0
    });
    expect(capped.allowed).toBe(false);
    if (!capped.allowed) expect(capped.reasonCode).toBe("DAILY_SERVER_POOL_EXHAUSTED");
  });

  it("permits anonymous trial calls when allowAnonymousOnUnbilledFreeTier is enabled while still enforcing per-user caps", () => {
    const allowedAnon = evaluateCostShield({
      isCachedOrDemo: false,
      allowAnonymousOnUnbilledFreeTier: true,
      todayGlobalServerCalls: 12,
      todayUserServerCalls: 2
    });
    expect(allowedAnon).toEqual({
      allowed: true,
      keySource: "server_community_pool",
      consumeServerPoolQuota: true
    });

    const cappedAnon = evaluateCostShield({
      isCachedOrDemo: false,
      allowAnonymousOnUnbilledFreeTier: true,
      todayGlobalServerCalls: 12,
      todayUserServerCalls: 3
    });
    expect(cappedAnon.allowed).toBe(false);
    if (!cappedAnon.allowed) expect(cappedAnon.reasonCode).toBe("DAILY_USER_QUOTA_REACHED");
  });
});
