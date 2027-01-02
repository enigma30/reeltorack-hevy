# FEATURES.md — Product & UX Specification

> **Product Focus Hierarchy:**
> 1. **Primary Hero (70%):** **Workout Video / Reel / YouTube → Playable Hevy Routine** (with timestamped form cues).
> 2. **Smart Custom Exercises + "My Gym" Adaptation (30%):** **Native-First Hevy matching + Gap-Only Custom Exercise minting (`POST /v1/exercise_templates`) + Gym Profile swaps** (via 1-tap presets or a 15-second Gym Video Scan) & post-workout Webhook Double Progression.

---

## 1. Product Scope (Native Hevy Handoff)

ReelToRack focuses exclusively on pre-workout compilation and post-workout progression rather than duplicating Hevy's mobile workout tracker:
- **No** in-app set checkoffs, live weight/rep logging tables, or rest countdown timers.
- **No** duplicate social workout feed.
- Every routine sync pushes exercises, sets, hardware-quantized weights, and coaching notes into a dedicated `[ReelToRack]` folder in Hevy and hands off directly to the Hevy app (`hevy://`).

---

## 2. Feature Priority Matrix

| Priority | Feature ID & Name | User Outcome | Hevy & Gemini Capabilities Used |
|---|---|---|---|
| **P0** | **`F-01` Video/Reel-to-Hevy Routine Compiler** | Paste a YouTube / Shorts URL, IG Reel link, or drop a saved workout clip → review playable Hevy routine(s) with sets, rep ranges, supersets, rest timers, and timestamped coaching cues in `<15s`. | Gemini 4 Direct YouTube URI, Files API, `processing: "agentic"` (`>5m`), `POST /v1/routine_folders`, `POST /v1/routines` |
| **P0** | **`F-02` Native-First Matcher & Gap-Only Custom Exercise Studio** | Maps known lifts to Hevy's 400+ official templates (preserving PRs & thumbnails) and auto-mints custom exercises (`Katana Extension`, `Bayesian Curl`, `DB Bear Complex`) *only* for genuine catalog gaps—with Free-tier `7-slot` protection. | `GET /v1/exercise_templates`, `POST /v1/exercise_templates` |
| **P0** | **`F-03` "My Gym" Equipment Adapter & 15s Gym Video Scan** | Adapts any extracted workout to your actual gym hardware (*Commercial*, *Garage*, *Hotel DBs <= 50 lb*, or a **15s Gym Video Scan**) by swapping missing machines/bars and quantizing weights to real pins/dumbbells. | Gemini 4 Vision (`GymProfile` extraction), Biomechanical Swap Engine |
| **P0** | **`F-04` Instant Interactive Sample Workouts & Sandbox Preview** | 3 pre-loaded interactive video scenarios (*YouTube Hypertrophy Breakdown*, *IG Reel Chained Complex*, *Mega-Gym Leg Day -> 50-lb Hotel Gym*) playable immediately with zero login—plus live Hevy OAuth push when connected. | Preview Sandbox Store + Live OAuth Folder `[ReelToRack]` |
| **P1** | **`F-05` Webhook Increment-Aware Double Progression** | When Hevy fires `workout.created`, inspects completed reps against your gym's real stack/dumbbell jumps (e.g., `10-lb` cable pins with no micro-plate) and updates the next routine target via `PUT /v1/routines/{id}` with 1-tap snapshot undo. | Hevy Webhooks (`Hevy-Signature`), `GET /v1/workouts/{id}`, `PUT /v1/routines/{id}` |
| **P1** | **`F-06` Mobile PWA Share-Sheet Target (`Share -> ReelToRack`)** | Install ReelToRack to mobile home screen and share a YouTube/social link directly from your phone's native Share Sheet into the compiler. | Web App Manifest `share_target` |
| **P2** | **`F-07` Multi-Video Split Assembler** | Queue multiple saved videos (e.g., Push Reel + Pull YouTube + Legs Short) and sync them into a named Hevy Routine Folder. | `POST /v1/routine_folders` + `POST /v1/routines` |

---

## 3. Minimal 3-Tab Screen & Flow Architecture (`Import · Routines · Gym` + `⚙`)

Both the Web/PWA (`apps/web`) and native Android/iOS (`mobile-expo`) apps share an identical, icon-driven, low-text layout:
- **Top Bar:** Only the `[R2R] ReelToRack` mark on the left and a single **Settings Gear (`⚙`)** button on the right (displaying a small green status dot when connected to Hevy).
- **Settings Sheet (`⚙`):** Houses all onboarding and utility preferences under a unified **`Settings`** header with a **`Preferences` / `Setup & Guide`** switch:
  - **`Preferences`:** `Hevy Account` Connect / Sign out, `AI access` (`My key` · `Shared (free)` · `Off` with live `Check` / `Clear` / `Remember` and boot self-repair on empty personal keys), `Appearance` Light / Dark, `Units` `lb` / `kg` (inferred from locale on first run), `Setup guide` + non-closing `Replay tips`, active gym station summary (`4 of 16 stations`), and `/privacy` link.
  - **`Setup & Guide`:** Interactive 4-step setup checklist (`Setup checklist · X of 4 done`) with `44px` accessible action buttons and accurate `✓` completion indicators (`1. Connect Hevy`, `2. Set Up Your Gym` on explicit confirmation, `3. AI access`, `4. Share From YouTube & IG` on installed PWA/native app or received share intent) plus concise input & Free-tier cap guides (full specification in [`docs/ONBOARDING_AND_CUJS.md`](./docs/ONBOARDING_AND_CUJS.md)).
- **3 Main Tabs:** **`Import`** · **`Routines`** · **`Gym`**.

### Tab 1: **`Import`** *(Default Landing Screen)*

