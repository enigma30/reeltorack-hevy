# HANDOVER.md — Live Agent Session Continuity & State Register

> **For Incoming Engineers & AI Agents:** Read this file FIRST (`AGENTS.md` Section 1). Update it at the end of every session so the next contributor knows the exact repository and deployment state immediately.

---

## 1. Current Status Snapshot

- **Last Updated:** `2027-01-01T23:38:00-08:00`
- **Active Phase:** **Production Live v1.5 (`T-000`..`T-064`: Clickable `youtu.be/<id>?t=<sec>` Form Deep-Links in Hevy Notes, 1-Tap `⇄ Adapt` for Existing Hevy Routines, `↑`/`↓` Exercise Reordering, Shareable `/?v=<id>` Preview Links & Lifter-Native Store/README Copy)**
- **Live Cloud Run URL:** `https://reeltorack-hevy-544992690643.us-central1.run.app` (`revision reeltorack-hevy-00026`)
- **EAS Project:** `@another-engineer/reeltorack-hevy` (`8e5a041a-7906-4650-8420-2051ea67100d`)
- **Public GitHub Repo:** `https://github.com/enigma30/reeltorack-hevy`
- **Next Atomic Action:** Request removal of Hevy's 10-account OAuth development cap in `developers.hevy.com/apps`, upload signed `.aab` (`versionCode: 14`, `dist-android/reeltorack-hevy-1.0.0-vc14.aab`) to Google Play Testing, and publish launch posts.

---

## 2. Locked Product & Technical Decisions

1. **Product Value Hierarchy:**
   - **Primary Hero (70%):** **Workout Video / Reel / YouTube -> Playable Hevy Routine** (extracts exercises, sets, rep ranges, supersets, rest timers, and timestamped form cues injected straight into Hevy exercise `notes`).
   - **Secondary Multiplier (30%):** **Smart Custom Exercises (`POST /v1/exercise_templates`) + "My Gym" Adaptation** (Native-First matching against Hevy's 400+ templates; Gap-Only custom exercise minting with 7-slot Free-tier protection; adaptation to user's `GymProfile` populated via 1-tap presets or a 15-second Gym Video Scan; and post-workout Webhook Double Progression across 10-lb stack / 5-lb DB jumps).
2. **Native Hevy Handoff:** Zero in-app workout set-logger, zero rest timer, zero duplicate social feed. Routines sync directly to the user's `[ReelToRack]` folder in Hevy.
3. **2026 Gemini 4 Video Architecture:**
   - SDK: `@google/genai >= 3.8.0` Interactions API (`client.interactions.create`).
   - Short videos (`<= 5 min`: YouTube Shorts, uploaded clips, 15s Gym Scans) -> `gemini-4-hydrogen` Static 1-FPS mode.
   - Long videos (`> 5 min`: full YouTube breakdowns) -> `gemini-4-hydrogen` with `processing: "agentic"` timeline navigation (up to 88% lower video token cost).
   - Social media login-wall resilience -> `3.5s` public metadata probe + seamless File Upload / Mobile PWA `share_target` clip upload via Gemini Files API + 3 pre-loaded interactive Sample Workouts.
4. **Dedicated Namespace Isolation:**
   - Firestore prefix **`rtr_*`**, localStorage key **`reeltorack_hevy_state_v1`**, and Cloud Run service **`reeltorack-hevy`** (`gen-lang-client-0724125144`, `us-central1`).

---

## 3. Environment Variables Checklist (`.env.example` Blueprint)

```dotenv
GOOGLE_CLOUD_PROJECT=gen-lang-client-0724125144
FIRESTORE_PREFIX=rtr_
GEMINI_FREE_TIER_KEY=
GEMINI_MODEL_DEFAULT=gemini-4-hydrogen
MAX_DAILY_SERVER_GEMINI_CALLS=150
MAX_DAILY_USER_EXTRACTIONS=3
MAX_UPLOAD_VIDEO_MB=25
MAX_SERVER_YOUTUBE_DURATION_SEC=1200
ACCESS_PASS_CODE=
HEVY_CLIENT_ID=
HEVY_CLIENT_SECRET=
HEVY_REDIRECT_URI=http://localhost:3000/api/hevy/oauth/callback
HEVY_WEBHOOK_SECRET=
HEVY_DEV_API_KEY=
TOKEN_ENCRYPTION_KEY=
```

