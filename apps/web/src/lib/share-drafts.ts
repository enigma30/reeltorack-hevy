import { randomUUID } from "node:crypto";
import { AiSource, VideoWorkoutExtract } from "@reeltorack/shared";

export interface StoredShareDraft {
  id: string;
  extract: VideoWorkoutExtract;
  aiSource: AiSource;
  createdAtMs: number;
}

const SHARE_DRAFT_TTL_MS = 15 * 60 * 1000; // 15 minutes

declare global {
  // eslint-disable-next-line no-var
  var __rtrShareDraftsMap: Map<string, StoredShareDraft> | undefined;
}

function getDraftsMap(): Map<string, StoredShareDraft> {
  if (!globalThis.__rtrShareDraftsMap) {
    globalThis.__rtrShareDraftsMap = new Map<string, StoredShareDraft>();
  }
  const now = Date.now();
  for (const [k, v] of globalThis.__rtrShareDraftsMap.entries()) {
    if (now - v.createdAtMs > SHARE_DRAFT_TTL_MS) {
      globalThis.__rtrShareDraftsMap.delete(k);
    }
  }
  return globalThis.__rtrShareDraftsMap;
}

export function saveEphemeralShareDraft(
  extract: VideoWorkoutExtract,
  aiSource: AiSource
): string {
  const id = `draft-${randomUUID().slice(0, 12)}`;
  getDraftsMap().set(id, {
    id,
    extract,
    aiSource,
    createdAtMs: Date.now()
  });
  return id;
}

export function consumeEphemeralShareDraft(id: string): StoredShareDraft | null {
  const map = getDraftsMap();
  const found = map.get(id) ?? null;
  if (found) {
    map.delete(id);
  }
  return found;
}
