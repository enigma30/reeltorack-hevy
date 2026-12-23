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

## 3. Detailed Screen & Flow Architecture (3-Surface App)

The web app uses **3 focused workspaces** plus a persistent **Top Bar** (`Active Gym Profile Pill` · `Daily Quota / BYOK Gemini Key` · `Hevy OAuth Status`):

### Surface 1: **Reel -> Routine Studio** *(Default Landing Screen)*

1. **Universal Video Input Bar (Multi-Tier Ingestion):**
   - **Paste URL:** Accepts `youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/shorts/...`, `instagram.com/reel/...`, or `tiktok.com/...`.
     - *YouTube / Shorts:* Sent **directly** to Gemini 4 via native YouTube video URI (`zero` scraping, `zero` datacenter IP blocks). Videos `<= 5 min` run Static 1-FPS (`~5s`); videos `> 5 min` engage **Gemini 4 Agentic Timeline Navigation** (`processing: "agentic"`).
     - *Instagram Reel / TikTok URL:* Probes public OpenGraph metadata (`3.5s` hard timeout). Whenever direct datacenter media retrieval is login-walled, the UI transitions smoothly in-place (retaining extracted caption/URL context) to a 1-tap **"Upload Saved Reel / Clip (.mp4 / .mov)"** uploader backed by the Gemini Files API.
   - **Direct Video File Upload:** Upload MP4 / MOV / WebM clips directly to Gemini Files API.
   - **Instant Sample Workout Chips:**
     - `Science-Based Push & Arm Hypertrophy (Custom "Katana Extension")`
     - `Saved IG Reel: DB Bear Complex & Bayesian Arm Conditioning`
     - `Mega-Gym Leg Day -> Auto-Adapted for 50-lb Hotel Gym`

2. **Interactive Routine Blueprint Preview (Before Syncing to Hevy):**
   - Displays Routine Title, Source Attribution, Target Hevy Folder (`[ReelToRack]`), Custom Slot Meter, and active Gym Adaptation summary.
   - Each extracted exercise card shows:
     - `✅ Official Hevy ID` (preserving user's historical PRs & muscle volume stats).
     - `✨ New Custom Exercise` (when match confidence `< 0.82` or movement is a chained complex)—with a **1-Tap Toggle: `Mint Custom Exercise` vs. `Use Native Fallback`**.
     - `🔄 Adapted for [Active Gym Name]` (highlighted in amber whenever an exercise was automatically adapted for missing hardware, with a 1-tap *"Keep Original Move"* toggle).
     - Sets, `rep_range`, `rest_seconds`, Superset badge, Hardware-Quantized Starting Weight, and **Pinned Timestamp Coaching Note** (`🎥 01:24 — ...`).
   - Expandable **Hevy REST JSON Payload Inspector** (`POST /v1/exercise_templates` & `POST /v1/routines`).

3. **Routine Limit & Custom Exercise Guards (`<= 7` Custom Exercises · `4` Free Routines · `150` Sets/Routine):**
   - Counts existing `is_custom === true` templates from `GET /v1/exercise_templates` and auto-falls back to the closest native template + `[Custom Variant: ...]` note if `POST /v1/exercise_templates` hits `403 exceeds-custom-exercise-limit`.
   - Applies concise **Short Names** (`<= 34` chars, e.g., `BB DL -> H.Clean -> OHP`, `KB Around the World`) with an inline editable Routine Title.
   - Supports **3 Sync Modes** (`Create New Routine`, **`Append to Existing Routine`** keeping all previous exercises intact while deduplicating & enforcing Hevy's `150-set` routine cap, and **`Replace Routine Slot`**)—every mutation saving a pre-change backup for **1-Tap Undo**.

---

### Surface 2: **My Gyms & 15s Video Scanner**

1. **1-Tap Presets + Granular Toggles:**
   - Start from *Full Commercial Gym*, *Neighborhood Gym (No EZ-Bar · 10-lb Stacks)*, *Home Garage Rack*, or *Hotel Fitness Center (DBs <= 50 lb + 10-lb Cable)*.
   - Customize `Max Dumbbell`, `Cable Stack Pin Jump (5 / 10 / 15 lb)`, `5-lb Micro-Weight Add-On`, and individual stations (`Olympic Barbell`, `EZ-Curl Bar`, `Dual Adjustable Cable`, `Pendulum/Hack Squat`, `Pec Deck`, etc.).
2. **15-Second Gym Video Scan (Gemini 4 Multimodal Room Inventory):**
   - Upload a 10–30s pan across a hotel or apartment gym (or run the pre-loaded **15s Marriott Hotel Gym Sample Scan**) to auto-populate a structured `GymProfile` and re-compile the active routine in `<10ms`.

---

### Surface 3: **Webhook Progression & 1-Tap Undo**

- Lists recent post-workout **Increment-Aware Double Progression** receipts (`workout.created` -> `GET /v1/workouts/{id}` -> `PUT /v1/routines/{id}`), Epley bridge rep ceilings across `10-lb` stack jumps, and `3x` mechanical tonnage tracking for Chained Complexes.
- Includes interactive **Simulate Webhook** triggers and immutable pre-mutation backups (`rtr_snapshots`) for **1-Tap Restore**.
