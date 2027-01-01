import { NextRequest, NextResponse } from "next/server";
import { HevyApiError } from "@reeltorack/hevy-client";
import {
  getAuthenticatedSession,
  resolveHevyClientForUser
} from "@/lib/server-env";

/**
 * Creates (or reuses by normalized title) a Hevy routine folder via POST /v1/routine_folders
 * directly from the Routines tab.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { title?: string };
    const cleanTitle = body.title?.trim().slice(0, 80);
    if (!cleanTitle) {
      return NextResponse.json(
        { error: "Enter a folder name." },
        { status: 400 }
      );
    }

    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    if (!resolved) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to create folders."
        },
        { status: 401 }
      );
    }

    const folderId = await resolved.client.ensureRoutineFolder(cleanTitle);
    if (folderId == null) {
      return NextResponse.json(
        { error: "Could not create folder in Hevy (Note: Hevy Free limits custom folders on some plans)." },
        { status: 400 }
      );
    }

    const liveFolders = await resolved.client.listRoutineFolders().catch(() => []);
    return NextResponse.json({
      ok: true,
      folderId,
      title: cleanTitle,
      folders: liveFolders.map((f) => ({ id: f.id, title: f.title })),
      message: `Folder "${cleanTitle}" ready in Hevy.`
    });
  } catch (err) {
    if (err instanceof HevyApiError && (err.status === 401 || err.status === 403)) {
      return NextResponse.json(
        {
          ok: false,
          reasonCode: "HEVY_AUTH_EXPIRED",
          error: "Your Hevy session expired — reconnect Hevy to manage folders."
        },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to create folder.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
