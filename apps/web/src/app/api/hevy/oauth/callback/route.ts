import { NextRequest, NextResponse } from "next/server";
import { exchangeHevyAuthCode } from "@reeltorack/hevy-client";
import {
  createSignedSessionValue,
  encryptVaultCookieValue,
  getPublicOrigin,
  getStore,
  HEVY_VAULT_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME
} from "@/lib/server-env";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const code = req.nextUrl.searchParams.get("code")?.trim();
  const state = req.nextUrl.searchParams.get("state")?.trim();
  const expectedState = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/?hevy=oauth_state_error", origin));
  }

  const clientId = process.env.HEVY_CLIENT_ID?.trim();
  const clientSecret = process.env.HEVY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/?hevy=missing_oauth_config", origin));
  }

  const redirectUri =
    process.env.HEVY_REDIRECT_URI?.trim() || `${origin}/api/hevy/oauth/callback`;

  try {
    const tokenRes = await exchangeHevyAuthCode({
      code,
      clientId,
      clientSecret,
      redirectUri
    });

    const store = getStore();
    const username = tokenRes.username || `hevy_${tokenRes.user_id.slice(0, 6)}`;
    const tokenRecord = {
      hevyUserId: tokenRes.user_id,
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token,
      expiresAtMs: Date.now() + tokenRes.expires_in * 1000,
      username,
      profilePic: tokenRes.profile_pic ?? null,
      reeltorackFolderId: null,
      updatedAtIso: new Date().toISOString()
    };

    await store.saveHevyTokens(tokenRecord);

    const isSecure = origin.startsWith("https://");
    const cookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: isSecure,
      path: "/",
      maxAge: 60 * 60 * 24 * 30
    };

    const res = NextResponse.redirect(new URL("/?hevy=connected", origin));
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    res.cookies.set(
      SESSION_COOKIE_NAME,
      createSignedSessionValue({ hevyUserId: tokenRes.user_id, username }),
      cookieOpts
    );
    res.cookies.set(
      HEVY_VAULT_COOKIE_NAME,
      encryptVaultCookieValue(tokenRecord),
      cookieOpts
    );
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown_callback_error";
    console.error("[hevy-oauth-callback] failed:", msg.slice(0, 240));
    return NextResponse.redirect(new URL("/?hevy=token_exchange_failed", origin));
  }
}
