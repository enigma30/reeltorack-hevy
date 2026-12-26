import { createHash, randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  DEMO_SCANNED_HOTEL_GYM,
  NotAGymEnvironmentError,
  scanGymFramesToProfile,
  scanGymPhotosToProfile,
  scanGymVideoToProfile
} from "@reeltorack/gemini-video";
import { AiSource, evaluateCostShield, GymProfileSchema } from "@reeltorack/shared";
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
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const ownerId = resolved?.hevyUserId ?? "demo-sandbox-user";
    const resolvedKey = resolveGeminiKey(req);
    const hasUnbilledFreeTier = Boolean(process.env.GEMINI_FREE_TIER_KEY?.trim());
    const limits = getCostShieldLimits();
    const accessCode = req.headers.get("x-access-code")?.trim() || null;
    const dateKey = todayUtcDateKey();
    const quotaActorId = resolveQuotaActorId(req, resolved?.hevyUserId);
    const usage = await store.getDailyUsage(dateKey, quotaActorId);
    const contentType = req.headers.get("content-type") ?? "";

    // Branch A: JSON (Multi-Photo Gym Scan, Demo Scan, Live Camera Frame Burst, OR saving/renaming a custom GymProfile)
    if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        demoScan?: boolean;
        saveCustomGym?: unknown;
        photos?: Array<{ base64Data: string; mimeType?: string }>;
        previewOnly?: boolean;
        liveFrames?: string[];
        gymName?: string;
        unitSystem?: "lb" | "kg";
      };
      if (body.demoScan) {
        const customName = body.gymName?.trim();
        const demoGym = customName
          ? { ...DEMO_SCANNED_HOTEL_GYM, id: `gym-${Date.now().toString(36)}`, name: customName }
          : DEMO_SCANNED_HOTEL_GYM;
        await store.saveGymProfile(ownerId, demoGym);
        return NextResponse.json({ gym: demoGym, cached: true });
      }
      if (body.saveCustomGym) {
        const validated = GymProfileSchema.parse(body.saveCustomGym);
        await store.saveGymProfile(ownerId, validated);
        return NextResponse.json({ gym: validated, saved: true });
      }

      // v1.2 Multi-Photo Gym Equipment Scanner (1–6 photos, preview-before-save + NotAGymEnvironmentError 422 guard)
      if (Array.isArray(body.photos) && body.photos.length > 0) {
        if (body.photos.length > 6) {
          return NextResponse.json(
            { error: "Please select up to 6 gym photos at a time." },
            { status: 400 }
          );
        }
        const oversized = body.photos.some(
          (p) => typeof p?.base64Data !== "string" || p.base64Data.length > 6_000_000
        );
        if (oversized) {
          return NextResponse.json(
            { error: "One or more photos exceeded the 4 MB image size limit." },
            { status: 413 }
          );
        }

        if (!resolvedKey.key) {
          return NextResponse.json(
            {
              error: resolvedKey.poolCooldownActive
                ? "Free AI pool is busy right now — add your free Google AI Studio key in Settings (⚙) or toggle equipment manually."
                : "Scan needs an AI key — enable Free Pool or add your free Google AI Studio key in Settings (⚙).",
              reasonCode: resolvedKey.poolCooldownActive
                ? "FREE_POOL_COOLDOWN"
                : "GEMINI_KEY_REQUIRED"
            },
            { status: 503 }
          );
        }

        const shield = evaluateCostShield(
          {
            isCachedOrDemo: false,
            userByokGeminiKey: resolvedKey.source === "user_key" ? resolvedKey.key : null,
            providedAccessCode: accessCode,
            authenticatedHevyUserId: resolved?.hevyUserId ?? null,
            allowAnonymousOnUnbilledFreeTier: hasUnbilledFreeTier,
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

        const targetName = body.gymName?.trim() || "My Gym";
        const unitSystem = body.unitSystem === "kg" ? "kg" : "lb";

        try {
          const scanResult = await scanGymPhotosToProfile({
            apiKey: resolvedKey.key,
            photos: body.photos,
            gymName: targetName,
            unitSystem
          });
          if (shield.allowed && shield.consumeServerPoolQuota) {
            await store.incrementDailyUsage(dateKey, quotaActorId);
          }
          if (!body.previewOnly) {
            await store.saveGymProfile(ownerId, scanResult.gym);
          }
          const aiSource: AiSource =
            resolvedKey.source === "user_key" ? "user_key" : "free_pool";
          return NextResponse.json({
            gym: scanResult.gym,
            detectedConfidences: scanResult.detectedConfidences,
            foundCount: scanResult.foundCount,
            missingLabels: scanResult.missingLabels,
            previewOnly: Boolean(body.previewOnly),
            aiSource,
            cached: false
          });
        } catch (scanErr) {
          if (scanErr instanceof NotAGymEnvironmentError) {
            return NextResponse.json(
              { error: scanErr.message, reasonCode: "NOT_A_GYM_ENVIRONMENT" },
              { status: 422 }
            );
          }
          if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(scanErr)) {
            markFreePoolCooldown();
          }
          const quotaHit = isQuotaOrBillingError(scanErr);
          return NextResponse.json(
            {
              error:
                resolvedKey.source === "user_key"
                  ? quotaHit
                    ? "Your Gemini key reached its quota — check Settings (⚙) or toggle equipment manually."
                    : "Your Gemini key didn't work — check Settings (⚙) or toggle equipment manually."
                  : quotaHit
                    ? "Free AI pool is busy today — add your free Google AI Studio key in Settings (⚙) or toggle equipment manually."
                    : "Could not read gym equipment from photos — try a clearer angle or toggle equipment manually.",
              reasonCode: quotaHit ? "FREE_POOL_COOLDOWN" : "VISION_ERROR"
            },
            { status: 503 }
          );
        }
      }

      if (Array.isArray(body.liveFrames) && body.liveFrames.length > 0) {
        const targetName = body.gymName?.trim() || "Camera Scanned Gym";
        const unitSystem = body.unitSystem === "kg" ? "kg" : "lb";

        if (!resolvedKey.key) {
          return NextResponse.json(
            {
              error:
                "No Gemini API key configured for camera vision — mark your gym's missing equipment directly in the checklist.",
              reasonCode: "GEMINI_KEY_REQUIRED"
            },
            { status: 503 }
          );
        }

        let gym;
        try {
          gym = await scanGymFramesToProfile({
            apiKey: resolvedKey.key,
            base64JpegFrames: body.liveFrames,
            gymName: targetName,
            unitSystem
          });
        } catch (scanErr) {
          if (scanErr instanceof NotAGymEnvironmentError) {
            return NextResponse.json(
              { error: scanErr.message, reasonCode: "NOT_A_GYM_ENVIRONMENT" },
              { status: 422 }
            );
          }
          if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(scanErr)) {
            markFreePoolCooldown();
          }
          return NextResponse.json(
            {
              error: isQuotaOrBillingError(scanErr)
                ? "Free AI pool is busy — add your free Gemini key in Settings (⚙) or mark missing equipment directly in the checklist."
                : "Could not detect gym equipment from camera image — mark missing equipment directly in the checklist."
            },
            { status: 503 }
          );
        }
        await store.saveGymProfile(ownerId, gym);
        return NextResponse.json({
          gym,
          aiSource: resolvedKey.source === "user_key" ? "user_key" : "free_pool",
          cached: false
        });
      }
      return NextResponse.json({ error: "Invalid gym request payload." }, { status: 400 });
    }

    // Branch B: Multipart 15s Gym Tour Video Upload
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing gym scan video file." }, { status: 400 });
    }
    const gymName = form.get("gymName") ? String(form.get("gymName")) : "Scanned Gym";
    const unitSystem = form.get("unitSystem") === "kg" ? "kg" : "lb";

    if (!resolvedKey.key) {
      return NextResponse.json(
        {
          error:
            "No Gemini API key configured for video scanning — mark your gym's missing equipment directly in the checklist.",
          reasonCode: "GEMINI_KEY_REQUIRED"
        },
        { status: 503 }
      );
    }

    const shield = evaluateCostShield(
      {
        isCachedOrDemo: false,
        userByokGeminiKey: resolvedKey.source === "user_key" ? resolvedKey.key : null,
        providedAccessCode: accessCode,
        authenticatedHevyUserId: resolved?.hevyUserId ?? null,
        allowAnonymousOnUnbilledFreeTier: hasUnbilledFreeTier,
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

    const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
    const tempPath = join(tmpdir(), `rtr-gym-${randomUUID()}.${ext}`);
    await writeFile(tempPath, Buffer.from(await file.arrayBuffer()));

    try {
      let gym;
      try {
        gym = await scanGymVideoToProfile({
          apiKey: resolvedKey.key,
          filePath: tempPath,
          mimeType: file.type || "video/mp4",
          gymName,
          unitSystem
        });
        if (shield.allowed && shield.consumeServerPoolQuota) {
          await store.incrementDailyUsage(dateKey, quotaActorId);
        }
      } catch (scanErr) {
        if (scanErr instanceof NotAGymEnvironmentError) {
          return NextResponse.json(
            { error: scanErr.message, reasonCode: "NOT_A_GYM_ENVIRONMENT" },
            { status: 422 }
          );
        }
        if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(scanErr)) {
          markFreePoolCooldown();
        }
        return NextResponse.json(
          {
            error: isQuotaOrBillingError(scanErr)
              ? "Free AI pool is busy — add your free Gemini key in Settings (⚙) or mark missing equipment directly in the checklist."
              : "Could not detect gym equipment from video — mark missing equipment directly in the checklist."
          },
          { status: 503 }
        );
      }
      await store.saveGymProfile(ownerId, gym);
      return NextResponse.json({
        gym,
        aiSource: resolvedKey.source === "user_key" ? "user_key" : "free_pool",
        cached: false
      });
    } finally {
      await unlink(tempPath).catch(() => undefined);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gym scan failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
