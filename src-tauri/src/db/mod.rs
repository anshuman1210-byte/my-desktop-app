use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{Connection, OpenFlags, params};
use serde::Deserialize;

use crate::error::{AppError, AppResult};

const SQLITE_MAGIC_HEADER: &[u8; 16] = b"SQLite format 3\0";
const MAX_RESTORE_DB_BYTES: u64 = 256 * 1024 * 1024; // 256 MB

const MIGRATION_0001_INIT: &str = include_str!("migrations/0001_init.sql");
const MIGRATION_0002_CLOUD_SYNC: &str = include_str!("migrations/0002_cloud_sync.sql");
const MIGRATION_0003_PERF_INDEXES: &str = include_str!("migrations/0003_perf_indexes.sql");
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
    /// after rejecting symlinks, checking the SQLite 3 magic header and `PRAGMA quick_check`,
    /// and checkpointing/closing the active connection.
    pub fn restore_from(&self, backup_path: impl AsRef<Path>) -> AppResult<()> {
        let backup_path = backup_path.as_ref();
        Self::validate_backup_file(backup_path)?;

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
        crate::io::restrict_file_permissions(&target_path);
        guard.conn = Self::open_and_init_conn(&target_path)?;
        Ok(())
    }

    /// Validates that `backup_path` is a regular (non-symlink) SQLite 3 file containing
    /// an IronLog schema that passes `PRAGMA quick_check`.
    pub fn validate_backup_file(backup_path: &Path) -> AppResult<()> {
        let meta = fs::symlink_metadata(backup_path).map_err(|_| {
            AppError::NotFound(format!("Backup file not found: {}", backup_path.display()))
        })?;
        if meta.file_type().is_symlink() {
            return Err(AppError::Validation(
                "Refusing to restore database backup through a symbolic link".to_string(),
            ));
        }
        if !meta.file_type().is_file() {
            return Err(AppError::Validation(
                "Selected backup path is not a regular file".to_string(),
            ));
        }
        if meta.len() < 100 || meta.len() > MAX_RESTORE_DB_BYTES {
            return Err(AppError::Validation(
                "Backup file size is outside allowed SQLite bounds".to_string(),
            ));
        }

        let mut header = [0u8; 16];
        {
            let mut f = fs::File::open(backup_path)?;
            f.read_exact(&mut header).map_err(|_| {
                AppError::Validation("Backup file is truncated or unreadable".to_string())
            })?;
        }
        if &header != SQLITE_MAGIC_HEADER {
            return Err(AppError::Validation(
                "Selected file does not have a valid SQLite 3 header".to_string(),
            ));
        }

        let check_conn = Connection::open_with_flags(
            backup_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        let integrity: String = check_conn.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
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
        crate::io::restrict_file_permissions(path);
        Self::configure_pragmas(&conn)?;
        Self::run_migrations_on(&mut conn)?;
        Self::seed_catalog_on(&mut conn)?;
        let _ = conn.execute_batch("PRAGMA optimize;");
        Self::restrict_sidecar_permissions(path);
        Ok(conn)
    }

    fn restrict_sidecar_permissions(path: &Path) {
        let mut wal_os = path.as_os_str().to_os_string();
        wal_os.push("-wal");
        crate::io::restrict_file_permissions(&PathBuf::from(wal_os));

        let mut shm_os = path.as_os_str().to_os_string();
        shm_os.push("-shm");
        crate::io::restrict_file_permissions(&PathBuf::from(shm_os));
    }

    fn configure_pragmas(conn: &Connection) -> AppResult<()> {
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -16000;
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
            (3, "0003_perf_indexes", MIGRATION_0003_PERF_INDEXES),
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

    #[test]
    fn validate_backup_file_rejects_non_sqlite_and_symlinks() {
        let temp_dir =
            std::env::temp_dir().join(format!("ironlog-db-sec-test-{}", uuid::Uuid::now_v7()));
        fs::create_dir_all(&temp_dir).unwrap();

        let fake_path = temp_dir.join("not-a-db.db");
        fs::write(&fake_path, vec![b'A'; 256]).unwrap();
        assert!(Database::validate_backup_file(&fake_path).is_err());

        let valid_path = temp_dir.join("valid.db");
        let _db = Database::open(&valid_path).unwrap();
        assert!(Database::validate_backup_file(&valid_path).is_ok());

        #[cfg(unix)]
        {
            let link_path = temp_dir.join("symlink.db");
            std::os::unix::fs::symlink(&valid_path, &link_path).unwrap();
            assert!(Database::validate_backup_file(&link_path).is_err());
        }

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn migration_0003_creates_composite_perf_indexes() {
        let db = Database::open_in_memory().expect("in-memory DB should initialize");
        let index_names: Vec<String> = db
            .with_conn(|conn| {
                let mut stmt = conn.prepare(
                    "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'",
                )?;
                let rows = stmt
                    .query_map([], |r| r.get::<_, String>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            })
            .expect("index query should succeed");

        for expected in [
            "idx_workouts_routine_status_started",
            "idx_workout_sets_we_completed",
            "idx_routines_folder_sort",
            "idx_routine_exercises_routine_sort",
        ] {
            assert!(
                index_names.iter().any(|n| n == expected),
                "missing expected composite index {expected}"
            );
        }
    }

    #[test]
    fn disk_database_enables_wal_foreign_keys_and_reopens_cleanly() {
        let temp_dir =
            std::env::temp_dir().join(format!("ironlog-db-wal-test-{}", uuid::Uuid::now_v7()));
        fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("ironlog.db");

        {
            let db = Database::open(&db_path).expect("first open should succeed");
            let (journal, fk): (String, i64) = db
                .with_conn(|conn| {
                    let j: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0))?;
                    let f: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0))?;
                    Ok((j, f))
                })
                .unwrap();
            assert_eq!(journal.to_lowercase(), "wal");
            assert_eq!(fk, 1);
        }

        // Reopen existing DB to confirm migrations and PRAGMA optimize remain idempotent
        let reopened = Database::open(&db_path).expect("reopen should succeed");
        let migration_count: i64 = reopened
            .with_conn(|conn| {
                Ok(conn.query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))?)
            })
            .unwrap();
        assert_eq!(migration_count, 3);

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
