import {
  BRAND,
  CreateCustomExerciseRequestBody,
  CreateCustomExerciseRequestSchema,
  HevyExerciseTemplate,
  HevyExerciseTemplateSchema,
  HevyWorkout,
  HevyWorkoutSchema,
  PostRoutineFolderRequestSchema,
  PostRoutinesRequestBody,
  PostRoutinesRequestSchema,
  PutRoutinesRequestBody,
  PutRoutinesRequestInput,
  PutRoutinesRequestSchema
} from "@reeltorack/shared";
import { HEVY_API_BASE_URL } from "./oauth.js";

export class HevyApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly errorCode?: string
  ) {
    super(message);
    this.name = "HevyApiError";
  }
}

export class HevyCustomLimitExceededError extends HevyApiError {
  constructor(message = "Free Hevy accounts are capped at 7 custom exercises.") {
    super(message, 403, "exceeds-custom-exercise-limit");
    this.name = "HevyCustomLimitExceededError";
  }
}

export class HevyRoutineLimitExceededError extends HevyApiError {
  constructor(message = "Free Hevy accounts are capped at 4 saved routines.") {
    super(message, 403, "routine-limit-exceeded");
    this.name = "HevyRoutineLimitExceededError";
  }
}

export interface HevyFetchedRoutine {
  id: string;
  title: string;
  folder_id: number | null;
  notes: string | null;
  updated_at?: string;
  exercises: Array<{
    exercise_template_id: string;
    title?: string;
    superset_id?: number | null;
    rest_seconds?: number | null;
    notes?: string | null;
    sets: Array<{
      type?: "warmup" | "normal" | "failure" | "dropset";
      weight_kg?: number | null;
      reps?: number | null;
      distance_meters?: number | null;
      duration_seconds?: number | null;
      custom_metric?: number | null;
      rep_range?: { start: number | null; end: number | null } | null;
    }>;
  }>;
}

/**
 * Converts a routine returned by GET /v1/routines into a clean PutRoutinesRequestBody["routine"]
 * (stripping read-only fields like folder_id, index, and exercise title) for 1-Tap Undo backups.
 */
export function convertFetchedRoutineToPutBody(
  fetched: HevyFetchedRoutine
): PutRoutinesRequestBody["routine"] {
  const mapped = {
    title: fetched.title,
    notes: fetched.notes ?? null,
    exercises: fetched.exercises.map((ex) => ({
      exercise_template_id: ex.exercise_template_id,
      superset_id: ex.superset_id ?? null,
      rest_seconds: ex.rest_seconds ?? null,
      notes: ex.notes ?? null,
      sets: ex.sets.map((s) => ({
        type: s.type ?? "normal",
        weight_kg: s.weight_kg ?? null,
        reps: s.reps ?? null,
        distance_meters: s.distance_meters ?? null,
        duration_seconds: s.duration_seconds ?? null,
        custom_metric: s.custom_metric ?? null,
        rep_range: s.rep_range ?? null
      }))
    }))
  };
  return PutRoutinesRequestSchema.parse({ routine: mapped }).routine;
}

export type HevyAuthCredentials =
  | { type: "oauth_bearer"; accessToken: string }
  | { type: "api_key"; apiKey: string };

export interface HevyRoutineFolder {
  id: number;
  title: string;
  index?: number;
}

export interface HevyCreatedRoutineSummary {
  id: string;
  title: string;
  folder_id?: number | null;
}

