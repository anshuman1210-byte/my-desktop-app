use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{Connection, params};
use serde::Deserialize;

use crate::error::{AppError, AppResult};

const MIGRATION_0001_INIT: &str = include_str!("migrations/0001_init.sql");
const MIGRATION_0002_CLOUD_SYNC: &str = include_str!("migrations/0002_cloud_sync.sql");
const SEED_CATALOG_JSON: &str = include_str!("seed_exercises.json");

struct DbInner {
    conn: Connection,
    path: PathBuf,
}

pub struct Database {
    inner: Mutex<DbInner>,
}

#[derive(Debug, Deserialize)]
struct SeedCatalog {
    muscle_groups: Vec<SeedMuscleGroup>,
    measurement_metrics: Vec<SeedMeasurementMetric>,
    exercises: Vec<SeedExercise>,
}

#[derive(Debug, Deserialize)]
struct SeedMuscleGroup {
    id: String,
    name: String,
    region: String,
    body_side: String,
    svg_key: String,
}

#[derive(Debug, Deserialize)]
struct SeedMeasurementMetric {
    id: String,
    name: String,
    unit_category: String,
    sort_order: i64,
}

#[derive(Debug, Deserialize)]
struct SeedExercise {
    id: String,
    name: String,
    equipment: String,
    exercise_type: String,
    primary: Vec<String>,
    secondary: Vec<String>,
    default_rest_sec: Option<i64>,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> AppResult<Self> {
        let path = path.as_ref().to_path_buf();
        let conn = Self::open_and_init_conn(&path)?;
        Ok(Self {
            inner: Mutex::new(DbInner { conn, path }),
        })
    }

    pub fn switch_to(&self, new_path: impl AsRef<Path>) -> AppResult<()> {
        let new_path = new_path.as_ref().to_path_buf();
        let new_conn = Self::open_and_init_conn(&new_path)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Database mutex poisoned".to_string()))?;
        guard.conn = new_conn;
        guard.path = new_path;
        Ok(())
    }

    /// Safely replaces the active profile's SQLite database file with `backup_path`,
    /// after validating the backup file and checkpointing/closing the active connection.
    pub fn restore_from(&self, backup_path: impl AsRef<Path>) -> AppResult<()> {
        let backup_path = backup_path.as_ref();
        if !backup_path.is_file() {
            return Err(AppError::NotFound(format!(
                "Backup file not found: {}",
                backup_path.display()
            )));
        }

        // Validate backup SQLite file before touching active database
        {
            let check_conn = Connection::open(backup_path)?;
            let integrity: String =
                check_conn.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
            if integrity.to_lowercase() != "ok" {
                return Err(AppError::Validation(format!(
                    "Backup failed SQLite integrity check: {integrity}"
                )));
            }
            let has_workouts: i64 = check_conn.query_row(
                "SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'workouts'",
                [],
                |r| r.get(0),
            )?;
            if has_workouts == 0 {
                return Err(AppError::Validation(
                    "Selected file is not a valid IronLog database backup".to_string(),
                ));
            }
        }

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Database mutex poisoned".to_string()))?;

        let target_path = guard.path.clone();
        let _ = guard.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        // Temporarily swap to an in-memory connection so the OS file handles on target_path close cleanly
        let placeholder = Connection::open_in_memory()?;
        let old_conn = std::mem::replace(&mut guard.conn, placeholder);
        drop(old_conn);

        // Remove any stale WAL/SHM sidecar files before replacing the main DB file
        let mut wal_os = target_path.as_os_str().to_os_string();
        wal_os.push("-wal");
        let _ = fs::remove_file(PathBuf::from(wal_os));

        let mut shm_os = target_path.as_os_str().to_os_string();
        shm_os.push("-shm");
        let _ = fs::remove_file(PathBuf::from(shm_os));

        fs::copy(backup_path, &target_path)?;
        guard.conn = Self::open_and_init_conn(&target_path)?;
        Ok(())
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        Self::run_migrations_on(&mut conn)?;
        Self::seed_catalog_on(&mut conn)?;
        Ok(Self {
            inner: Mutex::new(DbInner {
                conn,
                path: PathBuf::from(":memory:"),
            }),
        })
    }

