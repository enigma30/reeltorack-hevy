# Onboarding, Setup & Critical User Journeys (CUJ) Guide

> **Design Principle:** Keep the daily workspace effortless and uncluttered (**3 tabs: `Import · Routines · Gym`** + a single top-right **`⚙` Settings** button), while housing an interactive, live-checked **4-Step `Setup & Guide`** inside `⚙` (and 1-tap reachable from the dismissible first-run banner on `Import`).

---

## 1. Onboarding & Setup CUJs (`O-01` … `O-05`)

### `O-01` — First Launch, 1-Tap Gym Preset & 10-Second Zero-Login Trial
- **Goal:** A new visitor understands what ReelToRack does, sees gym equipment adaptation immediately, and previews a playable Hevy routine within 10 seconds—even offline and without hitting a login wall.
- **User Journey:**
  1. Open ReelToRack on Web, installed PWA, iOS, or Android → lands directly on **`Import`** (with default weight units inferred from locale: `lb` for US, `kg` for metric locales).
  2. Sees a single 1-line dismissible banner: *"Paste or share a reel → adapt to your gym → Save to Hevy."* with **`[ Setup guide ]`** and **`[ × ]`**, plus 3 real public YouTube sample chips (**`▶ DL → Clean → OHP`**, **`▶ Hotel DB Push`**, **`▶ KB Around the World`**).
  3. Tap **`▶ DL → Clean → OHP`** → **Workout preview** renders in `< 1s` (`Cached sample`, `$0`, works offline) with a 1-time inline **`Where do you train?`** picker (**`Commercial · Hotel · Home · Office`** + `lb`/`kg` toggle).
  4. Tap **`Hotel`** → re-adapts in `< 10ms` and displays **`⇄ Adapted for Hotel Gym · 3 changes ▾`** (expanding to `01 · BB DL → H.Clean → OHP → DB RDL → H.Clean → OHP`, etc.).
- **Onboarding Guardrails:**
  - Picking any preset or editing any station sets `gymConfirmedAt`, dismissing the 1-time preset strip permanently and marking `Setup & Guide` Step 2 **`✓`**.
  - Tapping **`⚙` → `Preferences` → `Replay tips`** restores the tip strip and preset prompt inline without closing `Settings`.

---

### `O-02` — Connecting Hevy OAuth 2.0 & Pre-OAuth Draft Continuity
- **Goal:** Connect a Hevy account cleanly without losing an already-compiled Rack Sheet, while understanding that ReelToRack **creates custom exercises & routines** (and never replaces training/logging inside the Hevy app).
- **User Journey:**
  1. Either tap **`Connect Hevy to Save`** at the bottom of an active Rack Sheet, or open **`⚙` → `Setup & Guide` → Step 1 (`Connect Hevy`)**.
  2. **Web / PWA:** Redirects via `GET /api/hevy/oauth/start` (CSRF cookie) to `hevy.com/oauth/authorize` → returns to `/api/hevy/oauth/callback` → sets `HttpOnly` signed session + AES-256-GCM encrypted vault cookie → restores the user's saved Rack Sheet draft from `sessionStorage` and automatically opens the **`Save to Hevy`** modal.
  3. **Native iOS / Android:** Opens `WebBrowser.openAuthSessionAsync` with signed `mobile_redirect=reeltorack://oauth` → returns an AES-256-GCM encrypted Bearer vault token stored in device `SecureStore` → restores any active Rack Sheet draft from `AsyncStorage` even across OS process reloads and opens **`Save to Hevy`**.
  4. Top-right **`⚙`** displays a green status dot, and `Setup & Guide` Step 1 flips to **`✓ @username`**.
- **Disconnect & Data Deletion:**
  - Tapping **`⚙` → `Sign out`** on Web, iOS, or Android calls `POST /api/hevy/oauth/disconnect` (deleting server-stored `rtr_hevy_tokens` and revoking local cookies / `SecureStore` credentials immediately).

---

### `O-03` — Setting Up Your Gym Profile & Weight Units (`lb` / `kg`)
- **Goal:** Configure real equipment availability, dumbbell cap, and cable stack increments in under 20 seconds—either manually or via up to 6 gym photos—so every future workout auto-adapts.
- **User Journey (Manual Grid — `$0`, `< 10s`):**
  1. Open **`Gym`** (or tap **`Open Gym`** in `⚙ → Setup & Guide` Step 2).
  2. Choose **`My Gym`**, or tap **`+`** to add **`+ Office`**, **`+ Hotel`** (`50 lb` max DB, `10 lb` cable steps, no barbells/leg machines), **`+ Home`**, or a custom gym name.
  3. Set **`MAX DB`** (`35`–`120 lb` or `15`–`50 kg`), **`CABLE STEP`** (`5`–`15 lb` or `2.5`–`7.5 kg`), and tap any missing station across the **16-tile Equipment Grid** (`✓` available vs `✕` missing). Switching `lb` ↔ `kg` in `⚙` converts caps and steps automatically.
