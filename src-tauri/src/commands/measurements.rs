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
    pub data_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePhotoPayload {
    pub data_base64: String,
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

#[tauri::command]
pub fn measurement_create_metric(
    db: State<'_, Database>,
    payload: CreateMetricPayload,
) -> AppResult<MeasurementMetricDto> {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("Metric name is required".to_string()));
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
            params![id, name, payload.unit_category, payload.custom_unit, next_order],
        )?;

        Ok(MeasurementMetricDto {
            id,
            name,
            unit_category: payload.unit_category,
            custom_unit: payload.custom_unit,
            is_builtin: false,
            latest_value_canonical: None,
            latest_recorded_at: None,
            entry_count: 0,
        })
    })
}

#[tauri::command]
pub fn measurement_log(
    db: State<'_, Database>,
    payload: LogMeasurementPayload,
) -> AppResult<String> {
    if payload.value_canonical <= 0.0 {
        return Err(AppError::Validation(
            "Measurement value must be greater than 0".to_string(),
        ));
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
            params![
                id,
                payload.metric_id,
                round2(payload.value_canonical),
                recorded_at,
                payload.notes,
                now
            ],
        )?;
        Ok(id)
    })
}

#[tauri::command]
pub fn measurement_delete(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM body_measurements WHERE id = ?1", params![id])?;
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

fn photos_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Internal(e.to_string()))?
        .join("media")
        .join("photos");
    fs::create_dir_all(&dir)?;
    Ok(dir)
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

    let bytes = decode_base64(&payload.data_base64)
        .ok_or_else(|| AppError::Validation("Invalid base64 image payload".to_string()))?;

    let ext = match payload.mime_type.as_str() {
        "image/png" => "png",
        "image/webp" => "webp",
        _ => "jpg",
    };

    let id = Uuid::now_v7().to_string();
    let filename = format!("{id}.{ext}");
    let dir = photos_dir(&app)?;
    let full_path = dir.join(&filename);
    fs::write(&full_path, &bytes)?;

    let now = Utc::now().to_rfc3339();
    let recorded_at = payload
        .recorded_at
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| now.clone());

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO progress_photos (id, recorded_at, pose, rel_path, thumb_rel_path, sha256, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7)",
            params![
                id,
                recorded_at,
                payload.pose,
                filename,
                payload.mime_type,
                payload.notes,
                now
            ],
        )?;
        Ok(())
    })?;

    Ok(ProgressPhotoDto {
        id,
        recorded_at,
        pose: payload.pose,
        notes: payload.notes,
        data_url: format!("data:{};base64,{}", payload.mime_type, payload.data_base64),
    })
}

#[tauri::command]
pub fn photo_list(
    app: AppHandle,
    db: State<'_, Database>,
) -> AppResult<Vec<ProgressPhotoDto>> {
    let dir = photos_dir(&app)?;
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, recorded_at, pose, rel_path, sha256, notes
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
                r.get::<_, Option<String>>(5)?,
            ))
        })?;

        let mut out = Vec::new();
        for r in rows {
            let (id, recorded_at, pose, rel_path, mime_hint, notes) = r?;
            let path = dir.join(&rel_path);
            if let Ok(bytes) = fs::read(&path) {
                let mime = if mime_hint.starts_with("image/") {
                    mime_hint
                } else {
                    "image/jpeg".to_string()
                };
                let b64 = encode_base64(&bytes);
                out.push(ProgressPhotoDto {
                    id,
                    recorded_at,
                    pose,
                    notes,
                    data_url: format!("data:{mime};base64,{b64}"),
                });
            }
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn photo_delete(app: AppHandle, db: State<'_, Database>, id: String) -> AppResult<()> {
    let dir = photos_dir(&app)?;
    db.with_conn(|conn| {
        let rel_path: Option<String> = conn
            .query_row(
                "SELECT rel_path FROM progress_photos WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .ok();

        conn.execute("DELETE FROM progress_photos WHERE id = ?1", params![id])?;
        if let Some(rel) = rel_path {
            let _ = fs::remove_file(dir.join(rel));
        }
        Ok(())
    })
}

// ============================================================
// Minimal zero-dependency Base64 encoder/decoder
// ============================================================
const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(input: &[u8]) -> String {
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

fn decode_base64(input: &str) -> Option<Vec<u8>> {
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
}
