import { NextResponse } from "next/server";
import { BRAND } from "@reeltorack/shared";
import { isFreePoolInCooldown } from "@/lib/gemini-key";
import { getStore } from "@/lib/server-env";

export async function GET() {
  const store = getStore();
  const hasServerKey = Boolean(
    process.env.GEMINI_FREE_TIER_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()
  );
  return NextResponse.json({
    ok: true,
    service: BRAND.cloudRunService,
    brand: BRAND.name,
    firestorePrefix: BRAND.firestorePrefix,
    storageBackend: store.backendKind,
    hevyOauthConfigured: Boolean(
      process.env.HEVY_CLIENT_ID?.trim() && process.env.HEVY_CLIENT_SECRET?.trim()
    ),
    serverGeminiConfigured: hasServerKey,
    freePoolActive: hasServerKey && !isFreePoolInCooldown(),
    timestamp: new Date().toISOString()
  });
}
