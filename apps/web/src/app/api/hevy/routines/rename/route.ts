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
 * Renames an existing Hevy routine in-place via PUT /v1/routines/{routineId}
 * while preserving 100% of its exercises, sets, weights, and notes — saving a 1-Tap Undo backup first.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      routineId?: string;
      newTitle?: string;
    };
    const routineId = body.routineId?.trim();
    const newTitle = body.newTitle?.trim();

    if (!routineId || !newTitle) {
      return NextResponse.json(
        { error: "Both routineId and a non-empty newTitle are required." },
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
          error: "Your Hevy session expired — reconnect Hevy to rename routines."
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

    const previousPutBody = convertFetchedRoutineToPutBody(existing);
    const nowIso = new Date().toISOString();

    const backupSnapshot: RoutineSnapshotRecord = {
      snapshotId: `snap-${randomUUID().slice(0, 8)}`,
      hevyRoutineId: routineId,
      hevyUserId: resolved.hevyUserId,
      reason: "gym_swap",
      summary: `Renamed "${existing.title}" → "${newTitle.slice(0, 120)}"`,
      previousRoutineBody: previousPutBody,
      createdAtIso: nowIso
    };
    await store.saveRoutineSnapshot(backupSnapshot);

    const updated = await resolved.client.updateRoutine(routineId, {
      routine: {
        ...previousPutBody,
        title: newTitle.slice(0, 120)
      }
    });

    const managed = await store.getManagedRoutine(routineId);
    if (managed) {
      await store.saveManagedRoutine({
        ...managed,
        routineTitle: updated.title,
        currentRoutineBody: {
          ...previousPutBody,
          title: updated.title
        },
        updatedAtIso: nowIso
      });
    }

    return NextResponse.json({
      ok: true,
      routineId: updated.id,
      oldTitle: existing.title,
      newTitle: updated.title,
      backupSnapshot,
      message: `Renamed "${existing.title}" → "${updated.title}" in Hevy.`
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to rename routines."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to rename routine.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
