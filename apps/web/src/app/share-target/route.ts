import { NextRequest, NextResponse } from "next/server";
import { getPublicOrigin } from "@/lib/server-env";

/**
 * PWA Web Share Target receiver: extracts shared YouTube/Instagram/TikTok URLs from
 * mobile Share Sheets (url or text query param) and opens the Studio with ?sharedUrl=...
 */
export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const urlParam = req.nextUrl.searchParams.get("url") ?? "";
  const textParam = req.nextUrl.searchParams.get("text") ?? "";
  const combined = `${urlParam} ${textParam}`;
  const urlMatch = combined.match(/https?:\/\/[^\s"'<>]+/i);

  const dest = new URL("/", origin);
  if (urlMatch?.[0]) {
    dest.searchParams.set("sharedUrl", urlMatch[0]);
  }
  return NextResponse.redirect(dest);
}