1. **Two Minimal Entry Modes (`Video / Reel` · `Build Plan`) + Real Pre-Parsed YouTube Sample Chips:**
   - **`Video / Reel`:** Paste a YouTube / Shorts / Instagram Reel / TikTok URL, pick or share a saved `.mp4`/`.mov` clip (`Gemini Files API` + PWA `POST /share-target` + Android `SEND video/*`), tap `Paste text` to compile any movement flow (`DL -> Clean -> OHP`), or try 1 of **3 real, public, pre-parsed YouTube sample chips** (`DL → Clean → OHP`, `Hotel DB Push`, `KB Around the World`) in `<1s` at `$0`.
     - *YouTube / Shorts:* Sent to Gemini 4 via native YouTube video URI (`<= 5 min` Static 1-FPS; `> 5 min` `processing: "agentic"`), with public chapters/captions/description deterministic fallback.
     - *Instagram Reel / TikTok:* Probes public metadata first; if login-walled, renders a calm inline **2-Button Rescue Strip** (`Pick saved video` · `Paste caption`).
   - **`Build Plan`:** Pick session duration (`30m` · `45m` · `60m`) and tap a 2-column geometric split card (`Push` · `Pull` · `Legs` · `Upper` · `Full Body` · `Core & Flow`) tailored automatically to the active gym's available stations.

2. **Numbered Workout Preview & `Save to Hevy` Sheet:**
   - On the user's first sample/import, displays a 1-time inline **`Where do you train?`** 4-preset picker (`Commercial · Hotel · Home · Office` + `lb`/`kg` unit toggle) and an expandable **`⇄ Adapted for [Gym] · N changes ▾`** summary listing before → after equipment swaps.
   - Displays an inline-editable Routine Title, an instant **`My Gym ▾` gym switcher**, a **`Share`** link copier (`/?v=<youtubeId>`, serving cached YouTube workouts at `$0`), a plain-language **`aiSource` provenance subtitle** (`AI · your key`, `AI · shared`, `Cached sample`, `Parsed from text`), and numbered `01` / `02` exercise rows with video timestamps (`🎥 00:18` + clickable `https://youtu.be/<id>?t=18` links in Hevy notes), superset left brackets (`┃ Superset A`), low-confidence `?` indicators, and `✦ New` / `⇄ Adapted` badges.
   - Tapping a row expands compact inline controls (`−/+ Sets`, `−/+ Reps` or `Seconds`, `−/+ Weight`, **`⇄ Swap`** opening `$0` deterministic gym-filtered alternatives + 1-tap `✕ No [Station] at [Gym]`, `Keep original` / `Adapt to gym`, `Rename`, `Use native` / `Use custom`, `↑ Up` / `↓ Down` reorder, `Remove`), plus a **Custom Exercise Preview Card** showing exact Hevy equipment, primary/secondary muscles, chained complex bottleneck phases, reuse status, and `Custom slots: X of 7 used`.
   - Unsaved drafts (`< 30 min` or returning from Hevy OAuth) persist across OAuth redirects and save via a cap-aware 2-option **`Save to Hevy`** sheet (`New routine` + Folder picker, or `Add to routine`, pre-targeted automatically when launched via `+ Add reel` from `Routines`, and warning ahead of `7/7` custom slot fallbacks, `4/4` Free routine caps, and `150`-set limits). After saving, the preview locks into **`✓ Saved to Hevy`** (`Start new import` + `Save again as copy…` guard + **1-Tap Undo**).

---

### Tab 2: **`Routines`**

- Functions as the primary workspace to organize and modify Hevy routines & folders while leaving workout logging inside the Hevy app:
  - **Folder Filter & Creator:** Filter routines by `All` or any Hevy folder, or create a new folder inline via **`+ Folder`** (`POST /api/hevy/folders` → `POST /v1/routine_folders`).
  - **Expandable Routine Inspection, Reorder & Editing:** Tap any routine to view its numbered exercises, sets/reps, and weights, reorder exercises (`↑` / `↓`), or remove unwanted exercises (`POST /api/hevy/routines/edit` backed by **1-Tap `Undo`**).
  - **1-Tap Travel / Gym Adaptation (`⇄ Adapt`) & Direct Reel Append (`+ Add reel` / `+ Add`):** Tap **`⇄ Adapt`** on any existing routine (`POST /api/hevy/routines/adapt`, `$0` deterministic) to compile a travel/hotel-adapted Workout preview, tap **`+ Add reel`** before importing to pre-target `Import` (`Adding exercises to [Routine] ×`), or tap **`+ Add`** when a Workout preview is already open. `"All"` and `>= 25`-exercise master libraries carry automatic `Protected` locks in both UI and server API routes.

---

### Tab 3: **`Gym`**

- Starts cleanly from a single deduplicated **`My Gym`** profile (with optional `+` quick-add for `Office Gym`, `Hotel Gym`, `Home Gym`, or any custom name, plus duplicate-safe inline rename & delete).
- Includes **`📷 Scan gym` (Multi-Photo AI Equipment Scanner):** take or pick up to **6 photos** → Gemini 4 Vision (`isGymEnvironment` double-guard rejects non-gym photos like bedrooms with HTTP `422` and zero changes) → previews `Found X · Missing: ...` and detected (`•`) dots across the 16-tile grid so the user can adjust any tile before tapping **`Save to [Active Gym]`** or **`Save as new gym…`**.
- Provides unit-converting `MAX DB` (`35`–`120 lb` / `15`–`50 kg`) and `CABLE STEP` (`5`–`15 lb` / `2.5`–`7.5 kg`) chips alongside the **16-tile 2-column visual Equipment Grid** (`Dumbbells`, `Kettlebells`, and `14` stations) that deterministically re-compiles workouts in `<10ms`.
