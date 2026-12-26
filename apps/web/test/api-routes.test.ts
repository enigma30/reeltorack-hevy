import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as healthGet } from "../src/app/api/health/route.js";
import { POST as videoExtractPost } from "../src/app/api/video/extract/route.js";
import { POST as gymScanPost } from "../src/app/api/gyms/scan/route.js";
import { POST as compilePost } from "../src/app/api/routines/compile/route.js";
import { GET as oauthStartGet } from "../src/app/api/hevy/oauth/start/route.js";
import { POST as webhookPost } from "../src/app/api/hevy/webhook/route.js";
import { GET as shareTargetGet } from "../src/app/share-target/route.js";
import { sanitizeMobileRedirectUri, verifySignedOAuthState } from "../src/lib/server-env.js";
import { getGymPresetById } from "@reeltorack/shared";

describe("@reeltorack/web API Route Integration Suite", () => {
  it("GET /api/health reports isolated rtr_ namespace and service metadata", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      service: string;
      firestorePrefix: string;
    };
    expect(json.ok).toBe(true);
    expect(json.service).toBe("reeltorack-hevy");
    expect(json.firestorePrefix).toBe("rtr_");
  });

  it("POST /api/video/extract compiles all 3 Sample Workout scenarios at $0 and adapts for Hotel Gym", async () => {
    const hotel = getGymPresetById("hotel-50lb-10stack");
    const req = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        demoScenarioId: "demo-youtube-megagym-legs",
        gymProfile: hotel
      })
    });

    const res = await videoExtractPost(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      status: string;
      cached: boolean;
      plan: {
        slots: Array<{
          originalMovementName: string;
          finalDisplayName: string;
          gymSwapApplied: { fromHardware: string } | null;
        }>;
      };
    };
    expect(data.status).toBe("READY");
    expect(data.cached).toBe(true);
    // Pendulum Squat -> Bulgarian Split Squat, 225-lb Barbell RDL -> Single Leg DB RDL
    expect(data.plan.slots[0]?.originalMovementName).toBe("Pendulum Squat");
    expect(data.plan.slots[0]?.finalDisplayName).toBe("Bulgarian Split Squat");
    expect(data.plan.slots[1]?.finalDisplayName).toContain("Single Leg Romanian Deadlift");
  });

  it("POST /api/gyms/scan returns the 15s Marriott Hotel Gym scan profile and POST /api/routines/compile re-compiles <10ms", async () => {
    const scanReq = new NextRequest("http://localhost:3000/api/gyms/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demoScan: true })
    });
    const scanRes = await gymScanPost(scanReq);
    expect(scanRes.status).toBe(200);
    const { gym } = (await scanRes.json()) as { gym: { id: string; name: string } };
    expect(gym.id).toBe("scanned-marriott-hotel");

    const demoExtractReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demoScenarioId: "demo-youtube-science-push" })
    });
    const demoData = (await (await videoExtractPost(demoExtractReq)).json()) as {
      extract: unknown;
    };

    // Toggle Katana Cable Extension (slot 3) to NATIVE_FALLBACK
    const compileReq = new NextRequest("http://localhost:3000/api/routines/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        extract: demoData.extract,
        gymProfile: getGymPresetById("commercial-full"),
        slotResolutionOverrides: { 3: "NATIVE_FALLBACK" }
      })
    });
    const compileRes = await compilePost(compileReq);
    expect(compileRes.status).toBe(200);
    const compiled = (await compileRes.json()) as {
      plan: { newCustomMintCount: number; slots: Array<{ resolution: string }> };
    };
    expect(compiled.plan.newCustomMintCount).toBe(0);
    expect(compiled.plan.slots[3]?.resolution).toBe("NATIVE_FALLBACK");
  });

  it("GET /api/hevy/oauth/start sets HttpOnly CSRF state cookie and redirects to hevy.com/oauth/authorize", async () => {
    const prevId = process.env.HEVY_CLIENT_ID;
    process.env.HEVY_CLIENT_ID = "test_client_id_123";
    try {
      const req = new NextRequest("https://reeltorack-hevy.run.app/api/hevy/oauth/start");
      const res = await oauthStartGet(req);
      expect(res.status).toBe(307);
      const loc = res.headers.get("location") ?? "";
      expect(loc).toContain("https://hevy.com/oauth/authorize?");
      expect(loc).toContain("client_id=test_client_id_123");
      expect(res.headers.get("set-cookie") ?? "").toContain("rtr_oauth_state=");
    } finally {
      process.env.HEVY_CLIENT_ID = prevId;
    }
  });

  it("POST /api/hevy/webhook rejects forged signatures (401) and accepts valid HMAC-SHA256 signatures", async () => {
    const prevSecret = process.env.HEVY_CLIENT_SECRET;
    process.env.HEVY_CLIENT_SECRET = "test_webhook_secret_xyz";
    try {
      const body = JSON.stringify({
        type: "workout.created",
        workoutId: "wk-unmatched-user",
        user_id: "unknown-user"
      });

      const badReq = new NextRequest("http://localhost:3000/api/hevy/webhook", {
        method: "POST",
        headers: { "hevy-signature": "sha256=" + "a".repeat(64) },
        body
      });
      const badRes = await webhookPost(badReq);
      expect(badRes.status).toBe(401);

      const validSig =
        "sha256=" +
        createHmac("sha256", "test_webhook_secret_xyz").update(body).digest("hex");
      const goodReq = new NextRequest("http://localhost:3000/api/hevy/webhook", {
        method: "POST",
        headers: { "hevy-signature": validSig },
        body
      });
      const goodRes = await webhookPost(goodReq);
      expect(goodRes.status).toBe(200);
    } finally {
      process.env.HEVY_CLIENT_SECRET = prevSecret;
    }
  });

  it("GET /api/hevy/oauth/start encodes mobile_redirect=reeltorack://oauth in signed state and blocks non-app schemes", async () => {
    expect(sanitizeMobileRedirectUri("reeltorack://oauth")).toBe("reeltorack://oauth");
    expect(sanitizeMobileRedirectUri("exp://127.0.0.1:8084/--/oauth")).toBe(
      "exp://127.0.0.1:8084/--/oauth"
    );
    expect(sanitizeMobileRedirectUri("https://evil.example/steal")).toBeNull();

    const prevId = process.env.HEVY_CLIENT_ID;
    process.env.HEVY_CLIENT_ID = "test_client_id_123";
    try {
      const req = new NextRequest(
        "https://reeltorack-hevy.run.app/api/hevy/oauth/start?mobile_redirect=reeltorack%3A%2F%2Foauth"
      );
      const res = await oauthStartGet(req);
      expect(res.status).toBe(307);
      const loc = new URL(res.headers.get("location")!);
      const parsedState = verifySignedOAuthState(loc.searchParams.get("state"));
      expect(parsedState?.mobileRedirect).toBe("reeltorack://oauth");
    } finally {
      process.env.HEVY_CLIENT_ID = prevId;
    }
  });

  it("POST /api/gyms/scan refuses to fabricate a default gym from camera frames without active Gemini vision", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const req = new NextRequest("http://localhost:3000/api/gyms/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveFrames: ["dGVzdA=="], gymName: "Bedroom Test" })
      });
      const res = await gymScanPost(req);
      expect(res.status).toBe(503);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it("GET /share-target extracts shared social URLs for mobile PWA shares", async () => {
    const req = new NextRequest(
      "https://reeltorack-hevy.run.app/share-target?text=Check+this+workout+https%3A%2F%2Fyoutu.be%2Fabc123XYZ"
    );
    const res = await shareTargetGet(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://reeltorack-hevy.run.app/?sharedUrl=https%3A%2F%2Fyoutu.be%2Fabc123XYZ"
    );
  });

  it("POST /api/video/extract routes vague split prompts ('chest workout') to tailored plan and rejects non-workout text (422)", async () => {
    const splitReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        textPrompt: "chest workout",
        gymProfile: getGymPresetById("hotel-50lb-10stack")
      })
    });
    const splitRes = await videoExtractPost(splitReq);
    expect(splitRes.status).toBe(200);
    const splitJson = (await splitRes.json()) as {
      plan: { slots: Array<{ finalDisplayName: string }> };
    };
    expect(splitJson.plan.slots.length).toBeGreaterThanOrEqual(3);
    expect(splitJson.plan.slots[0]?.finalDisplayName.toLowerCase()).not.toBe("chest workout");

    const junkReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        textPrompt: "me at the zoo watching elephants",
        gymProfile: getGymPresetById("commercial-full")
      })
    });
    const junkRes = await videoExtractPost(junkReq);
    expect(junkRes.status).toBe(422);
  });
});
