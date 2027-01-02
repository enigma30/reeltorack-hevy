# ReelToRack — Videos & Gym Swaps for Hevy

> **Stop letting great workouts die in your Saved folder.** Turn any YouTube workout, Short, saved Instagram Reel, or workout caption into a playable Hevy routine in seconds—matched to Hevy's exercise library and adapted to the equipment actually in your gym.

- **Live Web & PWA App:** **https://reeltorack-hevy-544992690643.us-central1.run.app**
- **Repository:** **https://github.com/enigma30/reeltorack-hevy**

---

## Why Lifters Use ReelToRack

1. **Video & Reel → Playable Hevy Routine:** Paste or share a workout link (or saved `.mp4` clip) to extract exercises, sets, rep ranges, supersets, rest timers, and **clickable YouTube timestamp form links** (`youtu.be/<id>?t=<sec>`) inside your Hevy exercise notes.
2. **Matches Hevy First, Creates Custom Moves When Needed:** Maps standard lifts to Hevy's official 400+ catalog so your historical PR graphs stay intact, and creates clean Custom Exercises for unique variations (*Katana Extension*, *Bayesian Curl*) and chained complexes (*`BB DL → H.Clean → OHP`*, *`KB Around the World`*)—with built-in Hevy Free-tier (`7-slot`) protection.
3. **Adapts to Any Gym (`$0`, Instant):** Traveling to a 50-lb hotel gym, lifting in a garage rack, or missing a specific machine? Scan up to 6 gym photos or toggle missing stations once—every exercise and weight adapts automatically, with **1-tap `$0` alternatives (`⇄ Swap`)** on every lift and **1-tap `⇄ Adapt`** for your existing Hevy routines.
4. **Routine & Folder Studio, Native Hevy Training:** Organize Hevy folders, reorder or remove exercises, or append new reels onto an existing routine (every edit backed by **1-Tap Undo**)—then tap **Open Hevy** to log your sets on the gym floor.

---

## End-to-End Pipeline

```mermaid
flowchart LR
    subgraph Input["1. Any Workout Video"]
        YT["YouTube / Shorts URL\n(Direct Gemini Video URI)"]
        IG["IG Reel / TikTok\n(URL + Clip Upload / PWA Share)"]
    end

    subgraph Vision["2. Gemini 4 Video Engine"]
        S["Static 1-FPS (<5m)\nOR Agentic Timeline (>5m)"]
        EX["Structured Extraction:\nLifts, Sets, Rep Ranges,\nRest, Supersets & Timestamp Cues"]
        S --> EX
    end

    subgraph Compiler["3. Gym-Aware Hevy Compiler"]
        NM["Native-First Matcher\n(400+ Hevy Templates)"]
        CM["Gap-Only Custom Minter\n(POST /v1/exercise_templates\n+ 7-Slot Free-Tier Guard)"]
        GA["My Gym Adapter\n(Presets or 15s Gym Video Scan\n+ Hardware Weight Quantizer)"]
        NM --> GA
        CM --> GA
    end

    subgraph Hevy["4. Hevy App & Webhook Loop"]
        RT["POST /v1/routines\n(Folder + Pinned Timestamp Cues)"]
        WH["Webhook Double Progression\n(workout.created -> PUT /v1/routines/{id}\nacross 10-lb stack jumps)"]
        RT --> WH
    end

    Input --> Vision --> Compiler --> Hevy
```

---

## AI-Native Repository Documentation Map

This repository externalizes architecture, deterministic math, API contracts, and session handover state so both human engineers and coding agents have complete context:

| File | Purpose |
|---|---|
| **[`AGENTS.md`](./AGENTS.md)** | Boot sequence, namespace guardrails (`rtr_*`), Gemini 4 SDK rules, and state maintenance protocol. |
| **[`FEATURES.md`](./FEATURES.md)** | Product & UX specification, multi-tier video ingestion, Free-tier custom exercise guard, and interactive sample flows. |
| **[`docs/ONBOARDING_AND_CUJS.md`](./docs/ONBOARDING_AND_CUJS.md)** | Step-by-step Onboarding & Setup CUJs (`O-01`…`O-05`) and Daily Core/Edge-Case CUJs (`C-01`…`C-08`) across Web, PWA, Android, and iOS. |
| **[`ARCHITECTURE.md`](./ARCHITECTURE.md)** | Monorepo package structure (`@reeltorack/*`), API route contracts, Firestore `rtr_*` data models, PWA Share Target, and Cloud Run config. |
| **[`PROGRESSION.md`](./PROGRESSION.md)** | Deterministic math specifications: Native-First template scoring, Biomechanical Gym-Swap Matrix, `lb`/`kg` hardware quantization, and Webhook Double Progression. |
| **[`docs/HEVY_API_REFERENCE.md`](./docs/HEVY_API_REFERENCE.md)** | Verified Hevy OpenAPI schemas, enum lists, OAuth 2.0 & `Hevy-Signature` webhook contracts, and live-server response quirks. |
| **[`TODO.md`](./TODO.md)** | Dependency-ordered, test-gated task backlog (`T-000` … `T-022`). |
| **[`HANDOVER.md`](./HANDOVER.md)** | Live engineering handover log, environment checklist, and deployment status. |

---

## Quickstart (Local Development)

```bash
pnpm install
cp .env.example .env.local
# Run unit & API route integration suite
pnpm test && pnpm typecheck
# Start local web studio on http://localhost:3000
pnpm dev:web
```

---

## Tech Stack Summary

- **Monorepo:** `pnpm` workspaces + TypeScript + Vitest (`100%` deterministic coverage on compiler & progression math)
- **Web, PWA & Mobile:** Next.js 15 (App Router, standalone output, installable mobile PWA Share Target) + Expo React Native (`mobile-expo` for iOS & Android)
- **AI Engine:** `@google/genai` (`>= 3.8.0`) Interactions API — `gemini-4-hydrogen` (Static 1-FPS for Shorts/Reels/Gym Scans; `processing: "agentic"` for long-form YouTube breakdowns)
- **Hevy Integration:** Hevy OAuth 2.0 (`hevy.com/oauth/authorize`, `hevy.com/api/token`), REST v1 (`exercise_templates`, `routine_folders`, `routines`, `workouts`), and HMAC-verified `workout.created` Webhooks
- **Storage & Hosting:** Browser `localStorage` (`reeltorack_hevy_state_v1`) + isolated Cloud Firestore (`rtr_*`) on Google Cloud Run (`reeltorack-hevy`, scale-to-zero `512Mi`)
