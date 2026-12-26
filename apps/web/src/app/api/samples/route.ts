import { NextResponse } from "next/server";
import { PUBLIC_YOUTUBE_SAMPLES } from "@reeltorack/gemini-video";

export async function GET() {
  return NextResponse.json({
    samples: PUBLIC_YOUTUBE_SAMPLES.map((s) => ({
      id: s.id,
      chipLabel: s.chipLabel,
      youtubeUrl: s.youtubeUrl,
      routineTitle: s.extract.routineTitle
    }))
  });
}
