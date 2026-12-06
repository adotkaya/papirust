use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{Database, DbError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkItem {
    pub id: String,
    pub document_id: String,
    pub page_number: Option<i64>,
    pub location_json: String,
    pub label: String,
    pub created_at: String,
}

pub fn get_document_file_path(db: &Database, doc_id: &str) -> Result<PathBuf, String> {
    let conn = db.conn().map_err(|e| e.to_string())?;
    let path: Option<String> = conn
        .query_row(
            "SELECT file_path FROM documents WHERE id = ?1",
            params![doc_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    path.map(PathBuf::from)
        .ok_or_else(|| format!("Document not found: {doc_id}"))
}

pub fn save_reading_progress(
    db: &Database,
    doc_id: &str,
    progress_pct: f64,
    last_location: &str,
    page_count: Option<i64>,
) -> Result<(), DbError> {
    let conn = db.conn()?;
    let clamped = progress_pct.clamp(0.0, 100.0);
    let now = Utc::now().to_rfc3339();

    let current_status: Option<String> = conn
        .query_row(
            "SELECT status FROM documents WHERE id = ?1",
            params![doc_id],
            |row| row.get(0),
        )
        .optional()?;

    let Some(status) = current_status else {
        return Ok(());
    };

    let next_status = if status == "archived" {
        "archived"
    } else if clamped >= 99.5 {
        "finished"
    } else if status == "unread" {
        "reading"
    } else {
        status.as_str()
    };

    if let Some(pages) = page_count.filter(|&p| p > 0) {
        conn.execute(
            "UPDATE documents
             SET progress_pct = ?1, last_location = ?2, status = ?3, page_count = ?4,
                 last_opened_at = ?5, updated_at = ?5
             WHERE id = ?6",
            params![clamped, last_location, next_status, pages, now, doc_id],
        )?;
    } else {
        conn.execute(
            "UPDATE documents
             SET progress_pct = ?1, last_location = ?2, status = ?3,
                 last_opened_at = ?4, updated_at = ?4
             WHERE id = ?5",
            params![clamped, last_location, next_status, now, doc_id],
        )?;
    }

    Ok(())
}

pub fn save_document_cover(
    db: &Database,
    covers_dir: &Path,
    doc_id: &str,
    png_bytes: &[u8],
) -> Result<String, String> {
    if png_bytes.is_empty() || png_bytes.len() > 5 * 1024 * 1024 {
        return Err("Invalid cover payload size".to_string());
    }
    if !doc_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
    {
        return Err("Invalid document ID".to_string());
    }

    let conn = db.conn().map_err(|e| e.to_string())?;
    let existing: Option<Option<String>> = conn
        .query_row(
            "SELECT cover_path FROM documents WHERE id = ?1",
            params![doc_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(Some(existing_cover)) = existing {
        let existing_path = covers_dir.join(&existing_cover);
        let size = std::fs::metadata(&existing_path)
            .map(|m| m.len())
            .unwrap_or(0);
        if size >= 3072 {
            return Ok(existing_cover);
        }
    }

    std::fs::create_dir_all(covers_dir).map_err(|e| e.to_string())?;
    let filename = format!("{doc_id}.png");
    let target = covers_dir.join(&filename);
    std::fs::write(&target, png_bytes).map_err(|e| e.to_string())?;

    conn.execute(
        "UPDATE documents SET cover_path = ?1, updated_at = ?2 WHERE id = ?3",
        params![&filename, Utc::now().to_rfc3339(), doc_id],
    )
    .map_err(|e| e.to_string())?;

    Ok(filename)
}

pub fn list_bookmarks(db: &Database, doc_id: &str) -> Result<Vec<BookmarkItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT id, document_id, page_number, location_json, label, created_at
         FROM bookmarks
         WHERE document_id = ?1
         ORDER BY COALESCE(page_number, 0) ASC, created_at DESC",
    )?;
    let rows = stmt.query_map(params![doc_id], |row| {
        Ok(BookmarkItem {
            id: row.get(0)?,
            document_id: row.get(1)?,
            page_number: row.get(2)?,
            location_json: row.get(3)?,
            label: row.get(4)?,
            created_at: row.get(5)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

pub fn create_bookmark(
    db: &Database,
    doc_id: &str,
    page_number: Option<i64>,
    location_json: &str,
    label: &str,
) -> Result<BookmarkItem, DbError> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let clean_label = label.trim();
    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO bookmarks (id, document_id, page_number, location_json, label, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, doc_id, page_number, location_json, clean_label, now],
    )?;
    Ok(BookmarkItem {
        id,
        document_id: doc_id.to_string(),
        page_number,
        location_json: location_json.to_string(),
        label: clean_label.to_string(),
        created_at: now,
    })
}

pub fn delete_bookmark(db: &Database, id: &str) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_doc(db: &Database, id: &str) {
        let conn = db.conn().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, created_at, updated_at)
             VALUES (?1, ?2, 'hash', 'paper', 'pdf', 'Seed Doc', ?3, ?3)",
            params![id, format!("/tmp/{id}.pdf"), now],
        )
        .unwrap();
    }

    #[test]
    fn save_reading_progress_auto_transitions_status() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-1");

        save_reading_progress(&db, "doc-1", 42.0, "{\"page\":5}", Some(12)).unwrap();
        {
            let conn = db.conn().unwrap();
            let (status, pct, pages): (String, f64, i64) = conn
                .query_row(
                    "SELECT status, progress_pct, page_count FROM documents WHERE id = 'doc-1'",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .unwrap();
            assert_eq!(status, "reading");
            assert!((pct - 42.0).abs() < 0.01);
            assert_eq!(pages, 12);
        }

        save_reading_progress(&db, "doc-1", 100.0, "{\"page\":12}", None).unwrap();
        {
            let conn = db.conn().unwrap();
            let status: String = conn
                .query_row(
                    "SELECT status FROM documents WHERE id = 'doc-1'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(status, "finished");
        }
    }

    #[test]
    fn bookmarks_crud_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-2");

        let created = create_bookmark(&db, "doc-2", Some(7), "{\"page\":7}", "Key Proof").unwrap();
        assert_eq!(created.label, "Key Proof");

        let list = list_bookmarks(&db, "doc-2").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].page_number, Some(7));

        delete_bookmark(&db, &created.id).unwrap();
        assert!(list_bookmarks(&db, "doc-2").unwrap().is_empty());
    }
}
