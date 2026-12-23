# PROGRESSION.md — Deterministic Matching, Gym-Swap & Progression Math

> **For AI Agents:** Every calculation in `@reeltorack/compiler` and `@reeltorack/progression` MUST follow these exact deterministic rules and carry `100%` Vitest unit-test coverage. Never delegate ID matching, weight rounding, or progression math to an LLM.

---

## 1. Native-First Hevy Template Matching (`@reeltorack/compiler`)

Given an `ExtractedMovement` $m$ from Gemini 4 and the user's catalog $\mathcal{T}$ of Hevy `ExerciseTemplate` entries (400+ official templates + user's existing `is_custom` templates):

### 1.1 Candidate Scoring Function $S(m, t) \in [0, 1]$
1. **Exact Normalized Title / Curated Alias Table (`Score = 1.00`):**
   - Normalize strings: lowercase, strip parenthetical equipment suffixes e.g. `"Bench Press (Barbell)" -> "bench press"`, expand abbreviations (`"db" -> "dumbbell"`, `"bb" -> "barbell"`, `"rdl" -> "romanian deadlift"`, `"ohp" -> "overhead press"`, `"lat" -> "lateral"` only before `"raise"`).
   - Maintain a curated `CANONICAL_SYNONYMS` dictionary of ~120 high-frequency influencer names -> official Hevy template titles (e.g., `"incline db press" -> "Incline Bench Press (Dumbbell)"`, `"skullcrusher" -> "Skullcrusher (Barbell)"` / `"Skullcrusher (EZ-Bar)"`).
   - If `rawName` or any `canonicalAliases` hits an exact normalized title + matching equipment category, $S = 1.00$.

2. **Composite Weighted Similarity Score (When No Exact Alias Hits):**
   $$S(m, t) = 0.45 \cdot J_{\text{tok}}(m, t) + 0.30 \cdot M_{\text{muscle}}(m, t) + 0.25 \cdot E_{\text{equip}}(m, t)$$
   where:
   - $J_{\text{tok}}(m, t)$ is the maximum weighted token Jaccard similarity across `{m.rawName} U m.canonicalAliases` vs `t.title` (down-weighting generic tokens `"press"`, `"curl"`, `"extension"` and up-weighting anatomical/angle modifiers `"incline"`, `"decline"`, `"preacher"`, `"bayesian"`, `"katana"`, `"pendulum"`, `"meadows"`, `"jefferson"`, `"sissy"`).
   - **Modifier Veto Rule:** If $m.rawName$ contains a biomechanically distinct signature modifier (`"katana"`, `"bayesian"`, `"meadows"`, `"jefferson"`, `"jm press"`, `"lu raise"`, `"zottman"`, `"bear complex"`) that does **not** appear in $t.title$, cap $J_{\text{tok}}(m, t) \le 0.45$ so novel biomechanics moves are **never** falsely collapsed into generic `"Triceps Pushdown"`!
   - $M_{\text{muscle}}(m, t) = 1.0$ if `m.primaryMuscle === t.primary_muscle_group`, $0.5$ if `t.primary_muscle_group` is in `m.secondaryMuscles`, else $0.0$.
   - $E_{\text{equip}}(m, t) = 1.0$ if `m.requiredEquipmentCategory === t.equipment`, $0.4$ if both are free-weight (`barbell`/`dumbbell`/`kettlebell`), else $0.0$.

### 1.2 Resolution Thresholds & Free-Tier Cap Protection
Let $t^* = \arg\max_{t \in \mathcal{T}} S(m, t)$:
- **Case A — Strong Native/Existing Match ($S(m, t^*) \ge 0.82$ and `!m.isChainedComplex`):**
  - Bind directly to `t*.id` (`status: "NATIVE_MATCH"`). Preserves user's Hevy PR graphs and official `thumbnail_url`.
- **Case B — Novel Movement or Chained Complex ($S(m, t^*) < 0.82$ or `m.isChainedComplex`):**
  - Draft a validated `CreateCustomExerciseRequestBody` (`status: "CUSTOM_CANDIDATE"`) **AND** attach `fallbackNativeTemplate = t*` (closest native match with $M_{\text{muscle}} = 1.0$).
  - **7-Slot Free-Tier Guard:** Let $N_{\text{custom}}$ be count of existing `is_custom === true` templates in $\mathcal{T}$.
    - If $N_{\text{custom}} + N_{\text{queued}} \le 7$ (or user has confirmed Hevy Pro), default toggle = **`Mint Custom Exercise`**.
    - If $N_{\text{custom}} + N_{\text{queued}} > 7$ on a Free/unknown tier, default toggle = **`Use Closest Native + Variant Cue`** (user can still override if on Hevy Pro, and HTTP `403 exceeds-custom-exercise-limit` during sync auto-recovers via `fallbackNativeTemplate`).