---

## 4. Session Log (Newest First)

### `2027-01-01 23:38 PST` — Session #23 (v1.5 Clickable YouTube Form Deep-Links in Hevy Notes, 1-Tap `⇄ Adapt` for Existing Hevy Routines, `↑`/`↓` Reordering, Shareable `/?v=<id>` Links & Lifter-Native Copy)
- Shipped `T-062`..`T-064` across `@reeltorack/compiler`, `@reeltorack/shared`, Next.js API routes + Web/PWA (`apps/web`), Native iOS/Android (`mobile-expo`, `versionCode: 14`), and store/README documentation:
  1. **Clickable YouTube Timestamp Form Links & Shareable `/?v=<id>` Previews (`T-062`):** Added `buildYoutubeTimestampDeepLink` in `@reeltorack/compiler` so pinned Hevy exercise notes include tappable `https://youtu.be/<id>?t=<sec>` links alongside `🎥 MM:SS` cues, plus `/?v=<11-char-id>` URL intake and a 1-tap `Share` link copier on Workout previews (`$0` cached loads).
  2. **1-Tap `"⇄ Adapt"` on Existing Hevy Routines (`T-063`):** Added `POST /api/hevy/routines/adapt` (`$0`, `<20ms`, zero AI calls, `"All"` protected) and a `⇄ Adapt` button on every editable routine in `Routines` so users traveling to a Hotel or Home gym can adapt any existing Hevy routine without needing a video.
  3. **`↑` / `↓` Exercise Reordering & Lifter-Native Copy (`T-064`):** Added index-preserving `↑ Up` / `↓ Down` slot reordering on Workout previews and `moveFromIndex`/`moveToIndex` reordering inside `POST /api/hevy/routines/edit` (with 1-Tap Undo), and refreshed `BRAND.tagline`, `layout.tsx`, `store.config.json`, and `README.md` with clean, buzzword-free lifter copy (`65/65` Vitest tests, `25/25` Next.js routes, `20/20` `expo-doctor`).

### `2027-01-01 10:48 PST` — Session #22 (v1.4 `$0` Exercise Alternatives `⇄ Swap`, Inline Equipment Disable, Routine/Folder Studio & Regular/Different Gym Onboarding)
- Shipped `T-059`..`T-061` across `@reeltorack/shared`, Next.js API routes + Web/PWA (`apps/web`), and Native iOS/Android (`mobile-expo`, `versionCode: 13`):
  1. **`$0` Deterministic Exercise Alternatives (`⇄ Swap`) & Inline `"No [Equipment] at [Gym]"` (`T-059`):** Added `recommendGymExerciseAlternatives` (`<1ms`, `$0`, zero AI tokens, works offline, covers all movement patterns + chained complexes) and `resolveMovementHardwareDisableOption` / `applyDisableHardwareToGym` inside every expanded exercise row so Regular Gym and Travel/Hotel Gym users can swap individual exercises ("not my style" / station busy) or disable missing gear in 1 tap right on the Workout preview.
  2. **Primary Routine & Folder Modification Workspace on `Routines` (`T-060`):** Enriched `/api/session` with per-routine exercise summaries, added `POST /api/hevy/folders` (`+ Folder` inline creation & folder filtering on `Routines`), added `POST /api/hevy/routines/edit` (expand any routine to view exercises and `Remove` exercises with `"All"` protection + **1-Tap `Undo`** snapshot), and added `+ Add reel` pre-targeting (`Adding exercises to [Routine] ×`).
  3. **Regular-Gym vs. Different-Gym Onboarding Parity (`T-061`):** Added quick 1-tap preset chips (`Commercial · Hotel · Home · Office`) directly on `Gym` before first confirmation alongside `"EQUIPMENT · TAP TO MARK UNAVAILABLE OR NOT YOUR STYLE"` (`63/63` Vitest tests, `20/20` `expo-doctor`).

