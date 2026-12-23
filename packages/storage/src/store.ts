import { ExerciseProgressionRule } from "@reeltorack/progression";
import {
  assertIsolatedCollection,
  GymProfile,
  ISOLATED_COLLECTIONS,
  PostRoutinesRequestBody,
  PutRoutinesRequestBody,
  VideoWorkoutExtract
} from "@reeltorack/shared";
import { decryptSecret, encryptSecret, hashNormalizedVideoUrl } from "./crypto.js";

export interface StoredHevyTokenRecord {
  hevyUserId: string;
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  username: string;
  profilePic: string | null;
  reeltorackFolderId: number | null;
  updatedAtIso: string;
}

export interface ManagedRoutineRecord {
  hevyRoutineId: string;
  hevyUserId: string;
  routineTitle: string;
  gymProfileId: string;
  sourceUrl: string | null;
  currentRoutineBody: PostRoutinesRequestBody["routine"] | PutRoutinesRequestBody["routine"];
  rulesByTemplateId: Record<string, ExerciseProgressionRule>;
  updatedAtIso: string;
}

export interface RoutineSnapshotRecord {
  snapshotId: string;
  hevyRoutineId: string;
  hevyUserId: string;
  reason: "initial_sync" | "gym_swap" | "webhook_progression";
  summary: string;
  previousRoutineBody: PutRoutinesRequestBody["routine"];
  createdAtIso: string;
}

export interface WebhookReceiptRecord {
  workoutId: string;
  hevyUserId: string;
  hevyRoutineId: string | null;
  processedAtIso: string;
  changesSummary: string[];
  totalMechanicalTonnageKg: number;
}

export interface DailyUsageSnapshot {
  dateKey: string;
  globalServerCalls: number;
  userServerCalls: number;
}

export interface ReelToRackStore {
  readonly backendKind: "memory" | "firestore_rest" | "resilient_hybrid";
  // OAuth Tokens (rtr_hevy_tokens)
  saveHevyTokens(record: StoredHevyTokenRecord): Promise<void>;
  getHevyTokens(hevyUserId: string): Promise<StoredHevyTokenRecord | null>;
  deleteHevyTokens(hevyUserId: string): Promise<void>;

  // Global Video Cache — Layer 2 Cost-Shield (rtr_video_cache)
  getCachedVideoExtract(normalizedUrl: string): Promise<VideoWorkoutExtract | null>;
  setCachedVideoExtract(normalizedUrl: string, extract: VideoWorkoutExtract): Promise<void>;

  // Daily Quota Counters — Layer 4 Cost-Shield (rtr_usage)
  getDailyUsage(dateKey: string, hevyUserId?: string | null): Promise<DailyUsageSnapshot>;
  incrementDailyUsage(dateKey: string, hevyUserId?: string | null): Promise<DailyUsageSnapshot>;

  // Gyms (rtr_gyms)
  saveGymProfile(ownerId: string, gym: GymProfile): Promise<void>;
  listGymProfiles(ownerId: string): Promise<GymProfile[]>;

  // Managed Routines & 1-Tap Undo Snapshots (rtr_routines, rtr_snapshots)
  saveManagedRoutine(record: ManagedRoutineRecord): Promise<void>;
  listManagedRoutines(hevyUserId: string): Promise<ManagedRoutineRecord[]>;
  getManagedRoutine(hevyRoutineId: string): Promise<ManagedRoutineRecord | null>;
  saveRoutineSnapshot(snapshot: RoutineSnapshotRecord): Promise<void>;
  listRoutineSnapshots(hevyUserId: string): Promise<RoutineSnapshotRecord[]>;
  getRoutineSnapshot(snapshotId: string): Promise<RoutineSnapshotRecord | null>;

  // Webhook Idempotency & Receipts (rtr_webhooks)
  getWebhookReceipt(workoutId: string): Promise<WebhookReceiptRecord | null>;
  saveWebhookReceipt(receipt: WebhookReceiptRecord): Promise<void>;
  listWebhookReceipts(hevyUserId: string): Promise<WebhookReceiptRecord[]>;
}

