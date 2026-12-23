# ARCHITECTURE.md — System, Package, Data & API Blueprint

## 1. Architectural Principles

1. **AI-For-Perception, Deterministic-Code-For-Compilation:** Gemini 4 (`@google/genai >= 3.8.0`) handles multimodal video perception (identifying visual exercises, grip/angle, equipment, spoken/on-screen sets & reps, and coaching timestamps). Pure, unit-tested TypeScript packages validate every `exercise_template_id`, enum, equipment swap, `lb -> kg` quantization, and progression step.
2. **Dedicated Namespace Isolation (`rtr_*`):** Standalone monorepo (`@reeltorack/*`), standalone Cloud Run service (`reeltorack-hevy`), dedicated Firestore collection namespace (`rtr_*`), and dedicated browser storage key (`reeltorack_hevy_state_v1`).
3. **$0-First Cloud Run Scale-to-Zero:** Standalone Next.js 15 Node 22 runtime (`512Mi` memory, `--min-instances=0`, `--max-instances=2`, `--cpu-throttling`) deployed to GCP project `gen-lang-client-0724125144`.

---

## 2. Monorepo Directory & Package Layout

```text
reeltorack-hevy/
├── AGENTS.md                     # AI Agent boot contract & state maintenance rules
├── README.md                     # Product overview, pipeline diagram & quickstart
├── FEATURES.md                   # Prioritized P0/P1/P2 product & UX spec
├── ARCHITECTURE.md               # System architecture, schemas, API routes & Firestore model
├── PROGRESSION.md                # Deterministic matcher, gym-swap, quantization & progression math
├── TODO.md                       # Dependency-ordered, test-gated task list (T-000 .. T-022)
├── HANDOVER.md                   # Live session handover state & decision log
├── docs/
│   └── HEVY_API_REFERENCE.md     # Verified Hevy OpenAPI schemas, enums & live quirks
├── packages/
│   ├── shared/                   # Brand config, Zod schemas, Hevy enums, Cost-Shield & GymProfile types
│   ├── hevy-client/              # Typed Hevy OAuth2 + REST v1 client + plain-text/403 quirk handlers + HMAC verifier
│   ├── gemini-video/             # @google/genai (>=3.8.0) Interactions API: YouTube URI, Files API, Agentic (>5m) & Gym Scan
│   ├── compiler/                 # Native-First template matcher, Custom Exercise builder, Gym-Swap adapter, Hevy payload compiler
│   ├── progression/              # Hardware load quantizer (lb/kg), Increment-Aware Double Progression & Complex pacing
│   └── storage/                  # Encrypted rtr_* Cloud Firestore REST store + in-memory dev/test store
├── apps/
│   └── web/                      # Next.js 15 App Router UI + Installable PWA Share Target + Cloud Run API routes
│       ├── public/
│       │   ├── manifest.webmanifest
│       │   └── icon.svg
│       └── src/
│           ├── app/
│           │   ├── page.tsx                         # 3-Surface Studio UI (Reel->Routine, My Gyms, Progression)
│           │   ├── share-target/route.ts            # PWA Share Sheet receiver
│           │   └── api/
│           │       ├── health/route.ts              # Cloud Run readiness check
│           │       ├── session/route.ts             # OAuth session, Cost-Shield counters & user state
│           │       ├── video/extract/route.ts       # Cached + Quota-Guarded video->WorkoutBlueprint extraction
│           │       ├── gyms/scan/route.ts           # 15s Gym Video -> GymProfile extraction
│           │       ├── routines/compile/route.ts    # Deterministic re-compile (<10ms, $0) on GymProfile/toggle changes
│           │       ├── hevy/oauth/start/route.ts    # CSRF state cookie + redirect to hevy.com/oauth/authorize
│           │       ├── hevy/oauth/callback/route.ts # Code exchange at hevy.com/api/token -> rtr_hevy_tokens
│           │       ├── hevy/oauth/disconnect/route.ts
│           │       ├── hevy/routines/sync/route.ts  # Folder check + POST custom templates + POST /v1/routines + snapshot
│           │       ├── hevy/routines/undo/route.ts  # 1-Tap PUT /v1/routines/{id} restore from rtr_snapshots
│           │       └── hevy/webhook/                # HMAC Hevy-Signature verify + Double Progression + /simulate
│           ├── components/
│           └── lib/
├── mobile-expo/                  # Cross-platform Expo (React Native TypeScript) iOS & Android companion app
├── scripts/
│   └── deploy-cloudrun.sh        # Direct standalone deploy to gen-lang-client-0724125144 / reeltorack-hevy
├── Dockerfile
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── vitest.config.ts
```

---

## 3. Intermediate Representation (IR) & Core Zod Schemas (`@reeltorack/shared`)

Separating **Gemini Perception Output (`VideoWorkoutExtract`)** from **Compiled Hevy State (`CompiledRoutinePlan`)** makes switching gym profiles (`Commercial` -> `Hotel`) instantaneous (`<10ms` pure TypeScript re-compile—no second LLM call needed).

