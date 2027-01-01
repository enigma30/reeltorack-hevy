import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { compileWorkoutToHevyPlan, normalizeExerciseString } from "@reeltorack/compiler";
import {
  convertFetchedRoutineToPutBody,
  HevyApiError,
  HevyCustomLimitExceededError,
  HevyRoutineLimitExceededError
} from "@reeltorack/hevy-client";
import { ExerciseProgressionRule } from "@reeltorack/progression";
import {
  BRAND,
  GymProfileSchema,
  HEVY_MAX_SETS_PER_ROUTINE,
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
      syncMode?: "create" | "append" | "replace";
      targetRoutineId?: string | null;
      replaceRoutineId?: string | null;
      useShortNames?: boolean;
      customRoutineTitle?: string | null;
      customExerciseTitles?: Record<number, string>;
      folderChoice?: {
        mode: "none" | "existing" | "new";
        folderId?: number | null;
        newFolderTitle?: string | null;
      };
      requireLiveAuth?: boolean;
    };

    const extract = VideoWorkoutExtractSchema.parse(body.extract);
    const gym = GymProfileSchema.parse(body.gymProfile);
    const overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
      ...(body.slotResolutionOverrides ?? {})
    };
    const resolvedTargetId =
      body.targetRoutineId?.trim() || body.replaceRoutineId?.trim() || null;
    const syncMode: "create" | "append" | "replace" = resolvedTargetId
      ? body.syncMode === "append"
        ? "append"
        : "replace"
      : "create";
    const useShortNames = body.useShortNames ?? true;
    const customRoutineTitle = body.customRoutineTitle?.trim() || null;

    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);

    // If caller expected live Hevy OAuth (user clicked Save while signed in) but session/token expired
    if (!resolved && (body.requireLiveAuth || session?.hevyUserId)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy (your workout preview is kept)."
        },
        { status: 401 }
      );
    }

    // Preview Sandbox Mode when user hasn't connected Hevy OAuth yet
    if (!resolved) {
      const sandboxPlan = compileWorkoutToHevyPlan(extract, gym, {
        slotResolutionOverrides: overrides,
        skipGymAdaptationSlots: body.skipGymAdaptationSlots,
        folderId: 101,
        useShortNames,
        customRoutineTitle,
        customExerciseTitles: body.customExerciseTitles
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
        createdExercises: sandboxPlan.hevyCustomExercisePayloads.map((c) => c.exercise.title),
        reusedExercises: [],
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
    let folderId: number | null = null;
    let resolvedFolderLabel = "My Routines";
    if (!resolvedTargetId) {
      const fc = body.folderChoice;
      if (!fc || fc.mode === "none") {
        folderId = null;
        resolvedFolderLabel = "My Routines";
      } else if (fc.mode === "existing" && typeof fc.folderId === "number") {
        folderId = fc.folderId;
        resolvedFolderLabel = "Selected Folder";
      } else if (fc.mode === "new" && fc.newFolderTitle?.trim()) {
        folderId = await resolved.client.ensureRoutineFolder(fc.newFolderTitle.trim());
        resolvedFolderLabel = fc.newFolderTitle.trim();
      }
    }

    let plan = compileWorkoutToHevyPlan(extract, gym, {
      liveTemplates,
      folderId,
      slotResolutionOverrides: overrides,
      skipGymAdaptationSlots: body.skipGymAdaptationSlots,
      useShortNames,
      customRoutineTitle,
      customExerciseTitles: body.customExerciseTitles
    });

    const mintedCustomTemplateIds: Record<string, string> = {};
    const mintedTitles: string[] = [];
    const reusedTitles: string[] = [];
    let autoFallbackTriggered = false;

    for (const slot of plan.slots) {
      if (slot.resolution !== "CUSTOM_MINT" || !slot.customDraft) continue;
      const draftTitle = slot.customDraft.exercise.title.trim();
      const key = draftTitle.toLowerCase();
      if (mintedCustomTemplateIds[key]) continue;

      // Idempotent check: reuse an already-created custom/native template with the same normalized title
      const normDraft = normalizeExerciseString(draftTitle);
      const existingMatch = liveTemplates.find((t) => {
        if (normalizeExerciseString(t.title) !== normDraft) return false;
        if (
          draftTitle.toLowerCase().includes("around the world") &&
          t.primary_muscle_group === "chest" &&
          slot.customDraft?.exercise.muscle_group !== "chest"
        ) {
          return false;
        }
        return true;
      });
      if (existingMatch) {
        mintedCustomTemplateIds[key] = existingMatch.id;
        reusedTitles.push(existingMatch.title);
        continue;
      }

      try {
        const newId = await resolved.client.createCustomExercise(slot.customDraft);
        mintedCustomTemplateIds[key] = newId;
        mintedTitles.push(draftTitle);
        liveTemplates.push({
          id: newId,
          title: draftTitle,
          type: slot.customDraft.exercise.exercise_type,
          primary_muscle_group: slot.customDraft.exercise.muscle_group,
          secondary_muscle_groups: slot.customDraft.exercise.other_muscles ?? [],
          equipment: slot.customDraft.exercise.equipment_category,
          is_custom: true
        });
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
      mintedCustomTemplateIds,
      useShortNames,
      customRoutineTitle,
      customExerciseTitles: body.customExerciseTitles
    });

    const compiledSetCount = plan.hevyPostRoutinePayload.routine.exercises.reduce(
      (sum, ex) => sum + ex.sets.length,
      0
    );
    if (compiledSetCount > HEVY_MAX_SETS_PER_ROUTINE) {
      return NextResponse.json(
        {
          error: `Hevy caps routines at ${HEVY_MAX_SETS_PER_ROUTINE} total sets (this routine has ${compiledSetCount} sets).`
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    let targetRoutineId: string;
    let targetRoutineTitle: string;
    let backupSnapshot: RoutineSnapshotRecord;
    let appendedSummary: string | null = null;

    if (resolvedTargetId && syncMode === "append") {
      // APPEND MODE: Keep all previous exercises in the selected routine & append new ones at the end!
      const currentRoutines = await resolved.client.listRoutines(3);
      const existingTarget = currentRoutines.find((r) => r.id === resolvedTargetId);
      if (!existingTarget) {
        return NextResponse.json(
          { error: `Target Hevy routine ${resolvedTargetId} could not be found.` },
          { status: 404 }
        );
      }
      if (existingTarget.title.trim().toLowerCase() === "all") {
        return NextResponse.json(
          { error: 'Routine "All" is protected from modification.' },
          { status: 403 }
        );
      }

      const previousPutBody = convertFetchedRoutineToPutBody(existingTarget);
      const existingSetCount = previousPutBody.exercises.reduce(
        (sum, ex) => sum + ex.sets.length,
        0
      );

      // Deduplicate by exercise_template_id so re-syncing a reel never duplicates blocks; offset superset_ids
      const existingIds = new Set(previousPutBody.exercises.map((e) => e.exercise_template_id));
      const maxExistingSuperset = previousPutBody.exercises.reduce(
        (maxVal, e) => (e.superset_id != null && e.superset_id > maxVal ? e.superset_id : maxVal),
        -1
      );
      const supersetOffset = maxExistingSuperset + 1;

      const incomingCleaned = PutRoutinesRequestSchema.parse({
        routine: {
          title: existingTarget.title,
          notes: existingTarget.notes ?? null,
          exercises: plan.hevyPostRoutinePayload.routine.exercises
        }
      }).routine.exercises;

      const toAppend = incomingCleaned
        .filter((ex) => !existingIds.has(ex.exercise_template_id))
        .map((ex) => ({
          ...ex,
          superset_id: ex.superset_id != null ? ex.superset_id + supersetOffset : null
        }));

      let mergedExercises = [...previousPutBody.exercises, ...toAppend];
      let updatedExistingCount = 0;

      // If every movement was already in that routine, refresh matching exercises' sets & notes in-place
      if (toAppend.length === 0) {
        const incomingById = new Map(
          incomingCleaned.map((ex) => [ex.exercise_template_id, ex])
        );
        mergedExercises = previousPutBody.exercises.map((oldEx) => {
          const updatedEx = incomingById.get(oldEx.exercise_template_id);
          if (!updatedEx) return oldEx;
          updatedExistingCount += 1;
          return {
            ...oldEx,
            notes: updatedEx.notes ?? oldEx.notes,
            sets: updatedEx.sets
          };
        });
      }

      const combinedSets = mergedExercises.reduce((sum, ex) => sum + ex.sets.length, 0);
      if (combinedSets > HEVY_MAX_SETS_PER_ROUTINE) {
        return NextResponse.json(
          {
            error: `Cannot append into "${existingTarget.title}": Hevy enforces a ${HEVY_MAX_SETS_PER_ROUTINE}-set cap per routine ("${existingTarget.title}" already has ${existingSetCount} sets; appending would reach ${combinedSets}/${HEVY_MAX_SETS_PER_ROUTINE}). Pick another routine slot!`
          },
          { status: 400 }
        );
      }

      backupSnapshot = {
        snapshotId: `snap-${randomUUID().slice(0, 8)}`,
        hevyRoutineId: resolvedTargetId,
        hevyUserId: resolved.hevyUserId,
        reason: "gym_swap",
        summary: `Backup of "${existingTarget.title}" (${previousPutBody.exercises.length} exercises) before appending`,
        previousRoutineBody: previousPutBody,
        createdAtIso: nowIso
      };
      await store.saveRoutineSnapshot(backupSnapshot);

      const updatedNotes = [existingTarget.notes, `Updated via ${BRAND.name}`]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 1450);

      const updated = await resolved.client.updateRoutine(resolvedTargetId, {
        routine: {
          title: existingTarget.title,
          notes: updatedNotes || null,
          exercises: mergedExercises
        }
      });

      targetRoutineId = updated.id;
      targetRoutineTitle = updated.title;
      appendedSummary =
        toAppend.length > 0
          ? `Appended ${toAppend.length} new exercise${toAppend.length === 1 ? "" : "s"} to "${targetRoutineTitle}" (kept all ${previousPutBody.exercises.length} previous exercises · ${combinedSets}/${HEVY_MAX_SETS_PER_ROUTINE} sets) & saved 1-Tap Undo backup!`
          : `Refreshed ${updatedExistingCount} matching exercise${updatedExistingCount === 1 ? "" : "s"} inside "${targetRoutineTitle}" (kept all ${previousPutBody.exercises.length} exercises · ${combinedSets}/${HEVY_MAX_SETS_PER_ROUTINE} sets)!`;
    } else if (resolvedTargetId) {
      // REPLACE MODE: Back up the existing Hevy routine BEFORE overwriting via PUT /v1/routines/{id}
      const currentRoutines = await resolved.client.listRoutines(2);
      const existingToBackup = currentRoutines.find((r) => r.id === resolvedTargetId);
      if (
        existingToBackup &&
        (existingToBackup.title.trim().toLowerCase() === "all" ||
          existingToBackup.exercises.length >= 25)
      ) {
        return NextResponse.json(
          { error: `Routine "${existingToBackup.title}" is protected from slot replacement.` },
          { status: 403 }
        );
      }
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
        hevyRoutineId: resolvedTargetId,
        hevyUserId: resolved.hevyUserId,
        reason: "gym_swap",
        summary: existingToBackup
          ? `Backup of "${existingToBackup.title}" (before replacing with "${plan.hevyPostRoutinePayload.routine.title}")`
          : `Pre-update backup of routine ${resolvedTargetId}`,
        previousRoutineBody: previousPutBody,
        createdAtIso: nowIso
      };
      await store.saveRoutineSnapshot(backupSnapshot);

      const updated = await resolved.client.updateRoutine(resolvedTargetId, {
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
          // Free Hevy accounts cap saved routines at 4: return existing routines for 1-tap Append OR Replace!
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
                totalSets: r.exercises.reduce((sum, ex) => sum + (ex.sets?.length ?? 0), 0),
                updatedAt: r.updated_at ?? null
              })),
              error:
                "Hevy Free accounts allow up to 4 saved routines. Append these exercises onto an existing routine (keeping previous exercises intact!) or Replace a slot — both save a 1-Tap Undo backup first!"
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

    const newExSuffix =
      mintedTitles.length > 0
        ? ` · ${mintedTitles.length} new exercise${mintedTitles.length === 1 ? "" : "s"}`
        : "";

    return NextResponse.json({
      ok: true,
      mode: "live_hevy",
      syncMode,
      replacedExistingSlot: Boolean(resolvedTargetId),
      routineId: targetRoutineId,
      routineTitle: targetRoutineTitle,
      folderTitle: resolvedFolderLabel,
      createdExercises: mintedTitles,
      reusedExercises: reusedTitles,
      mintedCustomExercises: mintedTitles,
      autoFallbackTriggered,
      backupSnapshot,
      hevyDeepLink: BRAND.hevyDeepLinkUri,
      message:
        appendedSummary
          ? `${appendedSummary}${newExSuffix}`
          : resolvedTargetId
            ? `Saved "${targetRoutineTitle}"${newExSuffix} (1-Tap Undo ready).`
            : autoFallbackTriggered
              ? `Saved "${targetRoutineTitle}" in Hevy (${resolvedFolderLabel})${newExSuffix} (7-custom limit reached — mapped extra lift to closest Hevy exercise).`
              : `Saved "${targetRoutineTitle}"${newExSuffix}.`
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy (your workout preview is kept)."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to sync routine to Hevy.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
