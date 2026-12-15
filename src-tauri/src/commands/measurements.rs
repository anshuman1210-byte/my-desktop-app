use std::fs;
use std::path::PathBuf;

use chrono::{DateTime, Duration, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::pr_engine::round2;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementMetricDto {
    pub id: String,
    pub name: String,
    pub unit_category: String,
    pub custom_unit: Option<String>,
    pub is_builtin: bool,
    pub latest_value_canonical: Option<f64>,
    pub latest_recorded_at: Option<String>,
    pub entry_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementPointDto {
    pub id: String,
    pub recorded_at: String,
    pub date_label: String,
    pub value_canonical: f64,
    pub ema7_canonical: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementSeriesDto {
    pub metric_id: String,
    pub latest_value: Option<f64>,
    pub delta_from_start: Option<f64>,
    pub min_value: Option<f64>,
    pub max_value: Option<f64>,
    pub points: Vec<MeasurementPointDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogMeasurementPayload {
    pub metric_id: String,
    pub value_canonical: f64,
    pub recorded_at: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMetricPayload {
    pub name: String,
    pub unit_category: String,
    pub custom_unit: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPhotoDto {
    pub id: String,
    pub recorded_at: String,
    pub pose: String,
    pub notes: Option<String>,
    pub thumb_data_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePhotoPayload {
    pub data_base64: String,
    pub thumb_base64: Option<String>,
    #[allow(dead_code)]
    pub mime_type: String,
    pub pose: String,
    pub recorded_at: Option<String>,
    pub notes: Option<String>,
}

/// Computes a 7-period Exponential Moving Average (alpha = 2 / (7 + 1) = 0.25).
pub fn compute_ema7(values: &[f64]) -> Vec<f64> {
    const ALPHA: f64 = 0.25;
    let mut out = Vec::with_capacity(values.len());
    for (idx, &v) in values.iter().enumerate() {
        if idx == 0 {
            out.push(round2(v));
        } else {
            let prev = out[idx - 1];
            out.push(round2(ALPHA * v + (1.0 - ALPHA) * prev));
        }
    }
    out
}

#[tauri::command]
pub fn measurement_list_metrics(db: State<'_, Database>) -> AppResult<Vec<MeasurementMetricDto>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT m.id, m.name, m.unit_category, m.custom_unit, m.is_builtin,
                    (SELECT bm.value_canonical FROM body_measurements bm
                     WHERE bm.metric_id = m.id ORDER BY bm.recorded_at DESC LIMIT 1),
                    (SELECT bm.recorded_at FROM body_measurements bm
                     WHERE bm.metric_id = m.id ORDER BY bm.recorded_at DESC LIMIT 1),
                    (SELECT COUNT(*) FROM body_measurements bm WHERE bm.metric_id = m.id)
             FROM measurement_metrics m
             ORDER BY m.sort_order ASC, m.name COLLATE NOCASE ASC",
        )?;

        let rows = stmt.query_map([], |r| {
            Ok(MeasurementMetricDto {
                id: r.get(0)?,
                name: r.get(1)?,
                unit_category: r.get(2)?,
                custom_unit: r.get(3)?,
                is_builtin: r.get::<_, i64>(4)? != 0,
                latest_value_canonical: r.get(5)?,
                latest_recorded_at: r.get(6)?,
                entry_count: r.get(7)?,
            })
        })?;

        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    })
}

const MAX_METRIC_NAME_CHARS: usize = 80;
const MAX_CUSTOM_UNIT_CHARS: usize = 24;
const MAX_MEASUREMENT_NOTES_CHARS: usize = 1000;
const MAX_MEASUREMENT_VALUE: f64 = 10_000.0;

pub(crate) fn validate_measurement_value(val: f64) -> AppResult<f64> {
    if !val.is_finite() || val <= 0.0 || val > MAX_MEASUREMENT_VALUE {
        return Err(AppError::Validation(format!(
            "Measurement value must be a finite number between 0 and {MAX_MEASUREMENT_VALUE}"
        )));
    }
    Ok(round2(val))
}

#[tauri::command]
pub fn measurement_create_metric(
    db: State<'_, Database>,
    payload: CreateMetricPayload,
) -> AppResult<MeasurementMetricDto> {
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > MAX_METRIC_NAME_CHARS {
        return Err(AppError::Validation(format!(
            "Metric name must be between 1 and {MAX_METRIC_NAME_CHARS} characters"
        )));
    }
    if !matches!(
        payload.unit_category.as_str(),
        "weight" | "length" | "percentage" | "custom"
    ) {
        return Err(AppError::Validation(
            "Invalid measurement unit category".to_string(),
        ));
    }
    let custom_unit = payload
        .custom_unit
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref cu) = custom_unit {
        if cu.chars().count() > MAX_CUSTOM_UNIT_CHARS {
            return Err(AppError::Validation(format!(
                "Custom unit cannot exceed {MAX_CUSTOM_UNIT_CHARS} characters"
            )));
        }
    }
    let id = format!("custom-{}", Uuid::now_v7());

    db.with_conn(|conn| {
        let next_order: i64 = conn.query_row(
            "SELECT COALESCE(MAX(sort_order), 15) + 1 FROM measurement_metrics",
            [],
            |r| r.get(0),
        )?;

        conn.execute(
            "INSERT INTO measurement_metrics (id, name, unit_category, custom_unit, is_builtin, sort_order)
             VALUES (?1, ?2, ?3, ?4, 0, ?5)",
            params![id, name, payload.unit_category, custom_unit, next_order],
        )?;
        let _ = crate::commands::sync::set_sync_state(
            conn,
            &format!("metric_ts:{id}"),
            &Utc::now().to_rfc3339(),
        );

        Ok(MeasurementMetricDto {
            id,
            name,
            unit_category: payload.unit_category,
            custom_unit,
            is_builtin: false,
            latest_value_canonical: None,
            latest_recorded_at: None,
            entry_count: 0,
        })
    })
}

#[tauri::command]
pub fn measurement_delete_metric(db: State<'_, Database>, metric_id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        let is_builtin: bool = conn
            .query_row(
                "SELECT is_builtin FROM measurement_metrics WHERE id = ?1",
                params![metric_id],
                |r| Ok(r.get::<_, i64>(0)? != 0),
            )
            .map_err(|_| AppError::NotFound(format!("Metric {metric_id} not found")))?;

        if is_builtin {
            return Err(AppError::Validation(
                "Built-in body metrics cannot be deleted".to_string(),
            ));
        }

        conn.execute(
            "DELETE FROM measurement_metrics WHERE id = ?1 AND is_builtin = 0",
            params![metric_id],
        )?;
        crate::commands::sync::record_tombstone(conn, "measurement_metric", &metric_id)?;
        Ok(())
    })
}

#[tauri::command]
pub fn measurement_log(
    db: State<'_, Database>,
    payload: LogMeasurementPayload,
) -> AppResult<String> {
    let value = validate_measurement_value(payload.value_canonical)?;
    let notes = payload
        .notes
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty());
    if let Some(ref n) = notes {
        if n.chars().count() > MAX_MEASUREMENT_NOTES_CHARS {
            return Err(AppError::Validation(format!(
                "Measurement notes cannot exceed {MAX_MEASUREMENT_NOTES_CHARS} characters"
            )));
        }
    }
    let id = Uuid::now_v7().to_string();
    let now = Utc::now().to_rfc3339();
    let recorded_at = payload
        .recorded_at
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| now.clone());

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO body_measurements (id, metric_id, value_canonical, recorded_at, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, payload.metric_id, value, recorded_at, notes, now],
        )?;
        Ok(id)
    })
}

