# IronLog — Local-First Gym Tracker & Workout Analytics Blueprint (`SPEC.md`)

> **Project Root:** `my-desktop-app` (working product name: **IronLog**)  
> **Stack:** React 19 + TypeScript + Tailwind CSS v4 · Tauri v2 (Rust 2024) · Local SQLite (WAL) + JSON  
> **Hosting / Backend Cost:** **$0/month** (100% local-first, offline-capable, zero external servers)

---

## 1. Product Vision & Core Capabilities

IronLog is a desktop-first, Hevy-inspired strength training tracker, routine planner, body measurement log, and workout analytics platform. Every byte of user data lives locally on disk with instant startup, native OS performance, and full data portability.

### Core Functional Pillars
1. **Live Workout Logger**
   - Start from a saved routine or an empty session with crash-safe auto-persistence (every set edit writes immediately to SQLite as an `in_progress` workout).
   - Set types: `normal`, `warmup`, `dropset`, `failure`; RPE (6.0–10.0 in 0.5 increments) and RIR (0–5) tracking.
   - Superset / giant-set grouping with visual color rails and quick drag-and-drop exercise reordering.
   - **"Previous" ghost values** showing the exact weight × reps from the most recent completed session for that exercise and set index.
   - Per-exercise and global **Rest Timer** driven by a Rust background ticker (resilient to webview throttling) with native desktop notifications and optional audio chime.
   - Built-in **Barbell Plate Calculator** (configurable bar weight and plate inventory) and **Warm-Up Set Generator**.
   - Automatic **Personal Record (PR)** detection on set completion (Max Weight, Max e1RM, Max Set Volume, Max Reps) with inline trophy badges.
   - Post-workout **"Update Routine?"** diff prompt when exercises, sets, or rep targets changed during a routine-based session.

2. **Routine Planner & Training Splits**
   - Folder hierarchy (e.g., *Hypertrophy Block*, *PPL*, *Upper/Lower*, *Deload*).
   - Exercise templates with target rep ranges (`rep_min`–`rep_max`), target RPE, default rest duration, superset groups, and cue notes.
   - One-click routine duplication, archiving, and JSON export/import for sharing templates.

3. **Workout Analytics & Progress Engine**
   - **Exercise Progression:** Time-series charts for Estimated 1RM (e1RM), Max Weight, Best Set Volume, Total Session Volume, and Max Reps, with timeframe filters (`1M`, `3M`, `6M`, `1Y`, `ALL`).
   - **Muscle Volume & Heatmap:** Interactive anterior/posterior SVG body heatmap and weekly effective-set breakdown using fractional muscle attribution (`1.0` primary, `0.5` secondary), excluding warm-up sets.
   - **Consistency & Adherence:** Calendar heatmap, weekly/monthly workout frequency, active streak counter, and average session duration.
   - **Personal Records Ledger:** Filterable PR history with links directly to the originating workout session.

4. **Body Measurements & Progress Tracking**
   - Track body weight (with 7-day exponential moving average trendline), body fat %, and bilateral/unilateral circumferences (neck, shoulders, chest, waist, hips, left/right bicep, forearm, thigh, calf), plus custom user-defined metrics.
   - **Local Progress Photos:** Stored privately in the app data directory (copied & hashed, never uploaded) with a side-by-side comparison view.

5. **Zero-Cost Portability & Backup**
   - Automated rolling SQLite hot backups (`VACUUM INTO`) and human-readable full JSON snapshots.
   - Native **Hevy CSV** and **Strong CSV** importers so existing workout history migrates seamlessly.
   - Optional user-selected backup folder (e.g., iCloud Drive, Dropbox, OneDrive, or a Git-tracked folder) for $0 cross-device archival.

---

## 2. System Architecture

### 2.1 High-Level Architecture

