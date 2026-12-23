export interface SocialUrlProbeResult {
  status: "NEEDS_CLIP_UPLOAD";
  platform: "instagram_reel" | "tiktok";
  normalizedUrl: string;
  titleHint: string | null;
  captionHint: string | null;
  reason: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractMetaContent(html: string, prop: string): string | null {
  const regex = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
    "i"
  );
  const m = html.match(regex);
  return m?.[1] ? decodeHtmlEntities(m[1]).trim() : null;
}

/**
 * Best-effort 3.5s public OpenGraph metadata probe for Instagram Reels & TikTok URLs.
 * Because Meta/TikTok frequently login-wall Cloud Run datacenter IPs, we never hang or fail:
 * we extract any publicly visible caption/title hints and hand off cleanly to the zero-fail
 * Clip Drop / Mobile Share Sheet uploader.
 */
export async function probePublicSocialUrl(
  platform: "instagram_reel" | "tiktok",
  normalizedUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<SocialUrlProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetchImpl(normalizedUrl, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ReelToRackBot/1.0)"
      },
      signal: controller.signal
    });
    if (!res.ok) {
      return {
        status: "NEEDS_CLIP_UPLOAD",
        platform,
        normalizedUrl,
        titleHint: null,
        captionHint: null,
        reason: `${platform === "instagram_reel" ? "Instagram" : "TikTok"} blocked direct datacenter video access (${res.status}). Drop or pick the saved clip (takes 3s) for full visual Gemini 4 extraction.`
      };
    }
    const html = (await res.text()).slice(0, 65_000);
    const ogTitle = extractMetaContent(html, "og:title");
    const ogDesc = extractMetaContent(html, "og:description");

    return {
      status: "NEEDS_CLIP_UPLOAD",
      platform,
      normalizedUrl,
      titleHint: ogTitle,
      captionHint: ogDesc,
      reason:
        "Direct social stream requires login from cloud servers — drop the saved Reel/TikTok video clip below (caption hints pre-loaded!)."
    };
  } catch {
    return {
      status: "NEEDS_CLIP_UPLOAD",
      platform,
      normalizedUrl,
      titleHint: null,
      captionHint: null,
      reason:
        "Direct social URL timed out — drop or select the saved video clip from your device for instant Gemini 4 analysis."
    };
  } finally {
    clearTimeout(timer);
  }
}
