import { z } from "zod";

export const HEVY_OAUTH_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_OAUTH_TOKEN_URL = "https://hevy.com/api/token";
export const HEVY_API_BASE_URL = "https://api.hevyapp.com";

export const HevyTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional().default("Bearer"),
  expires_in: z.coerce.number().int().positive().optional().default(3600),
  refresh_token: z.string().nullable().optional().transform((v) => v ?? ""),
  user_id: z.coerce.string().min(1),
  username: z.string().nullable().optional().transform((v) => v ?? undefined),
  profile_pic: z.string().nullable().optional()
});
export type HevyTokenResponse = z.infer<typeof HevyTokenResponseSchema>;

/**
 * Refresh responses (grant_type=refresh_token) omit user_id / username / profile_pic.
 */
export const HevyRefreshTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional().default("Bearer"),
  expires_in: z.coerce.number().int().positive().optional().default(3600),
  refresh_token: z.string().nullable().optional().transform((v) => v ?? "")
});
export type HevyRefreshTokenResponse = z.infer<typeof HevyRefreshTokenResponseSchema>;

const OAUTH_DEFAULT_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; ReelToRack-HevyOAuth/1.0)"
};

export function buildHevyAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(HEVY_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  url.searchParams.set("response_type", "code");
  return url.toString();
}

export async function exchangeHevyAuthCode(
  params: {
    code: string;
    clientId: string;
    clientSecret: string;
    redirectUri?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<HevyTokenResponse> {
  const baseFields: Record<string, string> = {
    grant_type: "authorization_code",
    code: params.code,
    client_id: params.clientId,
    client_secret: params.clientSecret
  };
  if (params.redirectUri) {
    baseFields.redirect_uri = params.redirectUri;
  }

  let res = await fetchImpl(HEVY_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      ...OAUTH_DEFAULT_HEADERS,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(baseFields).toString()
  });

  // Per developers.hevy.com/authentication curl docs, retry without redirect_uri if rejected on 400
  if (!res.ok && res.status === 400 && params.redirectUri) {
    const withoutRedirect = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret
    });
    const retryRes = await fetchImpl(HEVY_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        ...OAUTH_DEFAULT_HEADERS,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: withoutRedirect.toString()
    });
    if (retryRes.ok) {
      res = retryRes;
    }
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`Hevy OAuth code exchange failed (${res.status}): ${bodyText.slice(0, 200)}`);
  }

  const json = await res.json();
  return HevyTokenResponseSchema.parse(json);
}

export async function refreshHevyAccessToken(
  params: {
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<HevyRefreshTokenResponse> {
  const payloadObj = {
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
    client_id: params.clientId,
    client_secret: params.clientSecret
  };

  // Try application/json first (avoids Astro form-CSRF 403 on cross-origin server POSTs), then fallback to form-urlencoded
  let res = await fetchImpl(HEVY_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      ...OAUTH_DEFAULT_HEADERS,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payloadObj)
  });

  if (!res.ok && (res.status === 400 || res.status === 403 || res.status === 415)) {
    const formRes = await fetchImpl(HEVY_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        ...OAUTH_DEFAULT_HEADERS,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(payloadObj).toString()
    });
    if (formRes.ok) {
      res = formRes;
    }
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`Hevy OAuth token refresh failed (${res.status}): ${bodyText.slice(0, 200)}`);
  }

  const json = await res.json();
  return HevyRefreshTokenResponseSchema.parse(json);
}