export function todayUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Isolated In-Memory Store (enforcing rtr_* namespace checks and AES-256-GCM token encryption).
 * Used for Vitest, local development without GCP credentials, and single-instance fallback.
 */
export class InMemoryReelToRackStore implements ReelToRackStore {
  readonly backendKind = "memory" as const;
  private readonly encryptionKey: string;
  private readonly buckets = new Map<string, Map<string, string>>();

  constructor(encryptionKey = "local-dev-reeltorack-32byte-fallback-key") {
    this.encryptionKey = encryptionKey;
  }

  private bucket(collection: string): Map<string, string> {
    const safeName = assertIsolatedCollection(collection);
    let b = this.buckets.get(safeName);
    if (!b) {
      b = new Map<string, string>();
      this.buckets.set(safeName, b);
    }
    return b;
  }

  async saveHevyTokens(record: StoredHevyTokenRecord): Promise<void> {
    const encryptedPayload = {
      ...record,
      accessToken: encryptSecret(record.accessToken, this.encryptionKey),
      refreshToken: encryptSecret(record.refreshToken, this.encryptionKey)
    };
    this.bucket(ISOLATED_COLLECTIONS.hevyTokens).set(
      record.hevyUserId,
      JSON.stringify(encryptedPayload)
    );
  }

  async getHevyTokens(hevyUserId: string): Promise<StoredHevyTokenRecord | null> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.hevyTokens).get(hevyUserId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredHevyTokenRecord;
    return {
      ...parsed,
      accessToken: decryptSecret(parsed.accessToken, this.encryptionKey),
      refreshToken: decryptSecret(parsed.refreshToken, this.encryptionKey)
    };
  }

  async deleteHevyTokens(hevyUserId: string): Promise<void> {
    this.bucket(ISOLATED_COLLECTIONS.hevyTokens).delete(hevyUserId);
  }

  async getCachedVideoExtract(normalizedUrl: string): Promise<VideoWorkoutExtract | null> {
    const key = hashNormalizedVideoUrl(normalizedUrl);
    const raw = this.bucket(ISOLATED_COLLECTIONS.videoCache).get(key);
    return raw ? (JSON.parse(raw) as VideoWorkoutExtract) : null;
  }

  async setCachedVideoExtract(
    normalizedUrl: string,
    extract: VideoWorkoutExtract
  ): Promise<void> {
    const key = hashNormalizedVideoUrl(normalizedUrl);
    this.bucket(ISOLATED_COLLECTIONS.videoCache).set(key, JSON.stringify(extract));
  }

  async getDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.usage).get(dateKey);
    if (!raw) {
      return { dateKey, globalServerCalls: 0, userServerCalls: 0 };
    }
    const doc = JSON.parse(raw) as {
      globalServerCalls: number;
      byUser: Record<string, number>;
    };
    return {
      dateKey,
      globalServerCalls: doc.globalServerCalls ?? 0,
      userServerCalls: hevyUserId ? (doc.byUser?.[hevyUserId] ?? 0) : 0
    };
  }

  async incrementDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.usage).get(dateKey);
    const doc: { globalServerCalls: number; byUser: Record<string, number> } = raw
      ? JSON.parse(raw)
      : { globalServerCalls: 0, byUser: {} };
    doc.globalServerCalls += 1;
    if (hevyUserId) {
      doc.byUser[hevyUserId] = (doc.byUser[hevyUserId] ?? 0) + 1;
    }
    this.bucket(ISOLATED_COLLECTIONS.usage).set(dateKey, JSON.stringify(doc));
    return {
      dateKey,
      globalServerCalls: doc.globalServerCalls,
      userServerCalls: hevyUserId ? (doc.byUser[hevyUserId] ?? 0) : 0
    };
  }

  async saveGymProfile(ownerId: string, gym: GymProfile): Promise<void> {
    this.bucket(ISOLATED_COLLECTIONS.gyms).set(
      `${ownerId}::${gym.id}`,
      JSON.stringify({ ownerId, gym })
    );
  }

  async listGymProfiles(ownerId: string): Promise<GymProfile[]> {
    const results: GymProfile[] = [];
    for (const [k, v] of this.bucket(ISOLATED_COLLECTIONS.gyms).entries()) {
      if (k.startsWith(`${ownerId}::`)) {
        const parsed = JSON.parse(v) as { gym: GymProfile };
        results.push(parsed.gym);
      }
    }
    return results;
  }

  async saveManagedRoutine(record: ManagedRoutineRecord): Promise<void> {
    this.bucket(ISOLATED_COLLECTIONS.routines).set(
      record.hevyRoutineId,
      JSON.stringify(record)
    );
  }

  async listManagedRoutines(hevyUserId: string): Promise<ManagedRoutineRecord[]> {
    const out: ManagedRoutineRecord[] = [];
    for (const v of this.bucket(ISOLATED_COLLECTIONS.routines).values()) {
      const parsed = JSON.parse(v) as ManagedRoutineRecord;
      if (parsed.hevyUserId === hevyUserId) out.push(parsed);
    }
    return out.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  }

  async getManagedRoutine(hevyRoutineId: string): Promise<ManagedRoutineRecord | null> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.routines).get(hevyRoutineId);
    return raw ? (JSON.parse(raw) as ManagedRoutineRecord) : null;
  }

  async saveRoutineSnapshot(snapshot: RoutineSnapshotRecord): Promise<void> {
    this.bucket(ISOLATED_COLLECTIONS.snapshots).set(
      snapshot.snapshotId,
      JSON.stringify(snapshot)
    );
  }

  async listRoutineSnapshots(hevyUserId: string): Promise<RoutineSnapshotRecord[]> {
    const out: RoutineSnapshotRecord[] = [];
    for (const v of this.bucket(ISOLATED_COLLECTIONS.snapshots).values()) {
      const parsed = JSON.parse(v) as RoutineSnapshotRecord;
      if (parsed.hevyUserId === hevyUserId) out.push(parsed);
    }
    return out.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }

  async getRoutineSnapshot(snapshotId: string): Promise<RoutineSnapshotRecord | null> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.snapshots).get(snapshotId);
    return raw ? (JSON.parse(raw) as RoutineSnapshotRecord) : null;
  }

  async getWebhookReceipt(workoutId: string): Promise<WebhookReceiptRecord | null> {
    const raw = this.bucket(ISOLATED_COLLECTIONS.webhooks).get(workoutId);
    return raw ? (JSON.parse(raw) as WebhookReceiptRecord) : null;
  }

  async saveWebhookReceipt(receipt: WebhookReceiptRecord): Promise<void> {
    this.bucket(ISOLATED_COLLECTIONS.webhooks).set(
      receipt.workoutId,
      JSON.stringify(receipt)
    );
  }

  async listWebhookReceipts(hevyUserId: string): Promise<WebhookReceiptRecord[]> {
    const out: WebhookReceiptRecord[] = [];
    for (const v of this.bucket(ISOLATED_COLLECTIONS.webhooks).values()) {
      const parsed = JSON.parse(v) as WebhookReceiptRecord;
      if (parsed.hevyUserId === hevyUserId) out.push(parsed);
    }
    return out.sort((a, b) => b.processedAtIso.localeCompare(a.processedAtIso));
  }
}

