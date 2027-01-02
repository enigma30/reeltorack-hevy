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
│           │   ├── page.tsx                         # 3-Tab Studio UI (Import · Routines · Gym + ⚙ Settings)
│           │   ├── share-target/route.ts            # PWA Share Sheet receiver (GET links + POST multipart video/*)
│           │   └── api/
│           │       ├── health/route.ts              # Cloud Run readiness & free-pool status check
│           │       ├── session/route.ts             # OAuth session, Cost-Shield counters & user state
│           │       ├── samples/route.ts             # Pre-parsed real public YouTube sample chip index
│           │       ├── drafts/[id]/route.ts         # Ephemeral one-time PWA shared video draft consumer
│           │       ├── gemini/validate-key/route.ts # Live client BYOK Google AI Studio key check
│           │       ├── video/extract/route.ts       # Cached + Dual-Key (BYOK / Free Pool / Text) video->Rack Sheet
│           │       ├── gyms/scan/route.ts           # Multi-photo (<=6) & video GymProfile scanner (422 non-gym guard)
│           │       ├── routines/compile/route.ts    # Deterministic re-compile (<10ms, $0) on GymProfile/toggle changes
│           │       ├── routines/plan/route.ts       # Deterministic gym-tailored split routine builder
│           │       ├── hevy/oauth/start/route.ts    # CSRF state cookie + redirect to hevy.com/oauth/authorize
│           │       ├── hevy/oauth/callback/route.ts # Code exchange at hevy.com/api/token -> rtr_hevy_tokens
│           │       ├── hevy/oauth/disconnect/route.ts
│           │       ├── hevy/folders/route.ts        # Create/ensure Hevy routine folder from Routines tab
│           │       ├── hevy/routines/adapt/route.ts # $0 deterministic gym-adaptation of an existing Hevy routine
│           │       ├── hevy/routines/sync/route.ts  # Folder check + POST custom templates + POST/PUT routines + snapshot
│           │       ├── hevy/routines/edit/route.ts  # Remove or reorder exercises in routine ("All" lock + 1-Tap Undo)
│           │       ├── hevy/routines/rename/route.ts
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

1. **Layer 1 — Unbilled Free-Tier Key Pool (`GEMINI_FREE_TIER_KEY`, `$0.00` Ceiling) + Automatic 10-Min Cooldown:** Runs the shared community pool on an unbilled Google AI Studio project key (`billingEnabled: False`, `$0.00` hard ceiling) and triggers a 10-minute cooldown automatically on HTTP `429`/`402`, falling back to deterministic chapters/captions/text parsing.
2. **Layer 2 — Global URL Deduplication Cache (`rtr_video_cache/{sha256}`) + Pre-Parsed Sample Fixtures:** Real public YouTube sample chips and previously extracted YouTube URLs serve in `<50ms` at `0` Gemini tokens while re-compiling deterministically for each user's custom `GymProfile`.
3. **Layer 3 — Client-Only BYOK (`x-gemini-key`) + Mode Toggle (`My key` · `Free pool` · `Off`):** Users can validate and use their own free Google AI Studio key (kept strictly on-device in `sessionStorage`/opt-in `localStorage` on Web or `SecureStore` on iOS/Android; never stored or logged server-side) or run in `Off` (`$0` deterministic text-only mode).
4. **Layer 4 — Hard Atomic Circuit Breaker (`@reeltorack/shared` & `@reeltorack/storage`):** Enforces `MAX_DAILY_SERVER_GEMINI_CALLS` (default `150/day`) and `MAX_DAILY_USER_EXTRACTIONS` (default `3/user/day`).
5. **Layer 5 — Media Size & Duration Bounds:** Shared server pool caps file uploads at `<= 25 MB` and YouTube videos at `<= 20 min` (while BYOK users run on their own key).
6. **Layer 6 — Hard Cloud Run Container Ceiling:** Deployed with `--min-instances=0 --max-instances=2 --memory=512Mi --cpu=1 --concurrency=40 --timeout=60s --cpu-throttling`.