### `2027-01-01 02:56 PST` — Session #21 (v1.3.1 Post-Audit CUJ Hardening: Boot Guard, Offline Recompile, Platform-Honest Step 4 & Per-Slot `Keep original`)
- Audited every Onboarding (`O-01`..`O-05`), Core (`C-01`..`C-08`), and Edge-Case CUJ across Web/PWA (`apps/web`), Native iOS/Android (`mobile-expo`), and API routes, and resolved 6 subtle post-v1.3 lifecycle corners (`T-058`, `versionCode: 12`):
  1. **Web Boot `useEffect` Mount Guard:** Added `hasBootedRef` in `apps/web/src/components/ReelToRackStudio.tsx` so mount boot runs strictly once and never re-triggers `refreshSession()` / storage hydration when `gymConfirmedAt`, `shareIntentSeen`, `keyMode`, or `isOnline` updates mid-session.
  2. **Mobile Offline Recovery & Non-Deadlocking CTAs:** Added an inline `Retry` button on the mobile offline banner (`refreshSession()`) and removed hard `disabled={!isOnline}` locks on `Import` and `Save to Hevy` so tapping immediately re-attempts live connectivity instead of latching offline after a transient failure.
  3. **Platform-Honest Step 4 (`Android Share Sheet` vs `iOS Import From YouTube & IG`):** Updated `resolveSetupChecklist` (`isNativeShareTargetApp`) so Android marks Step 4 `✓ Share From YouTube & IG` out of the box (matching registered OS `SEND`/`VIEW` intent filters), while iOS accurately titles Step 4 `Import From YouTube & IG` (`Paste` or `Video file` from Photos) and marks `✓` once used or reviewed.
  4. **Deterministic Offline Recompile, Per-Slot `Keep original` & 4-Routine `Replace` Shortcut:** Extended `buildOfflineWorkoutFallback` / `buildMobileOfflineFallback` to recompile existing extracts offline (`<2ms`) across gym presets, `lb`↔`kg` switches, and set/rep/load edits; exposed per-slot `Keep original` ↔ `Adapt to gym` (`skipGymAdaptationSlots`) inside expanded exercise drawers; and surfaced the 4-routine Free-cap `Replace` shortcut immediately in `Save to Hevy` (`61/61` Vitest tests, `20/20` `expo-doctor`, Cloud Run `reeltorack-hevy-00023-plh`).

### `2027-01-01 01:45 PST` — Session #20 (v1.3 State Honesty, First-Run Gym Presets, Adaptation Summary, Accurate Setup Ticks & Cap-Aware Save Safety)
- Completed all 15 v1.3 UX & CUJ tasks (`T-043`..`T-057`) across `@reeltorack/shared`, Web/PWA (`apps/web`), and Native iOS/Android (`mobile-expo`, `versionCode: 11`):
  1. **State Honesty (`T-043`–`T-046`):** Added post-save `✓ Saved to Hevy` state locking primary save behind `Start new import` + `Save again as copy…` while clearing persisted drafts; scoped mobile cold-launch draft restore (`shouldRestorePersistedDraft` — OAuth return or `< 30m` unsaved only); and added client `AbortController` `Cancel` + `95s` timeout fallback + staged progress messages (`Reading video…` → `Matching Hevy exercises…` → `Adapting to your gym…`).
  2. **First-Run Gym Value (`T-047`–`T-049`):** Added a 1-time inline `Where do you train?` 4-preset picker (`Commercial · Hotel · Home · Office` + `lb`/`kg` toggle) on first workout preview, an expandable `⇄ Adapted for [Gym] · N changes ▾` before → after summary row (`summarizeGymAdaptations`), and plain-language `Hotel Gym · 4 of 16 stations` chips.
  3. **Setup Accuracy, Save Safety & Plain Copy (`T-050`–`T-057`):** Added `resolveSetupChecklist` (`X of 4 done`, `gymConfirmedAt`, standalone/native Step 4 `✓`, `44px` action chips, unified `Settings` modal title, non-closing `Replay tips`), `repairAiKeyModeOnBoot`, cap-aware `buildSavePreflightSummary` (`7/7` custom fallback, `4/4` routine warning, `150`-set block), `401 HEVY_AUTH_EXPIRED` + `mapErrorToRecoveryAction` (`Reconnect Hevy`, `Retry`, `Use my key`, `Paste text`), offline banner + `buildOfflineWorkoutFallback`, plain-language copy (`Workout preview`, `Shared (free)`, `AI access`), and locale unit inference (`60/60` Vitest tests, `20/20` `expo-doctor`).

