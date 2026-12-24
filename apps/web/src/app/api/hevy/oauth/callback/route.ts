import { NextRequest, NextResponse } from "next/server";
import { exchangeHevyAuthCode } from "@reeltorack/hevy-client";
import {
  createSignedSessionValue,
  encryptVaultCookieValue,
  getPublicOrigin,
  getStore,
  HEVY_VAULT_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySignedOAuthState
} from "@/lib/server-env";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const code = req.nextUrl.searchParams.get("code")?.trim();
  const state = req.nextUrl.searchParams.get("state")?.trim();
  const expectedCookieState = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
  const verifiedState = verifySignedOAuthState(state);
  const mobileRedirect = verifiedState?.mobileRedirect ?? null;

  const isCookieMatch = Boolean(expectedCookieState && state === expectedCookieState);
  if (!code || !state || (!isCookieMatch && !verifiedState)) {
    if (mobileRedirect) {
      const errUrl = new URL(mobileRedirect);
      errUrl.searchParams.set("hevy", "oauth_state_error");
      return NextResponse.redirect(errUrl.toString());
    }
    return NextResponse.redirect(new URL("/?hevy=oauth_state_error", origin));
  }

  const clientId = process.env.HEVY_CLIENT_ID?.trim();
  const clientSecret = process.env.HEVY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    if (mobileRedirect) {
      const errUrl = new URL(mobileRedirect);
      errUrl.searchParams.set("hevy", "missing_oauth_config");
      return NextResponse.redirect(errUrl.toString());
    }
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
    const encryptedVault = encryptVaultCookieValue(tokenRecord);

    // Native Android / iOS deep-link OAuth handoff (`reeltorack://oauth` or `exp://.../oauth`)
    if (mobileRedirect) {
      const target = new URL(mobileRedirect);
      target.searchParams.set("hevy", "connected");
      target.searchParams.set("vault", encryptedVault);
      target.searchParams.set("username", username);
      target.searchParams.set("userId", tokenRes.user_id);
      const res = NextResponse.redirect(target.toString());
      res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
      return res;
    }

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
    res.cookies.set(HEVY_VAULT_COOKIE_NAME, encryptedVault, cookieOpts);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown_callback_error";
    console.error("[hevy-oauth-callback] failed:", msg.slice(0, 240));
    if (mobileRedirect) {
      const errUrl = new URL(mobileRedirect);
      errUrl.searchParams.set("hevy", "token_exchange_failed");
      return NextResponse.redirect(errUrl.toString());
    }
    return NextResponse.redirect(new URL("/?hevy=token_exchange_failed", origin));
  }
}
