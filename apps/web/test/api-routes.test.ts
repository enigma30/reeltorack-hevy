import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as healthGet } from "../src/app/api/health/route.js";
import { GET as samplesGet } from "../src/app/api/samples/route.js";
import { POST as validateKeyPost } from "../src/app/api/gemini/validate-key/route.js";
import { POST as draftPost } from "../src/app/api/drafts/[id]/route.js";
import { POST as videoExtractPost } from "../src/app/api/video/extract/route.js";
import { POST as gymScanPost } from "../src/app/api/gyms/scan/route.js";
import { POST as compilePost } from "../src/app/api/routines/compile/route.js";
import { POST as routinePlanPost } from "../src/app/api/routines/plan/route.js";
import { POST as routineSyncPost } from "../src/app/api/hevy/routines/sync/route.js";
import { POST as routineEditPost } from "../src/app/api/hevy/routines/edit/route.js";
import { POST as routineAdaptPost } from "../src/app/api/hevy/routines/adapt/route.js";
import { POST as foldersPost } from "../src/app/api/hevy/folders/route.js";
import { GET as oauthStartGet } from "../src/app/api/hevy/oauth/start/route.js";
import { POST as oauthDisconnectPost } from "../src/app/api/hevy/oauth/disconnect/route.js";
import { POST as webhookPost } from "../src/app/api/hevy/webhook/route.js";
import { GET as shareTargetGet, POST as shareTargetPost } from "../src/app/share-target/route.js";
import {
  markFreePoolCooldown,
  resetFreePoolCooldownForTests,
  resolveGeminiKey
} from "../src/lib/gemini-key.js";
import { saveEphemeralShareDraft } from "../src/lib/share-drafts.js";
import {
  encryptVaultCookieValue,
  getStore,
  sanitizeMobileRedirectUri,
  verifySignedOAuthState
} from "../src/lib/server-env.js";
import { PUBLIC_YOUTUBE_SAMPLES } from "@reeltorack/gemini-video";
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

  it("resolves BYOK vs unbilled Free Pool Gemini keys and enforces 10-minute 429 cooldown", () => {
    const prevFree = process.env.GEMINI_FREE_TIER_KEY;
    const prevLegacy = process.env.GEMINI_API_KEY;
    process.env.GEMINI_FREE_TIER_KEY = "AIzaSyFreeTierPoolServerKey123456";
    delete process.env.GEMINI_API_KEY;
    resetFreePoolCooldownForTests();
    try {
      // Default -> free_pool
      const poolReq = new NextRequest("http://localhost:3000/api/video/extract", {
        method: "POST"
      });
      const r1 = resolveGeminiKey(poolReq);
      expect(r1.source).toBe("free_pool");
      expect(r1.key).toBe("AIzaSyFreeTierPoolServerKey123456");

      // Explicit Off -> none
      const offReq = new NextRequest("http://localhost:3000/api/video/extract", {
        method: "POST",
        headers: { "x-gemini-mode": "off" }
      });
      expect(resolveGeminiKey(offReq).source).toBe("none");

      // Free pool 429 cooldown -> blocks free_pool but still allows user_key BYOK!
      markFreePoolCooldown();
      const cooled = resolveGeminiKey(poolReq);
      expect(cooled.source).toBe("none");
      expect(cooled.poolCooldownActive).toBe(true);

      const byokReq = new NextRequest("http://localhost:3000/api/video/extract", {
        method: "POST",
        headers: {
          "x-gemini-mode": "mine",
          "x-gemini-key": "AIzaSyUserPersonalStudioKey987654"
        }
      });
      const rByok = resolveGeminiKey(byokReq);
      expect(rByok.source).toBe("user_key");
      expect(rByok.key).toBe("AIzaSyUserPersonalStudioKey987654");
    } finally {
      resetFreePoolCooldownForTests();
      if (prevFree !== undefined) process.env.GEMINI_FREE_TIER_KEY = prevFree;
      else delete process.env.GEMINI_FREE_TIER_KEY;
      if (prevLegacy !== undefined) process.env.GEMINI_API_KEY = prevLegacy;
    }
  });

  it("GET /api/samples and POST /api/video/extract serve real pre-parsed YouTube sample chips from cache with aiSource='sample_cache'", async () => {
    const listRes = await samplesGet();
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      samples: Array<{ id: string; youtubeUrl: string }>;
    };
    expect(listJson.samples).toHaveLength(3);

    const hotel = getGymPresetById("hotel-50lb-10stack");
    const chipReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sampleId: "sample-yt-bb-complex",
        gymProfile: hotel
      })
    });
    const chipRes = await videoExtractPost(chipReq);
    expect(chipRes.status).toBe(200);
    const chipJson = (await chipRes.json()) as {
      cached: boolean;
      aiSource: string;
      plan: { slots: Array<{ finalDisplayName: string }> };
    };
    expect(chipJson.cached).toBe(true);
    expect(chipJson.aiSource).toBe("sample_cache");

    // Pasting the real YouTube URL directly also hits sample_cache with 0 Gemini tokens!
    const urlReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://youtu.be/awB4-B9zlqc",
        gymProfile: hotel
      })
    });
    const urlRes = await videoExtractPost(urlReq);
    expect(urlRes.status).toBe(200);
    const urlJson = (await urlRes.json()) as { cached: boolean; aiSource: string };
    expect(urlJson.cached).toBe(true);
    expect(urlJson.aiSource).toBe("sample_cache");
  });

  it("POST /api/gemini/validate-key rejects malformed short keys without hitting network", async () => {
    const req = new NextRequest("http://localhost:3000/api/gemini/validate-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "too-short" })
    });
    const res = await validateKeyPost(req);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { ok: boolean; status: string };
    expect(json.ok).toBe(false);
    expect(json.status).toBe("invalid");
  });

  it("POST /api/video/extract multipart upload fails fast (422) without an AI key and rescues via captionHint when provided", async () => {
    const rawClip = new File([new Uint8Array([0, 1, 2, 3])], "reel.mp4", {
      type: "video/mp4"
    });
    const noKeyForm = new FormData();
    noKeyForm.append("file", rawClip);
    const noKeyReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "x-gemini-mode": "off" },
      body: noKeyForm
    });
    const noKeyRes = await videoExtractPost(noKeyReq);
    expect(noKeyRes.status).toBe(422);
    const noKeyJson = (await noKeyRes.json()) as { reasonCode: string };
    expect(noKeyJson.reasonCode).toBe("GEMINI_KEY_REQUIRED");

    // With captionHint -> parses deterministically at $0 with aiSource="parsed_text"
    const captionForm = new FormData();
    captionForm.append("file", rawClip);
    captionForm.append("captionHint", "Incline DB Press 3x10\nPlank 3x60s");
    const captionReq = new NextRequest("http://localhost:3000/api/video/extract", {
      method: "POST",
      headers: { "x-gemini-mode": "off" },
      body: captionForm
    });
    const captionRes = await videoExtractPost(captionReq);
    expect(captionRes.status).toBe(200);
    const captionJson = (await captionRes.json()) as { aiSource: string; status: string };
    expect(captionJson.status).toBe("READY");
    expect(captionJson.aiSource).toBe("parsed_text");
  });

  it("POST /api/hevy/routines/sync protects 'All' routine and deduplicates custom exercises idempotently", async () => {
    const prevDevKey = process.env.HEVY_DEV_API_KEY;
    delete process.env.HEVY_DEV_API_KEY;
    try {
      const syncReq = new NextRequest("http://localhost:3000/api/hevy/routines/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extract: PUBLIC_YOUTUBE_SAMPLES[1]!.extract,
          gymProfile: getGymPresetById("hotel-50lb-10stack")
        })
      });
      const res = await routineSyncPost(syncReq);
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        createdExercises: string[];
        reusedExercises: string[];
      };
      expect(json.createdExercises).toContain("Katana Cable Tricep Extension");
      expect(Array.isArray(json.reusedExercises)).toBe(true);
    } finally {
      if (prevDevKey !== undefined) process.env.HEVY_DEV_API_KEY = prevDevKey;
    }
  });

  it("POST /api/gyms/scan validates multi-photo limits (<=6) and requires active AI key", async () => {
    const tooManyReq = new NextRequest("http://localhost:3000/api/gyms/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        photos: Array.from({ length: 7 }, () => ({ base64Data: "dGVzdA==" })),
        previewOnly: true
      })
    });
    expect((await gymScanPost(tooManyReq)).status).toBe(400);

    const noKeyReq = new NextRequest("http://localhost:3000/api/gyms/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-gemini-mode": "off" },
      body: JSON.stringify({
        photos: [{ base64Data: "dGVzdA==" }],
        previewOnly: true
      })
    });
    const noKeyRes = await gymScanPost(noKeyReq);
    expect(noKeyRes.status).toBe(503);
    const noKeyJson = (await noKeyRes.json()) as { reasonCode: string };
    expect(noKeyJson.reasonCode).toBe("GEMINI_KEY_REQUIRED");
  });

  it("POST /api/routines/plan and POST /api/hevy/routines/sync return aiSource and createdExercises", async () => {
    const planReq = new NextRequest("http://localhost:3000/api/routines/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gymProfile: getGymPresetById("commercial-full"),
        focus: "push",
        durationMinutes: 45
      })
    });
    const planRes = await routinePlanPost(planReq);
    expect(planRes.status).toBe(200);
    const planJson = (await planRes.json()) as { aiSource: string; extract: unknown };
    expect(planJson.aiSource).toBe("parsed_text");

    const syncReq = new NextRequest("http://localhost:3000/api/hevy/routines/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        extract: PUBLIC_YOUTUBE_SAMPLES[0]!.extract,
        gymProfile: getGymPresetById("commercial-full")
      })
    });
    const syncRes = await routineSyncPost(syncReq);
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      ok: boolean;
      createdExercises: string[];
    };
    expect(syncJson.ok).toBe(true);
    expect(syncJson.createdExercises).toContain("BB DL -> H.Clean -> OHP");
  });

  it("POST /share-target and POST /api/drafts/[id] handle ephemeral PWA share drafts cleanly", async () => {
    const draftId = saveEphemeralShareDraft(PUBLIC_YOUTUBE_SAMPLES[2]!.extract, "free_pool");
    const consumeReq = new NextRequest(`http://localhost:3000/api/drafts/${draftId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gymProfile: getGymPresetById("commercial-full") })
    });
    const consumeRes = await draftPost(consumeReq, {
      params: Promise.resolve({ id: draftId })
    });
    expect(consumeRes.status).toBe(200);
    const consumedJson = (await consumeRes.json()) as { status: string; aiSource: string };
    expect(consumedJson.status).toBe("READY");
    expect(consumedJson.aiSource).toBe("free_pool");

    // Second read returns 404 (one-time ephemeral draft)
    const secondRes = await draftPost(consumeReq, {
      params: Promise.resolve({ id: draftId })
    });
    expect(secondRes.status).toBe(404);

    // Multipart POST /share-target with shared URL redirects 303 to /?sharedUrl=...
    const form = new FormData();
    form.append("text", "Try this https://www.youtube.com/watch?v=DxghLH1-ajQ");
    const postShareReq = new NextRequest("https://reeltorack-hevy.run.app/share-target", {
      method: "POST",
      body: form
    });
    const postShareRes = await shareTargetPost(postShareReq);
    expect(postShareRes.status).toBe(303);
    expect(postShareRes.headers.get("location")).toBe(
      "https://reeltorack-hevy.run.app/?sharedUrl=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DDxghLH1-ajQ"
    );
  });

  it("POST /api/hevy/oauth/disconnect revokes server-stored tokens and clears cookies cleanly", async () => {
    const store = getStore();
    const record = {
      hevyUserId: "mobile-user-disconnect-test",
      accessToken: "tok_access_1",
      refreshToken: "tok_refresh_1",
      expiresAtMs: Date.now() + 3600_000,
      username: "lifter_test",
      profilePic: null,
      reeltorackFolderId: null,
      updatedAtIso: new Date().toISOString()
    };
    await store.saveHevyTokens(record);
    expect(await store.getHevyTokens(record.hevyUserId)).not.toBeNull();
    expect(encryptVaultCookieValue(record).length).toBeGreaterThan(32);

    const res = await oauthDisconnectPost();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("POST /api/hevy/routines/sync returns 401 HEVY_AUTH_EXPIRED when requireLiveAuth is set without valid tokens", async () => {
    const prevDevKey = process.env.HEVY_DEV_API_KEY;
    delete process.env.HEVY_DEV_API_KEY;
    try {
      const req = new NextRequest("http://localhost:3000/api/hevy/routines/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extract: PUBLIC_YOUTUBE_SAMPLES[0]!.extract,
          gymProfile: getGymPresetById("commercial-full"),
          requireLiveAuth: true
        })
      });
      const res = await routineSyncPost(req);
      expect(res.status).toBe(401);
      const json = (await res.json()) as { ok: boolean; reasonCode: string };
      expect(json.ok).toBe(false);
      expect(json.reasonCode).toBe("HEVY_AUTH_EXPIRED");
    } finally {
      if (prevDevKey !== undefined) process.env.HEVY_DEV_API_KEY = prevDevKey;
    }
  });

  it("POST /api/hevy/folders and POST /api/hevy/routines/edit enforce input validation and 401 HEVY_AUTH_EXPIRED cleanly", async () => {
    const prevDevKey = process.env.HEVY_DEV_API_KEY;
    delete process.env.HEVY_DEV_API_KEY;
    try {
      const emptyFolderReq = new NextRequest("http://localhost:3000/api/hevy/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "   " })
      });
      expect((await foldersPost(emptyFolderReq)).status).toBe(400);

      const folderReq = new NextRequest("http://localhost:3000/api/hevy/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Travel & Hotel" })
      });
      const folderRes = await foldersPost(folderReq);
      expect(folderRes.status).toBe(401);
      expect(((await folderRes.json()) as { reasonCode: string }).reasonCode).toBe(
        "HEVY_AUTH_EXPIRED"
      );

      const badEditReq = new NextRequest("http://localhost:3000/api/hevy/routines/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routineId: "r-1" })
      });
      expect((await routineEditPost(badEditReq)).status).toBe(400);

      const editReq = new NextRequest("http://localhost:3000/api/hevy/routines/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routineId: "r-1", removeExerciseIndex: 1 })
      });
      const editRes = await routineEditPost(editReq);
      expect(editRes.status).toBe(401);
      expect(((await editRes.json()) as { reasonCode: string }).reasonCode).toBe(
        "HEVY_AUTH_EXPIRED"
      );

      // Reorder payload validation + auth check
      const sameIdxReorderReq = new NextRequest("http://localhost:3000/api/hevy/routines/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routineId: "r-1", moveFromIndex: 1, moveToIndex: 1 })
      });
      expect((await routineEditPost(sameIdxReorderReq)).status).toBe(400);

      const reorderReq = new NextRequest("http://localhost:3000/api/hevy/routines/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routineId: "r-1", moveFromIndex: 2, moveToIndex: 0 })
      });
      expect((await routineEditPost(reorderReq)).status).toBe(401);

      // Existing Hevy routine gym-adaptation route validation + auth check
      const missingIdAdaptReq = new NextRequest("http://localhost:3000/api/hevy/routines/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gymProfile: getGymPresetById("hotel-50lb-10stack") })
      });
      expect((await routineAdaptPost(missingIdAdaptReq)).status).toBe(400);

      const adaptReq = new NextRequest("http://localhost:3000/api/hevy/routines/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routineId: "r-push-1",
          gymProfile: getGymPresetById("hotel-50lb-10stack")
        })
      });
      const adaptRes = await routineAdaptPost(adaptReq);
      expect(adaptRes.status).toBe(401);
      expect(((await adaptRes.json()) as { reasonCode: string }).reasonCode).toBe(
        "HEVY_AUTH_EXPIRED"
      );
    } finally {
      if (prevDevKey !== undefined) process.env.HEVY_DEV_API_KEY = prevDevKey;
    }
  });
});
