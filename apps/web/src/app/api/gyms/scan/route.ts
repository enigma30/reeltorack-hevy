import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  DEMO_SCANNED_HOTEL_GYM,
  scanGymFramesToProfile,
  scanGymVideoToProfile
} from "@reeltorack/gemini-video";
import { evaluateCostShield, GymProfileSchema } from "@reeltorack/shared";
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
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const ownerId = resolved?.hevyUserId ?? "demo-sandbox-user";
    const contentType = req.headers.get("content-type") ?? "";

    // Branch A: JSON (15s Hotel Demo Scan, Live Camera Frame Burst, OR saving/renaming a custom GymProfile)
    if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        demoScan?: boolean;
        saveCustomGym?: unknown;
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
      if (Array.isArray(body.liveFrames) && body.liveFrames.length > 0) {
        const targetName = body.gymName?.trim() || "Camera Scanned Gym";
        const unitSystem = body.unitSystem === "kg" ? "kg" : "lb";
        const userByokKey = req.headers.get("x-gemini-key")?.trim() || null;
        const activeKey = userByokKey || (process.env.GEMINI_API_KEY?.trim() ?? "");

        let gym;
        if (activeKey) {
          try {
            gym = await scanGymFramesToProfile({
              apiKey: activeKey,
              base64JpegFrames: body.liveFrames,
              gymName: targetName,
              unitSystem
            });
          } catch (scanErr) {
            const detail = scanErr instanceof Error ? scanErr.message : "Vision API error";
            return NextResponse.json(
              {
                error:
                  detail.includes("402") || detail.includes("credits")
                    ? "Server Gemini vision credits are currently depleted — mark your gym's missing equipment directly in the checklist (or add your own Gemini API key)."
                    : "Could not detect gym equipment from camera image — mark missing equipment directly in the checklist."
              },
              { status: 503 }
            );
          }
        } else {
          return NextResponse.json(
            {
              error:
                "No Gemini API key configured for camera vision — mark your gym's missing equipment directly in the checklist."
            },
            { status: 503 }
          );
        }
        await store.saveGymProfile(ownerId, gym);
        return NextResponse.json({ gym, cached: false });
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

    const limits = getCostShieldLimits();
    const userByokKey = req.headers.get("x-gemini-key")?.trim() || null;
    const accessCode = req.headers.get("x-access-code")?.trim() || null;
    const dateKey = todayUtcDateKey();
    const usage = await store.getDailyUsage(dateKey, resolved?.hevyUserId);

    const shield = evaluateCostShield(
      {
        isCachedOrDemo: false,
        userByokGeminiKey: userByokKey,
        providedAccessCode: accessCode,
        authenticatedHevyUserId: resolved?.hevyUserId ?? null,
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
      shield.allowed && shield.keySource === "user_byok"
        ? userByokKey!
        : shield.allowed
          ? (process.env.GEMINI_API_KEY?.trim() ?? "")
          : "";
    if (!activeGeminiKey) {
      return NextResponse.json(
        {
          error:
            "No Gemini API key configured for video scanning — mark your gym's missing equipment directly in the checklist."
        },
        { status: 503 }
      );
    }

    const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
    const tempPath = join(tmpdir(), `rtr-gym-${randomUUID()}.${ext}`);
    await writeFile(tempPath, Buffer.from(await file.arrayBuffer()));

    try {
      let gym;
      try {
        gym = await scanGymVideoToProfile({
          apiKey: activeGeminiKey,
          filePath: tempPath,
          mimeType: file.type || "video/mp4",
          gymName,
          unitSystem
        });
        if (shield.allowed && shield.consumeServerPoolQuota) {
          await store.incrementDailyUsage(dateKey, resolved?.hevyUserId);
        }
      } catch (scanErr) {
        const detail = scanErr instanceof Error ? scanErr.message : "Vision API error";
        return NextResponse.json(
          {
            error:
              detail.includes("402") || detail.includes("credits")
                ? "Server Gemini vision credits are currently depleted — mark your gym's missing equipment directly in the checklist (or add your own Gemini API key)."
                : "Could not detect gym equipment from video — mark missing equipment directly in the checklist."
          },
          { status: 503 }
        );
      }
      await store.saveGymProfile(ownerId, gym);
      return NextResponse.json({ gym, cached: false });
    } finally {
      await unlink(tempPath).catch(() => undefined);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gym scan failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
