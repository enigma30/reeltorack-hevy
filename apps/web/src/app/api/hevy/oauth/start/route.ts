import { NextRequest, NextResponse } from "next/server";
import { buildHevyAuthorizeUrl } from "@reeltorack/hevy-client";
import {
  createSignedOAuthState,
  getPublicOrigin,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeMobileRedirectUri
} from "@/lib/server-env";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const clientId = process.env.HEVY_CLIENT_ID?.trim();
  const mobileRedirect = sanitizeMobileRedirectUri(
    req.nextUrl.searchParams.get("mobile_redirect")
  );

  if (!clientId) {
    if (mobileRedirect) {
      const failUrl = new URL(mobileRedirect);
      failUrl.searchParams.set("hevy", "missing_oauth_config");
      return NextResponse.redirect(failUrl.toString());
    }
    return NextResponse.redirect(new URL("/?hevy=missing_oauth_config", origin));
  }

  const redirectUri =
    process.env.HEVY_REDIRECT_URI?.trim() || `${origin}/api/hevy/oauth/callback`;
  const state = createSignedOAuthState(mobileRedirect);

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
    maxAge: 900
  });
  return res;
}
