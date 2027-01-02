# TODO.md — Dependency-Ordered, Test-Gated Execution Backlog

> **Agent Execution Rules (`AGENTS.md`):**
> - Work strictly in dependency order.
> - Never mark a task `[x]` until its **Verification Command** exits `0`.
> - Update `HANDOVER.md` alongside every completed task or batch.

---

## Legend
- `[ ]` Pending · `[~]` In Progress · `[x]` Verified & Complete · `[!]` Blocked (see `HANDOVER.md`)

---

## Phase 0 — Research, Architecture & AI-Native Blueprint
- [x] **`T-000` Author AI-Native Repository Documentation Spine**
  - **Files:** `AGENTS.md`, `README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `PROGRESSION.md`, `docs/HEVY_API_REFERENCE.md`, `TODO.md`, `HANDOVER.md`
  - **Acceptance:** Verified Hevy OpenAPI schemas/quirks, Gemini 4 Interactions API (`@google/genai >= 3.8.0` + `processing: "agentic"`), `rtr_*` namespace isolation, and deterministic progression math documented.

---

## Phase 1 — Monorepo Foundation, Brand Config & Shared Zod Schemas
- [x] **`T-001` Initialize Git Repo & `pnpm` Workspace Monorepo**
  - **Files:** `.gitignore`, `.env.example`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`
  - **Verified:** `pnpm install && pnpm typecheck` (`0` errors)
- [x] **`T-002` Implement `@reeltorack/shared` Schemas, Brand Config, Cost-Shield & Gym Presets**
  - **Files:** `packages/shared/src/{brand.ts,hevy-schemas.ts,workout-ir.ts,gym-presets.ts,cost-guard.ts,index.ts}`, `packages/shared/test/schemas.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`6/6` Vitest tests passed)

---

## Phase 2 — Deterministic Compiler, Progression Math & Hevy Client (`100%` Unit Tested)
- [x] **`T-003` Build Curated Canonical Hevy Catalog & Native-First Matcher (`@reeltorack/compiler`)**
  - **Files:** `packages/compiler/src/{catalog-seed.ts,matcher.ts}`, `packages/compiler/test/compiler.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`compiler.test.ts` passed)
- [x] **`T-004` Build Biomechanical Gym-Swap Engine & Free-Tier 7-Slot Guard (`@reeltorack/compiler`)**
  - **Files:** `packages/compiler/src/{gym-adapter.ts,routine-compiler.ts,index.ts}`, `packages/compiler/test/compiler.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`compiler.test.ts` passed)
- [x] **`T-005` Build Hardware Load Quantizer & Webhook Double Progression Engine (`@reeltorack/progression`)**
  - **Files:** `packages/progression/src/{quantizer.ts,double-progression.ts,index.ts}`, `packages/progression/test/progression.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`progression.test.ts` passed)
- [x] **`T-006` Build Typed Hevy OAuth2, REST v1 & Quirk-Resilient SDK (`@reeltorack/hevy-client`)**
  - **Files:** `packages/hevy-client/src/{oauth.ts,client.ts,webhook-verify.ts,index.ts}`, `packages/hevy-client/test/hevy-client.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`hevy-client.test.ts` passed)
- [x] **`T-007` Build Isolated `rtr_*` Storage, Global URL Video Cache & Cost-Shield Counter (`@reeltorack/storage`)**
  - **Files:** `packages/storage/src/{crypto.ts,store.ts,index.ts}`, `packages/storage/test/storage.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`storage.test.ts` passed)

---

## Phase 3 — Gemini 4 Multimodal & Agentic Video Engine (`@reeltorack/gemini-video`)
- [x] **`T-008` Implement YouTube Direct URI + Static/Agentic Workout Extractor**
  - **Files:** `packages/gemini-video/src/{url-parser.ts,workout-extractor.ts}`, `packages/gemini-video/test/gemini-video.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck` (`gemini-video.test.ts` passed against `@google/genai@3.12.0`)
- [x] **`T-009` Implement Social Metadata Probe + Gemini Files API Uploader + 15s Gym Video Scanner**
  - **Files:** `packages/gemini-video/src/{social-ingest.ts,gym-scanner.ts,demo-fixtures.ts,index.ts}`, `packages/gemini-video/test/gemini-video.test.ts`
  - **Verified:** `pnpm test && pnpm typecheck`

---

