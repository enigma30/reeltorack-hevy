# Hevy Public API & OAuth 2.0 Reference

> **For Engineers & AI Agents:** Verified against Hevy's OpenAPI specification (`api.hevyapp.com`) and Developer Portal (`developers.hevy.com`). Always consult this file before modifying `@reeltorack/hevy-client` so live-server quirks do not break production requests.

---

## 1. Base URLs, OAuth Console & Scopes

- **OAuth Apps Console:** `https://developers.hevy.com/apps` *(Personal single-user API keys live at `https://developers.hevy.com/api-key`)*
- **REST API Base URL:** `https://api.hevyapp.com`
- **OAuth 2.0 Authorization URL:** `https://hevy.com/oauth/authorize`
- **OAuth 2.0 Token URL:** `https://hevy.com/api/token`
- **Verified OAuth App Scopes (`developers.hevy.com/authentication`):**
  - `read-workout` — Read workouts and exercise history *(required for `workout.created` webhooks & progression)*
  - `modify-routine` — Read, create, and edit routines and routine folders *(includes `read-routine`)*
  - `modify-exercise` — Read exercises, create custom exercise templates, and manage pinned notes *(includes `read-exercise`)*
  - *(Note: `user_id`, `username`, and `profile_pic` are returned automatically on `/api/token` code exchange.)*
- **Two Supported Auth Headers on `api.hevyapp.com`:**
  1. **OAuth App Bearer Token (Multi-User Production):**
     `Authorization: Bearer <access_token>`
  2. **Personal Developer API Key (Optional Local Dev Header):**
     `api-key: <HEVY_API_KEY>`

> **Portal Notes:**
> - Newly created OAuth apps in `Development` status support up to **10 connected Hevy accounts** out-of-the-box; submit app review in `developers.hevy.com/apps` to remove the 10-account development cap for general public access.

---

## 2. OAuth 2.0 Token Lifecycle

### 2.1 Step 1 — Redirect User to Authorize
```http
GET https://hevy.com/oauth/authorize?client_id={HEVY_CLIENT_ID}&redirect_uri={ENCODED_CALLBACK_URL}&state={RANDOM_HEX}&response_type=code
```
- Callback returns `?code={SINGLE_USE_10_MIN_CODE}&state={STATE}`.

### 2.2 Step 2 — Exchange Code (`POST https://hevy.com/api/token`)
```http
POST https://hevy.com/api/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code={AUTH_CODE}&client_id={HEVY_CLIENT_ID}&client_secret={HEVY_CLIENT_SECRET}&redirect_uri={CALLBACK_URL}
```
**Response (`200 OK`):**
```json
{
  "access_token": "eyJ...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "def502...",
  "user_id": "5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c",
  "username": "lifter_handle",
  "profile_pic": "https://..."
}
```
- **IMPORTANT:** Persist `user_id`, `username`, and `profile_pic` on initial exchange. Refresh responses (`grant_type=refresh_token`) do not re-send profile metadata, and incoming OAuth webhooks identify users strictly by `user_id`.

### 2.3 Step 3 — Refresh Expired Access Token (`expires_in = 3600s`)
```http
POST https://hevy.com/api/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&refresh_token={REFRESH_TOKEN}&client_id={HEVY_CLIENT_ID}&client_secret={HEVY_CLIENT_SECRET}
```

---

## 3. Verified Endpoint Schemas & Live Server Quirks

### 3.1 Exercise Templates (`GET` & `POST /v1/exercise_templates`)

- **`GET /v1/exercise_templates?page=1&pageSize=100`** — Paginate until `page >= page_count`.
- **`POST /v1/exercise_templates` — Create Custom Exercise Template:**
  ```json
  {
    "exercise": {
      "title": "Katana Tricep Extension (Cable)",
      "exercise_type": "weight_reps",
      "equipment_category": "machine",
      "muscle_group": "triceps",
      "other_muscles": ["shoulders"]
    }
  }
  ```
  - **Valid Enums:**
    - `CustomExerciseType`: `"weight_reps" | "reps_only" | "bodyweight_reps" | "bodyweight_assisted_reps" | "duration" | "weight_duration" | "distance_duration" | "short_distance_weight"`
    - `EquipmentCategory`: `"none" | "barbell" | "dumbbell" | "kettlebell" | "machine" | "plate" | "resistance_band" | "suspension" | "other"` *(There is NO `"cable"` enum value—cable exercises map to `"machine"` or `"other"`.)*
    - `MuscleGroup`: `"abdominals" | "shoulders" | "biceps" | "triceps" | "forearms" | "quadriceps" | "hamstrings" | "calves" | "glutes" | "abductors" | "adductors" | "lats" | "upper_back" | "traps" | "lower_back" | "chest" | "cardio" | "neck" | "full_body" | "other"`
  - **Three Live-Server Quirks on `POST /v1/exercise_templates`:**
    1. **Plain-Text vs. JSON Response Body:** The live Hevy server may return a plain-text ID string instead of `{ "id": ... }`. Parse `await res.text()` resiliently and fall back to querying `GET /v1/exercise_templates` by `title` + `is_custom === true`.
    2. **Create-Only (No `PUT` or `DELETE`):** Always deduplicate case-insensitively against existing user templates before calling `POST`.
    3. **Free-Tier 7-Custom-Exercise Limit (`HTTP 403`):** Free accounts return `403` (`exceeds-custom-exercise-limit`) after 7 custom templates; catch `403` and fall back to the closest native `exercise_template_id` + `[Custom Variant: ...]` note.

### 3.2 Routine Folders (`GET` & `POST /v1/routine_folders`)
```json
{
  "routine_folder": {
    "title": "ReelToRack"
  }
}
```

### 3.3 Routines (`GET`, `POST /v1/routines`, `PUT /v1/routines/{routineId}`)
- `POST /v1/routines` accepts `folder_id` inside `routine`.
- **Free-Tier 4-Routine Cap (`HTTP 403 routine-limit-exceeded`):** Free Hevy accounts are capped at **4 saved routines** (`POST /v1/routines` returns `403` `{"error":"routine-limit-exceeded"}`). ReelToRack handles this via `GET /v1/routines` + `PUT /v1/routines/{routineId}` in-place slot replacement after snapshotting the displaced routine for 1-Tap Undo restore.
- `PUT /v1/routines/{routineId}` **does NOT accept `folder_id`**—strip `folder_id` on `PUT` requests.
- **Live Validator Quirk on `PUT /v1/routines/{routineId}` (`rep_range`):** Even though Hevy's `openapi.json` marks `PutRoutinesRequestSet.rep_range` as `nullable: true`, the live server validator rejects `"rep_range": null` with `400 {"error":"Expected object, received null"}`. On `PUT` requests, **omit the `rep_range` key completely** whenever a set has no rep range (e.g., warmup sets, timed sets, or fixed-rep backup sets), and omit `null` sub-keys inside `rep_range`.
- All `weight_kg` values are stored in **kilograms**, even when the user's Hevy app displays pounds (`1 lb = 0.45359237 kg`).

### 3.4 Webhooks & Workouts (`workout.created` -> `GET /v1/workouts/{workoutId}`)
- **App Webhook URL Requirement:** Public `https://` URLs only.
- **Signature Verification:** `Hevy-Signature: sha256=<hex_hmac_sha256_of_raw_body>`, signed using the OAuth `client_secret` (or configured `HEVY_WEBHOOK_SECRET`).