/**
 * Cloud Run Metadata / ADC Firestore REST Store (zero heavy gRPC binary dependencies).
 * Stores serialized JSON blobs under strict rtr_* collections in GCP project gen-lang-client-0724125144.
 */
export class FirestoreRestReelToRackStore implements ReelToRackStore {
  readonly backendKind = "firestore_rest" as const;
  private cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly projectId: string,
    private readonly encryptionKey: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private async getGcpAccessToken(): Promise<string> {
    if (
      process.env.CLOUDSDK_AUTH_ACCESS_TOKEN &&
      process.env.CLOUDSDK_AUTH_ACCESS_TOKEN.trim().length > 10
    ) {
      return process.env.CLOUDSDK_AUTH_ACCESS_TOKEN.trim();
    }
    if (this.cachedAccessToken && this.cachedAccessToken.expiresAtMs > Date.now() + 30_000) {
      return this.cachedAccessToken.token;
    }
    const res = await this.fetchImpl(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      { headers: { "Metadata-Flavor": "Google" } }
    );
    if (!res.ok) {
      throw new Error(`GCE metadata token fetch failed (${res.status}).`);
    }
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.cachedAccessToken = {
      token: data.access_token,
      expiresAtMs: Date.now() + data.expires_in * 1000
    };
    return data.access_token;
  }

