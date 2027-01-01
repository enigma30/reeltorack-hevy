import { NextResponse } from "next/server";
import { GYM_PRESETS } from "@reeltorack/shared";
import { todayUtcDateKey } from "@reeltorack/storage";
import { isFreePoolInCooldown } from "@/lib/gemini-key";
import {
  encryptVaultCookieValue,
  getAuthenticatedSession,
  getCostShieldLimits,
  getStore,
  isMobileBearerVaultAuthenticated,
  resolveHevyClientForUser
} from "@/lib/server-env";

export async function GET() {
  const store = getStore();
  const session = await getAuthenticatedSession();
  const resolved = await resolveHevyClientForUser(session?.hevyUserId);
  const isBearerCaller = await isMobileBearerVaultAuthenticated();
  const limits = getCostShieldLimits();
  const ownerId = resolved?.hevyUserId ?? "demo-sandbox-user";
  const usage = await store.getDailyUsage(todayUtcDateKey(), resolved?.hevyUserId);

  const [savedGyms, managedRoutines, snapshots, webhookReceipts, liveRoutines, liveFolders] =
    await Promise.all([
      store.listGymProfiles(ownerId),
      store.listManagedRoutines(ownerId),
      store.listRoutineSnapshots(ownerId),
      store.listWebhookReceipts(ownerId),
      resolved ? resolved.client.listRoutines(2).catch(() => []) : Promise.resolve([]),
      resolved ? resolved.client.listRoutineFolders().catch(() => []) : Promise.resolve([])
    ]);

  const existingHevyRoutines = liveRoutines.map((r) => ({
    id: r.id,
    title: r.title,
    folderId: r.folder_id ?? null,
    exerciseCount: r.exercises.length,
    totalSets: r.exercises.reduce((sum, ex) => sum + (ex.sets?.length ?? 0), 0),
    updatedAt: r.updated_at ?? null,
    exercises: r.exercises.map((ex, idx) => {
      const workingSets = (ex.sets ?? []).filter((s) => s.type !== "warmup");
      const count = workingSets.length || ex.sets?.length || 0;
      const firstSet = workingSets[0] ?? ex.sets?.[0];
      const repSummary = firstSet?.duration_seconds
        ? `${count} × ${firstSet.duration_seconds}s`
        : firstSet?.rep_range?.start &&
            firstSet?.rep_range?.end &&
            firstSet.rep_range.start !== firstSet.rep_range.end
          ? `${count} × ${firstSet.rep_range.start}–${firstSet.rep_range.end}`
          : firstSet?.reps
            ? `${count} × ${firstSet.reps}`
            : `${ex.sets?.length ?? 0} sets`;
      return {
        index: idx,
        templateId: ex.exercise_template_id,
        title: ex.title || ex.exercise_template_id,
        setCount: ex.sets?.length ?? 0,
        repSummary,
        weightKg: firstSet?.weight_kg ?? null
      };
    })
  }));

  const existingHevyFolders = liveFolders.map((f) => ({
    id: f.id,
    title: f.title
  }));

  // Filter out legacy demo/camera-scanned placeholder gyms and deduplicate by normalized name
  const seenNames = new Set<string>();
  const cleanSavedGyms = savedGyms.filter((g) => {
    const norm = g.name.trim().toLowerCase();
    if (
      g.id === "scanned-marriott-hotel" ||
      norm.includes("camera scanned gym") ||
      norm.includes("marriott courtyard")
    ) {
      return false;
    }
    if (seenNames.has(norm)) return false;
    seenNames.add(norm);
    return true;
  });

  const defaultMyGym = {
    ...GYM_PRESETS[0]!,
    id: "my-gym-default",
    name: "My Gym"
  };

  return NextResponse.json({
    connected: Boolean(resolved),
    authMode: resolved
      ? resolved.tokenRecord
        ? "hevy_oauth"
        : "dev_api_key"
      : "unauthenticated",
    hevyUserId: resolved?.hevyUserId ?? null,
    username: resolved?.tokenRecord?.username ?? session?.username ?? null,
    profilePic: resolved?.tokenRecord?.profilePic ?? null,
    oauthConfigured: Boolean(
      process.env.HEVY_CLIENT_ID?.trim() && process.env.HEVY_CLIENT_SECRET?.trim()
    ),
    serverGeminiConfigured: Boolean(
      process.env.GEMINI_FREE_TIER_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()
    ),
    freePoolCooldown: isFreePoolInCooldown(),
    costShield: {
      maxDailyServerCalls: limits.maxDailyServerCalls,
      maxDailyUserCalls: limits.maxDailyUserCalls,
      remainingGlobalCalls: Math.max(0, limits.maxDailyServerCalls - usage.globalServerCalls),
      remainingUserCalls: Math.max(0, limits.maxDailyUserCalls - usage.userServerCalls)
    },
    gyms: cleanSavedGyms.length > 0 ? cleanSavedGyms : [defaultMyGym],
    existingHevyRoutines,
    existingHevyFolders,
    managedRoutines,
    snapshots,
    webhookReceipts,
    ...(isBearerCaller && resolved?.tokenRecord
      ? { mobileVaultToken: encryptVaultCookieValue(resolved.tokenRecord) }
      : {})
  });
}