#[tauri::command]
pub fn measurement_delete(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM body_measurements WHERE id = ?1", params![id])?;
        crate::commands::sync::record_tombstone(conn, "measurement", &id)?;
        Ok(())
    })
}

#[tauri::command]
pub fn measurement_series(
    db: State<'_, Database>,
    metric_id: String,
    days: Option<i64>,
) -> AppResult<MeasurementSeriesDto> {
    let cutoff = match days {
        Some(d) if d > 0 => Some((Utc::now() - Duration::days(d)).to_rfc3339()),
        _ => None,
    };

    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, value_canonical, recorded_at, notes
             FROM body_measurements
             WHERE metric_id = ?1
             ORDER BY recorded_at ASC",
        )?;

        let rows = stmt.query_map(params![metric_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, f64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })?;

        let mut all_rows = Vec::new();
        for r in rows {
            all_rows.push(r?);
        }

        // Compute 7-day EMA across the full history first so window starts smoothly
        let raw_vals: Vec<f64> = all_rows.iter().map(|r| r.1).collect();
        let ema_vals = compute_ema7(&raw_vals);

        let mut points = Vec::new();
        for (idx, (id, val, rec_at, notes)) in all_rows.into_iter().enumerate() {
            if let Some(ref cut) = cutoff {
                if &rec_at < cut {
                    continue;
                }
            }
            let date_label = DateTime::parse_from_rfc3339(&rec_at)
                .map(|dt| dt.format("%Y-%m-%d").to_string())
                .unwrap_or_else(|_| rec_at.chars().take(10).collect());

            points.push(MeasurementPointDto {
                id,
                recorded_at: rec_at,
                date_label,
                value_canonical: round2(val),
                ema7_canonical: ema_vals[idx],
                notes,
            });
        }

        let latest_value = points.last().map(|p| p.value_canonical);
        let delta_from_start = match (points.first(), points.last()) {
            (Some(first), Some(last)) if points.len() >= 2 => {
                Some(round2(last.value_canonical - first.value_canonical))
            }
            _ => None,
        };
        let min_value = points
            .iter()
            .map(|p| p.value_canonical)
            .reduce(f64::min);
        let max_value = points
            .iter()
            .map(|p| p.value_canonical)
            .reduce(f64::max);

        Ok(MeasurementSeriesDto {
            metric_id,
            latest_value,
            delta_from_start,
            min_value,
            max_value,
            points,
        })
    })
}

