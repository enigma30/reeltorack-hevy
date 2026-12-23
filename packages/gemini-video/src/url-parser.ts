export type DetectedVideoPlatform =
  | "youtube"
  | "youtube_short"
  | "instagram_reel"
  | "tiktok"
  | "unsupported";

export interface ParsedVideoUrl {
  platform: DetectedVideoPlatform;
  videoId: string | null;
  normalizedUrl: string;
  isShortFormHint: boolean;
}

export interface YoutubeOembedInfo {
  title: string;
  authorName: string | null;
  thumbnailUrl: string | null;
}

/**
 * Parses and normalizes YouTube (/watch, youtu.be, /shorts), Instagram Reel, and TikTok URLs.
 * Note: YouTube Shorts normalize to https://www.youtube.com/watch?v=<ID> for direct Gemini URI ingestion
 * while preserving platform = "youtube_short" and isShortFormHint = true so we route to fast Static 1-FPS mode!
 */
export function parseWorkoutVideoUrl(rawInput: string): ParsedVideoUrl {
  const trimmed = rawInput.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      platform: "unsupported",
      videoId: null,
      normalizedUrl: trimmed,
      isShortFormHint: false
    };
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const pathParts = url.pathname.split("/").filter(Boolean);

  // youtu.be/<id>
  if (host === "youtu.be" && pathParts[0]) {
    const id = pathParts[0].slice(0, 32);
    return {
      platform: "youtube",
      videoId: id,
      normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
      isShortFormHint: false
    };
  }

  // youtube.com/watch?v=<id> or youtube.com/shorts/<id>
  if (host === "youtube.com" || host === "music.youtube.com") {
    if (pathParts[0] === "shorts" && pathParts[1]) {
      const id = pathParts[1].slice(0, 32);
      return {
        platform: "youtube_short",
        videoId: id,
        normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
        isShortFormHint: true
      };
    }
    const v = url.searchParams.get("v");
    if (v) {
      return {
        platform: "youtube",
        videoId: v.slice(0, 32),
        normalizedUrl: `https://www.youtube.com/watch?v=${v.slice(0, 32)}`,
        isShortFormHint: false
      };
    }
  }

  // instagram.com/reel/<code>, /reels/<code>, /p/<code>
  if (host === "instagram.com" || host === "instagr.am") {
    if (
      (pathParts[0] === "reel" || pathParts[0] === "reels" || pathParts[0] === "p") &&
      pathParts[1]
    ) {
      const code = pathParts[1];
      return {
        platform: "instagram_reel",
        videoId: code,
        normalizedUrl: `https://www.instagram.com/reel/${code}/`,
        isShortFormHint: true
      };
    }
  }

  // tiktok.com/@handle/video/<id> or vm.tiktok.com/<code>
  if (host.endsWith("tiktok.com")) {
    const vidIdx = pathParts.indexOf("video");
    const vidId = vidIdx >= 0 ? (pathParts[vidIdx + 1] ?? null) : (pathParts[0] ?? null);
    return {
      platform: "tiktok",
      videoId: vidId,
      normalizedUrl: `${url.origin}${url.pathname}`,
      isShortFormHint: true
    };
  }

  return {
    platform: "unsupported",
    videoId: null,
    normalizedUrl: trimmed,
    isShortFormHint: false
  };
}

export async function fetchYoutubeOembedMetadata(
  normalizedYoutubeUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<YoutubeOembedInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedYoutubeUrl)}&format=json`;
    const res = await fetchImpl(oembedUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    if (!data.title) return null;
    return {
      title: data.title,
      authorName: data.author_name ?? null,
      thumbnailUrl: data.thumbnail_url ?? null
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
