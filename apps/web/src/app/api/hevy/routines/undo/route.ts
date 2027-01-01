import { NextRequest, NextResponse } from "next/server";
import { HevyApiError } from "@reeltorack/hevy-client";
import { PutRoutinesRequestSchema } from "@reeltorack/shared";
import {
  getAuthenticatedSession,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      snapshotId?: string;
      directSnapshot?: {
        hevyRoutineId: string;
        previousRoutineBody: unknown;
      };
    };

    const store = getStore();
    let hevyRoutineId: string | null = null;
    let previousRoutineBody: ReturnType<typeof PutRoutinesRequestSchema.parse>["routine"] | null =
      null;

    if (body.snapshotId) {
      const found = await store.getRoutineSnapshot(body.snapshotId);
      if (found) {
        hevyRoutineId = found.hevyRoutineId;
        previousRoutineBody = found.previousRoutineBody;
      }
    }

    // Fallback to browser-persisted localStorage backup snapshot (survives Cloud Run scale-to-zero restarts!)
    if ((!hevyRoutineId || !previousRoutineBody) && body.directSnapshot?.hevyRoutineId) {
      hevyRoutineId = body.directSnapshot.hevyRoutineId;
      previousRoutineBody = PutRoutinesRequestSchema.parse({
        routine: body.directSnapshot.previousRoutineBody
      }).routine;
    }

    if (!hevyRoutineId || !previousRoutineBody) {
      return NextResponse.json({ error: "Snapshot not found." }, { status: 404 });
    }

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);

    if (resolved && !hevyRoutineId.startsWith("sandbox-routine-")) {
      await resolved.client.updateRoutine(hevyRoutineId, {
        routine: previousRoutineBody
      });
    }

    const managed = await store.getManagedRoutine(hevyRoutineId);
    if (managed) {
      await store.saveManagedRoutine({
        ...managed,
        routineTitle: previousRoutineBody.title,
        currentRoutineBody: previousRoutineBody,
        updatedAtIso: new Date().toISOString()
      });
    }

    return NextResponse.json({
      ok: true,
      restoredRoutineId: hevyRoutineId,
      summary: `Restored "${previousRoutineBody.title}" in Hevy via PUT /v1/routines/${hevyRoutineId}!`
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to restore this backup."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to restore snapshot.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
