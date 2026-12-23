import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { buildHevyAuthorizeUrl } from "@reeltorack/hevy-client";
import { getPublicOrigin, OAUTH_STATE_COOKIE_NAME } from "@/lib/server-env";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const clientId = process.env.HEVY_CLIENT_ID?.trim();
  if (!clientId) {
    return NextResponse.redirect(new URL("/?hevy=missing_oauth_config", origin));
  }

  const redirectUri =
    process.env.HEVY_REDIRECT_URI?.trim() || `${origin}/api/hevy/oauth/callback`;
  const state = randomBytes(24).toString("hex");

  const authorizeUrl = buildHevyAuthorizeUrl({
    clientId,
    redirectUri,
    state
  });

  const res = NextResponse.redirect(authorizeUrl);
  res.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/",
    maxAge: 600
  });
  return res;
}
