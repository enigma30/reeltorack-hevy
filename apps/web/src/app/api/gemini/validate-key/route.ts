import { NextRequest, NextResponse } from "next/server";
import { validateGeminiApiKeyLive } from "@/lib/gemini-key";

/**
 * Validates a user-provided Google AI Studio Gemini API key via a lightweight
 * 2-token Interactions API check without storing or logging the key.
 */
export async function POST(req: NextRequest) {
  try {
    let bodyKey = "";
    try {
      const body = (await req.json()) as { apiKey?: string };
      bodyKey = body.apiKey?.trim() || "";
    } catch {
      // Allow header-only validation calls too
    }
    const candidate = bodyKey || req.headers.get("x-gemini-key")?.trim() || "";
    const result = await validateGeminiApiKeyLive(candidate);
    const httpStatus = result.ok ? 200 : result.status === "quota" ? 429 : 400;
    return NextResponse.json(result, { status: httpStatus });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: "invalid",
        message: "Could not validate key right now."
      },
      { status: 500 }
    );
  }
}