- **User Journey (AI Multi-Photo Scan — `1–6` Photos):**
  1. On **`Gym`**, tap **`📷 Scan gym`** → see the 1-line photo hint (*"Snap wide shots of your dumbbell rack, benches, and machines. Photos aren't stored."*).
  2. Take or select **1 to 6 photos** (resized client-side to `≤ 768px` JPEG; removable via `×` on each thumbnail) → tap **`Analyze`**.
  3. **Safety Guard:** Non-gym photos (bedrooms, desks, selfies) are rejected by `isGymEnvironment` double-validation with HTTP `422` (*"No gym equipment found — try a wider shot."*) and **zero** changes to your gym.
  4. **Review-Before-Save Diff:** Valid gym scans display `Found X · Missing: ...` and blue/amber detection dots (`•`) on tiles without overwriting anything until you tweak any tile and tap **`Save to [Active Gym]`**, **`Save as new gym…`**, or **`Discard`**.

---

### `O-04` — AI Access (`Shared (free)` vs `My key` vs `Off`)
- **Goal:** Work out of the box at `$0` on Shared (free) Gemini access while giving power users a 15-second path to attach their own free Google AI Studio key (or run `Off` in deterministic text-only mode).
- **User Journey:**
  1. **Default (`Shared (free)`):** Zero setup required—YouTube video analysis, uploaded `.mp4` clips (`≤ 25 MB`), and Gym Photo Scans run on the shared unbilled Gemini 4 pool (`$0.00` billing ceiling), with staged progress (`Reading video… → Matching Hevy exercises… → Adapting to your gym…`), an instant **`Cancel`** button, a `95s` timeout fallback, and automatic boot self-repair if `My key` was saved without a key.
  2. **Adding a Personal Key (`My key` — Unlimited Free AI Studio Tier):**
     - Open **`⚙` → `Preferences` → `AI access` → `My key`** (or tap **`Use my key`** / **`AI access ⚙`** on any busy-pool toast).
     - Follow the inline 3-step guide:
       1. Tap **`Get a free key ↗`** (`https://aistudio.google.com/apikey`).
       2. Create an API key on a free Google AI Studio project (no billing card needed).
       3. Paste `AIza...` (quotes/spaces are stripped automatically) and tap **`Check`** → verifies via `POST /api/gemini/validate-key` and displays **`✓ Key works`**.
     - Toggle **`Remember on this device`** (`localStorage` vs `sessionStorage` on Web; encrypted `SecureStore` on iOS/Android). Keys are sent per request in `x-gemini-key` and **never** stored or logged server-side.
  3. **Deterministic Zero-AI Mode (`Off`):**
     - Select **`Off`** to disable all AI calls; paste text flows, `Build Plan`, sample chips, and YouTube chapters/descriptions still compile at `$0`.

---

### `O-05` — Phone Home-Screen Install & 1-Tap Native Sharing (`Share → ReelToRack`)
- **Goal:** Send workout links or saved `.mp4` reels straight from YouTube, Instagram, TikTok, or Gallery into ReelToRack without manual copy-pasting.
- **Platform Setup Paths (documented in `⚙ → Setup & Guide` Step 4):**

| Platform | 1-Time Install / Setup | Daily Share Workflow |
|---|---|---|
| **Android (Native App `.aab`)** | Install `ReelToRack for Hevy` from Google Play Internal Testing. | In YouTube, Instagram, TikTok, or Gallery, tap **`Share` → `ReelToRack`** (supports both `text/plain` links and `video/*` `.mp4` files). |
| **Android (Chrome PWA)** | Open the web app in Chrome → tap **`⋮` → `Install app`**. | Registers Web Share Target (`POST multipart/form-data`); share any link or downloaded `.mp4` video clip (`≤ 25 MB`) to **`ReelToRack`** → lands on `/import` with the compiled Rack Sheet. |
| **iPhone / iPad (Safari PWA or Native)** | In Safari tap **`Share` → `Add to Home Screen`** (or open the iOS app). | Copy any YouTube / Shorts / Reel URL and tap **`Paste`** on `Import` (auto-detects & imports immediately), or tap **`Video file`** to pick a saved clip from Photos. |

---

## 2. Daily Core & Edge-Case CUJs (`C-01` … `C-08`)