- **`VideoWorkoutExtract`:** Captures `sourcePlatform`, `videoTitle`, `routineTitle`, `estimatedMinutes`, and `movements[]` (`rawName`, `canonicalAliases`, `timestampStartSec`, `isChainedComplex`, `complexPhases`, `movementPattern`, `resistanceProfile`, `exerciseType`, `requiredEquipmentCategory`, `specificHardwareTag`, `primaryMuscle`, `secondaryMuscles`, `restSeconds`, `warmupSets`, `workingSets`, `repRange`, `coachingCue`).
- **`GymProfile`:** Captures `unitSystem` (`lb` | `kg`), `availableCategories`, `specificHardware` booleans (`barbell_olympic`, `ez_curl_bar`, `dual_adjustable_cable`, `hack_or_pendulum_squat`, etc.), and `increments` (`dumbbellMax`, `dumbbellStep`, `cableStackStep`, `cableHasAddOnMicroWeight`, `barbellMinPlatePair`, `machineStackStep`).

---

## 4. Gemini 4 Multimodal & Agentic Video Architecture (`@reeltorack/gemini-video`)

All calls use `@google/genai` (`>= 3.8.0`) `client.interactions.create(...)`:

1. **YouTube URL Normalization & Routing:**
   - Normalizes `youtu.be/<id>`, `youtube.com/shorts/<id>`, and `m.youtube.com/watch?v=<id>` to `https://www.youtube.com/watch?v=<id>`.
   - Fetches lightweight YouTube oEmbed metadata (`title`, `author_name`, `thumbnail_url`).
   - **Processing Mode Selection:**
     - YouTube Shorts (`/shorts/`): omits `processing` (uses default **Static 1-FPS** single-pass for `4–8s` turnaround).
     - Full `/watch` videos: passes `processing: "agentic"` on the video input block so `gemini-4-hydrogen` dynamically navigates transcript + keyframes, cutting video token consumption by up to 88%.
2. **Instagram Reel / TikTok / Uploaded Clip Pipeline:**
   - **URL Paste Tier:** Probes public OpenGraph metadata (`3.5s` timeout) and hands off cleanly to `{ status: "NEEDS_CLIP_UPLOAD" }` with pre-filled caption context when direct datacenter media retrieval is login-walled.
   - **Direct File Upload Tier:** Uploads MP4/MOV/WebM clips via `ai.files.upload`, polls `ai.files.get` until `ACTIVE`, runs structured extraction, and deletes temporary local + remote files in `finally`.

---

## 5. Firestore Persistence & Security Architecture (`rtr_*`)

All server-side persistence uses Cloud Firestore in `gen-lang-client-0724125144` under the exclusive **`rtr_`** collection prefix:

| Collection | Document Key | Contents & Purpose |
|---|---|---|
| `rtr_hevy_tokens` | `{hevyUserId}` | AES-256-GCM encrypted `accessToken`, `refreshToken`, `expiresAtMs`, `username`, `profilePic`, `reeltorackFolderId`, `updatedAtIso`. **Never returned to browser.** |
| `rtr_users` | `{hevyUserId}` | User preferences and active `gymProfileId`. |
| `rtr_gyms` | `{ownerId}_{gymId}` | Saved `GymProfile` objects (`specificHardware`, `increments`, `scanNotes`). |
| `rtr_routines` | `{hevyRoutineId}` | Managed routine metadata: `hevyUserId`, `gymProfileId`, per-exercise `ExerciseProgressionRule`, `sourceUrl`. |
| `rtr_snapshots` | `{snapshotId}` | Pre-mutation backup of Hevy `Routine` JSON + reason (`initial_sync`, `gym_swap`, `webhook_progression`) enabling **1-Tap Undo**. |
| `rtr_webhooks` | `{workoutId}` | Idempotency log + progression diff receipt for `workout.created` events. |
| `rtr_video_cache` | `{sha256UrlHash}` | Global deduplicated `VideoWorkoutExtract` cache so popular YouTube workouts only call Gemini **once** (`$0` repeat cost). |
| `rtr_usage` | `{YYYY-MM-DD}` | Atomic daily global & per-Hevy-user Gemini extraction counter & hard cost circuit-breaker. |

---

## 6. Six-Layer Public Traffic Quota & Cost-Shield Architecture

To prevent unexpected Gemini API or Cloud Run charges during public traffic spikes:

1. **Layer 1 — Unbilled Free-Tier Key Option (or Hard GCP API Quota Cap):** Supports running `GEMINI_API_KEY` from an unbilled Google AI Studio project (`$0.00` ceiling) or hard daily request quotas in GCP IAM Quotas.
2. **Layer 2 — Global URL Deduplication Cache (`rtr_video_cache/{sha256}`):** Normalized YouTube URLs extracted once serve all subsequent users in `<50ms` at `0` Gemini tokens while re-compiling deterministically for each user's custom `GymProfile`.
3. **Layer 3 — OAuth-Gated Live Extraction + 1-Click BYOK:** Anonymous visitors can explore the 3 pre-loaded Sample Workouts & Gym Re-Compiler at `$0`. Uncached live Gemini calls on the shared server key require an authenticated Hevy OAuth session (or an optional user-supplied BYOK `x-gemini-key` kept strictly in browser `sessionStorage`).
4. **Layer 4 — Hard Atomic Circuit Breaker (`@reeltorack/shared` & `@reeltorack/storage`):** Enforces `MAX_DAILY_SERVER_GEMINI_CALLS` (default `150/day`) and `MAX_DAILY_USER_EXTRACTIONS` (default `3/user/day`).
5. **Layer 5 — Media Size & Duration Bounds:** Shared server pool caps file uploads at `<= 25 MB` and YouTube videos at `<= 20 min` (while BYOK users run on their own key).
6. **Layer 6 — Hard Cloud Run Container Ceiling:** Deployed with `--min-instances=0 --max-instances=2 --memory=512Mi --cpu=1 --concurrency=40 --timeout=60s --cpu-throttling`.
