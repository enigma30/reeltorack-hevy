import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedSession,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

export async function POST(req: NextRequest) {
  try {
    const { snapshotId } = (await req.json()) as { snapshotId?: string };
    if (!snapshotId) {
      return NextResponse.json({ error: "Missing snapshotId." }, { status: 400 });
    }

    const store = getStore();
    const snapshot = await store.getRoutineSnapshot(snapshotId);
    if (!snapshot) {
      return NextResponse.json({ error: "Snapshot not found." }, { status: 404 });
    }

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);

    if (resolved && !snapshot.hevyRoutineId.startsWith("sandbox-routine-")) {
      await resolved.client.updateRoutine(snapshot.hevyRoutineId, {
        routine: snapshot.previousRoutineBody
      });
    }

    const managed = await store.getManagedRoutine(snapshot.hevyRoutineId);
    if (managed) {
      await store.saveManagedRoutine({
        ...managed,
        currentRoutineBody: snapshot.previousRoutineBody,
        updatedAtIso: new Date().toISOString()
      });
    }

    return NextResponse.json({
      ok: true,
      restoredRoutineId: snapshot.hevyRoutineId,
      summary: `Restored "${snapshot.previousRoutineBody.title}" to pre-update state.`
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to restore snapshot.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