| CUJ ID | Flow | Expected UX & Technical Behavior | Edge-Case Protection |
|---|---|---|---|
| **`C-01`** | **YouTube / Shorts Link → Rack Sheet** | Paste URL (or tap `Paste`) → `Import`. Shorts (`≤ 5m`) run Static 1-FPS; full workouts (`> 5m`) run `processing: "agentic"`; repeat URLs serve from `rtr_video_cache` in `< 50ms`. | Non-workout videos (`"Me at the zoo"`) return HTTP `422` with guidance; busy pool auto-falls back to YouTube chapters/captions (`Parsed from text`). |
| **`C-02`** | **Instagram Reel / TikTok → Rescue Strip** | Probes public caption metadata (`3.5s`). If caption lists exercises, compiles immediately; if login-walled, shows calm inline **2-Button Rescue Strip**: **`Pick saved video`** · **`Paste caption`**. | Never shows a dead-end red error banner on login-walled social URLs; pre-fills partial captions when available. |
| **`C-03`** | **Paste Text / Chained Complex / Split Prompt** | `Paste text` → `Deadlift -> Hang Clean -> OHP 4x5, Plank 3x60s` → `Build`. Detects multi-lift complexes, bottleneck muscle (`Overhead Press`), and timed holds (`durationSeconds: 60`). | Vague split prompts (`"chest workout"`) route automatically to a gym-tailored `Push` routine instead of creating a fake exercise named `"Chest workout"`. |
| **`C-04`** | **Review, Adapt, Swap & Edit Workout Preview** | Header has editable title + **`My Gym ▾`** switcher + `aiSource` badge. Rows show `🎥` timestamps, **`┃ Superset A`** brackets, **`✦ New`**, **`⇄ Adapted`**, and **`?`** low-confidence markers. | Tapping **`⇄ Swap`** inside any row offers 3–4 **`$0` deterministic** gym-valid alternatives (`< 1ms`, zero AI tokens, works offline) + a 1-tap **`✕ No [Station] at [Gym]`** button that disables missing/unwanted gear in your gym profile and re-adapts the whole workout, plus **`Keep original`** ↔ **`Adapt to gym`** per slot. |
| **`C-05`** | **Save to Hevy (Custom Exercises + Routine)** | Opens 2-option **`Save to Hevy`** modal (**`New routine`** + folder picker, or **`Add to routine`**) with a cap-aware pre-flight summary (`Title · Moves · Sets · New custom exercises · Train & log in Hevy`). | Idempotent custom creation reuses existing normalized titles on retry; **`Replace`** shortcut appears when at Hevy's 4-routine Free cap; `Open Hevy` uses `hevy://` on mobile and `https://hevy.com` on desktop; post-save locks behind **`✓ Saved to Hevy`** (`Start new import` + `Save again as copy…`) with **1-Tap `Undo`**. |
| **`C-06`** | **Manage Routines & Folders (`Routines` Tab)** | Filter routines by folder or create new Hevy folders inline (**`+ Folder`**); tap any routine to inspect its exercises & sets, **`Remove`** an exercise (with 1-Tap Undo), **`Rename`**, or tap **`+ Add reel`** / **`+ Add`** to append new reels directly into an existing routine. | `"All"` and mega-routines (`≥ 25` exercises) carry a **`Protected`** lock in both UI and `POST /api/hevy/routines/{sync,edit}` (`403`) so master libraries are never overwritten. |
| **`C-07`** | **Build Plan for Active Gym** | Switch `Import` segmented toggle to **`Build Plan`**, pick `30 min` / `45 min` / `1 hr` and `Push` / `Pull` / `Legs` / `Upper` / `Full Body` / `Core & Flow` → `Build Routine`. | Enforces disabled `Bench`, `Dumbbells`, `Kettlebells`, `Barbell`, and `Cables` down to bodyweight-only hotel rooms with zero duplicate exercise collisions. |
| **`C-08`** | **Quota, Invalid Key & Offline Recovery** | Every failure state surfaces a direct recovery CTA (`AI Key ⚙` opening `My key`, `Undo`, `Cancel ×` on mobile requests, or `Paste text`). | Invalid user keys return `400`; exhausted user keys return `429`; depleted shared pool activates 10-minute cooldown so subsequent requests don't stall. |

---

## 3. UX & Onboarding Verification Checklist

- [x] **Main workspace stays minimal:** Only `[R2R] ReelToRack` + `[⚙]` in the top bar and `Import · Routines · Gym` tabs—no multi-paragraph onboarding walls on primary screens.
- [x] **Interactive 4-step `Setup & Guide` behind `⚙` (and 1-tap `Setup guide` on first-run strip):** Live `✓` checkmarks for Hevy OAuth, Gym Setup, AI Key, and Phone Share Sheet instructions on both Web/PWA and iOS/Android.
- [x] **Viewport-safe scrollable modals:** `Settings` / `Setup & Guide` and `Save to Hevy` scroll cleanly on compact screens (`max-height: min(86vh, 680px)` on Web; `<ScrollView>` inside `<KeyboardAvoidingView>` on iOS/Android).
- [x] **Zero lost or stale drafts:** Active unsaved Workout previews (`< 30 min` or returning from Hevy OAuth) survive OAuth redirects on both Web (`sessionStorage`) and iOS/Android (`AsyncStorage`), while saved or stale (`> 30 min`) drafts clear automatically so cold launches open clean.
- [x] **Post-save lock & cap-aware pre-flight summary:** Pre-flight summary warns ahead of `7/7` custom slot fallbacks, `4/4` Free routine limits, and `150`-set caps; post-save marks **`✓ Saved to Hevy`** (`Start new import` + `Save again as copy…` guard + **1-Tap `Undo`**); and expired Hevy tokens surface **`Reconnect Hevy`** without losing the preview.
