import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { convertFetchedRoutineToPutBody, HevyApiError } from "@reeltorack/hevy-client";
import { RoutineSnapshotRecord } from "@reeltorack/storage";
import {
  getAuthenticatedSession,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

/**
 * Removes an exercise from an existing non-protected Hevy routine via PUT /v1/routines/{routineId},
 * saving an immutable 1-Tap Undo backup snapshot first. Strictly protects "All" and >=25-exercise libraries.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      routineId?: string;
      removeExerciseIndex?: number;
    };
    const routineId = body.routineId?.trim();
    const removeIdx = body.removeExerciseIndex;

    if (!routineId || typeof removeIdx !== "number" || !Number.isInteger(removeIdx) || removeIdx < 0) {
      return NextResponse.json(
        { error: "Valid routineId and removeExerciseIndex are required." },
        { status: 400 }
      );
    }

    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    if (!resolved) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to edit routines."
        },
        { status: 401 }
      );
    }

    const currentRoutines = await resolved.client.listRoutines(3);
    const existing = currentRoutines.find((r) => r.id === routineId);
    if (!existing) {
      return NextResponse.json(
        { error: `Routine ${routineId} not found in your Hevy account.` },
        { status: 404 }
      );
    }

    if (
      existing.title.trim().toLowerCase() === "all" ||
      existing.exercises.length >= 25
    ) {
      return NextResponse.json(
        { error: `Routine "${existing.title}" is protected from modification.` },
        { status: 403 }
      );
    }

    if (existing.exercises.length <= 1) {
      return NextResponse.json(
        { error: "Hevy routines must keep at least 1 exercise." },
        { status: 400 }
      );
    }

    if (removeIdx >= existing.exercises.length) {
      return NextResponse.json(
        { error: "Exercise index out of range." },
        { status: 400 }
      );
    }

    const removedTitle =
      existing.exercises[removeIdx]?.title ||
      existing.exercises[removeIdx]?.exercise_template_id ||
      "exercise";
    const previousPutBody = convertFetchedRoutineToPutBody(existing);
    const nextExercises = previousPutBody.exercises.filter((_, idx) => idx !== removeIdx);
    const nowIso = new Date().toISOString();

    const backupSnapshot: RoutineSnapshotRecord = {
      snapshotId: `snap-${randomUUID().slice(0, 8)}`,
      hevyRoutineId: routineId,
      hevyUserId: resolved.hevyUserId,
      reason: "gym_swap",
      summary: `Removed "${removedTitle}" from "${existing.title}"`,
      previousRoutineBody: previousPutBody,
      createdAtIso: nowIso
    };
    await store.saveRoutineSnapshot(backupSnapshot);

    const updated = await resolved.client.updateRoutine(routineId, {
      routine: {
        ...previousPutBody,
        exercises: nextExercises
      }
    });

    return NextResponse.json({
      ok: true,
      routineId: updated.id,
      routineTitle: updated.title,
      backupSnapshot,
      message: `Removed "${removedTitle}" from "${updated.title}"`
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to edit routines."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to update routine.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