  private docUrl(collection: string, docId: string): string {
    const safeCol = assertIsolatedCollection(collection);
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/${safeCol}/${encodeURIComponent(docId)}`;
  }

  private async putJsonDoc(
    collection: string,
    docId: string,
    ownerId: string,
    payload: unknown
  ): Promise<void> {
    const token = await this.getGcpAccessToken();
    const res = await this.fetchImpl(this.docUrl(collection, docId), {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        fields: {
          ownerId: { stringValue: ownerId },
          updatedAtIso: { stringValue: new Date().toISOString() },
          jsonPayload: { stringValue: JSON.stringify(payload) }
        }
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Firestore PATCH ${collection}/${docId} failed (${res.status}): ${errText.slice(0, 180)}`);
    }
  }

  private async getJsonDoc<T>(collection: string, docId: string): Promise<T | null> {
    const token = await this.getGcpAccessToken();
    const res = await this.fetchImpl(this.docUrl(collection, docId), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: { jsonPayload?: { stringValue?: string } };
    };
    const raw = doc.fields?.jsonPayload?.stringValue;
    return raw ? (JSON.parse(raw) as T) : null;
  }

  private async queryByOwner<T>(collection: string, ownerId: string): Promise<T[]> {
    const safeCol = assertIsolatedCollection(collection);
    const token = await this.getGcpAccessToken();
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents:runQuery`;
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: safeCol }],
          where: {
            fieldFilter: {
              field: { fieldPath: "ownerId" },
              op: "EQUAL",
              value: { stringValue: ownerId }
            }
          },
          limit: 50
        }
      })
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      document?: { fields?: { jsonPayload?: { stringValue?: string } } };
    }>;
    const out: T[] = [];
    for (const row of rows) {
      const raw = row.document?.fields?.jsonPayload?.stringValue;
      if (raw) out.push(JSON.parse(raw) as T);
    }
    return out;
  }

  async saveHevyTokens(record: StoredHevyTokenRecord): Promise<void> {
    const enc = {
      ...record,
      accessToken: encryptSecret(record.accessToken, this.encryptionKey),
      refreshToken: encryptSecret(record.refreshToken, this.encryptionKey)
    };
    await this.putJsonDoc(ISOLATED_COLLECTIONS.hevyTokens, record.hevyUserId, record.hevyUserId, enc);
  }

  async getHevyTokens(hevyUserId: string): Promise<StoredHevyTokenRecord | null> {
    const enc = await this.getJsonDoc<StoredHevyTokenRecord>(
      ISOLATED_COLLECTIONS.hevyTokens,
      hevyUserId
    );
    if (!enc) return null;
    return {
      ...enc,
      accessToken: decryptSecret(enc.accessToken, this.encryptionKey),
      refreshToken: decryptSecret(enc.refreshToken, this.encryptionKey)
    };
  }

  async deleteHevyTokens(hevyUserId: string): Promise<void> {
    const token = await this.getGcpAccessToken();
    await this.fetchImpl(this.docUrl(ISOLATED_COLLECTIONS.hevyTokens, hevyUserId), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    });
  }

  async getCachedVideoExtract(normalizedUrl: string): Promise<VideoWorkoutExtract | null> {
    return this.getJsonDoc<VideoWorkoutExtract>(
      ISOLATED_COLLECTIONS.videoCache,
      hashNormalizedVideoUrl(normalizedUrl)
    );
  }

  async setCachedVideoExtract(
    normalizedUrl: string,
    extract: VideoWorkoutExtract
  ): Promise<void> {
    const key = hashNormalizedVideoUrl(normalizedUrl);
    await this.putJsonDoc(ISOLATED_COLLECTIONS.videoCache, key, "global", extract);
  }

  async getDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    const doc = await this.getJsonDoc<{
      globalServerCalls: number;
      byUser: Record<string, number>;
    }>(ISOLATED_COLLECTIONS.usage, dateKey);
    return {
      dateKey,
      globalServerCalls: doc?.globalServerCalls ?? 0,
      userServerCalls: hevyUserId ? (doc?.byUser?.[hevyUserId] ?? 0) : 0
    };
  }

  async incrementDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    const current =
      (await this.getJsonDoc<{ globalServerCalls: number; byUser: Record<string, number> }>(
        ISOLATED_COLLECTIONS.usage,
        dateKey
      )) ?? { globalServerCalls: 0, byUser: {} };
    current.globalServerCalls += 1;
    if (hevyUserId) {
      current.byUser[hevyUserId] = (current.byUser[hevyUserId] ?? 0) + 1;
    }
    await this.putJsonDoc(ISOLATED_COLLECTIONS.usage, dateKey, "global", current);
    return {
      dateKey,
      globalServerCalls: current.globalServerCalls,
      userServerCalls: hevyUserId ? (current.byUser[hevyUserId] ?? 0) : 0
    };
  }

  async saveGymProfile(ownerId: string, gym: GymProfile): Promise<void> {
    await this.putJsonDoc(ISOLATED_COLLECTIONS.gyms, `${ownerId}_${gym.id}`, ownerId, gym);
  }

  async listGymProfiles(ownerId: string): Promise<GymProfile[]> {
    return this.queryByOwner<GymProfile>(ISOLATED_COLLECTIONS.gyms, ownerId);
  }

  async saveManagedRoutine(record: ManagedRoutineRecord): Promise<void> {
    await this.putJsonDoc(
      ISOLATED_COLLECTIONS.routines,
      record.hevyRoutineId,
      record.hevyUserId,
      record
    );
  }

  async listManagedRoutines(hevyUserId: string): Promise<ManagedRoutineRecord[]> {
    const list = await this.queryByOwner<ManagedRoutineRecord>(
      ISOLATED_COLLECTIONS.routines,
      hevyUserId
    );
    return list.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  }

  async getManagedRoutine(hevyRoutineId: string): Promise<ManagedRoutineRecord | null> {
    return this.getJsonDoc<ManagedRoutineRecord>(ISOLATED_COLLECTIONS.routines, hevyRoutineId);
  }

  async saveRoutineSnapshot(snapshot: RoutineSnapshotRecord): Promise<void> {
    await this.putJsonDoc(
      ISOLATED_COLLECTIONS.snapshots,
      snapshot.snapshotId,
      snapshot.hevyUserId,
      snapshot
    );
  }

  async listRoutineSnapshots(hevyUserId: string): Promise<RoutineSnapshotRecord[]> {
    const list = await this.queryByOwner<RoutineSnapshotRecord>(
      ISOLATED_COLLECTIONS.snapshots,
      hevyUserId
    );
    return list.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }

  async getRoutineSnapshot(snapshotId: string): Promise<RoutineSnapshotRecord | null> {
    return this.getJsonDoc<RoutineSnapshotRecord>(ISOLATED_COLLECTIONS.snapshots, snapshotId);
  }

  async getWebhookReceipt(workoutId: string): Promise<WebhookReceiptRecord | null> {
    return this.getJsonDoc<WebhookReceiptRecord>(ISOLATED_COLLECTIONS.webhooks, workoutId);
  }

  async saveWebhookReceipt(receipt: WebhookReceiptRecord): Promise<void> {
    await this.putJsonDoc(
      ISOLATED_COLLECTIONS.webhooks,
      receipt.workoutId,
      receipt.hevyUserId,
      receipt
    );
  }

  async listWebhookReceipts(hevyUserId: string): Promise<WebhookReceiptRecord[]> {
    const list = await this.queryByOwner<WebhookReceiptRecord>(
      ISOLATED_COLLECTIONS.webhooks,
      hevyUserId
    );
    return list.sort((a, b) => b.processedAtIso.localeCompare(a.processedAtIso));
  }
}

/**
 * Resilient Hybrid Store:
 * Uses Cloud Firestore (rtr_*) when enabled & reachable, and transparently falls back
 * to encrypted In-Memory storage (with a 5-minute circuit breaker) when Cloud Firestore API
 * is disabled or not yet provisioned on the GCP project — guaranteeing OAuth & compilation never fail.
 */
export class ResilientReelToRackStore implements ReelToRackStore {
  readonly backendKind = "resilient_hybrid" as const;
  private readonly fallback: InMemoryReelToRackStore;
  private firestoreCircuitOpenUntilMs = 0;

  constructor(
    private readonly primary: FirestoreRestReelToRackStore,
    encryptionKey: string
  ) {
    this.fallback = new InMemoryReelToRackStore(encryptionKey);
  }

  private async tryPrimary<T>(
    writeMirror: (() => Promise<void>) | null,
    primaryOp: () => Promise<T>,
    fallbackOp: () => Promise<T>
  ): Promise<T> {
    if (writeMirror) {
      await writeMirror();
    }
    if (Date.now() < this.firestoreCircuitOpenUntilMs) {
      return fallbackOp();
    }
    try {
      return await primaryOp();
    } catch {
      this.firestoreCircuitOpenUntilMs = Date.now() + 5 * 60_000;
      return fallbackOp();
    }
  }

  async saveHevyTokens(record: StoredHevyTokenRecord): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.saveHevyTokens(record),
      () => this.primary.saveHevyTokens(record),
      async () => undefined
    );
  }

  async getHevyTokens(hevyUserId: string): Promise<StoredHevyTokenRecord | null> {
    const mem = await this.fallback.getHevyTokens(hevyUserId);
    const remote = await this.tryPrimary(
      null,
      () => this.primary.getHevyTokens(hevyUserId),
      async () => null
    );
    if (remote) {
      await this.fallback.saveHevyTokens(remote);
      return remote;
    }
    return mem;
  }

  async deleteHevyTokens(hevyUserId: string): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.deleteHevyTokens(hevyUserId),
      () => this.primary.deleteHevyTokens(hevyUserId),
      async () => undefined
    );
  }

  async getCachedVideoExtract(normalizedUrl: string): Promise<VideoWorkoutExtract | null> {
    const mem = await this.fallback.getCachedVideoExtract(normalizedUrl);
    if (mem) return mem;
    const remote = await this.tryPrimary(
      null,
      () => this.primary.getCachedVideoExtract(normalizedUrl),
      async () => null
    );
    if (remote) await this.fallback.setCachedVideoExtract(normalizedUrl, remote);
    return remote;
  }

  async setCachedVideoExtract(
    normalizedUrl: string,
    extract: VideoWorkoutExtract
  ): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.setCachedVideoExtract(normalizedUrl, extract),
      () => this.primary.setCachedVideoExtract(normalizedUrl, extract),
      async () => undefined
    );
  }

  async getDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    return this.tryPrimary(
      null,
      () => this.primary.getDailyUsage(dateKey, hevyUserId),
      () => this.fallback.getDailyUsage(dateKey, hevyUserId)
    );
  }

  async incrementDailyUsage(
    dateKey: string,
    hevyUserId?: string | null
  ): Promise<DailyUsageSnapshot> {
    const localNext = await this.fallback.incrementDailyUsage(dateKey, hevyUserId);
    return this.tryPrimary(
      null,
      () => this.primary.incrementDailyUsage(dateKey, hevyUserId),
      async () => localNext
    );
  }

  async saveGymProfile(ownerId: string, gym: GymProfile): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.saveGymProfile(ownerId, gym),
      () => this.primary.saveGymProfile(ownerId, gym),
      async () => undefined
    );
  }

  async listGymProfiles(ownerId: string): Promise<GymProfile[]> {
    return this.tryPrimary(
      null,
      async () => {
        const remote = await this.primary.listGymProfiles(ownerId);
        return remote.length > 0 ? remote : this.fallback.listGymProfiles(ownerId);
      },
      () => this.fallback.listGymProfiles(ownerId)
    );
  }

  async saveManagedRoutine(record: ManagedRoutineRecord): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.saveManagedRoutine(record),
      () => this.primary.saveManagedRoutine(record),
      async () => undefined
    );
  }

  async listManagedRoutines(hevyUserId: string): Promise<ManagedRoutineRecord[]> {
    return this.tryPrimary(
      null,
      async () => {
        const remote = await this.primary.listManagedRoutines(hevyUserId);
        return remote.length > 0 ? remote : this.fallback.listManagedRoutines(hevyUserId);
      },
      () => this.fallback.listManagedRoutines(hevyUserId)
    );
  }

  async getManagedRoutine(hevyRoutineId: string): Promise<ManagedRoutineRecord | null> {
    const mem = await this.fallback.getManagedRoutine(hevyRoutineId);
    const remote = await this.tryPrimary(
      null,
      () => this.primary.getManagedRoutine(hevyRoutineId),
      async () => null
    );
    return remote ?? mem;
  }

  async saveRoutineSnapshot(snapshot: RoutineSnapshotRecord): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.saveRoutineSnapshot(snapshot),
      () => this.primary.saveRoutineSnapshot(snapshot),
      async () => undefined
    );
  }

  async listRoutineSnapshots(hevyUserId: string): Promise<RoutineSnapshotRecord[]> {
    return this.tryPrimary(
      null,
      async () => {
        const remote = await this.primary.listRoutineSnapshots(hevyUserId);
        return remote.length > 0 ? remote : this.fallback.listRoutineSnapshots(hevyUserId);
      },
      () => this.fallback.listRoutineSnapshots(hevyUserId)
    );
  }

  async getRoutineSnapshot(snapshotId: string): Promise<RoutineSnapshotRecord | null> {
    const mem = await this.fallback.getRoutineSnapshot(snapshotId);
    const remote = await this.tryPrimary(
      null,
      () => this.primary.getRoutineSnapshot(snapshotId),
      async () => null
    );
    return remote ?? mem;
  }

  async getWebhookReceipt(workoutId: string): Promise<WebhookReceiptRecord | null> {
    const mem = await this.fallback.getWebhookReceipt(workoutId);
    const remote = await this.tryPrimary(
      null,
      () => this.primary.getWebhookReceipt(workoutId),
      async () => null
    );
    return remote ?? mem;
  }

  async saveWebhookReceipt(receipt: WebhookReceiptRecord): Promise<void> {
    await this.tryPrimary(
      () => this.fallback.saveWebhookReceipt(receipt),
      () => this.primary.saveWebhookReceipt(receipt),
      async () => undefined
    );
  }

  async listWebhookReceipts(hevyUserId: string): Promise<WebhookReceiptRecord[]> {
    return this.tryPrimary(
      null,
      async () => {
        const remote = await this.primary.listWebhookReceipts(hevyUserId);
        return remote.length > 0 ? remote : this.fallback.listWebhookReceipts(hevyUserId);
      },
      () => this.fallback.listWebhookReceipts(hevyUserId)
    );
  }
}
