import { NextRequest } from "next/server";
import { validateGeminiApiKeyLive } from "@reeltorack/gemini-video";

export { validateGeminiApiKeyLive };

export type RequestedKeyMode = "mine" | "free_pool" | "off";
export type ResolvedKeySource = "user_key" | "free_pool" | "none";

export interface ResolvedGeminiKey {
  key: string | null;
  source: ResolvedKeySource;
  requestedMode: RequestedKeyMode;
  poolCooldownActive: boolean;
}

const POOL_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

declare global {
  // eslint-disable-next-line no-var
  var __rtrFreePoolCooldownUntilMs: number | undefined;
}

export function isFreePoolInCooldown(nowMs = Date.now()): boolean {
  const until = globalThis.__rtrFreePoolCooldownUntilMs ?? 0;
  return until > nowMs;
}

export function markFreePoolCooldown(durationMs = POOL_COOLDOWN_MS, nowMs = Date.now()): void {
  globalThis.__rtrFreePoolCooldownUntilMs = nowMs + durationMs;
}

export function resetFreePoolCooldownForTests(): void {
  globalThis.__rtrFreePoolCooldownUntilMs = 0;
}

export function isQuotaOrBillingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b(402|429|quota|rate[_\s-]?limit|resource_exhausted|credits|billing)\b/i.test(msg);
}

/**
 * Resolves which Gemini API key (if any) to use for a request without ever persisting
 * or logging user-supplied BYOK keys:
 * 1. Explicit `x-gemini-mode: off` -> { key: null, source: "none" }
 * 2. Valid user BYOK key (`x-gemini-key`) -> { key, source: "user_key" }
 * 3. Shared owner free-tier key (`GEMINI_FREE_TIER_KEY` || `GEMINI_API_KEY`) when not in cooldown
 *    and `x-gemini-mode !== "mine"` -> { key, source: "free_pool" }
 * 4. Otherwise -> { key: null, source: "none" }
 */
export function resolveGeminiKey(
  req: Pick<NextRequest, "headers">,
  options?: { allowPoolFallbackWhenMineEmpty?: boolean }
): ResolvedGeminiKey {
  const rawMode = req.headers.get("x-gemini-mode")?.trim().toLowerCase();
  const requestedMode: RequestedKeyMode =
    rawMode === "off" ? "off" : rawMode === "mine" ? "mine" : "free_pool";
  const cooldown = isFreePoolInCooldown();

  if (requestedMode === "off") {
    return {
      key: null,
      source: "none",
      requestedMode,
      poolCooldownActive: cooldown
    };
  }

  const userKey = req.headers.get("x-gemini-key")?.trim() || "";
  if (userKey.length >= 20) {
    return {
      key: userKey,
      source: "user_key",
      requestedMode,
      poolCooldownActive: cooldown
    };
  }

  if (requestedMode === "mine" && !options?.allowPoolFallbackWhenMineEmpty) {
    return {
      key: null,
      source: "none",
      requestedMode,
      poolCooldownActive: cooldown
    };
  }

  const serverKey =
    process.env.GEMINI_FREE_TIER_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
  if (serverKey.length >= 20 && !cooldown) {
    return {
      key: serverKey,
      source: "free_pool",
      requestedMode,
      poolCooldownActive: false
    };
  }

  return {
    key: null,
    source: "none",
    requestedMode,
    poolCooldownActive: cooldown
  };
}
