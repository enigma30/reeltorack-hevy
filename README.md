# ReelToRack for Hevy

> **Turn any YouTube workout, Short, or saved Instagram Reel into a playable Hevy Routine — matched to Hevy's exercise library, auto-minted with missing Custom Exercises, and adapted to your real gym's equipment & weight increments.**

- **Live Web & PWA App:** **https://reeltorack-hevy-544992690643.us-central1.run.app**
- **Repository:** **https://github.com/enigma30/reeltorack-hevy**

---

## Why Lifters Use ReelToRack

1. **Rescue Workouts from Your Saved Folder:** Lifters save dozens of hypertrophy, strength, and conditioning videos on YouTube and Instagram—then rarely run them because manually pausing a video to decode unnamed exercises, set structures, rep ranges, rest periods, and form cues into Hevy takes 15 minutes.
2. **Smart Native-First Matching & Custom Exercise Minting:** Science-based and athletic videos frequently feature movements like *Katana Cable Tricep Extensions*, *Bayesian Cable Curls*, *Meadows Rows*, or *Dumbbell Bear Complexes*. ReelToRack maps standard lifts to Hevy's official 400+ templates (preserving historical PR graphs) and mints custom exercises *only* for genuine catalog gaps—with built-in Hevy Free-tier (`7-slot`) protection.
3. **The Creator's Gym != Your Gym:** A YouTube Push Day filmed in a mega-gym with a *Pendulum Squat*, *Pec Deck*, and *2.5-lb micro-plates* breaks the moment you walk into an apartment gym, garage rack, or hotel fitness center with *50-lb max dumbbells* and *10-lb cable stack jumps*.
4. **Multimodal Video Perception + Webhook Progression:** Unlike text-only assistants, ReelToRack uses **Gemini 4 Multimodal & Agentic Video Understanding** to inspect visual movement frames, grip orientations, and 15-second gym equipment walkthroughs, paired with Hevy OAuth & `workout.created` webhooks for increment-aware Double Progression.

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