## Phase 4 — Next.js 15 Backend API Routes, OAuth, PWA Share Target & Webhooks
- [x] **`T-010` Scaffold `apps/web` Next.js 15 Standalone App & Health/Session Plumbing**
  - **Files:** `apps/web/{package.json,next.config.ts,tsconfig.json}`, `apps/web/src/lib/server-env.ts`, `apps/web/src/app/api/{health,session}/route.ts`
  - **Verified:** `pnpm typecheck && pnpm build:web` + HTTP `GET /api/health` (`200 OK`)
- [x] **`T-011` Implement Video Extraction, Gym Scan & Instant Re-Compile API Routes**
  - **Files:** `apps/web/src/app/api/video/extract/route.ts`, `apps/web/src/app/api/gyms/scan/route.ts`, `apps/web/src/app/api/routines/compile/route.ts`
  - **Verified:** `apps/web/test/api-routes.test.ts` (`200 OK`)
- [x] **`T-012` Implement Hevy OAuth2 Flow, Routine Sync (with 403 Fallback) & 1-Tap Undo Routes**
  - **Files:** `apps/web/src/app/api/hevy/oauth/{start,callback,disconnect}/route.ts`, `apps/web/src/app/api/hevy/routines/{sync,undo}/route.ts`
  - **Verified:** `pnpm typecheck && pnpm build:web` (`0` errors)
- [x] **`T-013` Implement HMAC-Verified Hevy Webhook & Interactive Webhook Simulator Route**
  - **Files:** `apps/web/src/app/api/hevy/webhook/route.ts`, `apps/web/src/app/api/hevy/webhook/simulate/route.ts`
  - **Verified:** `apps/web/test/api-routes.test.ts` (`200 OK`)
- [x] **`T-014` Add Installable Mobile PWA Manifest & `share_target` Route**
  - **Files:** `apps/web/public/{manifest.webmanifest,icon.svg}`, `apps/web/src/app/share-target/route.ts`
  - **Verified:** `pnpm build:web` (`17/17` Next.js 15 routes built)

---

## Phase 5 — Athletic Studio UI, Sample Workouts & Cross-Platform Mobile
- [x] **`T-015` Design System & Top Telemetry Header (`Gym Profile Pill` · `Quota/BYOK` · `Connect Hevy`)**
  - **Files:** `apps/web/src/app/{layout.tsx,globals.css}`, `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm build:web`
- [x] **`T-016` Build Surface 1: `Reel -> Routine Studio` & Interactive Blueprint Diff Editor**
  - **Files:** `apps/web/src/app/page.tsx`, `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm build:web`
- [x] **`T-017` Build Surface 2: `My Gyms & 15s Video Scanner`**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm build:web`
- [x] **`T-018` Build Surface 3: `Webhook Progression & Snapshot Undo`**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm build:web`
- [x] **`T-018b` Upgrade & Verify Cross-Platform Expo SDK 58 iOS & Android App (`mobile-expo`)**
  - **Files:** `mobile-expo/{package.json,app.json,eas.json,tsconfig.json,index.js,App.tsx,assets/icon.png}`
  - **Verified:** `cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor` (`20/20` checks passed) + live Android 14 AVD (`sfsg_api34` / `emulator-5554`) end-to-end CUJ verification against production Cloud Run.

---

## Phase 6 — Cloud Run Deployment & Live Production Verification
- [x] **`T-019` Author Multi-Stage Cloud Run `Dockerfile` & `scripts/deploy-cloudrun.sh`**
  - **Files:** `Dockerfile`, `.dockerignore`, `scripts/deploy-cloudrun.sh`
  - **Verified:** `pnpm build:web && bash -n scripts/deploy-cloudrun.sh`
- [x] **`T-020` Create Public GitHub Repo, Configure CI & Deploy Live Cloud Run Service**
  - **Verified:** Public repo live at `https://github.com/enigma30/reeltorack-hevy`; Cloud Run service live at `https://reeltorack-hevy-544992690643.us-central1.run.app` (`26/26` automated tests passing).
- [x] **`T-021` Bind Hevy OAuth Credentials & Verify Live OAuth Redirects**
  - **Verified:** `GET /api/health` (`hevyOauthConfigured: true`) and `GET /api/hevy/oauth/start` (`307 -> https://hevy.com/oauth/authorize`) verified on live `.run.app` domain.
- [x] **`T-022` Add Production Redirect/Webhook URLs in Hevy Portal & Verify Live Routine Sync CUJs**
  - **Verified:** Production OAuth callback (`/api/hevy/oauth/callback`), custom exercise minting (`BB DL -> H.Clean -> OHP`, `Katana Cable Tricep Extension`), native matching (`Kettlebell Around the World`), and live routine `Append` / `Replace` / `1-Tap Undo` verified end-to-end on Cloud Run (`31/31` automated tests passing).