### `2026-12-31 20:20 PST` — Session #19 (v1.2.1 Interactive 4-Step `Setup & Guide`, Pre-Flight Save Summary, Mobile OAuth Draft Continuity & Onboarding CUJ Playbook)
- Completed `T-042` across Web/PWA (`apps/web`), Native iOS/Android (`mobile-expo`), and `docs/ONBOARDING_AND_CUJS.md`:
  1. **Interactive 4-Step `Setup & Guide` in `⚙` (`Preferences` / `Setup & Guide`):** Added a segmented view inside Settings (plus a 1-tap `Setup guide` chip on the dismissible first-run banner on `Import`) with live `✓` checkmarks across `1. Connect Hevy`, `2. Set Up Your Gym`, `3. AI Video & Photo Key`, and `4. Share From YouTube & IG` (Android Play / Chrome PWA Share Target + iPhone Safari Add to Home Screen steps), plus Supported Inputs & Hevy Free-Tier limits (`7` custom exercises, `4` routines, `150` sets).
  2. **UX & Edge-Case Hardening:** Added viewport-safe scrolling on `.modal-sheet` (`max-height: min(86vh, 680px)` on Web, inner `<ScrollView>` on Mobile), a 2-line pre-flight summary inside `Save to Hevy` (`Moves · Sets · New custom exercises · Train & log sets in Hevy`), platform-smart `Open Hevy` handoff (`hevy://` on mobile vs `https://hevy.com` on desktop), empty/disconnected `Routines` guidance with `Import a workout` CTA, `AI Key ⚙` auto-focusing `My key` + quote/whitespace sanitization + 3-step Google AI Studio helper, and a 1-line photo hint in `Scan gym`.
  3. **Mobile Parity (`versionCode: 10`):** Added `AsyncStorage` pre-OAuth Rack Sheet draft persistence (`reeltorack_mobile_draft_v1`) so compiled drafts survive OS reloads during external browser OAuth and auto-open `Save to Hevy` on `?hevy=connected`, and wired mobile `Sign out` to `POST /api/hevy/oauth/disconnect` (`52/52` Vitest tests, `20/20` `expo-doctor`).

