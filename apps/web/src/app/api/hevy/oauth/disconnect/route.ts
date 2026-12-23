import { NextResponse } from "next/server";
import {
  getAuthenticatedSession,
  getStore,
  HEVY_VAULT_COOKIE_NAME,
  SESSION_COOKIE_NAME
} from "@/lib/server-env";

export async function POST() {
  const session = await getAuthenticatedSession();
  if (session?.hevyUserId) {
    await getStore().deleteHevyTokens(session.hevyUserId);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  res.cookies.delete(HEVY_VAULT_COOKIE_NAME);
  return res;
}