---

## Phase 7 — v1.2 Hero-Flow Polish, Dual AI Key Strategy & Multi-Photo Gym Scanner (`T-028`..`T-041`)

- [x] **`T-028` Rename `Workout` → `Import`, First-Run Tip Strip & `Replay tips` in `⚙`**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm typecheck && pnpm build:web && (cd mobile-expo && npm run typecheck)`
- [x] **`T-029` Dual Gemini Key Resolver (`My key` · `Free pool` · `Off`) + 10-Min `429` Cooldown + Unbilled Free-Tier Key**
  - **Files:** `apps/web/src/lib/gemini-key.ts`, `packages/shared/src/cost-guard.ts`, `apps/web/src/app/api/{video/extract,gyms/scan,health,session}/route.ts`, `.env.example`
  - **Verified:** `pnpm test` (`resolveGeminiKey` & cooldown tests passed)
- [x] **`T-030` Live Key Validator (`POST /api/gemini/validate-key`) & `⚙` AI Key Controls (`Check` / `Clear` / `Remember`)**
  - **Files:** `apps/web/src/app/api/gemini/validate-key/route.ts`, `packages/gemini-video/src/workout-extractor.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`validateGeminiApiKeyLive` & route tests passed)
- [x] **`T-031` Visible `aiSource` Provenance Badge (`AI · your key` / `AI · free pool` / `Cached sample` / `Parsed from text`)**
  - **Files:** `packages/shared/src/workout-ir.ts`, `apps/web/src/app/api/{video/extract,routines/plan,gyms/scan}/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test`
- [x] **`T-032` Pre-Parsed Real Public YouTube Sample Chips (`GET /api/samples` & `<15ms` `sample_cache`)**
  - **Files:** `packages/gemini-video/src/demo-fixtures.ts`, `apps/web/src/app/api/{samples,video/extract}/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`cached: true`, `aiSource: "sample_cache"`)
- [x] **`T-033` Extraction `confidence` + `supersetGroup`, Low-Confidence `?` Marker & Superset `┃` Brackets**
  - **Files:** `packages/shared/src/workout-ir.ts`, `packages/gemini-video/src/{workout-extractor.ts,metadata-fallback.ts}`, `packages/compiler/src/routine-compiler.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`compiler.test.ts` passed)
- [x] **`T-034` Custom Exercise Preview Card, 7-Slot Counter & Existing-Custom Reuse Detection**
  - **Files:** `packages/compiler/src/routine-compiler.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`reusesExistingCustom` & 7-slot cap tests passed)
- [x] **`T-035` Instant Gym Switcher Pill on Rack Sheet Header (`My Gym ▾`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm build:web` + iOS/Android simulator verification
- [x] **`T-036` Simplified 2-Option `Save to Hevy` Sheet (`Replace` on 4-Routine Cap) & Idempotent Custom Minting**
  - **Files:** `apps/web/src/app/api/hevy/routines/sync/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`createdExercises` & `"All"` protection verified)
- [x] **`T-037` Instagram Reel / TikTok 2-Button Rescue Strip (`Pick saved video` · `Paste caption`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm build:web`
- [x] **`T-038` PWA Multipart `share_target` Video File Intake & Ephemeral Share Drafts (`/?draft=<id>`)**
  - **Files:** `apps/web/public/manifest.webmanifest`, `apps/web/src/lib/share-drafts.ts`, `apps/web/src/app/share-target/route.ts`, `apps/web/src/app/api/drafts/[id]/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm test` (`share-target` & `/api/drafts/[id]` tests passed)
- [x] **`T-039` Android `SEND video/*` & `VIEW video/*` Share Intake**
  - **Files:** `mobile-expo/app.json`, `mobile-expo/App.tsx`
  - **Verified:** `cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor` (`20/20`)
- [x] **`T-040` Multi-Photo (`<= 6`) Gym Equipment Scanner with `isGymEnvironment` `422` Guard & Review-Before-Save Diff**
  - **Files:** `packages/gemini-video/src/gym-scanner.ts`, `apps/web/src/app/api/gyms/scan/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`, `mobile-expo/app.json`
  - **Verified:** `pnpm test` (`NotAGymEnvironmentError` bedroom rejection + valid hotel photo scan passed)
- [x] **`T-041` Synchronize Privacy Policy, Repo Docs, Cloud Run Deploy & Signed Android `.aab` (`versionCode: 9`)**
  - **Files:** `apps/web/src/app/privacy/page.tsx`, `TODO.md`, `HANDOVER.md`, `FEATURES.md`, `ARCHITECTURE.md`
  - **Verified:** `pnpm typecheck && pnpm test && pnpm build:web`
