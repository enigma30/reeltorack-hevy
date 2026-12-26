import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  extractWorkoutFromTextDeterministic,
  extractWorkoutFromVideoFile
} from "@reeltorack/gemini-video";
import { isQuotaOrBillingError, markFreePoolCooldown, resolveGeminiKey } from "@/lib/gemini-key";
import { saveEphemeralShareDraft } from "@/lib/share-drafts";
import { getPublicOrigin } from "@/lib/server-env";

/**
 * PWA Web Share Target receiver:
 * - GET /share-target?url=...&text=... -> redirects to /?sharedUrl=...
 * - POST /share-target (multipart/form-data with shared video file and/or text/url) ->
 *   extracts the shared workout video file into an ephemeral draft and redirects 303 to /?draft=<id>.
 */
export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const urlParam = req.nextUrl.searchParams.get("url") ?? "";
  const textParam = req.nextUrl.searchParams.get("text") ?? "";
  const combined = `${urlParam} ${textParam}`.trim();
  const urlMatch = combined.match(/https?:\/\/[^\s"'<>]+/i);

  const dest = new URL("/", origin);
  if (urlMatch?.[0]) {
    dest.searchParams.set("sharedUrl", urlMatch[0]);
  } else if (combined.length >= 4) {
    dest.searchParams.set("sharedText", combined.slice(0, 800));
  }
  return NextResponse.redirect(dest, 307);
}

export async function POST(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const dest = new URL("/", origin);
  try {
    const form = await req.formData();
    const urlField = String(form.get("url") ?? "");
    const textField = String(form.get("text") ?? "");
    const titleField = String(form.get("title") ?? "");
    const combinedText = `${urlField} ${textField} ${titleField}`.trim();
    const videoFile = form.get("video") ?? form.get("file");

    if (videoFile instanceof File && videoFile.size > 0 && videoFile.size <= 25 * 1024 * 1024) {
      const resolvedKey = resolveGeminiKey(req);
      if (resolvedKey.key) {
        const ext = videoFile.name.split(".").pop()?.toLowerCase() || "mp4";
        const tempPath = join(tmpdir(), `rtr-share-${randomUUID()}.${ext}`);
        await writeFile(tempPath, Buffer.from(await videoFile.arrayBuffer()));
        try {
          const extract = await extractWorkoutFromVideoFile({
            apiKey: resolvedKey.key,
            filePath: tempPath,
            mimeType: videoFile.type || "video/mp4",
            sourcePlatform: "upload",
            sourceUrl: null,
            captionHint: combinedText || null
          });
          const draftId = saveEphemeralShareDraft(
            extract,
            resolvedKey.source === "user_key" ? "user_key" : "free_pool"
          );
          dest.searchParams.set("draft", draftId);
          return NextResponse.redirect(dest, 303);
        } catch (err) {
          if (resolvedKey.source === "free_pool" && isQuotaOrBillingError(err)) {
            markFreePoolCooldown();
          }
          if (combinedText.length >= 6) {
            try {
              const det = extractWorkoutFromTextDeterministic({
                title: titleField || videoFile.name || "Shared Workout",
                descriptionOrCaption: combinedText,
                sourcePlatform: "upload",
                sourceUrl: null,
                allowGenericFallback: false
              });
              const draftId = saveEphemeralShareDraft(det, "parsed_text");
              dest.searchParams.set("draft", draftId);
              return NextResponse.redirect(dest, 303);
            } catch {
              // Fall through to URL/text query params
            }
          }
        } finally {
          await unlink(tempPath).catch(() => undefined);
        }
      }
    }

    const urlMatch = combinedText.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch?.[0]) {
      dest.searchParams.set("sharedUrl", urlMatch[0]);
    } else if (combinedText.length >= 4) {
      dest.searchParams.set("sharedText", combinedText.slice(0, 800));
    } else {
      dest.searchParams.set("shareError", "key_required_for_video");
    }
    return NextResponse.redirect(dest, 303);
  } catch {
    return NextResponse.redirect(dest, 303);
  }
}