```mermaid
flowchart TB
    subgraph Frontend ["Frontend (WebView — React 19 + TypeScript + Tailwind CSS)"]
        UI["Views & Components\n(Logger, Routines, Analytics, Measurements, Exercises)"]
        State["State Layer\n(Zustand Active Workout Store + TanStack Query Cache)"]
        IPCClient["Typed IPC Client\n(src/lib/ipc.ts — invoke & listen)"]
        UI --> State
        State --> IPCClient
    end

    subgraph Bridge ["Tauri v2 IPC Bridge"]
        Cmd["Commands (#[tauri::command])"]
        Evt["Events (timer:tick, timer:done, db:mutated)"]
    end

    subgraph Backend ["Rust Core (src-tauri)"]
        Handlers["Command Handlers & Input Validation"]
        Domain["Domain & Analytics Engine\n(e1RM, PR Recalc, Fractional Volume, EMA)"]
        Timer["Background Rest Timer Service\n(tokio interval + OS Notification)"]
        IO["Import / Export & Backup Engine\n(Hevy/Strong CSV, JSON Snapshot, VACUUM INTO)"]
        DBLayer["SQLite Repository & Migration Runner\n(rusqlite + r2d2/Mutex, WAL Mode)"]
        Handlers --> Domain
        Handlers --> Timer
        Handlers --> IO
        Domain --> DBLayer
        IO --> DBLayer
    end

    subgraph Storage ["Local Filesystem ($APPDATA/com.anshumanmanickamvinoth.my-desktop-app)"]
        SQLite[("ironlog.db\n(SQLite 3 WAL)")]
        Settings["settings.json\n(Atomic JSON Preferences)"]
        Backups["backups/\n(Rolling .db & .json)"]
        Media["media/photos/\n(Local Progress Photos)"]
    end

    IPCClient <--> Cmd
    Evt --> State
    Cmd <--> Handlers
    Timer --> Evt
    DBLayer <--> SQLite
    Handlers <--> Settings
    IO <--> Backups
    Handlers <--> Media
```

### 2.2 Key Architectural Decisions

| Decision | Choice | Rationale |
| :--- | :--- | :--- |
| **SQLite Engine** | Rust `rusqlite` (with `bundled` SQLite) over `tauri-plugin-sql` | Analytical queries (e1RM windows, fractional muscle volume, retroactive PR recomputation) run natively in Rust/SQLite with strict transactions and zero JS serialization overhead. |
| **SQLite Concurrency** | `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;` | Non-blocking reads during writes, crash safety, and sub-millisecond local write latency. |
| **Hybrid SQLite + JSON** | SQLite for relational/time-series data; JSON for `settings.json`, seed exercise catalog, routine templates, and full backups | Keeps preferences human-editable and version-tolerant while giving workouts and analytics full relational integrity and SQL indexing. |
| **Canonical Units** | Store all mass in `kg`, distance in `m`, length in `cm`, timestamps in ISO-8601 UTC (`TEXT`) | Eliminates floating-point drift when toggling `kg`/`lb` or `cm`/`in`; unit conversion happens strictly at the UI presentation layer. |
| **State Management** | TanStack Query (server-state cache over Tauri IPC) + Zustand (ephemeral UI & active workout draft state) | Clean separation between persisted SQLite reads/invalidations and high-frequency UI interactions (typing reps/weight, drag-and-drop). |
| **Rest Timer** | Rust `tokio` background task emitting Tauri events | WebViews can throttle `setInterval` when minimized or unfocused; a Rust timer stays accurate and triggers native OS notifications reliably. |

---

## 3. Local Storage Layout

All application data is scoped inside Tauri's `app_data_dir()` (on macOS: `~/Library/Application Support/com.anshumanmanickamvinoth.my-desktop-app/`):

```text
$APPDATA/
├── ironlog.db                  # Primary SQLite database (WAL mode)
├── ironlog.db-wal              # SQLite Write-Ahead Log
├── ironlog.db-shm              # SQLite shared-memory index
├── settings.json               # User preferences, plate inventory, e1RM formula
├── backups/
│   ├── auto-2026-12-10.db      # Rolling SQLite VACUUM INTO backups (keep last 14)
│   └── export-2026-12-10.json  # On-demand / weekly portable JSON full archives
└── media/
    └── photos/
        ├── orig/<sha256>.webp  # Converted/compressed progress photos
        └── thumb/<sha256>.webp # 320px thumbnails for fast gallery rendering
```

### `settings.json` Schema (Atomic Write via `.tmp` + `rename`)

