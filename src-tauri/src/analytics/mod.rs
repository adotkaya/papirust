use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Duration, NaiveDate, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{Database, DbError};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordHeartbeatInput {
    pub document_id: String,
    pub active_seconds: i64,
    pub progress_pct: f64,
    pub pages_covered: i64,
    pub section_key: Option<String>,
    pub section_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingSessionItem {
    pub id: String,
    pub document_id: String,
    pub document_title: String,
    pub document_kind: String,
    pub started_at: String,
    pub ended_at: String,
    pub active_seconds: i64,
    pub start_progress_pct: f64,
    pub end_progress_pct: f64,
    pub pages_covered: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionTimingItem {
    pub section_key: String,
    pub section_label: String,
    pub active_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyActivityItem {
    pub date: String,
    pub active_seconds: i64,
    pub session_count: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KindComparisonStats {
    pub document_count: i64,
    pub finished_count: i64,
    pub total_active_seconds: i64,
    pub avg_progress_pct: f64,
    pub avg_pages_per_hour: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentAnalyticsRow {
    pub document_id: String,
    pub title: String,
    pub kind: String,
    pub format: String,
    pub status: String,
    pub page_count: i64,
    pub progress_pct: f64,
    pub total_active_seconds: i64,
    pub pages_per_hour: Option<f64>,
    pub estimated_remaining_seconds: Option<i64>,
    pub last_opened_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsDashboard {
    pub total_active_seconds: i64,
    pub active_seconds_last_7_days: i64,
    pub current_streak_days: i64,
    pub longest_streak_days: i64,
    pub overall_pages_per_hour: Option<f64>,
    pub books: KindComparisonStats,
    pub papers: KindComparisonStats,
    pub daily_heatmap: Vec<DailyActivityItem>,
    pub documents: Vec<DocumentAnalyticsRow>,
    pub recent_sessions: Vec<ReadingSessionItem>,
}

pub fn record_reading_heartbeat(
    db: &Database,
    input: RecordHeartbeatInput,
) -> Result<i64, DbError> {
    let conn = db.conn()?;

    if input.active_seconds <= 0 {
        let current: i64 = conn
            .query_row(
                "SELECT total_active_seconds FROM documents WHERE id = ?1",
                params![input.document_id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0);
        return Ok(current);
    }

    let delta = input.active_seconds.clamp(1, 600);
    let now_dt = Utc::now();
    let now = now_dt.to_rfc3339();
    let clamped_pct = input.progress_pct.clamp(0.0, 100.0);
    let pages_delta = input.pages_covered.max(0);

    conn.execute(
        "UPDATE documents
         SET total_active_seconds = total_active_seconds + ?1,
             last_opened_at = ?2,
             updated_at = ?2
         WHERE id = ?3",
        params![delta, now, input.document_id],
    )?;

    if let Some(sec_key) = input
        .section_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let sec_label = input
            .section_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(sec_key);
        conn.execute(
            "INSERT INTO page_timings (document_id, section_key, section_label, active_seconds, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(document_id, section_key) DO UPDATE SET
                section_label = excluded.section_label,
                active_seconds = page_timings.active_seconds + excluded.active_seconds,
                updated_at = excluded.updated_at",
            params![input.document_id, sec_key, sec_label, delta, now],
        )?;
    }

    // Merge into the latest session for this document if it ended within 5 minutes.
    let latest_session: Option<(String, String)> = conn
        .query_row(
            "SELECT id, ended_at FROM reading_sessions
             WHERE document_id = ?1
             ORDER BY ended_at DESC LIMIT 1",
            params![input.document_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let mut merged = false;
    if let Some((sess_id, ended_at_str)) = latest_session {
        if let Ok(ended_dt) = DateTime::parse_from_rfc3339(&ended_at_str) {
            let gap = now_dt
                .signed_duration_since(ended_dt.with_timezone(&Utc))
                .num_seconds();
            if gap <= 300 {
                conn.execute(
                    "UPDATE reading_sessions
                     SET ended_at = ?1,
                         active_seconds = active_seconds + ?2,
                         end_progress_pct = ?3,
                         pages_covered = pages_covered + ?4
                     WHERE id = ?5",
                    params![now, delta, clamped_pct, pages_delta, sess_id],
                )?;
                merged = true;
            }
        }
    }

    if !merged {
        let sess_id = Uuid::new_v4().to_string();
        let started_at = (now_dt - Duration::seconds(delta)).to_rfc3339();
        conn.execute(
            "INSERT INTO reading_sessions
             (id, document_id, started_at, ended_at, active_seconds, start_progress_pct, end_progress_pct, pages_covered)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)",
            params![
                sess_id,
                input.document_id,
                started_at,
                now,
                delta,
                clamped_pct,
                pages_delta
            ],
        )?;
    }

    let updated_total: i64 = conn
        .query_row(
            "SELECT total_active_seconds FROM documents WHERE id = ?1",
            params![input.document_id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(0);

    Ok(updated_total)
}

pub fn get_document_section_timings(
    db: &Database,
    doc_id: &str,
) -> Result<Vec<SectionTimingItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT section_key, section_label, active_seconds
         FROM page_timings
         WHERE document_id = ?1
         ORDER BY active_seconds DESC
         LIMIT 50",
    )?;
    let rows = stmt.query_map(params![doc_id], |row| {
        Ok(SectionTimingItem {
            section_key: row.get(0)?,
            section_label: row.get(1)?,
            active_seconds: row.get(2)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

fn compute_kind_stats(rows: &[DocumentAnalyticsRow], kind: &str) -> KindComparisonStats {
    let subset: Vec<&DocumentAnalyticsRow> = rows.iter().filter(|r| r.kind == kind).collect();
    if subset.is_empty() {
        return KindComparisonStats::default();
    }
    let document_count = subset.len() as i64;
    let finished_count = subset.iter().filter(|r| r.status == "finished").count() as i64;
    let total_active_seconds: i64 = subset.iter().map(|r| r.total_active_seconds).sum();
    let avg_progress_pct =
        subset.iter().map(|r| r.progress_pct).sum::<f64>() / document_count as f64;
    let pace_vals: Vec<f64> = subset.iter().filter_map(|r| r.pages_per_hour).collect();
    let avg_pages_per_hour = if pace_vals.is_empty() {
        0.0
    } else {
        pace_vals.iter().sum::<f64>() / pace_vals.len() as f64
    };

    KindComparisonStats {
        document_count,
        finished_count,
        total_active_seconds,
        avg_progress_pct,
        avg_pages_per_hour,
    }
}

fn compute_streaks(active_dates: &HashSet<NaiveDate>, today: NaiveDate) -> (i64, i64) {
    if active_dates.is_empty() {
        return (0, 0);
    }

    let mut current_streak = 0i64;
    let mut cursor = if active_dates.contains(&today) {
        today
    } else if active_dates.contains(&(today - Duration::days(1))) {
        today - Duration::days(1)
    } else {
        today
    };

    if active_dates.contains(&cursor) {
        while active_dates.contains(&cursor) {
            current_streak += 1;
            cursor -= Duration::days(1);
        }
    }

    let mut sorted: Vec<NaiveDate> = active_dates.iter().copied().collect();
    sorted.sort();
    let mut longest = 0i64;
    let mut run = 0i64;
    let mut prev: Option<NaiveDate> = None;
    for d in sorted {
        if let Some(p) = prev {
            if d == p + Duration::days(1) {
                run += 1;
            } else {
                run = 1;
            }
        } else {
            run = 1;
        }
        if run > longest {
            longest = run;
        }
        prev = Some(d);
    }

    (current_streak, longest)
}

pub fn get_analytics_dashboard(db: &Database) -> Result<AnalyticsDashboard, DbError> {
    let conn = db.conn()?;

    let mut doc_rows = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, title, kind, format, status, page_count, progress_pct, total_active_seconds, last_opened_at
             FROM documents
             ORDER BY total_active_seconds DESC, progress_pct DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, f64>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, Option<String>>(8)?,
            ))
        })?;

        for r in rows {
            let (
                document_id,
                title,
                kind,
                format,
                status,
                page_count,
                progress_pct,
                total_active_seconds,
                last_opened_at,
            ) = r?;

            let completed_pages = (page_count as f64) * (progress_pct / 100.0);
            let mut pages_per_hour = None;
            let mut estimated_remaining_seconds = None;

            if total_active_seconds >= 30 && page_count > 0 && completed_pages > 0.05 {
                let rate = completed_pages / (total_active_seconds as f64 / 3600.0);
                if rate.is_finite() && rate > 0.01 {
                    pages_per_hour = Some((rate * 10.0).round() / 10.0);
                    let remaining_pages = (page_count as f64 - completed_pages).max(0.0);
                    estimated_remaining_seconds =
                        Some(((remaining_pages / rate) * 3600.0).round() as i64);
                }
            } else if total_active_seconds >= 30 && progress_pct > 0.5 && progress_pct < 100.0 {
                let rem = ((100.0 - progress_pct) / progress_pct) * (total_active_seconds as f64);
                estimated_remaining_seconds = Some(rem.round() as i64);
            }

            doc_rows.push(DocumentAnalyticsRow {
                document_id,
                title,
                kind,
                format,
                status,
                page_count,
                progress_pct,
                total_active_seconds,
                pages_per_hour,
                estimated_remaining_seconds,
                last_opened_at,
            });
        }
    }

    let total_active_seconds: i64 = doc_rows.iter().map(|d| d.total_active_seconds).sum();
    let books = compute_kind_stats(&doc_rows, "book");
    let papers = compute_kind_stats(&doc_rows, "paper");

    let pace_samples: Vec<f64> = doc_rows.iter().filter_map(|d| d.pages_per_hour).collect();
    let overall_pages_per_hour = if pace_samples.is_empty() {
        None
    } else {
        let avg = pace_samples.iter().sum::<f64>() / pace_samples.len() as f64;
        Some((avg * 10.0).round() / 10.0)
    };

    let mut daily_map: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    let mut active_dates = HashSet::new();
    let today = Utc::now().date_naive();
    let seven_days_ago = today - Duration::days(6);
    let mut active_seconds_last_7_days = 0i64;

    {
        let mut stmt = conn.prepare(
            "SELECT substr(started_at, 1, 10) AS day, SUM(active_seconds), COUNT(*)
             FROM reading_sessions
             GROUP BY day
             ORDER BY day ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?;
        for r in rows {
            let (day, secs, cnt) = r?;
            if let Ok(parsed_date) = NaiveDate::parse_from_str(&day, "%Y-%m-%d") {
                if secs > 0 {
                    active_dates.insert(parsed_date);
                }
                if parsed_date >= seven_days_ago {
                    active_seconds_last_7_days += secs;
                }
            }
            daily_map.insert(day, (secs, cnt));
        }
    }

    let (current_streak_days, longest_streak_days) = compute_streaks(&active_dates, today);
    let daily_heatmap: Vec<DailyActivityItem> = daily_map
        .into_iter()
        .map(|(date, (active_seconds, session_count))| DailyActivityItem {
            date,
            active_seconds,
            session_count,
        })
        .collect();

    let mut recent_sessions = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT rs.id, rs.document_id, d.title, d.kind, rs.started_at, rs.ended_at,
                    rs.active_seconds, rs.start_progress_pct, rs.end_progress_pct, rs.pages_covered
             FROM reading_sessions rs
             JOIN documents d ON d.id = rs.document_id
             ORDER BY rs.ended_at DESC
             LIMIT 30",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ReadingSessionItem {
                id: row.get(0)?,
                document_id: row.get(1)?,
                document_title: row.get(2)?,
                document_kind: row.get(3)?,
                started_at: row.get(4)?,
                ended_at: row.get(5)?,
                active_seconds: row.get(6)?,
                start_progress_pct: row.get(7)?,
                end_progress_pct: row.get(8)?,
                pages_covered: row.get(9)?,
            })
        })?;
        for r in rows {
            recent_sessions.push(r?);
        }
    }

    Ok(AnalyticsDashboard {
        total_active_seconds,
        active_seconds_last_7_days,
        current_streak_days,
        longest_streak_days,
        overall_pages_per_hour,
        books,
        papers,
        daily_heatmap,
        documents: doc_rows,
        recent_sessions,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_doc(db: &Database, id: &str, kind: &str, pages: i64, progress: f64) {
        let conn = db.conn().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, page_count, progress_pct, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'pdf', ?5, ?6, ?7, ?8, ?8)",
            params![
                id,
                format!("/tmp/{id}.pdf"),
                format!("hash-{id}"),
                kind,
                format!("Title {id}"),
                pages,
                progress,
                now
            ],
        )
        .unwrap();
    }

    #[test]
    fn heartbeat_merges_recent_sessions_and_tracks_page_timings() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-1", "paper", 20, 25.0);

        let t1 = record_reading_heartbeat(
            &db,
            RecordHeartbeatInput {
                document_id: "doc-1".to_string(),
                active_seconds: 15,
                progress_pct: 25.0,
                pages_covered: 1,
                section_key: Some("page-5".to_string()),
                section_label: Some("Page 5".to_string()),
            },
        )
        .unwrap();
        assert_eq!(t1, 15);

        let t2 = record_reading_heartbeat(
            &db,
            RecordHeartbeatInput {
                document_id: "doc-1".to_string(),
                active_seconds: 20,
                progress_pct: 30.0,
                pages_covered: 1,
                section_key: Some("page-5".to_string()),
                section_label: Some("Page 5".to_string()),
            },
        )
        .unwrap();
        assert_eq!(t2, 35);

        let timings = get_document_section_timings(&db, "doc-1").unwrap();
        assert_eq!(timings.len(), 1);
        assert_eq!(timings[0].active_seconds, 35);

        let dash = get_analytics_dashboard(&db).unwrap();
        assert_eq!(dash.recent_sessions.len(), 1);
        assert_eq!(dash.recent_sessions[0].active_seconds, 35);
        assert_eq!(dash.recent_sessions[0].pages_covered, 2);
    }

    #[test]
    fn dashboard_calculates_pace_eta_and_books_vs_papers() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "book-1", "book", 200, 50.0);
        seed_doc(&db, "paper-1", "paper", 10, 50.0);

        record_reading_heartbeat(
            &db,
            RecordHeartbeatInput {
                document_id: "book-1".to_string(),
                active_seconds: 600,
                progress_pct: 50.0,
                pages_covered: 5,
                section_key: None,
                section_label: None,
            },
        )
        .unwrap();
        record_reading_heartbeat(
            &db,
            RecordHeartbeatInput {
                document_id: "paper-1".to_string(),
                active_seconds: 300,
                progress_pct: 50.0,
                pages_covered: 5,
                section_key: None,
                section_label: None,
            },
        )
        .unwrap();

        let dash = get_analytics_dashboard(&db).unwrap();
        assert_eq!(dash.total_active_seconds, 900);
        assert_eq!(dash.books.document_count, 1);
        assert_eq!(dash.papers.document_count, 1);
        assert_eq!(dash.current_streak_days, 1);

        let paper_row = dash
            .documents
            .iter()
            .find(|d| d.document_id == "paper-1")
            .unwrap();
        assert!(paper_row.pages_per_hour.is_some());
        assert_eq!(paper_row.estimated_remaining_seconds, Some(300));
    }
}