pub(crate) fn photos_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .state::<crate::io::profiles::ProfilesStore>()
        .active_profile_dir()?
        .join("media")
        .join("photos");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub(crate) fn mime_for_rel_path(rel_path: &str, legacy_hint: &str) -> &'static str {
    if rel_path.ends_with(".png") || legacy_hint == "image/png" {
        "image/png"
    } else if rel_path.ends_with(".webp") || legacy_hint == "image/webp" {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

pub(crate) const MAX_PHOTO_BYTES: usize = 10 * 1024 * 1024; // 10 MB
pub(crate) const MAX_THUMB_BYTES: usize = 2 * 1024 * 1024; // 2 MB

/// Verifies binary magic headers (JPEG, PNG, or WebP) and enforces size caps so
/// non-image or oversized payloads can never be written to disk or served as data URLs.
pub(crate) fn detect_and_validate_image_bytes(
    bytes: &[u8],
    max_bytes: usize,
) -> AppResult<(&'static str, &'static str)> {
    if bytes.len() < 12 {
        return Err(AppError::Validation(
            "Image payload is empty or too small".to_string(),
        ));
    }
    if bytes.len() > max_bytes {
        return Err(AppError::Validation(format!(
            "Image exceeds maximum allowed size ({} MB)",
            max_bytes / (1024 * 1024)
        )));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(("jpg", "image/jpeg"));
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Ok(("png", "image/png"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(("webp", "image/webp"));
    }
    Err(AppError::Validation(
        "Unsupported image format — only valid JPEG, PNG, and WebP files are allowed".to_string(),
    ))
}

#[tauri::command]
pub fn photo_save_base64(
    app: AppHandle,
    db: State<'_, Database>,
    payload: SavePhotoPayload,
) -> AppResult<ProgressPhotoDto> {
    if !matches!(payload.pose.as_str(), "front" | "side" | "back" | "other") {
        return Err(AppError::Validation("Invalid photo pose".to_string()));
    }
    if let Some(ref n) = payload.notes {
        if n.chars().count() > MAX_MEASUREMENT_NOTES_CHARS {
            return Err(AppError::Validation(format!(
                "Photo notes cannot exceed {MAX_MEASUREMENT_NOTES_CHARS} characters"
            )));
        }
    }

    let bytes = decode_base64(&payload.data_base64)
        .ok_or_else(|| AppError::Validation("Invalid base64 image payload".to_string()))?;
    let (ext, verified_mime) = detect_and_validate_image_bytes(&bytes, MAX_PHOTO_BYTES)?;

    let thumb_bytes = match payload.thumb_base64.as_deref() {
        Some(tb) if !tb.trim().is_empty() => {
            let decoded = decode_base64(tb).ok_or_else(|| {
                AppError::Validation("Invalid thumbnail base64 payload".to_string())
            })?;
            detect_and_validate_image_bytes(&decoded, MAX_THUMB_BYTES)?;
            decoded
        }
        _ => bytes.clone(),
    };

    let id = Uuid::now_v7().to_string();
    let rel_path = format!("{id}.{ext}");
    let thumb_rel_path = format!("thumbs/{id}.{ext}");
    let dir = photos_dir(&app)?;
    let full_dest = crate::commands::sync::resolve_safe_photo_path(&dir, &rel_path)?;
    let thumb_dest = crate::commands::sync::resolve_safe_photo_path(&dir, &thumb_rel_path)?;

    fs::write(&full_dest, &bytes)?;
    crate::io::restrict_file_permissions(&full_dest);
    fs::write(&thumb_dest, &thumb_bytes)?;
    crate::io::restrict_file_permissions(&thumb_dest);

    let digest = sha256_hex(&bytes);
    let now = Utc::now().to_rfc3339();
    let recorded_at = payload
        .recorded_at
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| now.clone());

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO progress_photos (id, recorded_at, pose, rel_path, thumb_rel_path, sha256, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                recorded_at,
                payload.pose,
                rel_path,
                thumb_rel_path,
                digest,
                payload.notes,
                now
            ],
        )?;
        Ok(())
    })?;

    let thumb_b64 = encode_base64(&thumb_bytes);
    Ok(ProgressPhotoDto {
        id,
        recorded_at,
        pose: payload.pose,
        notes: payload.notes,
        thumb_data_url: format!("data:{verified_mime};base64,{thumb_b64}"),
    })
}

