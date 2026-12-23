import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan } from "@reeltorack/compiler";
import {
  convertFetchedRoutineToPutBody,
  HevyCustomLimitExceededError,
  HevyRoutineLimitExceededError
} from "@reeltorack/hevy-client";
import { ExerciseProgressionRule } from "@reeltorack/progression";
import {
  BRAND,
  GymProfileSchema,
  PutRoutinesRequestSchema,
  VideoWorkoutExtractSchema
} from "@reeltorack/shared";
import { RoutineSnapshotRecord } from "@reeltorack/storage";
import {
  getAuthenticatedSession,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      extract: unknown;
      gymProfile: unknown;
      slotResolutionOverrides?: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
      skipGymAdaptationSlots?: number[];
      replaceRoutineId?: string | null;
    };

    const extract = VideoWorkoutExtractSchema.parse(body.extract);
    const gym = GymProfileSchema.parse(body.gymProfile);
    const overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
      ...(body.slotResolutionOverrides ?? {})
    };
    const replaceRoutineId = body.replaceRoutineId?.trim() || null;

    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);

    // Preview Sandbox Mode when user hasn't connected Hevy OAuth yet
    if (!resolved) {
      const sandboxPlan = compileWorkoutToHevyPlan(extract, gym, {
        slotResolutionOverrides: overrides,
        skipGymAdaptationSlots: body.skipGymAdaptationSlots,
        folderId: 101
      });

      const fakeRoutineId = `sandbox-routine-${randomUUID().slice(0, 8)}`;
      const rulesByTemplateId: Record<string, ExerciseProgressionRule> = {};
      sandboxPlan.hevyPostRoutinePayload.routine.exercises.forEach((ex, idx) => {
        const slot = sandboxPlan.slots[idx];
        const firstSet = ex.sets.find((s) => s.type !== "warmup");
        rulesByTemplateId[ex.exercise_template_id] = {
          exerciseTemplateId: ex.exercise_template_id,
          exerciseTitle: slot?.finalDisplayName ?? `Exercise ${idx + 1}`,
          stepInGymUnit: slot?.hardwareStepInGymUnit ?? 5,
          baseRepFloor: firstSet?.rep_range?.start ?? 8,
          baseRepCeiling: firstSet?.rep_range?.end ?? 12,
          complexMultiplier: slot?.complexMultiplier ?? 1,
          maxLoadInGymUnit:
            slot?.matchedTemplate?.equipment === "dumbbell" ? gym.increments.dumbbellMax : undefined
        };
      });

      const nowIso = new Date().toISOString();
      await store.saveManagedRoutine({
        hevyRoutineId: fakeRoutineId,
        hevyUserId: "demo-sandbox-user",
        routineTitle: sandboxPlan.hevyPostRoutinePayload.routine.title,
        gymProfileId: gym.id,
        sourceUrl: extract.sourceUrl,
        currentRoutineBody: sandboxPlan.hevyPostRoutinePayload.routine,
        rulesByTemplateId,
        updatedAtIso: nowIso
      });

      const backupSnapshot: RoutineSnapshotRecord = {
        snapshotId: `snap-${randomUUID().slice(0, 8)}`,
        hevyRoutineId: fakeRoutineId,
        hevyUserId: "demo-sandbox-user",
        reason: "initial_sync",
        summary: `Initial sync: ${sandboxPlan.hevyPostRoutinePayload.routine.title}`,
        previousRoutineBody: PutRoutinesRequestSchema.parse({
          routine: {
            title: sandboxPlan.hevyPostRoutinePayload.routine.title,
            notes: sandboxPlan.hevyPostRoutinePayload.routine.notes ?? null,
            exercises: sandboxPlan.hevyPostRoutinePayload.routine.exercises
          }
        }).routine,
        createdAtIso: nowIso
      };
      await store.saveRoutineSnapshot(backupSnapshot);

      return NextResponse.json({
        ok: true,
        mode: "sandbox_demo",
        routineId: fakeRoutineId,
        routineTitle: sandboxPlan.hevyPostRoutinePayload.routine.title,
        folderTitle: BRAND.hevyDefaultFolderTitle,
        mintedCustomExercises: sandboxPlan.hevyCustomExercisePayloads.map((c) => c.exercise.title),
        autoFallbackTriggered: false,
        backupSnapshot,
        hevyDeepLink: BRAND.hevyDeepLinkUri,
        message:
          "Simulated Sync in Preview Sandbox! Connect with Hevy OAuth in the top bar to push directly into your Hevy mobile app."
      });
    }

    // Live Hevy OAuth / API Sync
    const liveTemplates = await resolved.client.getAllExerciseTemplates();
    const folderId = replaceRoutineId
      ? null
      : await resolved.client.ensureRoutineFolder(BRAND.hevyDefaultFolderTitle);

    let plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      folderId,
      slotResolutionOverrides: overrides,
      skipGymAdaptationSlots: body.skipGymAdaptationSlots
    });

    const mintedCustomTemplateIds: Record<string, string> = {};
    const mintedTitles: string[] = [];
    let autoFallbackTriggered = false;

    for (const slot of plan.slots) {
      if (slot.resolution !== "CUSTOM_MINT" || !slot.customDraft) continue;
      const key = slot.customDraft.exercise.title.trim().toLowerCase();
      if (mintedCustomTemplateIds[key]) continue;

      try {
        const newId = await resolved.client.createCustomExercise(slot.customDraft);
        mintedCustomTemplateIds[key] = newId;
        mintedTitles.push(slot.customDraft.exercise.title);
      } catch (err) {
        if (err instanceof HevyCustomLimitExceededError) {
          autoFallbackTriggered = true;
          overrides[slot.slotIndex] = "NATIVE_FALLBACK";
        } else {
          throw err;
        }
      }
    }

    // Final compile injecting real minted custom template IDs and any 403 custom fallback overrides
    plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      folderId,
      slotResolutionOverrides: overrides,
      skipGymAdaptationSlots: body.skipGymAdaptationSlots,
      mintedCustomTemplateIds
    });

    const nowIso = new Date().toISOString();
    let targetRoutineId: string;
    let targetRoutineTitle: string;
    let backupSnapshot: RoutineSnapshotRecord;

    if (replaceRoutineId) {
      // Back up the existing Hevy routine BEFORE overwriting via PUT /v1/routines/{id} (0 new slots used!)
      const currentRoutines = await resolved.client.listRoutines(2);
      const existingToBackup = currentRoutines.find((r) => r.id === replaceRoutineId);
      const previousPutBody = existingToBackup
        ? convertFetchedRoutineToPutBody(existingToBackup)
        : PutRoutinesRequestSchema.parse({
            routine: {
              title: plan.hevyPostRoutinePayload.routine.title,
              notes: plan.hevyPostRoutinePayload.routine.notes ?? null,
              exercises: plan.hevyPostRoutinePayload.routine.exercises
            }
          }).routine;

      backupSnapshot = {
        snapshotId: `snap-${randomUUID().slice(0, 8)}`,
        hevyRoutineId: replaceRoutineId,
        hevyUserId: resolved.hevyUserId,
        reason: "gym_swap",
        summary: existingToBackup
          ? `Backup of "${existingToBackup.title}" (before replacing with "${plan.hevyPostRoutinePayload.routine.title}")`
          : `Pre-update backup of routine ${replaceRoutineId}`,
        previousRoutineBody: previousPutBody,
        createdAtIso: nowIso
      };
      await store.saveRoutineSnapshot(backupSnapshot);

      const updated = await resolved.client.updateRoutine(replaceRoutineId, {
        routine: {
          title: plan.hevyPostRoutinePayload.routine.title,
          notes: plan.hevyPostRoutinePayload.routine.notes ?? null,
          exercises: plan.hevyPostRoutinePayload.routine.exercises
        }
      });
      targetRoutineId = updated.id;
      targetRoutineTitle = updated.title;
    } else {
      try {
        const created = await resolved.client.createRoutine(plan.hevyPostRoutinePayload);
        targetRoutineId = created.id;
        targetRoutineTitle = created.title;
      } catch (err) {
        if (err instanceof HevyRoutineLimitExceededError) {
          // Free Hevy accounts cap saved routines at 4: return existing routines for 1-tap slot replacement!
          const currentRoutines = await resolved.client.listRoutines(1);
          return NextResponse.json(
            {
              ok: false,
              reasonCode: "ROUTINE_LIMIT_EXCEEDED",
              mintedCustomExercises: mintedTitles,
              existingRoutines: currentRoutines.map((r) => ({
                id: r.id,
                title: r.title,
                exerciseCount: r.exercises.length,
                updatedAt: r.updated_at ?? null
              })),
              error:
                "Hevy Free accounts allow up to 4 saved routines. Pick any existing routine slot below to update in-place — we save a full backup first so you can 1-Tap Restore it anytime!"
            },
            { status: 409 }
          );
        }
        throw err;
      }

      backupSnapshot = {
        snapshotId: `snap-${randomUUID().slice(0, 8)}`,
        hevyRoutineId: targetRoutineId,
        hevyUserId: resolved.hevyUserId,
        reason: "initial_sync",
        summary: `Synced to Hevy folder "${BRAND.hevyDefaultFolderTitle}": ${targetRoutineTitle}`,
        previousRoutineBody: PutRoutinesRequestSchema.parse({
          routine: {
            title: plan.hevyPostRoutinePayload.routine.title,
            notes: plan.hevyPostRoutinePayload.routine.notes ?? null,
            exercises: plan.hevyPostRoutinePayload.routine.exercises
          }
        }).routine,
        createdAtIso: nowIso
      };
      await store.saveRoutineSnapshot(backupSnapshot);
    }

    const rulesByTemplateId: Record<string, ExerciseProgressionRule> = {};
    plan.hevyPostRoutinePayload.routine.exercises.forEach((ex, idx) => {
      const slot = plan.slots[idx];
      const firstSet = ex.sets.find((s) => s.type !== "warmup");
      rulesByTemplateId[ex.exercise_template_id] = {
        exerciseTemplateId: ex.exercise_template_id,
        exerciseTitle: slot?.finalDisplayName ?? `Exercise ${idx + 1}`,
        stepInGymUnit: slot?.hardwareStepInGymUnit ?? 5,
        baseRepFloor: firstSet?.rep_range?.start ?? 8,
        baseRepCeiling: firstSet?.rep_range?.end ?? 12,
        complexMultiplier: slot?.complexMultiplier ?? 1,
        maxLoadInGymUnit:
          slot?.matchedTemplate?.equipment === "dumbbell" ? gym.increments.dumbbellMax : undefined
      };
    });

    await store.saveManagedRoutine({
      hevyRoutineId: targetRoutineId,
      hevyUserId: resolved.hevyUserId,
      routineTitle: targetRoutineTitle,
      gymProfileId: gym.id,
      sourceUrl: extract.sourceUrl,
      currentRoutineBody: plan.hevyPostRoutinePayload.routine,
      rulesByTemplateId,
      updatedAtIso: nowIso
    });

    return NextResponse.json({
      ok: true,
      mode: "live_hevy",
      replacedExistingSlot: Boolean(replaceRoutineId),
      routineId: targetRoutineId,
      routineTitle: targetRoutineTitle,
      folderTitle: BRAND.hevyDefaultFolderTitle,
      mintedCustomExercises: mintedTitles,
      autoFallbackTriggered,
      backupSnapshot,
      hevyDeepLink: BRAND.hevyDeepLinkUri,
      message: replaceRoutineId
        ? `Updated routine slot in Hevy ("${targetRoutineTitle}") & saved 1-Tap Undo backup of the previous routine — Open Hevy to Train!`
        : autoFallbackTriggered
          ? `Synced to Hevy folder [${BRAND.hevyDefaultFolderTitle}]! (Free-tier 7-custom-exercise limit reached — automatically mapped extra custom lift to closest native Hevy template + pinned cue note.)`
          : `Synced to Hevy folder [${BRAND.hevyDefaultFolderTitle}] — Open Hevy to Train!`
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to sync routine to Hevy.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