export class HevyApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly auth: HevyAuthCredentials,
    options?: { baseUrl?: string; fetchImpl?: typeof fetch }
  ) {
    this.baseUrl = (options?.baseUrl ?? HEVY_API_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const authHeader: Record<string, string> =
      this.auth.type === "oauth_bearer"
        ? { Authorization: `Bearer ${this.auth.accessToken}` }
        : { "api-key": this.auth.apiKey };
    return {
      Accept: "application/json, text/plain, */*",
      ...authHeader,
      ...extra
    };
  }

  async getAllExerciseTemplates(maxPages = 12): Promise<HevyExerciseTemplate[]> {
    const templates: HevyExerciseTemplate[] = [];
    let page = 1;
    while (page <= maxPages) {
      const res = await this.fetchImpl(
        `${this.baseUrl}/v1/exercise_templates?page=${page}&pageSize=100`,
        { method: "GET", headers: this.buildHeaders() }
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new HevyApiError(
          `GET /v1/exercise_templates failed (${res.status}): ${text.slice(0, 180)}`,
          res.status
        );
      }
      const data = (await res.json()) as {
        page?: number;
        page_count?: number;
        exercise_templates?: unknown[];
      };
      const items = data.exercise_templates ?? [];
      for (const item of items) {
        const parsed = HevyExerciseTemplateSchema.safeParse(item);
        if (parsed.success) {
          templates.push(parsed.data);
        }
      }
      const pageCount = data.page_count ?? 1;
      if (page >= pageCount || items.length === 0) break;
      page += 1;
    }
    return templates;
  }

  /**
   * Creates a custom exercise template while handling all 3 live Hevy server quirks:
   * 1. Plain-text UUID response OR JSON { id } / { exercise_template: { id } }
   * 2. Empty body fallback -> re-queries GET /v1/exercise_templates by title
   * 3. HTTP 403 exceeds-custom-exercise-limit -> throws HevyCustomLimitExceededError
   */
  async createCustomExercise(body: CreateCustomExerciseRequestBody): Promise<string> {
    const validated = CreateCustomExerciseRequestSchema.parse(body);
    const res = await this.fetchImpl(`${this.baseUrl}/v1/exercise_templates`, {
      method: "POST",
      headers: this.buildHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(validated)
    });

    const rawText = (await res.text().catch(() => "")).trim();

    if (!res.ok) {
      if (res.status === 403 || rawText.includes("exceeds-custom-exercise-limit")) {
        throw new HevyCustomLimitExceededError(rawText || undefined);
      }
      throw new HevyApiError(
        `POST /v1/exercise_templates failed (${res.status}): ${rawText.slice(0, 200)}`,
        res.status
      );
    }

    // Attempt JSON parse first
    if (rawText.startsWith("{")) {
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const directId =
          parsed.id ??
          (parsed.exercise_template as Record<string, unknown> | undefined)?.id ??
          (parsed.exercise as Record<string, unknown> | undefined)?.id;
        if (directId != null && String(directId).trim().length > 0) {
          return String(directId).trim();
        }
      } catch {
        // Fall through to plain-text handling
      }
    }

    // Plain-text ID token returned directly by live Hevy API
    const unquoted = rawText.replace(/^["']|["']$/g, "").trim();
    if (/^[A-Za-z0-9_-]{4,64}$/.test(unquoted)) {
      return unquoted;
    }

    // Fallback: re-query templates and find matching custom exercise by title
    const refreshed = await this.getAllExerciseTemplates();
    const targetLower = validated.exercise.title.trim().toLowerCase();
    const found = refreshed.find(
      (t) => t.is_custom && t.title.trim().toLowerCase() === targetLower
    );
    if (found) return found.id;

    throw new HevyApiError(
      "Custom exercise created, but its new template ID could not be resolved.",
      500
    );
  }

  async listRoutineFolders(): Promise<HevyRoutineFolder[]> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/v1/routine_folders?page=1&pageSize=10`,
      { method: "GET", headers: this.buildHeaders() }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { routine_folders?: HevyRoutineFolder[] };
    return data.routine_folders ?? [];
  }

  async ensureRoutineFolder(
    folderTitle: string = BRAND.hevyDefaultFolderTitle
  ): Promise<number | null> {
    const existing = await this.listRoutineFolders();
    const match = existing.find(
      (f) => f.title.trim().toLowerCase() === folderTitle.trim().toLowerCase()
    );
    if (match) return match.id;

    const payload = PostRoutineFolderRequestSchema.parse({
      routine_folder: { title: folderTitle }
    });
    const res = await this.fetchImpl(`${this.baseUrl}/v1/routine_folders`, {
      method: "POST",
      headers: this.buildHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      routine_folder?: { id?: number };
      id?: number;
    };
    return data.routine_folder?.id ?? data.id ?? null;
  }

  async listRoutines(maxPages = 3): Promise<HevyFetchedRoutine[]> {
    const out: HevyFetchedRoutine[] = [];
    let page = 1;
    while (page <= maxPages) {
      const res = await this.fetchImpl(
        `${this.baseUrl}/v1/routines?page=${page}&pageSize=10`,
        { method: "GET", headers: this.buildHeaders() }
      );
      if (!res.ok) break;
      const data = (await res.json()) as {
        page_count?: number;
        routines?: Array<Record<string, unknown>>;
      };
      const items = data.routines ?? [];
      for (const raw of items) {
        if (!raw.id || !raw.title) continue;
        out.push({
          id: String(raw.id),
          title: String(raw.title),
          folder_id: typeof raw.folder_id === "number" ? raw.folder_id : null,
          notes: typeof raw.notes === "string" ? raw.notes : null,
          updated_at: typeof raw.updated_at === "string" ? raw.updated_at : undefined,
          exercises: Array.isArray(raw.exercises)
            ? (raw.exercises as HevyFetchedRoutine["exercises"])
            : []
        });
      }
      const pageCount = data.page_count ?? 1;
      if (page >= pageCount || items.length === 0) break;
      page += 1;
    }
    return out;
  }

  async createRoutine(body: PostRoutinesRequestBody): Promise<HevyCreatedRoutineSummary> {
    const validated = PostRoutinesRequestSchema.parse(body);
    const wireBody = {
      routine: {
        ...validated.routine,
        exercises: validated.routine.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((s) => ({
            ...s,
            rep_range: s.rep_range ?? null
          }))
        }))
      }
    };
    const res = await this.fetchImpl(`${this.baseUrl}/v1/routines`, {
      method: "POST",
      headers: this.buildHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(wireBody)
    });
    const rawText = await res.text();
    if (!res.ok) {
      if (res.status === 403 && rawText.includes("routine-limit-exceeded")) {
        throw new HevyRoutineLimitExceededError(rawText);
      }
      throw new HevyApiError(
        `POST /v1/routines failed (${res.status}): ${rawText.slice(0, 220)}`,
        res.status
      );
    }
    const parsed = JSON.parse(rawText) as {
      routine?: HevyCreatedRoutineSummary | HevyCreatedRoutineSummary[];
      id?: string;
    };
    const r = Array.isArray(parsed.routine) ? parsed.routine[0] : parsed.routine;
    return {
      id: String(r?.id ?? parsed.id ?? ""),
      title: r?.title ?? validated.routine.title,
      folder_id: r?.folder_id ?? validated.routine.folder_id
    };
  }

  async updateRoutine(
    routineId: string,
    body: PutRoutinesRequestInput
  ): Promise<HevyCreatedRoutineSummary> {
    const validated = PutRoutinesRequestSchema.parse(body);
    const res = await this.fetchImpl(
      `${this.baseUrl}/v1/routines/${encodeURIComponent(routineId)}`,
      {
        method: "PUT",
        headers: this.buildHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(validated)
      }
    );
    const rawText = await res.text();
    if (!res.ok) {
      throw new HevyApiError(
        `PUT /v1/routines/${routineId} failed (${res.status}): ${rawText.slice(0, 220)}`,
        res.status
      );
    }
    const parsed = JSON.parse(rawText) as {
      routine?: HevyCreatedRoutineSummary | HevyCreatedRoutineSummary[];
      id?: string;
    };
    const r = Array.isArray(parsed.routine) ? parsed.routine[0] : parsed.routine;
    return {
      id: String(r?.id ?? parsed.id ?? routineId),
      title: r?.title ?? validated.routine.title
    };
  }

  async getWorkout(workoutId: string): Promise<HevyWorkout> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/v1/workouts/${encodeURIComponent(workoutId)}`,
      { method: "GET", headers: this.buildHeaders() }
    );
    const rawText = await res.text();
    if (!res.ok) {
      throw new HevyApiError(
        `GET /v1/workouts/${workoutId} failed (${res.status}): ${rawText.slice(0, 200)}`,
        res.status
      );
    }
    const data = JSON.parse(rawText) as { workout?: unknown } & Record<string, unknown>;
    return HevyWorkoutSchema.parse(data.workout ?? data);
  }
}
