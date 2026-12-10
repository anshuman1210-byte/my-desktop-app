PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS muscle_groups (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    region      TEXT NOT NULL CHECK (region IN ('upper_push', 'upper_pull', 'legs', 'core', 'cardio')),
    body_side   TEXT NOT NULL CHECK (body_side IN ('anterior', 'posterior', 'both')),
    svg_key     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercises (
    id                   TEXT PRIMARY KEY,
    name                 TEXT NOT NULL,
    equipment            TEXT NOT NULL CHECK (equipment IN (
                             'barbell', 'dumbbell', 'machine', 'cable', 'bodyweight',
                             'kettlebell', 'band', 'smith_machine', 'ez_bar', 'trap_bar', 'other'
                         )),
    exercise_type        TEXT NOT NULL CHECK (exercise_type IN (
                             'weight_reps', 'bodyweight_reps', 'bodyweight_weighted',
                             'bodyweight_assisted', 'duration', 'distance_duration'
                         )),
    instructions         TEXT,
    default_rest_sec     INTEGER,
    weight_unit_override TEXT CHECK (weight_unit_override IN ('kg', 'lb') OR weight_unit_override IS NULL),
    is_custom            INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
    is_archived          INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at           TEXT NOT NULL,
    updated_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercise_muscles (
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    muscle_group_id TEXT NOT NULL REFERENCES muscle_groups(id) ON DELETE RESTRICT,
    role            TEXT NOT NULL CHECK (role IN ('primary', 'secondary')),
    PRIMARY KEY (exercise_id, muscle_group_id)
);

CREATE TABLE IF NOT EXISTS routine_folders (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routines (
    id          TEXT PRIMARY KEY,
    folder_id   TEXT REFERENCES routine_folders(id) ON DELETE SET NULL,
    name        TEXT NOT NULL,
    notes       TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routine_exercises (
    id              TEXT PRIMARY KEY,
    routine_id      TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sort_order      INTEGER NOT NULL,
    superset_id     TEXT,
    rest_seconds    INTEGER,
    notes           TEXT
);

CREATE TABLE IF NOT EXISTS routine_sets (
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

CREATE TABLE IF NOT EXISTS workouts (
    id                  TEXT PRIMARY KEY,
    routine_id          TEXT REFERENCES routines(id) ON DELETE SET NULL,
    title               TEXT NOT NULL,
    notes               TEXT,
    status              TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'discarded')),
    started_at          TEXT NOT NULL,
    ended_at            TEXT,
    duration_seconds    INTEGER,
    total_volume_kg     REAL NOT NULL DEFAULT 0,
    total_working_sets  INTEGER NOT NULL DEFAULT 0,
    total_reps          INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_exercises (
    id              TEXT PRIMARY KEY,
    workout_id      TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id     TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sort_order      INTEGER NOT NULL,
    superset_id     TEXT,
    rest_seconds    INTEGER,
    notes           TEXT
);

CREATE TABLE IF NOT EXISTS workout_sets (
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
    effective_weight_kg REAL,
    e1rm_kg             REAL,
    set_volume_kg       REAL,
    is_completed        INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
    completed_at        TEXT
);

CREATE TABLE IF NOT EXISTS personal_records (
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

CREATE TABLE IF NOT EXISTS measurement_metrics (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    unit_category   TEXT NOT NULL CHECK (unit_category IN ('weight', 'length', 'percentage', 'custom')),
    custom_unit     TEXT,
    is_builtin      INTEGER NOT NULL DEFAULT 1 CHECK (is_builtin IN (0, 1)),
    sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS body_measurements (
    id              TEXT PRIMARY KEY,
    metric_id       TEXT NOT NULL REFERENCES measurement_metrics(id) ON DELETE CASCADE,
    value_canonical REAL NOT NULL,
    recorded_at     TEXT NOT NULL,
    notes           TEXT,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS progress_photos (
    id              TEXT PRIMARY KEY,
    recorded_at     TEXT NOT NULL,
    pose            TEXT NOT NULL CHECK (pose IN ('front', 'side', 'back', 'other')),
    rel_path        TEXT NOT NULL,
    thumb_rel_path  TEXT NOT NULL,
    sha256          TEXT NOT NULL,
    notes           TEXT,
    created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exercises_name ON exercises(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_exercise_muscles_muscle ON exercise_muscles(muscle_group_id);
CREATE INDEX IF NOT EXISTS idx_workouts_status_started ON workouts(status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workout_exercises_workout ON workout_exercises(workout_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_workout_exercises_exercise ON workout_exercises(exercise_id);
CREATE INDEX IF NOT EXISTS idx_workout_sets_we ON workout_sets(workout_exercise_id, set_index);
CREATE INDEX IF NOT EXISTS idx_pr_exercise_type_current ON personal_records(exercise_id, record_type, is_current);
CREATE INDEX IF NOT EXISTS idx_pr_workout ON personal_records(workout_id);
CREATE INDEX IF NOT EXISTS idx_measurements_metric_date ON body_measurements(metric_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_date ON progress_photos(recorded_at DESC);