### `2026-12-26 12:15 PST` — Session #18 (v1.2 Hero-Flow Polish, Dual BYOK + Unbilled Free-Pool Key Strategy & Multi-Photo Gym Scanner)
- Completed all 14 v1.2 tasks (`T-028`..`T-041`) across Backend, Web/PWA (`apps/web`), and Native iOS/Android (`mobile-expo`):
  1. **Dual AI Key Strategy (`GEMINI_FREE_TIER_KEY` + Client-Only BYOK + Text Fallback):** Provisioned an unbilled free-tier Gemini 4 key (`$0.00` billing ceiling), removed the depleted legacy key, added `resolveGeminiKey` (`mine` · `free_pool` · `off`) with a 10-minute `429`/`402` pool cooldown, added `POST /api/gemini/validate-key` (`Check` / `Clear` / `Remember on device`), and surfaced `aiSource` provenance (`AI · your key`, `AI · free pool`, `Cached sample`, `Parsed from text`) on the Rack Sheet.
  2. **`Import` Tab, Pre-Parsed Real YouTube Samples & Social Rescue:** Renamed `Workout` → `Import`, added a 1-line dismissible first-run tip (`Replay tips` in `⚙`), added 3 real oEmbed-verified YouTube sample chips (`DL → Clean → OHP`, `Hotel DB Push`, `KB Around the World`) served in `<15ms` from cache (`0` Gemini tokens), replaced bare login-wall errors with a 2-button Instagram/TikTok rescue strip (`Pick saved video` · `Paste caption`), and upgraded PWA `share_target` (`POST multipart/form-data` `video/*` -> `/?draft=<id>`) + Android `SEND`/`VIEW video/*` share intake.
  3. **Rack Sheet & Idempotent Save Polish:** Added an inline `My Gym ▾` switcher directly on the Rack Sheet header, superset vertical brackets (`┃ Superset A`), low-confidence `?` review badges, an expanded **Custom Exercise Preview Card** (equipment, muscles, chained complex bottleneck phases, and `Custom slots: X of 7 used`), simplified `Save to Hevy` (`New routine` / `Add to routine`, revealing `Replace` only on 4-routine cap), and idempotent custom exercise reuse + server-side `"All"` protection.
  4. **Multi-Photo (`<= 6`) Gym Equipment Scanner:** Added `scanGymPhotosToProfile` (`isGymEnvironment` double-guard returning HTTP `422` on non-gym scenes like bedrooms with zero state mutation) and a review-before-save diff UI (`Found X · Missing: ...`, detected `•` tile dots, `Save to [Active Gym]` / `Save as new gym…` / `Discard`) on both Web/PWA and iOS/Android.

### `2026-12-25 22:18 PST` — Session #17 (Cross-Platform CUJ Stress-Test Hardening Across PWA, iOS & Android)
- Fixed all 13 missing corners surfaced by live PWA, iPhone 18 Pro iOS Simulator, and Android 14 Emulator stress tests:
  1. **Parser & Compiler Accuracy:** Expanded `extractWorkoutFromTextDeterministic` to 55+ movement rules + timed-hold parsing (`Plank 3x60s` -> `durationSeconds: 60`) + pure split-intent routing (`"chest workout"` -> tailored Push plan) + HTTP `422` rejection on non-workout titles (`"Me at the zoo"`); enforced `Bench`, `Dumbbells`, and `Kettlebells` across `Build Plan` and `adaptMovementForGym`; replaced upper-body row leak in `Legs`; added real core work to `Core & Flow`; and eliminated post-adaptation duplicate collisions.
  2. **Inline Rack Sheet Editing & Draft Persistence:** Added compact in-drawer `−/+ Sets`, `Reps`/`Duration`, `Weight`, `Remove`, and `+ Add exercise` controls, preserved user-edited routine titles across recompiles, auto-scrolled to the Rack Sheet on compile, added 1-tap clipboard `Paste` + active gym chip on `Video / Reel`, converted `MAX DB` & `CABLE STEP` cleanly across `lb`↔`kg`, expanded `Gym` to a symmetric 16-tile grid (`Dumbbells` & `Kettlebells` included), and persisted active Rack Sheet drafts across Hevy OAuth redirects (`sessionStorage`).
  3. **Native iOS/Android & PWA Store Polish:** Switched mobile chrome to edge-to-edge `useSafeAreaInsets()`, wrapped modals in `<KeyboardAvoidingView>`, wrapped all mobile network requests in cancelable `requestWithTimeout`, removed unused `android.permission.CAMERA` while adding Android `SEND` (`text/plain`) Share Sheet intent filter in `mobile-expo/app.json`, and added `192×192` / `512×512` / `180×180` PNG icons + auto-import on `/?sharedUrl=...` for PWA Share Target (`37/37` Vitest tests passing).