```json
{
  "schemaVersion": 1,
  "theme": "dark",
  "units": {
    "weight": "kg",
    "distance": "km",
    "measurement": "cm"
  },
  "analytics": {
    "e1rmFormula": "epley",
    "secondaryMuscleFactor": 0.5,
    "weekStartsOn": "monday"
  },
  "logger": {
    "defaultRestSeconds": 90,
    "autoStartRestTimer": true,
    "timerSoundEnabled": true,
    "timerDesktopNotification": true,
    "showRpeColumn": true,
    "keepScreenAwake": false
  },
  "plateCalculator": {
    "barWeightKg": 20.0,
    "availablePlatesKg": [25, 20, 15, 10, 5, 2.5, 1.25],
    "barWeightLb": 45.0,
    "availablePlatesLb": [45, 35, 25, 10, 5, 2.5]
  },
  "backup": {
    "autoBackupOnClose": true,
    "retentionCount": 14,
    "customExportDir": null
  }
}
```

---

## 4. Relational Data Model (SQLite Schema)

All IDs use **UUIDv7** (time-ordered text UUIDs) so records sort chronologically, merge cleanly across JSON imports, and avoid auto-increment collisions.

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- ============================================================
-- 1. SCHEMA MIGRATIONS
-- ============================================================
CREATE TABLE schema_migrations (
    version     INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ============================================================
-- 2. MUSCLE TAXONOMY & EXERCISE LIBRARY
-- ============================================================
CREATE TABLE muscle_groups (
    id          TEXT PRIMARY KEY,          -- e.g. 'chest', 'lats', 'quads', 'front_delts'
    name        TEXT NOT NULL UNIQUE,      -- Display name
    region      TEXT NOT NULL CHECK (region IN ('upper_push', 'upper_pull', 'legs', 'core', 'cardio')),
    body_side   TEXT NOT NULL CHECK (body_side IN ('anterior', 'posterior', 'both')),
    svg_key     TEXT NOT NULL              -- Maps to frontend anatomical SVG path IDs
);

CREATE TABLE exercises (
    id                  TEXT PRIMARY KEY,  -- UUIDv7 (or stable slug-UUID for built-in catalog)
    name                TEXT NOT NULL,
    equipment           TEXT NOT NULL CHECK (equipment IN (
                            'barbell', 'dumbbell', 'machine', 'cable', 'bodyweight',
                            'kettlebell', 'band', 'smith_machine', 'ez_bar', 'trap_bar', 'other'
                        )),
    exercise_type       TEXT NOT NULL CHECK (exercise_type IN (
                            'weight_reps', 'bodyweight_reps', 'bodyweight_weighted',
                            'bodyweight_assisted', 'duration', 'distance_duration'
                        )),
    instructions        TEXT,
    default_rest_sec    INTEGER,
    weight_unit_override TEXT CHECK (weight_unit_override IN ('kg', 'lb') OR weight_unit_override IS NULL),
    is_custom           INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
    is_archived         INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

-- Supports fractional muscle volume attribution (primary = 1.0, secondary = 0.5)
CREATE TABLE exercise_muscles (
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    muscle_group_id TEXT NOT NULL REFERENCES muscle_groups(id) ON DELETE RESTRICT,
    role            TEXT NOT NULL CHECK (role IN ('primary', 'secondary')),
    PRIMARY KEY (exercise_id, muscle_group_id)
);

-- ============================================================
-- 3. ROUTINE PLANNER & FOLDERS
-- ============================================================
CREATE TABLE routine_folders (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE routines (
    id          TEXT PRIMARY KEY,
    folder_id   TEXT REFERENCES routine_folders(id) ON DELETE SET NULL,
    name        TEXT NOT NULL,
    notes       TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE routine_exercises (
    id              TEXT PRIMARY KEY,
    routine_id      TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sort_order      INTEGER NOT NULL,
    superset_id     TEXT,                  -- Shared UUID/token groups exercises into a superset
    rest_seconds    INTEGER,
    notes           TEXT
);

CREATE TABLE routine_sets (
    id                  TEXT PRIMARY KEY,
    routine_exercise_id TEXT NOT NULL REFERENCES routine_exercises(id) ON DELETE CASCADE,
    set_index           INTEGER NOT NULL,
    set_type            TEXT NOT NULL DEFAULT 'normal'
                        CHECK (set_type IN ('normal', 'warmup', 'dropset', 'failure')),
    target_weight_kg    REAL,
    target_reps_min     INTEGER,
    target_reps_max     INTEGER,
    target_duration_s   INTEGER,
    target_distance_m   REAL,
    target_rpe          REAL CHECK (target_rpe IS NULL OR (target_rpe >= 5.0 AND target_rpe <= 10.0))
);

-- ============================================================
-- 4. WORKOUT LOGS (ACTIVE & COMPLETED SESSIONS)
-- ============================================================
CREATE TABLE workouts (
    id                  TEXT PRIMARY KEY,
    routine_id          TEXT REFERENCES routines(id) ON DELETE SET NULL,
    title               TEXT NOT NULL,
    notes               TEXT,
    status              TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'discarded')),
    started_at          TEXT NOT NULL,
    ended_at            TEXT,
    duration_seconds    INTEGER,
    -- Denormalized summary stats updated inside completion/edit transactions
    total_volume_kg     REAL NOT NULL DEFAULT 0,
    total_working_sets  INTEGER NOT NULL DEFAULT 0,
    total_reps          INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE workout_exercises (
    id              TEXT PRIMARY KEY,
    workout_id      TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sort_order      INTEGER NOT NULL,
    superset_id     TEXT,
    rest_seconds    INTEGER,
    notes           TEXT
);

CREATE TABLE workout_sets (
    id                  TEXT PRIMARY KEY,
    workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
    set_index           INTEGER NOT NULL,
    set_type            TEXT NOT NULL DEFAULT 'normal'
                        CHECK (set_type IN ('normal', 'warmup', 'dropset', 'failure')),
    weight_kg           REAL,
    reps                INTEGER,
    duration_seconds    INTEGER,
    distance_meters     REAL,
    rpe                 REAL CHECK (rpe IS NULL OR (rpe >= 5.0 AND rpe <= 10.0)),
    rir                 INTEGER CHECK (rir IS NULL OR (rir >= 0 AND rir <= 10)),
    -- Cached effective load & e1RM computed by Rust domain engine on write
    effective_weight_kg REAL,
    e1rm_kg             REAL,
    set_volume_kg       REAL,
    is_completed        INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
    completed_at        TEXT
);

-- ============================================================
-- 5. PERSONAL RECORDS LEDGER
-- ============================================================
CREATE TABLE personal_records (
    id                  TEXT PRIMARY KEY,
    exercise_id         TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    workout_id          TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    workout_set_id      TEXT REFERENCES workout_sets(id) ON DELETE CASCADE,
    record_type         TEXT NOT NULL CHECK (record_type IN (
                            'max_weight', 'max_e1rm', 'max_set_volume',
                            'max_reps', 'max_session_volume'
                        )),
    value               REAL NOT NULL,
    previous_value      REAL,
    achieved_at         TEXT NOT NULL,
    is_current          INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0, 1))
);

-- ============================================================
-- 6. BODY MEASUREMENTS & PROGRESS PHOTOS
-- ============================================================
CREATE TABLE measurement_metrics (
    id              TEXT PRIMARY KEY,      -- e.g. 'body_weight', 'body_fat_pct', 'waist', 'bicep_l'
    name            TEXT NOT NULL UNIQUE,
    unit_category   TEXT NOT NULL CHECK (unit_category IN ('weight', 'length', 'percentage', 'custom')),
    custom_unit     TEXT,
    is_builtin      INTEGER NOT NULL DEFAULT 1 CHECK (is_builtin IN (0, 1)),
    sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE body_measurements (
    id              TEXT PRIMARY KEY,
    metric_id       TEXT NOT NULL REFERENCES measurement_metrics(id) ON DELETE CASCADE,
    value_canonical REAL NOT NULL,         -- kg for weight, cm for length, % for percentage
    recorded_at     TEXT NOT NULL,         -- ISO-8601 date/timestamp
    notes           TEXT,
    created_at      TEXT NOT NULL
);

CREATE TABLE progress_photos (
    id              TEXT PRIMARY KEY,
    recorded_at     TEXT NOT NULL,
    pose            TEXT NOT NULL CHECK (pose IN ('front', 'side', 'back', 'other')),
    rel_path        TEXT NOT NULL,         -- Relative to $APPDATA/media/photos/orig/
    thumb_rel_path  TEXT NOT NULL,         -- Relative to $APPDATA/media/photos/thumb/
    sha256          TEXT NOT NULL,
    notes           TEXT,
    created_at      TEXT NOT NULL
);

-- ============================================================
-- 7. PERFORMANCE INDEXES
-- ============================================================
CREATE INDEX idx_exercises_name ON exercises(name COLLATE NOCASE);
CREATE INDEX idx_exercise_muscles_muscle ON exercise_muscles(muscle_group_id);
CREATE INDEX idx_workouts_status_started ON workouts(status, started_at DESC);
CREATE INDEX idx_workout_exercises_workout ON workout_exercises(workout_id, sort_order);
CREATE INDEX idx_workout_exercises_exercise ON workout_exercises(exercise_id);
CREATE INDEX idx_workout_sets_we ON workout_sets(workout_exercise_id, set_index);
CREATE INDEX idx_pr_exercise_type_current ON personal_records(exercise_id, record_type, is_current);
CREATE INDEX idx_pr_workout ON personal_records(workout_id);
CREATE INDEX idx_measurements_metric_date ON body_measurements(metric_id, recorded_at DESC);
CREATE INDEX idx_photos_date ON progress_photos(recorded_at DESC);
```

---

## 5. Domain & Analytics Engine Specifications

All analytical computations execute in Rust (`src-tauri/src/domain/`) to ensure deterministic math, unit consistency, and <25 ms response times across 50,000+ logged sets.

### 5.1 Effective Weight & Bodyweight Normalization
- `weight_reps`: `effective_weight_kg = weight_kg`
- `bodyweight_reps`: `effective_weight_kg = nearest_body_weight_kg(workout.started_at)` (falls back to `75.0 kg` only if no body weight measurement exists, flagged in UI).
- `bodyweight_weighted`: `effective_weight_kg = nearest_body_weight_kg + weight_kg`
- `bodyweight_assisted`: `effective_weight_kg = max(0.0, nearest_body_weight_kg - weight_kg)`

### 5.2 Estimated 1RM (e1RM) Formulas
Only computed for completed sets where `set_type != 'warmup'` and `reps >= 1` and `effective_weight_kg > 0`:
- If `reps == 1`: `e1rm_kg = effective_weight_kg`
- **Epley (default):** `e1rm_kg = effective_weight_kg * (1.0 + reps / 30.0)`
- **Brzycki (optional):** `e1rm_kg = effective_weight_kg * (36.0 / (37.0 - min(reps, 36)))`
- **Guardrail:** Sets with `reps > 15` are flagged as high-rep endurance sets and excluded from `max_e1rm` PR eligibility by default to prevent formula inflation.

### 5.3 Volume & Fractional Muscle Attribution
- **Set Volume (Tonnage):** `set_volume_kg = effective_weight_kg * reps` (only `is_completed = 1` and `set_type != 'warmup'`).
- **Weekly Effective Sets per Muscle:**
  $$\text{EffectiveSets}(m, w) = \sum_{s \in \text{WorkingSets}(w)} \begin{cases} 1.0 & \text{if } m \text{ is primary for } s \\ \alpha & \text{if } m \text{ is secondary for } s \text{ (default } \alpha = 0.5\text{)} \\ 0 & \text{otherwise} \end{cases}$$
- Supports overlaying user-configurable weekly volume targets (e.g., 10–20 sets/week per major muscle group) on the Muscle Distribution view.

### 5.4 Retroactive Personal Record (PR) Engine
When a workout is completed, edited, or deleted:
1. Collect the set of affected `exercise_id`s.
2. Within a single SQLite transaction, delete `personal_records` rows for those `exercise_id`s where `achieved_at >= affected_workout.started_at` (or recompute the full chronological stream for those exercises—typically <500 sets per exercise, taking <2 ms in Rust).
3. Stream completed non-warmup sets ordered by `(workouts.started_at ASC, workout_sets.set_index ASC)`, tracking running maxima for `max_weight`, `max_e1rm`, `max_set_volume`, `max_reps`, and per-workout `max_session_volume`.
4. Insert each new milestone with `previous_value` and mark only the final milestone per `(exercise_id, record_type)` with `is_current = 1`.
5. This guarantees PR badges never become stale or orphaned when a user fixes a typo in an older workout.

### 5.5 Measurement Trend Smoothing
- For body weight and circumferences, compute a **7-day Exponential Moving Average (EMA)** in Rust ($\alpha = 2 / (7 + 1) = 0.25$) alongside raw daily data points so daily water-weight fluctuations do not obscure true trends.

---

## 6. Tauri v2 IPC Contract

All commands return `Result<T, AppError>` where `AppError` serializes as `{ code: string, message: string, details?: unknown }`.

### 6.1 Rust Commands (`#[tauri::command]`)

| Domain | Command | Purpose |
| :--- | :--- | :--- |
| **Workouts** | `workout_get_active()` | Returns current `in_progress` workout with exercises, sets, and ghost `previous` values |
| | `workout_start(routine_id?: string)` | Creates an `in_progress` workout (pre-populated if `routine_id` provided) |
| | `workout_upsert_set(payload)` | Atomic save of a set (weight, reps, RPE, completed); returns updated set + live PR flags |
| | `workout_add_exercise(workout_id, exercise_id)` | Appends exercise + fetches previous session ghost sets |
| | `workout_reorder_exercises(workout_id, ordered_ids)` | Updates `sort_order` and `superset_id` links |
| | `workout_finish(workout_id, notes?, update_routine?: boolean)` | Finalizes duration/totals, runs PR engine, optionally syncs changes back to source routine |
| | `workout_discard(workout_id)` / `workout_delete(workout_id)` | Discards draft or deletes completed workout + recalculates affected PRs |
| | `workout_list(filter)` / `workout_get(workout_id)` | Paginated history feed and full workout detail |
| **Routines** | `routine_list_tree()` | Returns folders + nested routines + exercise summaries |
| | `routine_save(payload)` / `routine_delete(id)` | Transactional create/update of routine, exercises, and target sets |
| | `routine_folder_upsert(payload)` / `routine_folder_delete(id)` | Manage routine folders |
| **Exercises** | `exercise_search(query, muscle?, equipment?)` | Fast indexed search across built-in + custom exercises |
| | `exercise_create_custom(payload)` / `exercise_update(payload)` | Create/edit custom exercises with muscle mappings |
| | `exercise_get_history(exercise_id, limit, offset)` | Chronological history of an exercise across all completed workouts |
| **Analytics** | `analytics_overview(range)` | Weekly volume, session count, total tonnage, streak, consistency calendar |
| | `analytics_muscle_volume(start_date, end_date)` | Effective sets & tonnage per muscle group for heatmap + bar charts |
| | `analytics_exercise_progress(exercise_id, range)` | Time-series of e1RM, max weight, best set volume, session volume |
| | `analytics_pr_ledger(exercise_id?, limit?)` | Current & historical PR milestones |
| **Measurements** | `measurement_list_metrics()` / `measurement_create_metric(payload)` | Built-in + custom body metrics |
| | `measurement_log(metric_id, value_canonical, recorded_at, notes?)` | Record a measurement |
| | `measurement_series(metric_id, range)` | Raw values + 7-day EMA trendline |
| | `photo_import(file_path, pose, recorded_at, notes?)` / `photo_list()` | Copies, hashes, thumbnails, and indexes local progress photos |
| **Timer** | `timer_start(duration_sec, label?)` / `timer_adjust(delta_sec)` / `timer_stop()` | Controls Rust background rest timer |
| **Settings & IO** | `settings_get()` / `settings_update(patch)` | Reads/atomically writes `settings.json` |
| | `backup_create_now()` / `backup_export_json(dest_path)` / `backup_import_json(src_path)` | SQLite hot backup + portable full JSON archive |
| | `import_csv(format: 'hevy' | 'strong', src_path)` | Parses CSV, maps/creates exercises, imports workouts, runs PR engine |

### 6.2 Tauri Events (Backend → Frontend)
- `timer:tick` — `{ remainingSeconds: number, totalSeconds: number, label?: string }`
- `timer:complete` — `{ label?: string }` (also fires OS notification via `tauri-plugin-notification`)
- `backup:completed` — `{ path: string, timestamp: string }`

---

## 7. Frontend Architecture & UX Design

### 7.1 Recommended Dependencies to Add

**Frontend (`package.json`):**
- `tailwindcss` (`^4`), `@tailwindcss/vite` — utility-first styling with dark-first design tokens.
- `zustand` — lightweight state for active workout draft, rest timer banner, and plate calculator modal.
- `@tanstack/react-query` — IPC query caching, optimistic updates, and cache invalidation.
- `react-router-dom` (or `@tanstack/react-router`) — clean client-side navigation.
- `recharts` — responsive, themeable React charts for e1RM curves, volume bars, and EMA body-weight trends.
- `lucide-react` — crisp icons.
- `@dnd-kit/core`, `@dnd-kit/sortable` — accessible drag-and-drop for routine and workout exercise reordering.
- `zod` — runtime validation for `settings.json` and form inputs.
- `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-notification` — native file pickers (CSV/JSON import/export, photo selection) and rest-timer notifications.

**Backend (`src-tauri/Cargo.toml`):**
- `rusqlite = { version = "0.32", features = ["bundled", "chrono", "backup"] }`
- `uuid = { version = "1", features = ["v7", "serde"] }`
- `chrono = { version = "0.4", features = ["serde"] }`
- `tokio = { version = "1", features = ["time", "sync"] }`
- `csv = "1"` (for Hevy/Strong CSV import & export)
- `sha2 = "0.10"`, `image = "0.25"` (for local progress photo hashing & WebP thumbnailing)
- `thiserror = "2"` (structured `AppError`)
- `tauri-plugin-dialog = "2"`, `tauri-plugin-notification = "2"`

### 7.2 Project Directory Structure

```text
my-desktop-app/
├── SPEC.md
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css                    # Tailwind v4 @import & custom theme tokens
│   ├── lib/
│   │   ├── ipc.ts                   # Strongly typed wrappers around invoke()
│   │   ├── units.ts                 # kg<->lb, cm<->in, plate calculator pure math
│   │   └── format.ts                # Duration, date, volume formatting
│   ├── stores/
│   │   ├── useActiveWorkoutStore.ts # Persistent active session + rest timer UI state
│   │   └── useSettingsStore.ts      # Hydrated settings.json state
│   ├── components/
│   │   ├── layout/                  # AppShell, Sidebar, ActiveWorkoutMiniBar
│   │   └── ui/                      # Button, Modal, CommandPalette, PlateCalcPopover
│   └── features/
│       ├── logger/                  # Live workout view, SetRow, SupersetGroup, FinishModal
│       ├── routines/                # Folder tree, RoutineEditor, RoutineCard
│       ├── exercises/               # Exercise catalog, Filters, ExerciseDetailDrawer
│       ├── analytics/               # Dashboard, MuscleHeatmapSVG, ProgressCharts, PRTable
│       ├── measurements/            # BodyMetricsPanel, WeightEMAChart, PhotoCompare
│       └── settings/                # Units, Plate Inventory, Backup/Import-Export
└── src-tauri/
    ├── capabilities/default.json    # Scoped permissions (dialog, notification, opener)
    └── src/
        ├── lib.rs                   # Tauri builder, state init, command registration
        ├── error.rs                 # AppError enum -> JSON IPC error
        ├── db/
        │   ├── mod.rs               # Connection pool / WAL setup / migrations
        │   ├── migrations/          # 0001_init.sql, 0002_seed_catalog.sql
        │   └── seed_exercises.json  # ~250 built-in exercises + muscle mappings
        ├── domain/
        │   ├── analytics.rs         # e1RM, fractional volume, EMA, streaks
        │   ├── pr_engine.rs         # Transactional PR detection & recalculation
        │   └── timer.rs             # Tokio rest-timer service
        ├── io/
        │   ├── settings.rs          # Atomic settings.json read/write
        │   ├── backup.rs            # SQLite VACUUM INTO & full JSON snapshot
        │   └── csv_import.rs        # Hevy & Strong CSV parsers
        └── commands/                # Thin #[tauri::command] adapters per domain
```

### 7.3 Desktop-First UX Details
- **Window Defaults (`tauri.conf.json`):** Update default window size from `800×600` to `1280×840` (`minWidth: 960`, `minHeight: 640`) with title `"IronLog"`.
- **Keyboard-First Logging:** `Tab` moves across Weight → Reps → RPE → Complete checkbox; `Enter` marks set complete and auto-starts the rest timer; `Cmd/Ctrl + K` opens a global command palette to jump to any exercise, routine, or view.
- **Persistent Mini-Bar:** Navigating to Analytics or Measurements during an active workout collapses the logger into a sleek bottom bar showing elapsed duration, active rest countdown, and a one-click "Resume" button.
- **Dark-First Aesthetic:** High-contrast slate/zinc surfaces (`#0B0E14` canvas, `#131822` cards, `#1E2533` elevated borders) with semantic accents (electric blue primary actions, emerald completed sets, amber PR badges, violet superset rails) plus a clean light theme toggle.

---

## 8. Performance Budgets & Verification Strategy

### 8.1 Performance Targets
- **Cold App Startup:** `< 800 ms` to interactive dashboard.
- **Set Completion & Persistence:** `< 16 ms` end-to-end (optimistic UI + SQLite WAL write + live PR check).
- **Analytics Dashboard Render (50,000 sets / ~5 years of logs):** `< 25 ms` SQLite query + Rust aggregation.
- **Exercise Search:** `< 10 ms` keystroke-to-filtered-list across 300+ exercises.

### 8.2 Testing Strategy
- **Rust Core Tests (`cargo test`):** Unit tests for e1RM formulas, fractional muscle volume, 7-day EMA, Hevy/Strong CSV parsing, and full integration tests using in-memory SQLite (`Connection::open_in_memory()`) verifying PR retroactive recalculation on edit/delete.
- **Frontend Tests (`vitest` + `@testing-library/react`):** Pure unit tests for `units.ts` (kg/lb rounding, plate calculator greedy solver) and component tests for `SetRow` keyboard navigation and `RoutineEditor`.
- **Backup Integrity Test:** Automated round-trip test exporting a populated SQLite DB to JSON, importing into a fresh DB, and asserting identical row counts and analytics outputs.

---

## 9. Phased Implementation Roadmap

### Phase 1 — Foundation & Data Layer
- Install Tailwind CSS v4, Zustand, TanStack Query, Lucide, Recharts, and Rust crates (`rusqlite`, `uuid`, `chrono`, `thiserror`, `tokio`).
- Implement SQLite initialization (`WAL`, `foreign_keys`), migration runner, `0001_init.sql`, and seeded exercise + muscle catalog (`~250` exercises).
- Implement `settings.json` atomic persistence and basic AppShell navigation (Sidebar + Routes).
- **Exit Criteria:** App launches into Tauri window, initializes `ironlog.db`, searches seeded exercises via IPC, and persists unit/theme settings across restarts.

### Phase 2 — Routine Planner & Live Workout Logger
- Build Routine Folders, Routine Editor (with target rep ranges, supersets, drag-and-drop), and Exercise Library (including custom exercise creation).
- Build Live Workout Logger with crash-safe auto-save, "Previous" ghost sets, set types, RPE/RIR, plate calculator popover, and Rust background rest timer with native notifications.
- Implement `workout_finish` with automatic PR detection and "Update Routine?" diff sync.
- **Exit Criteria:** Complete a full multi-exercise routine with supersets and rest timers, close/reopen mid-workout without data loss, and view completed workout in History with PR badges.

### Phase 3 — Analytics & Progress Engine
- Implement Rust analytics commands (`analytics_overview`, `analytics_muscle_volume`, `analytics_exercise_progress`, `analytics_pr_ledger`) and retroactive PR recalculation on workout edit/delete.
- Build Analytics Dashboard: consistency calendar heatmap, weekly volume/tonnage trends, interactive anterior/posterior Muscle Heatmap SVG, Exercise Progression deep-dive charts, and PR Ledger.
- **Exit Criteria:** Editing or deleting a past workout updates all charts and PR badges accurately within <25 ms.

### Phase 4 — Body Measurements & Local Progress Photos
- Implement `measurement_metrics`, `body_measurements` logging, and Rust 7-day EMA trend calculations.
- Implement local progress photo import (WebP conversion, SHA-256 deduplication, thumbnailing) and side-by-side comparison viewer.
- Wire bodyweight measurements into `bodyweight_*` exercise effective-load calculations.
- **Exit Criteria:** Log body weight & circumferences, view smoothed EMA trend chart, and compare two local progress photos side-by-side.

### Phase 5 — Zero-Cost Portability, Importers & Polish
- Implement Hevy CSV and Strong CSV importers with exercise auto-matching and preview summary.
- Implement automated rolling SQLite `VACUUM INTO` backups and full JSON export/import.
- Add `Cmd/Ctrl + K` command palette, keyboard shortcuts, CSP hardening in `tauri.conf.json`, and run full Rust + Vitest test suites.
- **Exit Criteria:** Import a real Hevy/Strong CSV export cleanly, export/re-import a full JSON backup with zero data loss, and produce a release macOS `.dmg`/`.app` bundle via `npm run tauri build`.