    pub fn path(&self) -> PathBuf {
        self.inner
            .lock()
            .map(|g| g.path.clone())
            .unwrap_or_default()
    }

    pub fn with_conn<F, T>(&self, f: F) -> AppResult<T>
    where
        F: FnOnce(&mut Connection) -> AppResult<T>,
    {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Database mutex poisoned".to_string()))?;
        f(&mut guard.conn)
    }

    fn open_and_init_conn(path: &Path) -> AppResult<Connection> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut conn = Connection::open(path)?;
        Self::configure_pragmas(&conn)?;
        Self::run_migrations_on(&mut conn)?;
        Self::seed_catalog_on(&mut conn)?;
        Ok(conn)
    }

    fn configure_pragmas(conn: &Connection) -> AppResult<()> {
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            ",
        )?;
        Ok(())
    }

    fn run_migrations_on(conn: &mut Connection) -> AppResult<()> {
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version    INTEGER PRIMARY KEY,
                name       TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );
            ",
        )?;

        let migrations: &[(i64, &str, &str)] = &[
            (1, "0001_init", MIGRATION_0001_INIT),
            (2, "0002_cloud_sync", MIGRATION_0002_CLOUD_SYNC),
        ];

        for (version, name, sql) in migrations {
            let applied: i64 = conn.query_row(
                "SELECT COUNT(1) FROM schema_migrations WHERE version = ?1",
                params![version],
                |row| row.get(0),
            )?;

            if applied == 0 {
                let tx = conn.transaction()?;
                tx.execute_batch(sql)?;
                tx.execute(
                    "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
                    params![version, name],
                )?;
                tx.commit()?;
            }
        }
        Ok(())
    }

    fn seed_catalog_on(conn: &mut Connection) -> AppResult<()> {
        let catalog: SeedCatalog = serde_json::from_str(SEED_CATALOG_JSON)?;
        let now = Utc::now().to_rfc3339();
        let tx = conn.transaction()?;

        for mg in &catalog.muscle_groups {
            tx.execute(
                "INSERT OR IGNORE INTO muscle_groups (id, name, region, body_side, svg_key)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![mg.id, mg.name, mg.region, mg.body_side, mg.svg_key],
            )?;
        }

        for metric in &catalog.measurement_metrics {
            tx.execute(
                "INSERT OR IGNORE INTO measurement_metrics
                 (id, name, unit_category, custom_unit, is_builtin, sort_order)
                 VALUES (?1, ?2, ?3, NULL, 1, ?4)",
                params![metric.id, metric.name, metric.unit_category, metric.sort_order],
            )?;
        }

        for ex in &catalog.exercises {
            tx.execute(
                "INSERT OR IGNORE INTO exercises
                 (id, name, equipment, exercise_type, instructions, default_rest_sec,
                  weight_unit_override, is_custom, is_archived, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL, 0, 0, ?6, ?6)",
                params![
                    ex.id,
                    ex.name,
                    ex.equipment,
                    ex.exercise_type,
                    ex.default_rest_sec,
                    now
                ],
            )?;

            for mg_id in &ex.primary {
                tx.execute(
                    "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                     VALUES (?1, ?2, 'primary')",
                    params![ex.id, mg_id],
                )?;
            }

            for mg_id in &ex.secondary {
                tx.execute(
                    "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                     VALUES (?1, ?2, 'secondary')",
                    params![ex.id, mg_id],
                )?;
            }
        }

        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_and_seeds_idempotently() {
        let db = Database::open_in_memory().expect("in-memory db should initialize");
        db.with_conn(Database::seed_catalog_on)
            .expect("re-seeding should be idempotent");

        let (muscles, exercises, metrics): (i64, i64, i64) = db
            .with_conn(|conn| {
                let m: i64 =
                    conn.query_row("SELECT COUNT(*) FROM muscle_groups", [], |r| r.get(0))?;
                let e: i64 = conn.query_row("SELECT COUNT(*) FROM exercises", [], |r| r.get(0))?;
                let mm: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM measurement_metrics",
                    [],
                    |r| r.get(0),
                )?;
                Ok((m, e, mm))
            })
            .expect("counts query should succeed");

        assert_eq!(muscles, 19);
        assert!(exercises >= 60, "expected at least 60 seeded exercises, got {exercises}");
        assert_eq!(metrics, 15);
    }
}
