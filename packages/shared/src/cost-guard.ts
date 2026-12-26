export interface CostShieldLimits {
  maxDailyServerCalls: number;
  maxDailyUserCalls: number;
  maxUploadBytes: number;
  maxYoutubeDurationSec: number;
  accessPassCode?: string;
}

export const DEFAULT_COST_SHIELD_LIMITS: CostShieldLimits = {
  maxDailyServerCalls: 150,
  maxDailyUserCalls: 3,
  maxUploadBytes: 25 * 1024 * 1024, // 25 MB
  maxYoutubeDurationSec: 20 * 60 // 20 minutes
};

export interface CostShieldCheckInput {
  isCachedOrDemo: boolean;
  userByokGeminiKey?: string | null;
  providedAccessCode?: string | null;
  authenticatedHevyUserId?: string | null;
  allowAnonymousOnUnbilledFreeTier?: boolean;
  todayGlobalServerCalls: number;
  todayUserServerCalls: number;
  uploadSizeBytes?: number | null;
  youtubeDurationSec?: number | null;
}

export type CostShieldDecision =
  | {
      allowed: true;
      keySource: "cache_or_demo" | "user_byok" | "server_access_pass" | "server_community_pool";
      consumeServerPoolQuota: boolean;
    }
  | {
      allowed: false;
      reasonCode:
        | "AUTH_OR_BYOK_REQUIRED"
        | "DAILY_SERVER_POOL_EXHAUSTED"
        | "DAILY_USER_QUOTA_REACHED"
        | "UPLOAD_TOO_LARGE"
        | "VIDEO_TOO_LONG_FOR_SHARED_POOL";
      userMessage: string;
    };

/**
 * Pure deterministic evaluator for the 6-Layer Public Traffic Quota & Cost-Shield.
 */
export function evaluateCostShield(
  input: CostShieldCheckInput,
  limits: CostShieldLimits = DEFAULT_COST_SHIELD_LIMITS
): CostShieldDecision {
  // Layer 2: Cached URLs & pre-loaded sample clips always cost $0 and 0 Gemini tokens.
  if (input.isCachedOrDemo) {
    return {
      allowed: true,
      keySource: "cache_or_demo",
      consumeServerPoolQuota: false
    };
  }

  // Layer 3a: User provided their own Google AI Studio BYOK key -> $0 server bill.
  if (input.userByokGeminiKey && input.userByokGeminiKey.trim().length >= 20) {
    return {
      allowed: true,
      keySource: "user_byok",
      consumeServerPoolQuota: false
    };
  }

  // Layer 5: Enforce media size & duration bounds on shared server key.
  if (input.uploadSizeBytes != null && input.uploadSizeBytes > limits.maxUploadBytes) {
    const maxMb = Math.round(limits.maxUploadBytes / (1024 * 1024));
    return {
      allowed: false,
      reasonCode: "UPLOAD_TOO_LARGE",
      userMessage: `Shared pool uploads are capped at ${maxMb} MB. Trim the clip or paste your own free Google AI Studio key.`
    };
  }

  if (
    input.youtubeDurationSec != null &&
    input.youtubeDurationSec > limits.maxYoutubeDurationSec
  ) {
    const maxMin = Math.round(limits.maxYoutubeDurationSec / 60);
    return {
      allowed: false,
      reasonCode: "VIDEO_TOO_LONG_FOR_SHARED_POOL",
      userMessage: `Shared pool supports videos up to ${maxMin} min. Add your free Google AI Studio key for longer videos.`
    };
  }

  // Layer 4a: Hard Global Daily Circuit Breaker protects against public traffic spikes.
  if (input.todayGlobalServerCalls >= limits.maxDailyServerCalls) {
    return {
      allowed: false,
      reasonCode: "DAILY_SERVER_POOL_EXHAUSTED",
      userMessage:
        "Today's free shared Gemini quota is full! Paste your free Google AI Studio key (takes 15s, $0) or try the 3 pre-loaded sample workouts."
    };
  }

  // Layer 3b: Invite access pass code bypasses OAuth requirement for preview testers.
  const passConfigured = Boolean(limits.accessPassCode && limits.accessPassCode.trim().length >= 6);
  if (passConfigured && input.providedAccessCode === limits.accessPassCode) {
    return {
      allowed: true,
      keySource: "server_access_pass",
      consumeServerPoolQuota: true
    };
  }

  // Layer 3c: Anonymous visitors must connect Hevy OAuth (unless unbilled $0 free-tier pool is active).
  if (!input.authenticatedHevyUserId && !input.allowAnonymousOnUnbilledFreeTier) {
    return {
      allowed: false,
      reasonCode: "AUTH_OR_BYOK_REQUIRED",
      userMessage:
        "Connect with Hevy (3 free custom video compiles/day) or paste your own free Google AI Studio key — or try a Sample Workout above!"
    };
  }

  // Layer 4b: Per-Hevy-user daily cap on shared server key.
  if (input.todayUserServerCalls >= limits.maxDailyUserCalls) {
    return {
      allowed: false,
      reasonCode: "DAILY_USER_QUOTA_REACHED",
      userMessage: `You've used your ${limits.maxDailyUserCalls} free custom video extractions today. Paste your own free Google AI Studio key for unlimited compiles!`
    };
  }

  return {
    allowed: true,
    keySource: "server_community_pool",
    consumeServerPoolQuota: true
  };
}
