# AGENTS.md — AI-Native Operating Manual & State Protocol

> **READ THIS FIRST.** This repository is **100% AI-Native**. Every specification, API quirk, mathematical formula, task dependency, and handover checkpoint is externalized in Markdown at the repository root so any autonomous coding agent can resume execution cold with zero context loss.

---

## 1. Mandatory Cold-Start Boot Sequence

Whenever you start a new session or task in this repository, read these files **in exact order** before writing code:

1. **[`HANDOVER.md`](./HANDOVER.md)** — Current project phase, locked product decisions, environment status, last verified state, and the next atomic task ID.
2. **[`TODO.md`](./TODO.md)** — Dependency-ordered task backlog (`T-000` … `T-022`) with file targets, acceptance criteria, and deterministic verification commands.
3. **[`ARCHITECTURE.md`](./ARCHITECTURE.md)** — Monorepo layout, TypeScript/Next.js 15/Firestore (`rtr_*`) contracts, Gemini 4 Interactions API schemas, and security boundaries.
4. **Domain Spec for Your Active Task:**
   - Building UI, video ingestion, or sample flows → **[`FEATURES.md`](./FEATURES.md)**
   - Building exercise matching, gym equipment swaps, load rounding, or webhook progression → **[`PROGRESSION.md`](./PROGRESSION.md)**
   - Calling Hevy OAuth, REST endpoints, or webhooks → **[`docs/HEVY_API_REFERENCE.md`](./docs/HEVY_API_REFERENCE.md)**

---

## 2. Non-Negotiable Engineering Guardrails

### 2.1 Dedicated Resource & Namespace Isolation (`rtr_*`)
All resources belonging to **ReelToRack** must stay strictly scoped to its dedicated service and storage namespace:

| Boundary | ReelToRack Configuration |
|---|---|
| **GitHub Repo** | `enigma30/reeltorack-hevy` |
| **Package Scope** | `@reeltorack/*` |
| **Cloud Run Service** | `reeltorack-hevy` (`gen-lang-client-0724125144`, `us-central1`) |
| **Firestore Prefix** | **`rtr_*`** (`rtr_users`, `rtr_hevy_tokens`, `rtr_gyms`, `rtr_routines`, `rtr_snapshots`, `rtr_webhooks`, `rtr_video_cache`, `rtr_usage`) |
| **LocalStorage Key** | **`reeltorack_hevy_state_v1`** |

- Never read from, write to, or deploy over any Cloud Run service or Firestore collection outside `reeltorack-hevy` and `rtr_*`.
- **Account Identity:** Use **Mitali Agarwal** (`mitali.agarwal30@gmail.com`) and GCP project `gen-lang-client-0724125144` for local git config (`git config user.name "Mitali Agarwal" && git config user.email "mitali.agarwal30@gmail.com"`), Cloud Run deployments, and ADC quota project.

### 2.2 Native Hevy Handoff Scope
ReelToRack is a **routine compiler, custom exercise studio, and post-workout progression agent**—not a live workout logger:
- Do **not** add live set-checkoff tables, live rest countdown timers, or a duplicate workout social feed inside ReelToRack.
- Every compilation flow pushes routines, custom exercises, form cues, and hardware-quantized weights into Hevy so the user trains natively inside the Hevy app (with background post-workout webhook progression via `PUT /v1/routines/{routineId}`).

### 2.3 Gemini API SDK & Model Rules (2026 Current Standard)
- **SDK:** Use `@google/genai` (`>= 3.8.0`) and `client.interactions.create(...)`. **NEVER** use the deprecated `@google/generative-ai` package or legacy `generateContent` wrappers.
- **Models:**
  - Default multimodal video & structured extraction model: **`gemini-4-hydrogen`** (1M context, fast multimodal + supports `processing: "agentic"`).
  - Escalation model for dense biomechanical ambiguity or complex multi-routine reasoning: **`gemini-4-neon`** or **`gemini-4-carbon`**.
  - **NEVER** use deprecated `gemini-2.5-*`, `gemini-2.0-*`, or `gemini-1.5-*` model IDs.
- **Video Processing Routing:**
  - Short clips (`<= 5 min`: YouTube Shorts, uploaded IG Reels/TikToks, 15s Gym Scans) → **Static mode** (default 1 FPS single-pass for lowest latency `~4–8s`).
  - Long videos (`> 5 min`: 10–30 min YouTube workout breakdowns) → **Agentic mode** (`{ type: "video", uri, processing: "agentic" }`, cutting video token usage by up to 88%).
- **Structured Output Schema:** Use the current Interactions API `response_format`:
  ```ts
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: TARGET_JSON_SCHEMA
  }
  ```

### 2.4 Deterministic Math & Hevy Data Integrity Rules
- **No LLM Arithmetic or Hallucinated IDs:** Gemini extracts structured intent (movement name, visual equipment, grip/angle, sets, rep range, rest, timestamped coaching cue). Deterministic TypeScript in `@reeltorack/compiler` and `@reeltorack/progression` handles:
  1. Matching against verified `ExerciseTemplate` IDs from `GET /v1/exercise_templates`.
  2. Validating custom exercise enums (`CustomExerciseType`, `EquipmentCategory`, `MuscleGroup`) and enforcing **Hevy Free-Tier Custom Exercise Cap Protection (`<= 7` custom templates)**.
  3. Converting user display units (`lb` or `kg`) to Hevy's required metric **`weight_kg`** (`1 lb = 0.45359237 kg`) quantized to real gym hardware increments.
  4. Saving an immutable backup snapshot (`rtr_snapshots`) before any `PUT /v1/routines/{routineId}` mutation so every change has **1-Tap Undo**.

### 2.5 Terminal & Commit Discipline
- **No Watch Processes in Agent Terminals:** Never leave `pnpm dev`, `vitest --watch`, or `tail -f` running. Run `pnpm test` (`vitest run`), `pnpm typecheck`, and `pnpm build:web` synchronously with bounded output.
- **Auto-Commit & Push:** Commit verified changes with clean conventional commits (`feat(compiler): ...`) under `mitali.agarwal30@gmail.com` (excluding `.env*` and secrets) and `git push`.

---

## 3. Mandatory End-of-Turn State Maintenance Protocol

Before finishing **any** work session that changes code, configuration, or architecture, update the repo state files in the same commit:

1. **`TODO.md`**: Mark `[ ]` → `[x]` for completed tasks and record the verification command run.
2. **`HANDOVER.md`**: Update **`Current Status Snapshot`**, **`Next Atomic Action`**, and prepend a concise entry to **`Session Log`**.
3. **`ARCHITECTURE.md` / `PROGRESSION.md` / `FEATURES.md`**: Keep documentation synchronized whenever interfaces, routes, or formulas evolve.
