import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan } from "@reeltorack/compiler";
import {
  extractWorkoutFromVideoFile,
  extractWorkoutFromYoutubeUrl,
  getSampleWorkoutScenarioById,
  parseWorkoutVideoUrl,
  probePublicSocialUrl
} from "@reeltorack/gemini-video";
import {
  evaluateCostShield,
  getGymPresetById,
  GymProfileSchema
} from "@reeltorack/shared";
import { todayUtcDateKey } from "@reeltorack/storage";
import {
  getAuthenticatedSession,
  getCostShieldLimits,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

export async function POST(req: NextRequest) {
  try {
    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolvedHevy = await resolveHevyClientForUser(session?.hevyUserId);
    const limits = getCostShieldLimits();
    const userByokKey = req.headers.get("x-gemini-key")?.trim() || null;
    const accessCode =
      req.headers.get("x-access-code")?.trim() ||
      req.nextUrl.searchParams.get("access")?.trim() ||
      null;
    const dateKey = todayUtcDateKey();
    const usage = await store.getDailyUsage(dateKey, resolvedHevy?.hevyUserId);

    const contentType = req.headers.get("content-type") ?? "";

    // Branch A: Multipart FormData uploaded video clip (IG Reel, TikTok, or Camera Roll)
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing video file field." }, { status: 400 });
      }
      const gymRaw = form.get("gymProfile");
      const gym = gymRaw
        ? GymProfileSchema.parse(JSON.parse(String(gymRaw)))
        : getGymPresetById("commercial-full");
      const captionHint = form.get("captionHint") ? String(form.get("captionHint")) : null;
      const sourceUrl = form.get("sourceUrl") ? String(form.get("sourceUrl")) : null;
      const sourcePlatformRaw = form.get("sourcePlatform")
        ? String(form.get("sourcePlatform"))
        : "upload";
      const sourcePlatform =
        sourcePlatformRaw === "instagram_reel" || sourcePlatformRaw === "tiktok"
          ? sourcePlatformRaw
          : "upload";

      const shield = evaluateCostShield(
        {
          isCachedOrDemo: false,
          userByokGeminiKey: userByokKey,
          providedAccessCode: accessCode,
          authenticatedHevyUserId: resolvedHevy?.hevyUserId ?? null,
          todayGlobalServerCalls: usage.globalServerCalls,
          todayUserServerCalls: usage.userServerCalls,
          uploadSizeBytes: file.size
        },
        limits
      );
      if (!shield.allowed) {
        return NextResponse.json(
          { error: shield.userMessage, reasonCode: shield.reasonCode },
          { status: 429 }
        );
      }

      const activeGeminiKey =
        shield.keySource === "user_byok"
          ? userByokKey!
          : (process.env.GEMINI_API_KEY?.trim() ?? "");
      if (!activeGeminiKey) {
        return NextResponse.json(
          {
            error:
              "Server GEMINI_API_KEY is not configured yet. Paste your free Google AI Studio key in the top bar or try the 3 pre-loaded Sample Workouts!",
            reasonCode: "MISSING_GEMINI_KEY"
          },
          { status: 400 }
        );
      }

      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const tempPath = join(tmpdir(), `rtr-clip-${randomUUID()}.${ext}`);
      const buf = Buffer.from(await file.arrayBuffer());
      await writeFile(tempPath, buf);

      try {
        const extract = await extractWorkoutFromVideoFile({
          apiKey: activeGeminiKey,
          filePath: tempPath,
          mimeType: file.type || "video/mp4",
          sourcePlatform,
          sourceUrl,
          captionHint
        });

        if (shield.consumeServerPoolQuota) {
          await store.incrementDailyUsage(dateKey, resolvedHevy?.hevyUserId);
        }

        const liveTemplates = resolvedHevy
          ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
          : null;
        const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates });

        return NextResponse.json({
          status: "READY",
          cached: false,
          agenticSteps: [
            `Uploaded ${Math.round(file.size / 1024)} KB clip to Gemini Files API`,
            `Gemini 4 Hydrogen analyzed visual movement frames + caption context`,
            `Compiled ${plan.slots.length} exercises for ${gym.name}`
          ],
          extract,
          plan
        });
      } finally {
        await unlink(tempPath).catch(() => undefined);
      }
    }

    // Branch B: JSON request (Sample Workout Scenario OR YouTube / Social URL)
    const body = (await req.json()) as {
      demoScenarioId?: string;
      url?: string;
      gymProfile?: unknown;
    };
    const gym = body.gymProfile
      ? GymProfileSchema.parse(body.gymProfile)
      : getGymPresetById("commercial-full");

    // 1. Instant $0 Sample Workout Scenario
    if (body.demoScenarioId) {
      const demo = getSampleWorkoutScenarioById(body.demoScenarioId);
      if (!demo) {
        return NextResponse.json({ error: "Unknown sample scenario ID." }, { status: 404 });
      }
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(demo.extract, gym, { liveTemplates });
      return NextResponse.json({
        status: "READY",
        cached: true,
        agenticSteps: demo.agenticStepsPreview,
        extract: demo.extract,
        plan
      });
    }

    // 2. Live URL Ingestion
    const rawUrl = body.url?.trim() ?? "";
    const parsedUrl = parseWorkoutVideoUrl(rawUrl);
    if (parsedUrl.platform === "unsupported") {
      return NextResponse.json(
        {
          error:
            "Please paste a valid YouTube, YouTube Shorts, Instagram Reel, or TikTok URL — or drop a video file directly."
        },
        { status: 400 }
      );
    }

    // 2a. Instagram Reel / TikTok -> Probe public metadata & transition to zero-fail Clip Drop
    if (parsedUrl.platform === "instagram_reel" || parsedUrl.platform === "tiktok") {
      const probe = await probePublicSocialUrl(parsedUrl.platform, parsedUrl.normalizedUrl);
      return NextResponse.json(probe);
    }

    // 2b. YouTube / YouTube Shorts -> Check Global URL Cache FIRST ($0 repeat cost!)
    const cachedExtract = await store.getCachedVideoExtract(parsedUrl.normalizedUrl);
    if (cachedExtract) {
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(cachedExtract, gym, { liveTemplates });
      return NextResponse.json({
        status: "READY",
        cached: true,
        agenticSteps: [
          "Instant hit in Global URL Deduplication Cache (0 Gemini tokens billed!)",
          `Re-compiled ${plan.slots.length} exercises deterministically for ${gym.name}`
        ],
        extract: cachedExtract,
        plan
      });
    }

    // 2c. Uncached YouTube URL -> Enforce 6-Layer Cost-Shield
    const shield = evaluateCostShield(
      {
        isCachedOrDemo: false,
        userByokGeminiKey: userByokKey,
        providedAccessCode: accessCode,
        authenticatedHevyUserId: resolvedHevy?.hevyUserId ?? null,
        todayGlobalServerCalls: usage.globalServerCalls,
        todayUserServerCalls: usage.userServerCalls
      },
      limits
    );
    if (!shield.allowed) {
      return NextResponse.json(
        { error: shield.userMessage, reasonCode: shield.reasonCode },
        { status: 429 }
      );
    }

    const activeGeminiKey =
      shield.keySource === "user_byok"
        ? userByokKey!
        : (process.env.GEMINI_API_KEY?.trim() ?? "");
    if (!activeGeminiKey) {
      return NextResponse.json(
        {
          error:
            "Server GEMINI_API_KEY is not set yet. Paste your free Google AI Studio key (top-right BYOK button) or click one of the 3 instant Sample Workouts!",
          reasonCode: "MISSING_GEMINI_KEY"
        },
        { status: 400 }
      );
    }

    const extract = await extractWorkoutFromYoutubeUrl({
      apiKey: activeGeminiKey,
      youtubeUrl: parsedUrl.normalizedUrl
    });

    await store.setCachedVideoExtract(parsedUrl.normalizedUrl, extract);
    if (shield.consumeServerPoolQuota) {
      await store.incrementDailyUsage(dateKey, resolvedHevy?.hevyUserId);
    }

    const liveTemplates = resolvedHevy
      ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
      : null;
    const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates });

    return NextResponse.json({
      status: "READY",
      cached: false,
      agenticSteps: [
        `Gemini 4 Hydrogen (${extract.processingModeUsed === "agentic_timeline" ? "Agentic Timeline Mode" : "Static 1-FPS Mode"}) analyzed YouTube URI directly`,
        `Cached blueprint in rtr_video_cache for $0 repeat compiles`,
        `Compiled ${plan.slots.length} exercises for ${gym.name}`
      ],
      extract,
      plan
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected video extraction error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