---

## 2. Biomechanical Gym-Swap & Gym-Custom Adaptation (`@reeltorack/compiler`)

When compiling an `ExtractedMovement` $m$ against an active `GymProfile` $G$:

### 2.1 Hardware Availability Check
Check both `G.availableCategories.includes(m.requiredEquipmentCategory)` AND `G.specificHardware[m.specificHardwareTag]` ( plus load ceiling: if `m.requiredEquipmentCategory === "dumbbell"` and `prescribedLoad > G.increments.dumbbellMax`, flag `"EXCEEDS_MAX_DUMBBELL"`).

### 2.2 Deterministic Substitution Hierarchy (When Hardware Is Missing)
If hardware is unavailable in $G$, select replacement $r$ preserving **(1) `movementPattern`**, **(2) `primaryMuscle`**, and **(3) `resistanceProfile`** (`lengthened_biased` vs `shortened_biased` vs `constant_cable`):

| Missing Hardware / Move | Available in `GymProfile` | Biomechanical Replacement & Adaptation Rule |
|---|---|---|
| **EZ-Curl Bar** (*EZ Skullcrusher / EZ Curl*) | `dualAdjustableCable` -> `dumbbell` | Swap to *Cable Rope Overhead Extension / Cable Rope Curl*; if no cable, *DB Neutral/Supinated Curl* (reduces wrist valgus torque identically to EZ-bar). |
| **Pendulum / Hack Squat** | `smithMachine` -> `dumbbell` | Swap to *Smith Machine Heel-Elevated Squat*; if Hotel DB-only, *Heel-Elevated Goblet / Dual-DB Front Squat (`3s` eccentric + `1.5` bottom pulses if capped at `50 lb`)*. |
| **Dual Adjustable Cable** (*Bayesian Curl / Katana Extension / Cable Fly*) | `dumbbell` + `adjustableBench` | Swap *Bayesian Curl -> Incline `45°` Dumbbell Curl* (matches lengthened biceps shoulder-extension profile!); *Katana Extension -> Seated Overhead Single-DB Extension*; *Cable Fly -> Deep-Stretch DB Fly (stop `15°` before lockout)*. |
| **Heavy Barbell Press / RDL exceeding Hotel `50-lb` DBs** | `dumbbell` (`max <= 50 lb`) | Shift bilateral lift to **unilateral / tempo-intensified variant** (*Bulgarian Split Squat*, *Single-Leg DB RDL*, *1.5-Rep Pause DB Press*) and bump target `rep_range` from `6–8` -> `10–15` so `50-lb` DBs remain genuinely hypertrophic! |
| **Pec Deck / Machine Rear Delt Fly** | `dualAdjustableCable` -> `dumbbell` | Swap to *Cross-Body Dual Cable Rear Delt Fly*; if DB-only, *Chest-Supported Incline DB Rear Delt Raise*. |
| **Lat Pulldown Station** | `pullupBar` -> `dumbbell` | Swap to *Pull-Up / Chin-Up*; if neither exists, *Bench-Supported Dumbbell Pullover + Chest-Supported Row*. |

> **Gym-Specific Custom Exercise Minting:** If the optimal biomechanical substitute for the user's unique gym setup (e.g., *Resistance-Band + Dumbbell Accommodating Press* in a home gym or *Heel-Elevated 1.5-Rep Hotel DB Squat*) has `< 0.82` similarity to Hevy's native catalog, the compiler offers it as a **Gym-Tailored Custom Exercise** (`[Hotel] Heel-Elevated 1.5-Rep DB Squat`)!

---

## 3. Metric/Imperial Hardware Load Quantizer (`@reeltorack/progression`)

Hevy's API stores all weights strictly in **kilograms (`weight_kg`)**, while US gyms use **pound (`lb`)** dumbbells (`5-lb` jumps) and cable stacks (`10-lb` or `15-lb` jumps).

1. **Quantize in the Gym's Native Hardware Unit First:**
   Given raw target weight $W_{\text{raw}}$ (converted to `G.unitSystem`) and hardware step $\Delta_G$ (e.g., `5 lb` for dumbbells, `10 lb` for cable stack without micro-weight, `45 lb + k * 5 lb` for Olympic barbell):
   $$W_{\text{quant}} = \max\left(W_{\min},\; \min\left(W_{\max},\; \Delta_G \cdot \text{round}\left(\frac{W_{\text{raw}}}{\Delta_G}\right)\right)\right)$$
