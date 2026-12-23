import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import {
  CostShieldLimits,
  DEFAULT_COST_SHIELD_LIMITS
} from "@reeltorack/shared";
import {
  HevyApiClient,
  refreshHevyAccessToken
} from "@reeltorack/hevy-client";
import {
  decryptSecret,
  encryptSecret,
  FirestoreRestReelToRackStore,
  InMemoryReelToRackStore,
  ReelToRackStore,
  ResilientReelToRackStore,
  signSessionCookie,
  StoredHevyTokenRecord,
  verifySessionCookie
} from "@reeltorack/storage";

export const SESSION_COOKIE_NAME = "rtr_session";
export const HEVY_VAULT_COOKIE_NAME = "rtr_hevy_vault";
export const OAUTH_STATE_COOKIE_NAME = "rtr_oauth_state";

export type SessionPayload = {
  hevyUserId: string;
  username: string;
  [key: string]: unknown;
};

declare global {
  // eslint-disable-next-line no-var
  var __rtrStoreSingleton: ReelToRackStore | undefined;
}

export function getEncryptionKey(): string {
  return (
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.HEVY_CLIENT_SECRET?.trim() ||
    "reeltorack-dev-local-fallback-32byte-secret-key"
  );
}

export function getStore(): ReelToRackStore {
  if (globalThis.__rtrStoreSingleton) {
    return globalThis.__rtrStoreSingleton;
  }
  const projectId = process.env.GOOGLE_CLOUD_PROJECT?.trim();
  const isCloudRun = Boolean(process.env.K_SERVICE || process.env.USE_FIRESTORE_REST === "true");
  const encKey = getEncryptionKey();
  if (isCloudRun && projectId) {
    const primary = new FirestoreRestReelToRackStore(projectId, encKey);
    globalThis.__rtrStoreSingleton = new ResilientReelToRackStore(primary, encKey);
  } else {
    globalThis.__rtrStoreSingleton = new InMemoryReelToRackStore(encKey);
  }
  return globalThis.__rtrStoreSingleton;
}

export function encryptVaultCookieValue(record: StoredHevyTokenRecord): string {
  return encryptSecret(JSON.stringify(record), getEncryptionKey());
}

export async function readEncryptedVaultCookie(): Promise<StoredHevyTokenRecord | null> {
  try {
    const jar = await cookies();
    const raw = jar.get(HEVY_VAULT_COOKIE_NAME)?.value;
    if (!raw) return null;
    const json = decryptSecret(raw, getEncryptionKey());
    return JSON.parse(json) as StoredHevyTokenRecord;
  } catch {
    return null;
  }
}

export function getCostShieldLimits(): CostShieldLimits {
  const maxDailyServerCalls = Number(process.env.MAX_DAILY_SERVER_GEMINI_CALLS || 150);
  const maxDailyUserCalls = Number(process.env.MAX_DAILY_USER_EXTRACTIONS || 3);
  const maxUploadMb = Number(process.env.MAX_UPLOAD_VIDEO_MB || 25);
  const maxYoutubeSec = Number(process.env.MAX_SERVER_YOUTUBE_DURATION_SEC || 1200);
  return {
    maxDailyServerCalls: Number.isFinite(maxDailyServerCalls)
      ? maxDailyServerCalls
      : DEFAULT_COST_SHIELD_LIMITS.maxDailyServerCalls,
    maxDailyUserCalls: Number.isFinite(maxDailyUserCalls)
      ? maxDailyUserCalls
      : DEFAULT_COST_SHIELD_LIMITS.maxDailyUserCalls,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    maxYoutubeDurationSec: maxYoutubeSec,
    accessPassCode: process.env.ACCESS_PASS_CODE?.trim() || undefined
  };
}

export function getPublicOrigin(req: NextRequest): string {
  const configured = process.env.PUBLIC_APP_ORIGIN?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host?.startsWith("localhost") || host?.startsWith("127.0.0.1") ? "http" : "https");

  if (host && !host.startsWith("0.0.0.0")) {
    return `${proto}://${host}`;
  }
  return req.nextUrl.origin;
}

export async function getAuthenticatedSession(): Promise<SessionPayload | null> {
  try {
    const jar = await cookies();
    const raw = jar.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionCookie<SessionPayload>(raw, getEncryptionKey());
  } catch {
    return null;
  }
}

export function createSignedSessionValue(payload: SessionPayload): string {
  return signSessionCookie({ ...payload }, getEncryptionKey());
}

/**
 * Resolves an authenticated HevyApiClient for the current OAuth user (auto-refreshing expired
 * access tokens via refresh_token), OR falls back to HEVY_DEV_API_KEY in local development.
 */
export async function resolveHevyClientForUser(hevyUserId?: string | null): Promise<{
  client: HevyApiClient;
  hevyUserId: string;
  tokenRecord: StoredHevyTokenRecord | null;
} | null> {
  const store = getStore();
  if (hevyUserId) {
    let record = await store.getHevyTokens(hevyUserId);
    if (!record) {
      // Re-hydrate seamlessly across scale-to-zero Cloud Run restarts via AES-256-GCM HttpOnly vault cookie!
      const fromVault = await readEncryptedVaultCookie();
      if (fromVault && fromVault.hevyUserId === hevyUserId) {
        await store.saveHevyTokens(fromVault);
        record = fromVault;
      }
    }
    if (record) {
      const clientId = process.env.HEVY_CLIENT_ID?.trim();
      const clientSecret = process.env.HEVY_CLIENT_SECRET?.trim();
      if (
        record.expiresAtMs <= Date.now() + 60_000 &&
        record.refreshToken &&
        clientId &&
        clientSecret
      ) {
        try {
          const refreshed = await refreshHevyAccessToken({
            refreshToken: record.refreshToken,
            clientId,
            clientSecret
          });
          record = {
            ...record,
            accessToken: refreshed.access_token,
            refreshToken: refreshed.refresh_token || record.refreshToken,
            expiresAtMs: Date.now() + refreshed.expires_in * 1000,
            updatedAtIso: new Date().toISOString()
          };
          await store.saveHevyTokens(record);
          // Persist rotated refresh_token back into encrypted HttpOnly vault cookie so restarts stay authenticated!
          try {
            const jar = await cookies();
            jar.set(HEVY_VAULT_COOKIE_NAME, encryptVaultCookieValue(record), {
              httpOnly: true,
              sameSite: "lax",
              secure: Boolean(process.env.K_SERVICE),
              path: "/",
              maxAge: 60 * 60 * 24 * 30
            });
          } catch {
            // cookies().set may not be available in all RSC contexts; store already updated
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          console.warn("[hevy-oauth-refresh] token refresh failed, falling back gracefully:", msg.slice(0, 180));
          if (msg.includes("(400)") || msg.includes("(401)") || msg.includes("invalid_grant")) {
            await store.deleteHevyTokens(hevyUserId).catch(() => undefined);
          }
          return null;
        }
      }
      return {
        client: new HevyApiClient({ type: "oauth_bearer", accessToken: record.accessToken }),
        hevyUserId: record.hevyUserId,
        tokenRecord: record
      };
    }
  }

  const devApiKey = process.env.HEVY_DEV_API_KEY?.trim();
  if (devApiKey) {
    return {
      client: new HevyApiClient({ type: "api_key", apiKey: devApiKey }),
      hevyUserId: "dev-api-key-user",
      tokenRecord: null
    };
  }

  return null;
}
