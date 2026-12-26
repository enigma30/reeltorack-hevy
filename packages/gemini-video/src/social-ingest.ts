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
 * we extract any publicly visible caption/title hints and hand off cleanly to the
 * Video File / Paste Caption rescue options.
 */
export async function probePublicSocialUrl(
  platform: "instagram_reel" | "tiktok",
  normalizedUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<SocialUrlProbeResult> {
  const label = platform === "instagram_reel" ? "Instagram" : "TikTok";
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
        reason: `${label} requires login for cloud video links — paste the Reel caption below or pick the saved .mp4 file.`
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
      reason: ogDesc
        ? `${label} requires login for direct video — review the pre-filled caption below or pick the saved .mp4 file.`
        : `${label} requires login for direct video — paste the Reel caption below or pick the saved .mp4 file.`
    };
  } catch {
    return {
      status: "NEEDS_CLIP_UPLOAD",
      platform,
      normalizedUrl,
      titleHint: null,
      captionHint: null,
      reason: `${label} link timed out — paste the Reel caption below or pick the saved .mp4 file.`
    };
  } finally {
    clearTimeout(timer);
  }
}
