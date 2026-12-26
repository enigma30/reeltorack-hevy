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

## 3. Minimal 3-Tab Screen & Flow Architecture (`Workout · Routines · Gym` + `⚙`)

Both the Web/PWA (`apps/web`) and native Android/iOS (`mobile-expo`) apps share an identical, icon-driven, low-text layout:
- **Top Bar:** Only the `[R2R] ReelToRack` mark on the left and a single **Settings Gear (`⚙`)** button on the right (displaying a small green status dot when connected to Hevy).
- **Settings Sheet (`⚙`):** Houses all onboarding and utility preferences (`Hevy Account` Connect / Sign out, `Appearance` Light / Dark, `Units` `lb` / `kg`, `Optional Gemini API Key` BYOK, active gym summary, and `/privacy` link) so the main workspace stays clean and uncluttered.
- **3 Main Tabs:** **`Workout`** · **`Routines`** · **`Gym`** (zero pre-loaded fake sample data).

### Tab 1: **`Workout`** *(Default Landing Screen)*

1. **Two Minimal Entry Modes (`Video / Reel` · `Build Plan`):**
   - **`Video / Reel`:** Paste a YouTube / Shorts / Instagram Reel / TikTok URL, pick a saved `.mp4`/`.mov` clip (`Gemini Files API`), or tap `Text` to paste/type any movement flow (e.g., `DL -> Clean -> OHP`).
     - *YouTube / Shorts:* Sent to Gemini 4 via native YouTube video URI (`<= 5 min` Static 1-FPS; `> 5 min` `processing: "agentic"`), with public metadata/transcript deterministic fallback.
   - **`Build Plan`:** Pick session duration (`30m` · `45m` · `60m`) and tap a 2-column geometric split card (`Push` · `Pull` · `Legs` · `Upper` · `Full Body` · `Core & Flow`) tailored automatically to the active gym's available stations.

2. **Numbered Rack Sheet & `Save to Hevy` Sheet:**
   - Displays an inline-editable Routine Title (preserved across gym/slot recompiles) and numbered `01` / `02` Rack Sheet rows (`Title` + `Sets · Reps/Seconds · Weight`, plus concise `Custom` or `Adapted` badges), auto-scrolling into view on compile.
   - Tapping a row expands compact inline controls (`−/+ Sets`, `−/+ Reps` or `Seconds`, `−/+ Weight`, `Rename` custom move with duplicate guard, toggle `Use Native` vs `Use Custom Move`, `Remove`, and timestamped coaching cue), plus a quiet `+ Add exercise` row above `Save to Hevy`.
   - Active Rack Sheet drafts persist in `sessionStorage` across Hevy OAuth redirects so signing in immediately restores the user's draft and opens **`Save to Hevy`** (`New Routine` + Folder picker, `Add to Existing`, and `Replace` with `"All"` / `>= 25`-exercise protection and **1-Tap Undo**).

---

### Tab 2: **`Routines`**

- Lists live connected Hevy routines (`GET /v1/routines` & `GET /v1/routine_folders`) with exercise/set counts, folder badges, `Open Hevy` shortcut, inline **`Rename`** (`PUT /v1/routines/{id}` with Undo snapshot), `+ Add` shortcut when a compiled workout is open, and automatic `Protected` badges on `"All"` or `>= 25`-exercise routines.

---

### Tab 3: **`Gym`**

- Starts cleanly from a single deduplicated **`My Gym`** profile (with optional `+` quick-add for `Office Gym`, `Hotel Gym`, `Home Gym`, or any custom name, plus duplicate-safe inline rename & delete).
- Provides unit-converting `MAX DB` (`35`–`120 lb` / `15`–`50 kg`) and `CABLE STEP` (`5`–`15 lb` / `2.5`–`7.5 kg`) chips alongside a **16-tile 2-column visual Equipment Grid** (`Dumbbells`, `Kettlebells`, and `14` stations, tap to toggle available `✓` vs missing `✕`) that deterministically re-compiles workouts in `<10ms`.
