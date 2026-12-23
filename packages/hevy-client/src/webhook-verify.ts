import { createHmac, timingSafeEqual } from "node:crypto";

export interface ParsedHevyWebhookEvent {
  eventType: string;
  workoutId: string;
  hevyUserId: string | null;
}

/**
 * Verifies the Hevy-Signature HMAC-SHA256 header against raw request body bytes.
 * Supports both "sha256=<hex>" and bare "<hex>" header formats.
 */
export function verifyHevyWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureHeader: string | null | undefined;
  webhookSecret: string;
}): boolean {
  const { rawBody, signatureHeader, webhookSecret } = params;
  if (!signatureHeader || !webhookSecret) return false;

  const cleanedSig = signatureHeader.trim().replace(/^sha256=/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(cleanedSig)) return false;

  const expectedHex = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  const actualBuf = Buffer.from(cleanedSig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Defensively extracts workoutId and user_id across flat and nested Hevy webhook payload shapes.
 */
export function parseHevyWebhookPayload(payload: unknown): ParsedHevyWebhookEvent {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid Hevy webhook JSON payload.");
  }
  const obj = payload as Record<string, unknown>;
  const nested =
    obj.payload && typeof obj.payload === "object"
      ? (obj.payload as Record<string, unknown>)
      : null;

  const eventType = String(obj.type ?? obj.event ?? "workout.created");
  const workoutId = String(
    obj.workoutId ?? obj.workout_id ?? nested?.workoutId ?? nested?.workout_id ?? ""
  ).trim();

  if (!workoutId) {
    throw new Error("Missing workoutId in Hevy webhook payload.");
  }

  const rawUser =
    obj.user_id ?? obj.userId ?? nested?.user_id ?? nested?.userId ?? null;
  const hevyUserId = rawUser ? String(rawUser).trim() : null;

  return { eventType, workoutId, hevyUserId };
}
