import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildHevyAuthorizeUrl,
  HevyApiClient,
  HevyCustomLimitExceededError,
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
});
