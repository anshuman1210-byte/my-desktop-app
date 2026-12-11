mod commands;
mod db;
mod domain;
mod error;
mod io;

use tauri::Manager;

use crate::db::Database;
use crate::io::cloud_sync::CloudSyncStore;
use crate::io::profiles::ProfilesStore;
use crate::io::settings::SettingsStore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve Tauri app_data_dir");

            let profiles_store = ProfilesStore::load_or_create(&app_data_dir)
                .expect("failed to load IronLog profiles.json");
            let active_dir = profiles_store
                .active_profile_dir()
                .expect("failed to resolve active profile directory");

            let db_path = active_dir.join("ironlog.db");
            let settings_path = active_dir.join("settings.json");

            let database = Database::open(&db_path)
                .expect("failed to initialize IronLog SQLite database");
            let settings_store = SettingsStore::load_or_create(&settings_path)
                .expect("failed to load IronLog settings.json");
            let cloud_sync_store = CloudSyncStore::load_or_create(&app_data_dir)
                .expect("failed to load IronLog cloud_sync.json");

            app.manage(profiles_store);
            app.manage(database);
            app.manage(settings_store);
            app.manage(cloud_sync_store);
            Ok(())
        })
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { .. } = _event {
                let app = _window.app_handle();
                if let (Some(db), Some(settings_store)) = (
                    app.try_state::<Database>(),
                    app.try_state::<SettingsStore>(),
                ) {
                    if let Ok(settings) = settings_store.get() {
                        if settings.backup.auto_backup_on_close {
                            if let Err(err) =
                                commands::portability::run_sqlite_backup(app, &db, &settings)
                            {
                                eprintln!("IronLog auto-backup on close failed: {err}");
                            }
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::exercises::exercise_list_muscles,
            commands::exercises::exercise_search,
            commands::exercises::exercise_create_custom,
            commands::exercises::exercise_update,
            commands::exercises::exercise_archive,
            commands::settings::settings_get,
            commands::settings::settings_update,
            commands::settings::app_get_bootstrap_info,
            commands::routines::routine_list_tree,
            commands::routines::routine_get,
            commands::routines::routine_folder_upsert,
            commands::routines::routine_folder_delete,
            commands::routines::routine_save,
            commands::routines::routine_duplicate,
            commands::routines::routine_delete,
            commands::workouts::workout_get,
            commands::workouts::workout_get_active,
            commands::workouts::workout_start,
            commands::workouts::workout_update_meta,
            commands::workouts::workout_add_exercise,
            commands::workouts::workout_update_exercise,
            commands::workouts::workout_swap_exercise,
            commands::workouts::workout_remove_exercise,
            commands::workouts::workout_move_exercise,
            commands::workouts::workout_reorder_exercises,
            commands::workouts::workout_toggle_superset,
            commands::workouts::workout_add_set,
            commands::workouts::workout_prepend_warmup_sets,
            commands::workouts::workout_delete_set,
            commands::workouts::workout_upsert_set,
            commands::workouts::workout_finish,
            commands::workouts::workout_discard,
            commands::workouts::workout_delete,
            commands::workouts::workout_list,
            commands::workouts::workout_repeat,
            commands::workouts::workout_save_as_routine,
            commands::workouts::workout_exercise_history,
            commands::workouts::workout_overload_advice,
            commands::analytics::analytics_overview,
            commands::analytics::analytics_muscle_volume,
            commands::analytics::analytics_exercise_progress,
            commands::analytics::analytics_logged_exercises,
            commands::analytics::analytics_pr_ledger,
            commands::analytics::analytics_muscle_recovery,
            commands::analytics::analytics_cardio_summary,
            commands::analytics::analytics_period_comparison,
            commands::analytics::analytics_strength_standards,
            commands::analytics::analytics_fatigue_check,
            commands::measurements::measurement_list_metrics,
            commands::measurements::measurement_create_metric,
            commands::measurements::measurement_delete_metric,
            commands::measurements::measurement_log,
            commands::measurements::measurement_delete,
            commands::measurements::measurement_series,
            commands::measurements::photo_save_base64,
            commands::measurements::photo_list,
            commands::measurements::photo_get_full,
            commands::measurements::photo_delete,
            commands::portability::backup_create_sqlite,
            commands::portability::backup_restore_sqlite,
            commands::portability::backup_list,
            commands::portability::export_full_json,
            commands::portability::export_workouts_csv,
            commands::portability::import_full_json,
            commands::portability::import_csv,
            commands::portability::db_integrity_check,
            commands::profiles::profile_list,
            commands::profiles::profile_create,
            commands::profiles::profile_update,
            commands::profiles::profile_switch,
            commands::profiles::profile_delete,
            commands::profiles::profile_get_stats,
            commands::sync::sync_config_get,
            commands::sync::sync_config_save,
            commands::sync::sync_config_clear_session,
            commands::sync::sync_get_snapshot,
            commands::sync::sync_apply_remote,
            commands::sync::sync_mark_completed,
            commands::sync::sync_reset_cursor,
            commands::sync::sync_read_photo_bytes,
            commands::sync::sync_write_photo_bytes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
