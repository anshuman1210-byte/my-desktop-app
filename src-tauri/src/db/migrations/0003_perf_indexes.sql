-- IronLog Migration 0003: Composite covering indexes for hot workout, routine & analytics queries

CREATE INDEX IF NOT EXISTS idx_workouts_routine_status_started
    ON workouts(routine_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_workout_sets_we_completed
    ON workout_sets(workout_exercise_id, is_completed, set_type, set_index);

CREATE INDEX IF NOT EXISTS idx_routines_folder_sort
    ON routines(folder_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_routine_exercises_routine_sort
    ON routine_exercises(routine_id, sort_order);

ANALYZE;