- [x] **`T-042` Interactive 4-Step `Setup & Guide` in `⚙`, Pre-Save Summary, Mobile OAuth Draft Continuity & Onboarding Playbook (`versionCode: 10`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `apps/web/src/app/globals.css`, `apps/web/test/api-routes.test.ts`, `mobile-expo/App.tsx`, `mobile-expo/app.json`, `docs/ONBOARDING_AND_CUJS.md`, `README.md`, `FEATURES.md`
  - **Verified:** `pnpm -r typecheck && pnpm test && pnpm build:web && (cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor)` (`52/52` Vitest tests, `20/20` `expo-doctor`)

---

## Phase 8 — v1.3 State Honesty, First-Run Gym Value, Setup Accuracy & Save Safety (`T-043`..`T-057`)

- [x] **`T-043` Post-Save `✓ Saved to Hevy` State, Duplicate-Save Guard (`Save again as copy…`) & `Start new import`**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `apps/web/src/app/globals.css`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`cuj-state.test.ts`) + live Web/iOS/Android verification
- [x] **`T-044` Scoped Mobile Draft Restoration (OAuth Return or `< 30 min` Unsaved Only)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `mobile-expo/App.tsx`, `apps/web/src/components/ReelToRackStudio.tsx`
  - **Verified:** `pnpm test` (`shouldRestorePersistedDraft`)
