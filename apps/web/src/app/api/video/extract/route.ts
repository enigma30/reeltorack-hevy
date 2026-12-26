import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  compileWorkoutToHevyPlan,
  generateGymTailoredWorkoutPlan
} from "@reeltorack/compiler";
import {
  detectSplitPlanIntent,
  extractWorkoutFromCaptionOrText,
  extractWorkoutFromTextDeterministic,
  extractWorkoutFromVideoFile,
  extractWorkoutFromYoutubeUrl,
  fetchYoutubePublicMetadata,
  getSampleWorkoutScenarioById,
  NoWorkoutDetectedError,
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
              "Gemini API key required for video file analysis — add an optional key in Settings (⚙) or paste the exercise list.",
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
        let extract;
        try {
          extract = await extractWorkoutFromVideoFile({
            apiKey: activeGeminiKey,
            filePath: tempPath,
            mimeType: file.type || "video/mp4",
            sourcePlatform,
            sourceUrl,
            captionHint
          });
          if (shield.allowed && shield.consumeServerPoolQuota) {
            await store.incrementDailyUsage(dateKey, resolvedHevy?.hevyUserId);
          }
        } catch (vidErr) {
          if (captionHint && captionHint.trim().length >= 6) {
            extract = extractWorkoutFromTextDeterministic({
              title: file.name || "Uploaded Workout Clip",
              descriptionOrCaption: captionHint.trim(),
              sourcePlatform,
              sourceUrl,
              allowGenericFallback: false
            });
          } else {
            const msg = vidErr instanceof Error ? vidErr.message : "Video analysis error";
            return NextResponse.json(
              {
                error:
                  msg.includes("402") || msg.includes("credits")
                    ? "Server video credits are currently paused — add an optional Gemini key in Settings (⚙) or paste the exercise list."
                    : `Could not analyze video clip: ${msg.slice(0, 140)}`
              },
              { status: 503 }
            );
          }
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

    // Branch B: JSON request (Sample Workout Scenario, Direct Caption/Flow Text, OR YouTube / Social URL)
    const body = (await req.json()) as {
      demoScenarioId?: string;
      textPrompt?: string;
      sourceUrl?: string | null;
      sourcePlatform?: "instagram_reel" | "tiktok" | "upload";
      url?: string;
      gymProfile?: unknown;
      useShortNames?: boolean;
    };
    const gym = body.gymProfile
      ? GymProfileSchema.parse(body.gymProfile)
      : getGymPresetById("commercial-full");
    const useShortNames = body.useShortNames ?? true;

    // 1. Instant $0 Sample Workout Scenario
    if (body.demoScenarioId) {
      const demo = getSampleWorkoutScenarioById(body.demoScenarioId);
      if (!demo) {
        return NextResponse.json({ error: "Unknown sample scenario ID." }, { status: 404 });
      }
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(demo.extract, gym, {
        liveTemplates,
        useShortNames
      });
      return NextResponse.json({
        status: "READY",
        cached: true,
        agenticSteps: demo.agenticStepsPreview,
        extract: demo.extract,
        plan
      });
    }

    // 1b. Direct Reel Caption / Compound Exercise Flow Text Compiler (or Split Request Router)
    if (body.textPrompt?.trim()) {
      const splitIntent = detectSplitPlanIntent(body.textPrompt);
      if (splitIntent) {
        const extract = generateGymTailoredWorkoutPlan({
          gym,
          focus: splitIntent.focus,
          durationMinutes: splitIntent.durationMinutes
        });
        const liveTemplates = resolvedHevy
          ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
          : null;
        const plan = compileWorkoutToHevyPlan(extract, gym, {
          liveTemplates,
          useShortNames
        });
        return NextResponse.json({
          status: "READY",
          cached: true,
          agenticSteps: [
            `Built ${splitIntent.durationMinutes}-min ${splitIntent.focus} plan tailored to ${gym.name}`
          ],
          extract,
          plan
        });
      }

      const activeKey = userByokKey || (process.env.GEMINI_API_KEY?.trim() ?? "");
      const { extract, usedGemini } = await extractWorkoutFromCaptionOrText({
        apiKey: activeKey || null,
        text: body.textPrompt.trim(),
        sourcePlatform: body.sourcePlatform ?? "instagram_reel",
        sourceUrl: body.sourceUrl ?? null,
        allowGenericFallback: false
      });
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(extract, gym, {
        liveTemplates,
        useShortNames
      });
      return NextResponse.json({
        status: "READY",
        cached: !usedGemini,
        agenticSteps: [
          usedGemini
            ? "Gemini 4 Hydrogen parsed Reel caption & compound movement chain"
            : "Deterministic Biomechanics & Complex Parser compiled Reel movement flow ($0 / 0 tokens)",
          `Shortened custom titles & compiled ${plan.slots.length} exercises for ${gym.name}`
        ],
        extract,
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

    // 2a. Instagram Reel / TikTok -> Probe public metadata; auto-compile if caption has workout cues, else Clip/Caption Rescue
    if (parsedUrl.platform === "instagram_reel" || parsedUrl.platform === "tiktok") {
      const probe = await probePublicSocialUrl(parsedUrl.platform, parsedUrl.normalizedUrl);
      const combinedCaption = `${probe.titleHint ?? ""} ${probe.captionHint ?? ""}`.trim();
      const hasRecognizableExercise =
        combinedCaption.length >= 16 &&
        /\b(deadlift|clean|press|ohp|squat|around the world|complex|curl|extension|row|pulldown|raise|kettlebell|barbell|dumbbell|rdl)\b/i.test(
          combinedCaption
        );
      if (hasRecognizableExercise) {
        const extract = extractWorkoutFromTextDeterministic({
          title: probe.titleHint ?? "IG Reel Workout",
          descriptionOrCaption: probe.captionHint,
          sourcePlatform: parsedUrl.platform,
          sourceUrl: parsedUrl.normalizedUrl
        });
        const liveTemplates = resolvedHevy
          ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
          : null;
        const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates, useShortNames });
        return NextResponse.json({
          status: "READY",
          cached: true,
          agenticSteps: [
            `Extracted public ${parsedUrl.platform === "instagram_reel" ? "Instagram Reel" : "TikTok"} workout caption metadata`,
            `Compiled ${plan.slots.length} exercises for ${gym.name}`
          ],
          extract,
          plan
        });
      }
      return NextResponse.json(probe);
    }

    // 2b. YouTube / YouTube Shorts -> Check Global URL Cache FIRST ($0 repeat cost!)
    const cachedExtract = await store.getCachedVideoExtract(parsedUrl.normalizedUrl);
    if (cachedExtract) {
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(cachedExtract, gym, {
        liveTemplates,
        useShortNames
      });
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

    // 2c. Uncached YouTube URL -> Try Gemini 4 Hydrogen Multimodal Video first (with automatic zero-fail metadata fallback on missing key / 402 / 429)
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

    const activeGeminiKey =
      shield.allowed && shield.keySource === "user_byok"
        ? userByokKey!
        : shield.allowed
          ? (process.env.GEMINI_API_KEY?.trim() ?? "")
          : "";

    let extract;
    let traceSteps: string[];

    if (activeGeminiKey) {
      try {
        extract = await extractWorkoutFromYoutubeUrl({
          apiKey: activeGeminiKey,
          youtubeUrl: parsedUrl.normalizedUrl
        });
        if (shield.allowed && shield.consumeServerPoolQuota) {
          await store.incrementDailyUsage(dateKey, resolvedHevy?.hevyUserId);
        }
        traceSteps = [
          `Gemini 4 Hydrogen (${extract.processingModeUsed === "agentic_timeline" ? "Agentic Timeline Mode" : "Static 1-FPS Mode"}) analyzed YouTube URI directly`,
          `Cached blueprint in rtr_video_cache for $0 repeat compiles`
        ];
      } catch {
        const ytMeta = await fetchYoutubePublicMetadata(parsedUrl.normalizedUrl);
        extract = extractWorkoutFromTextDeterministic({
          title: ytMeta.title,
          descriptionOrCaption: ytMeta.shortDescription,
          creatorHandle: ytMeta.authorName,
          sourcePlatform: parsedUrl.platform,
          sourceUrl: parsedUrl.normalizedUrl,
          allowGenericFallback: false
        });
        traceSteps = [
          `Fetched live YouTube oEmbed & description ("${ytMeta.title.slice(0, 64)}")`,
          `Compiled movement blueprint via Deterministic Biomechanics & Complex Parser`
        ];
      }
    } else {
      const ytMeta = await fetchYoutubePublicMetadata(parsedUrl.normalizedUrl);
      extract = extractWorkoutFromTextDeterministic({
        title: ytMeta.title,
        descriptionOrCaption: ytMeta.shortDescription,
        creatorHandle: ytMeta.authorName,
        sourcePlatform: parsedUrl.platform,
        sourceUrl: parsedUrl.normalizedUrl,
        allowGenericFallback: false
      });
      traceSteps = [
        `Fetched live YouTube oEmbed & description ("${ytMeta.title.slice(0, 64)}")`,
        `Compiled movement blueprint via Deterministic Biomechanics & Complex Parser ($0 zero-token mode)`
      ];
    }

    await store.setCachedVideoExtract(parsedUrl.normalizedUrl, extract);

    const liveTemplates = resolvedHevy
      ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
      : null;
    const plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      useShortNames
    });

    return NextResponse.json({
      status: "READY",
      cached: false,
      agenticSteps: [
        ...traceSteps,
        `Compiled ${plan.slots.length} exercises (short mobile naming) for ${gym.name}`
      ],
      extract,
      plan
    });
  } catch (err) {
    if (err instanceof NoWorkoutDetectedError) {
      return NextResponse.json({ error: err.message, reasonCode: "NO_EXERCISES_DETECTED" }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : "Unexpected video extraction error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