### `2026-12-25 13:15 PST` — Session #16 (Single Settings Gear `⚙` Consolidation & Original Minimal 3-Tab Rack Sheet UI)
- Consolidated all onboarding and utility controls (`Hevy Account` Connect / Sign out, `Appearance` Light / Dark, `Units` `lb` / `kg`, `Optional Gemini API Key`, active gym summary, and `/privacy` link) behind a single top-right **Settings Gear (`⚙`)** button (with a green status dot when connected to Hevy) across both `apps/web/src/components/ReelToRackStudio.tsx` and `mobile-expo/App.tsx`.
- Left the primary top bar and main workspace completely minimal (`[R2R] ReelToRack` + `[⚙]`, and 3 main tabs: `Workout · Routines · Gym`) using ReelToRack's original rounded-square Rack Sheet design system (`01`/`02` numbered rows + monochrome geometric split cards).
- Verified `34/34` Vitest unit + API route tests, Next.js 15 production build, mobile TypeScript + `expo-doctor` (`20/20`), and live Android 14 emulator (`sfsg_api34`) UI.

### `2026-12-25 12:30 PST` — Session #15 (Minimal 3-Tab UX, Zero Fake Data & v2 Backlog)
- Removed all pre-loaded fake sample workouts, fake webhook test buttons, camera scan placeholders, `"150 left"` quota clutter, and multi-sentence explanatory copy across both PWA (`apps/web`) and Android/iOS (`mobile-expo`).
- Streamlined both apps onto an identical minimal 3-tab icon UI (`Workout · Routines · Gym`) with `Video / Reel` link/file/text import + `Build Plan` view, numbered Rack Sheet rows, and a 2-column visual Equipment Icon Grid starting from a single deduplicated `My Gym` profile.
- Parked deferred v2 features (`T-023`..`T-027`: live webhook Activity feed, multi-photo/video gym scanner, snapshot diff viewer, complex tonnage cards, and muscle recovery percentages) in `TODO.md`.

### `2026-12-24 11:16 PST` — Session #14 (Unified 4-Tab Android & PWA Parity, In-App Mobile Hevy OAuth & Missing-Equipment Checklist)
- Unified Android (`mobile-expo/App.tsx`) and Web/PWA (`apps/web/src/components/ReelToRackStudio.tsx`) onto the exact same 4-tab architecture (`Build`, `Routines`, `Gyms`, `Activity`) with matching SVG iconography, neutral Light/Dark palette, and mobile header overflow fixes.
- Added signed native mobile Hevy OAuth deep-link support (`GET /api/hevy/oauth/start?mobile_redirect=reeltorack://oauth` -> `/api/hevy/oauth/callback` -> AES-256-GCM encrypted Bearer vault token persisted in `expo-secure-store`) across `apps/web/src/lib/server-env.ts` and `/api/session` (`34/34` automated tests passing, deployed to `reeltorack-hevy-00013-sqw`).
- Refactored `Gyms` on both PWA and Android to a fast, `$0`, 100%-accurate **Missing-Equipment Checklist First** flow (`14` station toggles highlighting missing equipment that auto-adapts during Reel/video imports + persistent `AsyncStorage` storage + removal of silent camera fallback on `/api/gyms/scan`).
- Verified all 4 tabs on macOS Android 14 AVD `sfsg_api34` (`emulator-5554`, `expo-doctor` `20/20`) and built signed production Play Store bundle `versionCode: 3`.

### `2026-12-23 15:31 PST` — Session #13 (Expo SDK 58 Mobile Upgrade, EAS Linking & Live macOS Android Emulator Verification)
- Upgraded `mobile-expo` (`com.reeltorack.hevy`) to Expo SDK 58 (`~58.1.5`, React `19.3.0`, React Native `0.88.2`, `react-native-safe-area-context`), linked to EAS project `@another-engineer/reeltorack-hevy` (`8e5a041a-7906-4650-8420-2051ea67100d`), added `index.js`, `tsconfig.json`, `eas.json` (`development`, `preview` APK, `production` AAB), and `./assets/icon.png`.
- Redesigned `mobile-expo/App.tsx` to connect directly to the production Cloud Run API (`https://reeltorack-hevy-544992690643.us-central1.run.app`) with the neutral Hevy/Strong Light (`#F4F5F7` / `#FFFFFF`) & Graphite Dark (`#121214` / `#1A1B1F`) palette + Hevy Blue (`#1D7AFC`) accents, supporting 3 native tabs (`Build` from Video/Reel + 30/45/60-min `Plan for My Gym` + inline Routine Name editing, `Gyms` roster add/rename + camera/video scan, and `Activity` +1 rep stack progression + 1-Tap Snapshot Restore).
- Booted local macOS Apple Silicon Android 14 AVD `sfsg_api34` (`emulator-5554`), launched the app in Expo Go (`58.0.7`), verified all 4 mobile CUJs against live Cloud Run with `0` runtime errors, `tsc --noEmit` (`0` errors), and `expo-doctor` (`20/20` checks passed).

