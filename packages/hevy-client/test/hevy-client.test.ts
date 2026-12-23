import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildHevyAuthorizeUrl,
  convertFetchedRoutineToPutBody,
  HevyApiClient,
  HevyCustomLimitExceededError,
  HevyRoutineLimitExceededError,
  parseHevyWebhookPayload,
  verifyHevyWebhookSignature
} from "../src/index.js";

describe("@reeltorack/hevy-client quirks, OAuth & HMAC webhook verification", () => {
  it("handles plain-text UUID responses from POST /v1/exercise_templates", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response("b459cba5-cd6d-463c-abd6-54f8eafcadcb", {
        status: 201,
        headers: { "Content-Type": "text/plain" }
      });

    const client = new HevyApiClient(
      { type: "oauth_bearer", accessToken: "tok_123" },
      { fetchImpl: mockFetch }
    );

    const newId = await client.createCustomExercise({
      exercise: {
        title: "Katana Cable Tricep Extension",
        exercise_type: "weight_reps",
        equipment_category: "machine",
        muscle_group: "triceps",
        other_muscles: ["shoulders"]
      }
    });
    expect(newId).toBe("b459cba5-cd6d-463c-abd6-54f8eafcadcb");
  });

  it("throws typed HevyCustomLimitExceededError on HTTP 403 free-tier 7-custom-exercise cap", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: "exceeds-custom-exercise-limit",
          message: "Free accounts are limited to 7 custom exercises."
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );

    const client = new HevyApiClient(
      { type: "oauth_bearer", accessToken: "tok_123" },
      { fetchImpl: mockFetch }
    );

    await expect(
      client.createCustomExercise({
        exercise: {
          title: "8th Custom Lift",
          exercise_type: "weight_reps",
          equipment_category: "dumbbell",
          muscle_group: "biceps",
          other_muscles: []
        }
      })
    ).rejects.toBeInstanceOf(HevyCustomLimitExceededError);
  });

  it("builds valid Hevy OAuth authorize URL and verifies HMAC-SHA256 Hevy-Signature", () => {
    const authUrl = buildHevyAuthorizeUrl({
      clientId: "cid_2",
      redirectUri: "https://reeltorack.app/api/hevy/oauth/callback",
      state: "csrf_abc"
    });
    expect(authUrl).toContain("https://hevy.com/oauth/authorize?");
    expect(authUrl).toContain("client_id=cid_2");

    const rawBody = JSON.stringify({
      type: "workout.created",
      workoutId: "wk-999",
      user_id: "usr-42"
    });
    const secret = "whsec_test_secret";
    const sig =
      "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");

    expect(
      verifyHevyWebhookSignature({
        rawBody,
        signatureHeader: sig,
        webhookSecret: secret
      })
    ).toBe(true);

    expect(
      verifyHevyWebhookSignature({
        rawBody,
        signatureHeader: "sha256=" + "0".repeat(64),
        webhookSecret: secret
      })
    ).toBe(false);

    const parsed = parseHevyWebhookPayload(JSON.parse(rawBody));
    expect(parsed).toEqual({
      eventType: "workout.created",
      workoutId: "wk-999",
      hevyUserId: "usr-42"
    });
  });

  it("throws typed HevyRoutineLimitExceededError on 403 4-routine Free-tier cap and converts fetched routines for PUT backup", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: "routine-limit-exceeded",
          message: "Free accounts are limited to 4 routines."
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );

    const client = new HevyApiClient(
      { type: "oauth_bearer", accessToken: "tok_123" },
      { fetchImpl: mockFetch }
    );

    await expect(
      client.createRoutine({
        routine: {
          title: "5th Routine",
          folder_id: null,
          notes: "",
          exercises: [
            {
              exercise_template_id: "79D0BB3A",
              superset_id: null,
              rest_seconds: 90,
              notes: null,
              sets: [{ type: "normal", weight_kg: 60, reps: 8, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: null }]
            }
          ]
        }
      })
    ).rejects.toBeInstanceOf(HevyRoutineLimitExceededError);

    const converted = convertFetchedRoutineToPutBody({
      id: "r-existing-1",
      title: "Old Push Day",
      folder_id: 12,
      notes: "Original notes",
      exercises: [
        {
          exercise_template_id: "79D0BB3A",
          title: "Bench Press (Barbell)",
          rest_seconds: 120,
          notes: "Keep arch",
          sets: [{ type: "normal", weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } }]
        }
      ]
    });
    expect("folder_id" in converted).toBe(false);
    expect(converted.title).toBe("Old Push Day");
    expect(converted.exercises[0]?.exercise_template_id).toBe("79D0BB3A");
  });

  it("omits rep_range on PUT /v1/routines/{id} sets when null to avoid Hevy 400 'Expected object, received null'", async () => {
    let sentJson = "";
    const mockFetch: typeof fetch = async (_url, init) => {
      sentJson = String(init?.body ?? "");
      return new Response(
        JSON.stringify({ routine: { id: "2e611839-e85d-4d9b-93a5-5914d18e53c4", title: "Updated Slot" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const client = new HevyApiClient(
      { type: "oauth_bearer", accessToken: "tok_123" },
      { fetchImpl: mockFetch }
    );

    await client.updateRoutine("2e611839-e85d-4d9b-93a5-5914d18e53c4", {
      routine: {
        title: "Updated Slot",
        notes: "Compiled by ReelToRack",
        exercises: [
          {
            exercise_template_id: "79D0BB3A",
            superset_id: null,
            rest_seconds: 90,
            notes: "🎥 00:18 — tuck elbows",
            sets: [
              {
                type: "warmup",
                weight_kg: 36,
                reps: 8,
                distance_meters: null,
                duration_seconds: null,
                custom_metric: null,
                rep_range: null
              },
              {
                type: "normal",
                weight_kg: 60,
                reps: 8,
                distance_meters: null,
                duration_seconds: null,
                custom_metric: null,
                rep_range: { start: 8, end: 12 }
              }
            ]
          }
        ]
      }
    });

    const wire = JSON.parse(sentJson) as {
      routine: { exercises: Array<{ sets: Array<Record<string, unknown>> }> };
    };
    const warmupSet = wire.routine.exercises[0]!.sets[0]!;
    const workingSet = wire.routine.exercises[0]!.sets[1]!;

    expect("rep_range" in warmupSet).toBe(false);
    expect(workingSet.rep_range).toEqual({ start: 8, end: 12 });
  });
});
