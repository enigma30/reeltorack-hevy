import { NextResponse } from "next/server";
import { BRAND } from "@reeltorack/shared";
import { getStore } from "@/lib/server-env";

export async function GET() {
  const store = getStore();
  return NextResponse.json({
    ok: true,
    service: BRAND.cloudRunService,
    brand: BRAND.name,
    firestorePrefix: BRAND.firestorePrefix,
    storageBackend: store.backendKind,
    hevyOauthConfigured: Boolean(
      process.env.HEVY_CLIENT_ID?.trim() && process.env.HEVY_CLIENT_SECRET?.trim()
    ),
    serverGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    timestamp: new Date().toISOString()
  });
}