### `2026-12-23 15:01 PST` — Session #12 (Live `/privacy` Policy & Google Play Console App `com.reeltorack.hevy` Setup)
- Added and deployed live `/privacy` & `#data-deletion` page (`apps/web/src/app/privacy/page.tsx`, `reeltorack-hevy-00012-qgk`), staged Play Store graphic assets in `docs/play-store/`, created `ReelToRack for Hevy` (`com.reeltorack.hevy`) in Google Play Console, saved the Main Store Listing text + Store Settings, and completed all 10 of 10 App Content policy declarations (leaving release tracks unstarted until ready).

### `2026-12-23 14:32 PST` — Session #11 (Hevy-Inspired Neutral Light/Dark Palette, Live Routine/Gym Renaming, Camera Scan & Gym Planner)
- Replaced neon lime/teal dark palette with a clean, neutral athletic design system modeled after Hevy & Strong: crisp Studio Light (`#F4F5F7` / `#FFFFFF`) and matte Graphite Dark (`#121214` / `#1A1B1F`) modes with a single disciplined Hevy Blue (`#1D7AFC`) action accent and header theme switcher.
- Added live Hevy routine renaming (`/api/hevy/routines/rename` via `PUT /v1/routines/{id}` with Undo backup), inline custom-exercise title renaming, Hevy Folder picker (`My Routines`, existing folders, or `+ Create New Folder`), and a clear Folders vs. Routines vs. Exercises explainer on the `Routines` tab.
- Added full Gym roster management (`+ Add Gym` with `Office Gym`, `Regular Gym`, `Temp Hotel Gym`, `Home Garage` quick templates + inline `Rename` + `Delete`), a live `getUserMedia` camera scanner (`Snap Equipment Frame` + `Record 6s Video Pan`), and a `Plan for My Gym` routine generator (`/api/routines/plan`, `32/32` tests passing).

### `2026-12-23 11:40 PST` — Session #10 (P0 OAuth Refresh Resilience + 12-Issue UX Audit & 4-Tab Native App Redesign)
- Fixed P0 OAuth `refresh_token` Cloud Run bug (`/api/session` HTTP 500 when expired token refresh hit Astro form-CSRF 403 or omitted `user_id` on refresh response): added `HevyRefreshTokenResponseSchema`, JSON-first refresh with form fallback, graceful `try/catch` in `resolveHevyClientForUser`, rotated token write-back into `rtr_hevy_vault` cookie, and post-session `?hevy=connected` validation + URL cleanup.
- Resolved all 12 UX audit defects and restructured the UI into a 4-destination native app (`Import`, `Routines`, `Gyms`, `Activity`) with desktop segmented nav + mobile fixed bottom bar (`<= 760px`, `44px+` tap targets), unified mutually-exclusive status toast, distinct native fallback deduplication + 1-tap `Merge Sets`, synchronous client URL allowlist validation, non-intrusive gym preservation across samples, Pre-Sync Review Sheet with automatic `Protected` lock on `"All"` / mega-routines (`>= 25` exercises), and collapsed `Technical & Hevy REST API Details` disclosure (`31/31` tests passing).

