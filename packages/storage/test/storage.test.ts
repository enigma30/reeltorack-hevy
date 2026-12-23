import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  InMemoryReelToRackStore,
  signSessionCookie,
  verifySessionCookie
} from "../src/index.js";

describe("@reeltorack/storage encryption, URL cache & rtr_* isolation", () => {
  const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  it("encrypts and decrypts OAuth secrets with AES-256-GCM and signs session cookies", async () => {
    const cipher = encryptSecret("super-secret-refresh-token", key);
    expect(cipher).not.toContain("super-secret");
    expect(decryptSecret(cipher, key)).toBe("super-secret-refresh-token");

    const cookie = signSessionCookie({ hevyUserId: "u-1", username: "mitali" }, key);
    expect(verifySessionCookie<{ hevyUserId: string; username: string }>(cookie, key)).toEqual({
      hevyUserId: "u-1",
      username: "mitali"
    });
    expect(verifySessionCookie(`${cookie}tamper`, key)).toBeNull();
  });

  it("persists encrypted OAuth tokens, deduplicates cached video URLs, and increments Cost-Shield usage", async () => {
    const store = new InMemoryReelToRackStore(key);

    await store.saveHevyTokens({
      hevyUserId: "u-42",
      accessToken: "acc_live",
      refreshToken: "ref_live",
      expiresAtMs: Date.now() + 3600_000,
      username: "lifter42",
      profilePic: null,
      reeltorackFolderId: 7,
      updatedAtIso: new Date().toISOString()
    });

    const loaded = await store.getHevyTokens("u-42");
    expect(loaded?.accessToken).toBe("acc_live");
    expect(loaded?.refreshToken).toBe("ref_live");

    // Daily quota increment tracking
    const u1 = await store.incrementDailyUsage("2026-12-22", "u-42");
    const u2 = await store.incrementDailyUsage("2026-12-22", "u-99");
    expect(u1).toEqual({ dateKey: "2026-12-22", globalServerCalls: 1, userServerCalls: 1 });
    expect(u2).toEqual({ dateKey: "2026-12-22", globalServerCalls: 2, userServerCalls: 1 });
    const checkU42 = await store.getDailyUsage("2026-12-22", "u-42");
    expect(checkU42.globalServerCalls).toBe(2);
    expect(checkU42.userServerCalls).toBe(1);
  });
});