2. **Convert Cleanly to Hevy `weight_kg`:**
   - If `G.unitSystem === "kg"`: `weight_kg = Number(W_quant.toFixed(2))`
   - If `G.unitSystem === "lb"`: `weight_kg = Number((W_quant * 0.45359237).toFixed(2))`
   *(Verification invariant: `Math.round(weight_kg * 2.20462262)` MUST equal `W_quant` so the Hevy mobile UI displays `80 lbs`, never `79.9 lbs`!)*

---

## 4. Increment-Aware Webhook Double Progression (`@reeltorack/progression`)

Standard linear progression fails on machines and dumbbells when the next hardware pin jump $\Delta_G$ is a huge relative jump (e.g., `20 lb -> 25 lb` lateral raise is `+25%`; `80 lb -> 90 lb` cable stack is `+12.5%`).

### 4.1 Dynamic Bridge Rep Ceiling ($R_{\text{bridge}}$)
Using the Epley strength equivalence $W_1 (1 + R_1 / 30) = W_2 (1 + R_2 / 30)$, moving from current load $W_1$ to next available hardware pin $W_2 = W_1 + \Delta_G$ while landing safely at base rep floor $R_{\text{floor}}$ (e.g., `8` reps) requires reaching bridge rep ceiling:
$$R_{\text{bridge}} = \text{clamp}\left(\left\lceil 30 \cdot \left(\frac{W_2}{W_1}\left(1 + \frac{R_{\text{floor}}}{30}\right) - 1\right) \right\rceil,\; R_{\text{end}},\; 20\right)$$

- *Example (`80 lb -> 90 lb` cable stack, base range `8–12`):*
  $W_2 / W_1 = 90 / 80 = 1.125$. For $R_{\text{floor}} = 8$:
  $$R_{\text{bridge}} = \lceil 30 \cdot (1.125 \cdot (1 + 8/30) - 1) \rceil = \lceil 30 \cdot (1.425 - 1) \rceil = \lceil 12.75 \rceil = 13\text{ reps}$$
  Instead of jumping prematurely at `12` reps and failing at `6` reps on `90 lb`, ReelToRack automatically sets the bridging milestone to **`13` (or `14`) reps**!

### 4.2 Post-Workout Webhook Transition Rules (`workout.created`)
For each exercise in a managed Hevy routine matched in `GET /v1/workouts/{workoutId}` across working sets (`type === "normal" | "failure"`):
1. **Level-Up to Next Hardware Pin ($W_1 \to W_1 + \Delta_G$):**
   - Condition: **All** working sets achieved $\text{reps}_i \ge R_{\text{bridge}}$ at load $\ge W_1$ (with optional `rpe <= 9.5`).
   - Action: Save snapshot to `rtr_snapshots`, update `weight_kg` to quantized $W_2 = W_1 + \Delta_G$, reset `rep_range` to `{ start: R_floor, end: R_bridge }`, `reps: R_floor`, and update pinned Hevy exercise `notes`:
     `📈 Progressed 80->90 lb (cleared 13-rep 10-lb stack bridge). Target 8+ clean reps | 🎥 ...`
2. **Micro-Rep Milestone Within Current Pin ($W_1$ stays constant):**
   - Condition: Mean completed reps increased vs target `reps`, but at least one working set `< R_bridge`.
   - Action: Advance target `reps = min(R_bridge, minCompletedReps + 1)` at $W_1$, updating note:
     `🎯 Next session: aim for 12 reps across all 3 sets (13 unlocks 90-lb stack jump) | 🎥 ...`
3. **Stall / Overshoot Protection:**
   - Condition: First working set fell `< R_floor - 1` (`e.g. <= 6 reps`).
   - Action: Hold or step back 1 pin ($W_1 - \Delta_G$) at `R_bridge - 1` reps with a recovery note.

### 4.3 Chained Complex Bottleneck Pacing
For custom chained complexes (`isChainedComplex === true`, $K$ distinct lifts per rep, e.g. $K = 3$ for *Deadlift -> Hang Clean -> Push Press*):
- **True Mechanical Work Tonnage:** $\text{Tonnage}_{\text{mech}} = K \cdot \sum_{\text{sets}} (w_{\text{kg}} \cdot \text{reps})$.
- **Bottleneck Progression Cap:** Progression step $\Delta_G$ uses the smallest hardware increment of the bottleneck lift (`isStrengthBottleneck: true`, e.g., Overhead Press), and $R_{\text{floor}}$ is capped at `5–8` reps to prevent cardiovascular/grip breakdown on earlier phases.