### `2026-12-23 11:22 PST` — Session #9 (Append-to-Routine Mode, Short Names, 150-Set Cap & Compound Reel Parser)
- Added 3 sync modes in `/api/hevy/routines/sync` & `ReelToRackStudio.tsx`: `Create New Routine`, **`Append to Existing Routine`** (preserving all previous exercises in the chosen routine, deduplicating by `exercise_template_id`, offsetting `superset_id`, and guarding Hevy's `150-set` routine cap), and `Replace Routine Slot` (all backed by 1-Tap Undo snapshots).
- Added concise mobile-friendly **Short Names** (`formatShortCustomExerciseTitle` -> `BB DL -> H.Clean -> OHP`, `KB Around the World`; `formatShortRoutineTitle` + editable Routine Name input) and resilient YouTube/Instagram Reel compound movement extraction (`31/31` tests passing).

### `2026-12-22 18:50 PST` — Session #8 (Fix Live Hevy `PUT /v1/routines/{id}` `rep_range: null` 400 Quirk)
- Fixed live `PUT /v1/routines/{routineId}` failure (`400 {"error":"Expected object, received null"}`): although Hevy's `openapi.json` declares `PutRoutinesRequestSet.rep_range` as `nullable: true`, the live backend Zod validator rejects `"rep_range": null` on warmup/timed/fixed-rep sets.
- Updated `PutRoutinesRequestSchema` (`HevyPutRoutineSetWriteSchema`) to omit `rep_range` completely when null/empty while preserving explicit `rep_range: null` on `POST /v1/routines`, documented the quirk in `docs/HEVY_API_REFERENCE.md`, added regression unit tests (`29/29` tests passing), pushed to `enigma30/reeltorack-hevy`, and redeployed to Cloud Run.

### `2026-12-22 18:34 PST` — Session #7 (OAuth Vault Resilience & Hevy Free-Tier 4-Routine Slot Replacement)
- Added `ResilientReelToRackStore` + AES-256-GCM encrypted `HttpOnly` cookie vault (`rtr_hevy_vault`) so Hevy OAuth connections persist cleanly across Cloud Run cold starts even when Firestore API is disabled (`6517612`).
- Handled Hevy Free-tier's 4-routine cap (`403 routine-limit-exceeded` with no `DELETE /v1/routines/{id}` endpoint): added `HevyRoutineLimitExceededError`, `GET /v1/routines` slot listing, an inline 1-click Routine Slot Replacement Picker (`PUT /v1/routines/{routineId}` stripping read-only `folder_id`), and pre-overwrite backup snapshots persisted to both server storage and browser `localStorage` (`reeltorack_hevy_state_v1`) for 1-Tap Undo (`c573179`, `28/28` unit + route tests passing, live on `reeltorack-hevy-00006-fb9`).

### `2026-12-22 18:08 PST` — Session #6 (Clean Standalone Product Copy & Docs Polish)
- Scrubbed all development planning notes so all repository documentation, UI labels, environment templates, and tests present `ReelToRack for Hevy` as a clean standalone product.
- Verified `pnpm test` (`26/26` passed), `pnpm typecheck`, `pnpm build:web`, pushed to `enigma30/reeltorack-hevy`, and updated the live Cloud Run deployment.

### `2026-12-22 18:05 PST` — Session #5 (GitHub Repo Push & Live Cloud Run Deployment Complete)
- Completed `T-020`, `T-021`: deployed `reeltorack-hevy` to Cloud Run (`gen-lang-client-0724125144`, `us-central1`, `--min-instances=0`, `--max-instances=2`, `512Mi`) and verified live OAuth `/api/hevy/oauth/start` redirects and `/api/health`.

### `2026-12-22 17:47 PST` — Session #4 (Full-Stack Next.js 15 PWA, 3-Surface Studio UI & Expo Mobile)
- Completed `T-010`..`T-019`: built Next.js 15 App Router UI, API routes, PWA `share_target`, `mobile-expo` iOS/Android companion, and standalone Cloud Run packaging.

### `2026-12-22 17:36 PST` — Session #3 (Core Compiler, Progression, Hevy Client & Gemini 4 Video Packages)
- Completed `T-003`..`T-009`: implemented `@reeltorack/compiler`, `@reeltorack/progression`, `@reeltorack/hevy-client`, `@reeltorack/storage`, and `@reeltorack/gemini-video`.