- [x] **`T-045` Web & Mobile Request `Cancel` + `95s` Timeout Fallback**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm build:web` + simulator verification
- [x] **`T-046` Staged Multimodal Progress Messages (`Reading video…` → `Matching Hevy exercises…` → `Adapting to your gym…`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`getImportStageLabel`)
- [x] **`T-047` One-Tap First-Import Gym Preset Strip (`Commercial · Hotel · Home · Office` + `lb`/`kg`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` + live Web/iOS/Android verification
- [x] **`T-048` Expandable Gym Adaptation Summary Row (`⇄ Adapted for Hotel Gym · 3 changes ▾`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`summarizeGymAdaptations`)
- [x] **`T-049` Plain-Language Active Gym Station Chip (`Hotel Gym · 4 of 16 stations`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`formatGymStationsChip`)
- [x] **`T-050` Accurate 4-Step `Setup & Guide` Checkmarks (`resolveSetupChecklist`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (6-state matrix)
- [x] **`T-051` Boot Self-Repair for Empty `My key` Mode (`repairAiKeyModeOnBoot`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test`
- [x] **`T-052` Settings & Guide Polish (`Settings` Unified Header, `X of 4 done`, `44px` Targets, Non-Closing `Replay tips`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `apps/web/src/app/globals.css`, `mobile-expo/App.tsx`
  - **Verified:** Live Web/iOS/Android inspection
- [x] **`T-053` Cap-Aware Pre-Flight Save Summary (`7/7` Custom Overflow, `4/4` Free Routine Cap & `150`-Set Guard)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`buildSavePreflightSummary`)
- [x] **`T-054` Actionable Error Recovery (`Reconnect Hevy`, `Retry`, `Use my key`, `Paste text`) & `401 HEVY_AUTH_EXPIRED`**
  - **Files:** `packages/shared/src/cuj-state.ts`, `apps/web/src/app/api/hevy/routines/{sync,rename,undo}/route.ts`, `apps/web/test/api-routes.test.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`mapErrorToRecoveryAction` + `api-routes.test.ts`)
- [x] **`T-055` Offline Banner & Local Offline Sample / `Build Plan` Compiler Fallback**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`buildOfflineWorkoutFallback`)
- [x] **`T-056` Plain-Language User-Facing Copy (`Workout preview`, `Shared (free)`, `AI access`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `grep` audit (`0` user-facing occurrences of `"Rack Sheet"`, `"Free pool"`, or `"off"` station counts)
- [x] **`T-057` First-Run Locale Unit Inference (`lb` vs `kg`), Synchronized Docs & Signed `.aab` (`versionCode: 11`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `mobile-expo/app.json`, `docs/ONBOARDING_AND_CUJS.md`, `FEATURES.md`, `HANDOVER.md`
  - **Verified:** `pnpm -r typecheck && pnpm test && pnpm build:web && (cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor)`
- [x] **`T-058` v1.3.1 Post-Audit Lifecycle, Offline Recompile, Platform-Honest Step 4 & Per-Slot `Keep original` Override (`versionCode: 12`)**
  - **Files:** `packages/shared/src/cuj-state.ts`, `packages/shared/test/cuj-state.test.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`, `mobile-expo/app.json`
  - **Verified:** `pnpm -r typecheck && pnpm test && pnpm build:web && (cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor)` (`61/61` Vitest tests, `20/20` `expo-doctor`, Cloud Run `reeltorack-hevy-00023-plh`, iPhone 18 Pro + Android 14 simulator verification)
- [x] **`T-059` `$0` Deterministic Exercise Alternatives (`⇄ Swap`) & Inline `"No [Equipment] at [Gym]"` Toggle**
  - **Files:** `packages/shared/src/cuj-state.ts`, `packages/shared/test/cuj-state.test.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`recommendGymExerciseAlternatives` & `resolveMovementHardwareDisableOption`)
- [x] **`T-060` Full Routine & Folder Management on `Routines` Tab (`+ Folder`, Expandable Exercises, `Remove` + Undo, `+ Add reel` Pre-Targeting)**
  - **Files:** `apps/web/src/app/api/session/route.ts`, `apps/web/src/app/api/hevy/folders/route.ts`, `apps/web/src/app/api/hevy/routines/edit/route.ts`, `apps/web/test/api-routes.test.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`63/63` Vitest tests) + `pnpm build:web` (`24/24` routes)
- [x] **`T-061` Regular-Gym vs. Different-Gym First-Run Onboarding Parity (`Gym` Tab Presets + Style/Equipment Guidance & `versionCode: 13`)**
  - **Files:** `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`, `mobile-expo/app.json`, `FEATURES.md`, `ARCHITECTURE.md`, `docs/ONBOARDING_AND_CUJS.md`, `HANDOVER.md`
  - **Verified:** `pnpm -r typecheck && pnpm test && pnpm build:web && (cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor)`
- [x] **`T-062` Clickable YouTube Timestamp Deep-Links (`youtu.be/<id>?t=<sec>`) in Hevy Notes & Shareable `/?v=<id>` Preview Links**
  - **Files:** `packages/compiler/src/routine-compiler.ts`, `packages/compiler/test/compiler.test.ts`, `packages/shared/src/cuj-state.ts`, `mobile-expo/cujState.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` (`buildYoutubeTimestampDeepLink` & `extractYoutubeVideoId`)
- [x] **`T-063` 1-Tap `"⇄ Adapt"` Existing Hevy Routines to Active Gym (`POST /api/hevy/routines/adapt`, `$0` Deterministic)**
  - **Files:** `apps/web/src/app/api/hevy/routines/adapt/route.ts`, `apps/web/test/api-routes.test.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`
  - **Verified:** `pnpm test` + `pnpm build:web` (`25/25` routes)
- [x] **`T-064` `↑` / `↓` Exercise Reordering on Workout Preview & Existing Hevy Routines + Lifter-Native Store/README Copy (`versionCode: 14`)**
  - **Files:** `apps/web/src/app/api/hevy/routines/edit/route.ts`, `apps/web/src/components/ReelToRackStudio.tsx`, `mobile-expo/App.tsx`, `mobile-expo/app.json`, `mobile-expo/store.config.json`, `packages/shared/src/brand.ts`, `apps/web/src/app/layout.tsx`, `README.md`
  - **Verified:** `pnpm -r typecheck && pnpm test && pnpm build:web && (cd mobile-expo && npm run typecheck && npx @expo/agent-cli doctor)` (`65/65` Vitest tests, `20/20` `expo-doctor`)

---

## Phase 9 — Future Iterations (v2 Backlog)

- [ ] **`T-023` Live Post-Workout Webhook Progression Feed (`Activity` Tab v2)**
  - Re-introduce an opt-in Activity feed once real `workout.created` Hevy webhook volume is active (displaying 10-lb stack rep-bridge milestones and 1-tap rollback without synthetic simulation buttons).
- [ ] **`T-025` Visual Routine Version-History & Diff Timeline UI**
  - Expose a visual diff viewer over stored `rtr_snapshots` backups (pre-`PUT` safety snapshots remain active automatically in the backend and via immediate post-save Undo toast).
- [ ] **`T-026` Chained-Complex Mechanical Tonnage Analytics & Workout Feed Cards**
  - Track multi-lift complex tonnage over time and optionally attach clean summary graphics via `POST /v1/workouts/{workoutId}/images`.
- [ ] **`T-027` AI-Driven Goal/History Routine Creation, Weekly Insights & iOS Share Extension**
  - Compute per-muscle recovery readiness and weekly volume insights from `GET /v1/workouts` history, plus add a native iOS Share Extension target for direct video sharing from iOS Photos/Instagram.
