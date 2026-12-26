import { createHash, randomUUID } from "node:crypto";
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
  getPublicYoutubeSampleById,
  getPublicYoutubeSampleByUrl,
  getSampleWorkoutScenarioById,
  NoWorkoutDetectedError,
  parseWorkoutVideoUrl,
  probePublicSocialUrl
} from "@reeltorack/gemini-video";
import {
  AiSource,
  evaluateCostShield,
  getGymPresetById,
  GymProfileSchema
} from "@reeltorack/shared";
import { todayUtcDateKey } from "@reeltorack/storage";
import {
  isQuotaOrBillingError,
  markFreePoolCooldown,
  resolveGeminiKey
} from "@/lib/gemini-key";
import {
  getAuthenticatedSession,
  getCostShieldLimits,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

function resolveQuotaActorId(req: NextRequest, hevyUserId?: string | null): string {
  if (hevyUserId) return hevyUserId;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const digest = createHash("sha256").update(forwarded).digest("hex").slice(0, 12);
  return `anon_${digest}`;
}

export async function POST(req: NextRequest) {
  try {
    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolvedHevy = await resolveHevyClientForUser(session?.hevyUserId);
    const limits = getCostShieldLimits();
    const resolvedKey = resolveGeminiKey(req);
    const hasUnbilledFreeTier = Boolean(process.env.GEMINI_FREE_TIER_KEY?.trim());
    const accessCode =
      req.headers.get("x-access-code")?.trim() ||
      req.nextUrl.searchParams.get("access")?.trim() ||
      null;
    const dateKey = todayUtcDateKey();
    const quotaActorId = resolveQuotaActorId(req, resolvedHevy?.hevyUserId);
    const usage = await store.getDailyUsage(dateKey, quotaActorId);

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

      // Fail fast BEFORE writing temp file or hitting Files API if no AI key is available
      if (!resolvedKey.key) {
        if (captionHint && captionHint.trim().length >= 6) {
          const extract = extractWorkoutFromTextDeterministic({
            title: file.name || "Uploaded Workout Clip",
            descriptionOrCaption: captionHint.trim(),
            sourcePlatform,
            sourceUrl,
            allowGenericFallback: false
          });
          const liveTemplates = resolvedHevy
            ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
            : null;
          const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates });
          return NextResponse.json({
            status: "READY",
            cached: false,
            aiSource: "parsed_text" satisfies AiSource,
            agenticSteps: [
              "Parsed exercises from caption text (0 Gemini tokens)",
              `Compiled ${plan.slots.length} exercises for ${gym.name}`
            ],
            extract,
            plan
          });
        }
        return NextResponse.json(
          {
            error: resolvedKey.poolCooldownActive
              ? "Free AI pool is busy today — add your free Google AI Studio key in Settings (⚙) or paste the exercise list."
              : resolvedKey.requestedMode === "off"
                ? "AI key is set to Text Only in Settings (⚙) — switch to Free Pool, add your key, or paste the exercise list."
                : "Video file analysis requires an AI key — add a free Google AI Studio key in Settings (⚙) or paste the exercise list.",
            reasonCode: resolvedKey.poolCooldownActive ? "FREE_POOL_COOLDOWN" : "GEMINI_KEY_REQUIRED"
          },
          { status: resolvedKey.poolCooldownActive ? 503 : 422 }
        );
      }

      const shield = evaluateCostShield(
        {
          isCachedOrDemo: false,
          userByokGeminiKey: resolvedKey.source === "user_key" ? resolvedKey.key : null,
          providedAccessCode: accessCode,
          authenticatedHevyUserId: resolvedHevy?.hevyUserId ?? null,
          allowAnonymousOnUnbilledFreeTier: hasUnbilledFreeTier,
          todayGlobalServerCalls: usage.globalServerCalls,
          todayUserServerCalls: usage.userServerCalls,
          uploadSizeBytes: file.size
        },
        limits
      );
      if (!shield.allowed) {
        if (captionHint && captionHint.trim().length >= 6) {
          const extract = extractWorkoutFromTextDeterministic({
            title: file.name || "Uploaded Workout Clip",
            descriptionOrCaption: captionHint.trim(),
            sourcePlatform,
            sourceUrl,
            allowGenericFallback: false
          });
          const liveTemplates = resolvedHevy
            ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
            : null;
          const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates });
          return NextResponse.json({
            status: "READY",
            cached: false,
            aiSource: "parsed_text" satisfies AiSource,
            agenticSteps: [
              "Parsed exercises from caption text ($0 fallback)",
              `Compiled ${plan.slots.length} exercises for ${gym.name}`
            ],
            extract,
            plan
          });
        }
        return NextResponse.json(
          { error: shield.userMessage, reasonCode: shield.reasonCode },
          { status: 429 }
        );
      }

      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const tempPath = join(tmpdir(), `rtr-clip-${randomUUID()}.${ext}`);
      const buf = Buffer.from(await file.arrayBuffer());
      await writeFile(tempPath, buf);

      try {
        let extract;
        let aiSource: AiSource =
          resolvedKey.source === "user_key" ? "user_key" : "free_pool";
        try {
          extract = await extractWorkoutFromVideoFile({
            apiKey: resolvedKey.key,
            filePath: tempPath,
            mimeType: file.type || "video/mp4",
            sourcePlatform,
            sourceUrl,
            captionHint
          });
          if (shield.allowed && shield.consumeServerPoolQuota) {
            await store.incrementDailyUsage(dateKey, quotaActorId);
          }
        } catch (vidErr) {
          if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(vidErr)) {
            markFreePoolCooldown();
          }
          if (vidErr instanceof NoWorkoutDetectedError) {
            throw vidErr;
          }
          if (captionHint && captionHint.trim().length >= 6) {
            extract = extractWorkoutFromTextDeterministic({
              title: file.name || "Uploaded Workout Clip",
              descriptionOrCaption: captionHint.trim(),
              sourcePlatform,
              sourceUrl,
              allowGenericFallback: false
            });
            aiSource = "parsed_text";
          } else {
            const quotaHit = isQuotaOrBillingError(vidErr);
            return NextResponse.json(
              {
                error:
                  resolvedKey.source === "user_key"
                    ? quotaHit
                      ? "Your Gemini key reached its quota — check your key in Settings (⚙) or paste the exercise list."
                      : "Your Gemini key didn't work — check your key in Settings (⚙) or paste the exercise list."
                    : quotaHit
                      ? "Free AI pool is busy today — add your free Google AI Studio key in Settings (⚙) or paste the exercise list."
                      : "Could not read exercises from this video clip — try pasting the exercise list.",
                reasonCode: quotaHit ? "FREE_POOL_COOLDOWN" : "VIDEO_ANALYSIS_FAILED"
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
          aiSource,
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

    // Branch B: JSON request (Pre-Parsed YouTube Sample Chip, Legacy Demo ID, Direct Caption/Flow Text, OR YouTube / Social URL)
    const body = (await req.json()) as {
      sampleId?: string;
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

    // 1. Pre-Parsed Real Public YouTube Sample Chip ($0, <15ms, 0 Gemini calls)
    if (body.sampleId) {
      const sample = getPublicYoutubeSampleById(body.sampleId);
      if (!sample) {
        return NextResponse.json({ error: "Unknown sample ID." }, { status: 404 });
      }
      await store.setCachedVideoExtract(sample.normalizedUrl, sample.extract).catch(() => undefined);
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(sample.extract, gym, {
        liveTemplates,
        useShortNames
      });
      return NextResponse.json({
        status: "READY",
        cached: true,
        aiSource: "sample_cache" satisfies AiSource,
        agenticSteps: [
          `Loaded pre-parsed YouTube workout ("${sample.extract.videoTitle}") from cache (0 Gemini tokens)`,
          `Compiled ${plan.slots.length} exercises for ${gym.name}`
        ],
        extract: sample.extract,
        plan
      });
    }

    // 1a. Legacy Sample Workout Scenario ID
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
        aiSource: "sample_cache" satisfies AiSource,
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
          aiSource: "parsed_text" satisfies AiSource,
          agenticSteps: [
            `Built ${splitIntent.durationMinutes}-min ${splitIntent.focus} plan tailored to ${gym.name}`
          ],
          extract,
          plan
        });
      }

      const { extract, usedGemini } = await extractWorkoutFromCaptionOrText({
        apiKey: resolvedKey.key,
        text: body.textPrompt.trim(),
        sourcePlatform: body.sourcePlatform ?? "instagram_reel",
        sourceUrl: body.sourceUrl ?? null,
        allowGenericFallback: false
      });
      const aiSource: AiSource = usedGemini
        ? resolvedKey.source === "user_key"
          ? "user_key"
          : "free_pool"
        : "parsed_text";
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
        aiSource,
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

    // 2.0 Check if pasted URL matches one of our pre-parsed public YouTube sample fixtures ($0, <15ms)
    const matchingSample = getPublicYoutubeSampleByUrl(parsedUrl.normalizedUrl);
    if (matchingSample) {
      await store
        .setCachedVideoExtract(matchingSample.normalizedUrl, matchingSample.extract)
        .catch(() => undefined);
      const liveTemplates = resolvedHevy
        ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
        : null;
      const plan = compileWorkoutToHevyPlan(matchingSample.extract, gym, {
        liveTemplates,
        useShortNames
      });
      return NextResponse.json({
        status: "READY",
        cached: true,
        aiSource: "sample_cache" satisfies AiSource,
        agenticSteps: [
          `Instant pre-parsed YouTube cache hit ("${matchingSample.extract.videoTitle}")`,
          `Compiled ${plan.slots.length} exercises for ${gym.name}`
        ],
        extract: matchingSample.extract,
        plan
      });
    }

    // 2a. Instagram Reel / TikTok -> Probe public metadata; auto-compile if caption has workout cues, else Clip/Caption Rescue
    if (parsedUrl.platform === "instagram_reel" || parsedUrl.platform === "tiktok") {
      const probe = await probePublicSocialUrl(parsedUrl.platform, parsedUrl.normalizedUrl);
      const combinedCaption = `${probe.titleHint ?? ""} ${probe.captionHint ?? ""}`.trim();
      const hasRecognizableExercise =
        combinedCaption.length >= 16 &&
        /\b(deadlift|clean|press|ohp|squat|around the world|complex|curl|extension|row|pulldown|raise|kettlebell|barbell|dumbbell|rdl|plank|lunge|pushup|pullup)\b/i.test(
          combinedCaption
        );
      if (hasRecognizableExercise) {
        const extract = extractWorkoutFromTextDeterministic({
          title: probe.titleHint ?? "IG Reel Workout",
          descriptionOrCaption: probe.captionHint,
          sourcePlatform: parsedUrl.platform,
          sourceUrl: parsedUrl.normalizedUrl,
          allowGenericFallback: false
        });
        const liveTemplates = resolvedHevy
          ? await resolvedHevy.client.getAllExerciseTemplates().catch(() => null)
          : null;
        const plan = compileWorkoutToHevyPlan(extract, gym, { liveTemplates, useShortNames });
        return NextResponse.json({
          status: "READY",
          cached: true,
          aiSource: "parsed_text" satisfies AiSource,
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
        aiSource: "url_cache" satisfies AiSource,
        agenticSteps: [
          "Instant hit in Global URL Deduplication Cache (0 Gemini tokens billed!)",
          `Re-compiled ${plan.slots.length} exercises deterministically for ${gym.name}`
        ],
        extract: cachedExtract,
        plan
      });
    }

    // 2c. Uncached YouTube URL -> Try Gemini 4 Hydrogen Multimodal Video first, falling back to public chapters/transcript/description
    const shield = evaluateCostShield(
      {
        isCachedOrDemo: false,
        userByokGeminiKey: resolvedKey.source === "user_key" ? resolvedKey.key : null,
        providedAccessCode: accessCode,
        authenticatedHevyUserId: resolvedHevy?.hevyUserId ?? null,
        allowAnonymousOnUnbilledFreeTier: hasUnbilledFreeTier,
        todayGlobalServerCalls: usage.globalServerCalls,
        todayUserServerCalls: usage.userServerCalls
      },
      limits
    );

    const canCallGemini =
      Boolean(resolvedKey.key) &&
      (resolvedKey.source === "user_key" || shield.allowed);

    let extract;
    let aiSource: AiSource = "parsed_text";
    let traceSteps: string[];
    let fallbackNotice: string | null = null;

    if (canCallGemini && resolvedKey.key) {
      try {
        extract = await extractWorkoutFromYoutubeUrl({
          apiKey: resolvedKey.key,
          youtubeUrl: parsedUrl.normalizedUrl
        });
        aiSource = resolvedKey.source === "user_key" ? "user_key" : "free_pool";
        if (shield.allowed && shield.consumeServerPoolQuota) {
          await store.incrementDailyUsage(dateKey, quotaActorId);
        }
        await store.setCachedVideoExtract(parsedUrl.normalizedUrl, extract);
        traceSteps = [
          `Gemini 4 Hydrogen (${extract.processingModeUsed === "agentic_timeline" ? "Agentic Timeline Mode" : "Static 1-FPS Mode"}) analyzed YouTube URI directly`,
          `Cached blueprint in rtr_video_cache for $0 repeat compiles`
        ];
      } catch (ytErr) {
        if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(ytErr)) {
          markFreePoolCooldown();
          fallbackNotice = "Free AI pool is busy — parsed from video chapters & description.";
        } else if (resolvedKey.source === "user_key") {
          fallbackNotice = "Your Gemini key didn't respond — parsed from video text instead.";
        }
        const ytMeta = await fetchYoutubePublicMetadata(parsedUrl.normalizedUrl);
        extract = extractWorkoutFromTextDeterministic({
          title: ytMeta.title,
          descriptionOrCaption: ytMeta.shortDescription,
          creatorHandle: ytMeta.authorName,
          sourcePlatform: parsedUrl.platform,
          sourceUrl: parsedUrl.normalizedUrl,
          allowGenericFallback: false
        });
        aiSource = "parsed_text";
        traceSteps = [
          `Fetched live YouTube chapters, captions & description ("${ytMeta.title.slice(0, 64)}")`,
          `Compiled movement blueprint via Deterministic Biomechanics & Complex Parser`
        ];
      }
    } else {
      if (resolvedKey.poolCooldownActive || (!shield.allowed && resolvedKey.requestedMode !== "off")) {
        fallbackNotice = "Free AI pool is busy — parsed from video chapters & description.";
      }
      const ytMeta = await fetchYoutubePublicMetadata(parsedUrl.normalizedUrl);
      extract = extractWorkoutFromTextDeterministic({
        title: ytMeta.title,
        descriptionOrCaption: ytMeta.shortDescription,
        creatorHandle: ytMeta.authorName,
        sourcePlatform: parsedUrl.platform,
        sourceUrl: parsedUrl.normalizedUrl,
        allowGenericFallback: false
      });
      aiSource = "parsed_text";
      traceSteps = [
        `Fetched live YouTube chapters, captions & description ("${ytMeta.title.slice(0, 64)}")`,
        `Compiled movement blueprint via Deterministic Biomechanics & Complex Parser ($0 zero-token mode)`
      ];
    }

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
      aiSource,
      ...(fallbackNotice ? { fallbackNotice } : {}),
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