#[tauri::command]
pub fn photo_list(
    app: AppHandle,
    db: State<'_, Database>,
) -> AppResult<Vec<ProgressPhotoDto>> {
    let dir = photos_dir(&app)?;

    // Fetch metadata and release SQLite mutex before any disk I/O or base64 encoding
    let records: Vec<(String, String, String, String, String, String, Option<String>)> =
        db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, recorded_at, pose, rel_path, thumb_rel_path, sha256, notes
                 FROM progress_photos
                 ORDER BY recorded_at DESC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, Option<String>>(6)?,
                ))
            })?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r?);
            }
            Ok(list)
        })?;

    let mut out = Vec::with_capacity(records.len());
    for (id, recorded_at, pose, rel_path, thumb_rel_path, legacy_hint, notes) in records {
        let thumb_bytes = crate::commands::sync::resolve_safe_photo_path(&dir, &thumb_rel_path)
            .ok()
            .and_then(|p| fs::read(p).ok());
        let bytes = match thumb_bytes {
            Some(b) => Some(b),
            None => crate::commands::sync::resolve_safe_photo_path(&dir, &rel_path)
                .ok()
                .and_then(|p| fs::read(p).ok()),
        };
        if let Some(bytes) = bytes {
            let mime = mime_for_rel_path(&rel_path, &legacy_hint);
            let b64 = encode_base64(&bytes);
            out.push(ProgressPhotoDto {
                id,
                recorded_at,
                pose,
                notes,
                thumb_data_url: format!("data:{mime};base64,{b64}"),
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn photo_get_full(
    app: AppHandle,
    db: State<'_, Database>,
    id: String,
) -> AppResult<String> {
    let dir = photos_dir(&app)?;
    let (rel_path, legacy_hint): (String, String) = db.with_conn(|conn| {
        conn.query_row(
            "SELECT rel_path, sha256 FROM progress_photos WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| AppError::NotFound(format!("Photo {id} not found")))
    })?;

    let safe_path = crate::commands::sync::resolve_safe_photo_path(&dir, &rel_path)?;
    let bytes = fs::read(&safe_path)?;
    let mime = mime_for_rel_path(&rel_path, &legacy_hint);
    let b64 = encode_base64(&bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
pub fn photo_delete(app: AppHandle, db: State<'_, Database>, id: String) -> AppResult<()> {
    let dir = photos_dir(&app)?;
    let paths: Option<(String, String)> = db.with_conn(|conn| {
        let found: Option<(String, String)> = conn
            .query_row(
                "SELECT rel_path, thumb_rel_path FROM progress_photos WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();

        conn.execute("DELETE FROM progress_photos WHERE id = ?1", params![id])?;
        crate::commands::sync::record_tombstone(conn, "photo", &id)?;
        Ok(found)
    })?;

    if let Some((rel, thumb)) = paths {
        if let Ok(safe_rel) = crate::commands::sync::resolve_safe_photo_path(&dir, &rel) {
            let _ = fs::remove_file(safe_rel);
        }
        if thumb != rel {
            if let Ok(safe_thumb) = crate::commands::sync::resolve_safe_photo_path(&dir, &thumb) {
                let _ = fs::remove_file(safe_thumb);
            }
        }
    }
    Ok(())
}

// ============================================================
// Minimal zero-dependency SHA-256 hex digest (FIPS 180-4)
// ============================================================
fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut hex = String::with_capacity(64);
    for word in h {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{word:08x}");
    }
    hex
}

// ============================================================
// Minimal zero-dependency Base64 encoder/decoder
// ============================================================
const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub(crate) fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(B64_TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub(crate) fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let mut lut = [255u8; 256];
    for (i, &c) in B64_TABLE.iter().enumerate() {
        lut[c as usize] = i as u8;
    }

    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if cleaned.len() % 4 != 0 {
        return None;
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for chunk in cleaned.chunks(4) {
        let a = lut[chunk[0] as usize];
        let b = lut[chunk[1] as usize];
        if a == 255 || b == 255 {
            return None;
        }
        let c = if chunk[2] == b'=' { 0 } else { lut[chunk[2] as usize] };
        let d = if chunk[3] == b'=' { 0 } else { lut[chunk[3] as usize] };
        if (chunk[2] != b'=' && c == 255) || (chunk[3] != b'=' && d == 255) {
            return None;
        }
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            out.push((b << 4) | (c >> 2));
        }
        if chunk[3] != b'=' {
            out.push((c << 6) | d);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ema7_smooths_series_deterministically() {
        let vals = vec![80.0, 82.0, 81.0, 80.5];
        let ema = compute_ema7(&vals);
        assert_eq!(ema.len(), 4);
        assert_eq!(ema[0], 80.0);
        assert_eq!(ema[1], 80.5); // 0.25*82 + 0.75*80
        assert_eq!(ema[2], 80.63);
    }

    #[test]
    fn base64_roundtrips_cleanly() {
        let sample = b"IronLog local progress photo test!";
        let encoded = encode_base64(sample);
        let decoded = decode_base64(&encoded).expect("decode should succeed");
        assert_eq!(decoded, sample);
    }

    #[test]
    fn sha256_matches_nist_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn validates_image_magic_headers_and_rejects_non_images() {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, b'J', b'F', b'I', b'F', 0, 1];
        assert_eq!(
            detect_and_validate_image_bytes(&jpeg, MAX_PHOTO_BYTES).unwrap(),
            ("jpg", "image/jpeg")
        );

        let png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13];
        assert_eq!(
            detect_and_validate_image_bytes(&png, MAX_PHOTO_BYTES).unwrap(),
            ("png", "image/png")
        );

        let webp = b"RIFF\x24\x00\x00\x00WEBPVP8 ";
        assert_eq!(
            detect_and_validate_image_bytes(webp, MAX_PHOTO_BYTES).unwrap(),
            ("webp", "image/webp")
        );

        let svg = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>";
        assert!(detect_and_validate_image_bytes(svg, MAX_PHOTO_BYTES).is_err());

        assert!(detect_and_validate_image_bytes(&jpeg, 8).is_err());
    }

    #[test]
    fn measurement_value_validation_rejects_nan_infinity_and_out_of_range() {
        assert_eq!(validate_measurement_value(78.456).unwrap(), 78.46);
        assert!(validate_measurement_value(f64::NAN).is_err());
        assert!(validate_measurement_value(f64::INFINITY).is_err());
        assert!(validate_measurement_value(f64::NEG_INFINITY).is_err());
        assert!(validate_measurement_value(0.0).is_err());
        assert!(validate_measurement_value(-5.0).is_err());
        assert!(validate_measurement_value(10_001.0).is_err());
    }
}
