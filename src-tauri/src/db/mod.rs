pub mod migrations;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use chrono::Utc;
use rusqlite::{params, Connection};
use serde::Serialize;
use thiserror::Error;

use migrations::MIGRATIONS;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Database mutex poisoned")]
    LockPoisoned,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub db_path: String,
    pub total_documents: i64,
    pub book_count: i64,
    pub paper_count: i64,
}

pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
}

impl Database {
    /// Opens (or creates) the persistent SQLite database in `app_data_dir` and applies pending migrations.
    pub fn open(app_data_dir: &Path) -> Result<Self, DbError> {
        std::fs::create_dir_all(app_data_dir)?;
        let db_path = app_data_dir.join("papirust.db");
        let conn = Connection::open(&db_path)?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
            ",
        )?;

        let db = Self {
            conn: Mutex::new(conn),
            path: db_path,
        };
        db.run_migrations()?;
        Ok(db)
    }

    /// Opens an in-memory SQLite database with all migrations applied (used for unit tests).
    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;

        let db = Self {
            conn: Mutex::new(conn),
            path: PathBuf::from(":memory:"),
        };
        db.run_migrations()?;
        Ok(db)
    }

    pub fn conn(&self) -> Result<MutexGuard<'_, Connection>, DbError> {
        self.conn.lock().map_err(|_| DbError::LockPoisoned)
    }

    fn run_migrations(&self) -> Result<(), DbError> {
        let mut conn = self.conn()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );
            ",
        )?;

        for &(version, name, sql) in MIGRATIONS {
            let already_applied: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
                params![version],
                |row| row.get(0),
            )?;

            if !already_applied {
                let tx = conn.transaction()?;
                tx.execute_batch(sql)?;
                tx.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
                    params![version, name, Utc::now().to_rfc3339()],
                )?;
                tx.commit()?;
            }
        }

        Ok(())
    }

    pub fn get_all_settings(&self) -> Result<HashMap<String, serde_json::Value>, DbError> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare("SELECT key, value_json FROM settings")?;
        let rows = stmt.query_map([], |row| {
            let key: String = row.get(0)?;
            let value_json: String = row.get(1)?;
            Ok((key, value_json))
        })?;

        let mut map = HashMap::new();
        for row in rows {
            let (key, raw) = row?;
            let value: serde_json::Value = serde_json::from_str(&raw)?;
            map.insert(key, value);
        }
        Ok(map)
    }

    pub fn set_setting(&self, key: &str, value: &serde_json::Value) -> Result<(), DbError> {
        let conn = self.conn()?;
        let raw = serde_json::to_string(value)?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO settings (key, value_json, updated_at)
            VALUES (?1, ?2, ?3)
            ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at
            ",
            params![key, raw, now],
        )?;
        Ok(())
    }

    pub fn get_app_info(&self) -> Result<AppInfo, DbError> {
        let conn = self.conn()?;
        let total_documents: i64 =
            conn.query_row("SELECT COUNT(*) FROM documents", [], |row| row.get(0))?;
        let book_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM documents WHERE kind = 'book'",
            [],
            |row| row.get(0),
        )?;
        let paper_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM documents WHERE kind = 'paper'",
            [],
            |row| row.get(0),
        )?;

        Ok(AppInfo {
            version: env!("CARGO_PKG_VERSION").to_string(),
            db_path: self.path.display().to_string(),
            total_documents,
            book_count,
            paper_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn migrations_run_and_are_idempotent() {
        let db = Database::open_in_memory().expect("open in-memory db");
        db.run_migrations().expect("re-running migrations succeeds");

        let conn = db.conn().expect("lock");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| row.get(0))
            .expect("count migrations");
        assert_eq!(count, MIGRATIONS.len() as i64);
    }

    #[test]
    fn fts5_insert_and_query_works() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let conn = db.conn().expect("lock");

        conn.execute(
            "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                "document",
                "doc-1",
                "doc-1",
                "Attention Is All You Need",
                "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks."
            ],
        )
        .expect("insert fts row");

        let found_id: String = conn
            .query_row(
                "SELECT entity_id FROM search_fts WHERE search_fts MATCH 'transduction'",
                [],
                |row| row.get(0),
            )
            .expect("query fts row");
        assert_eq!(found_id, "doc-1");
    }

    #[test]
    fn settings_roundtrip_persists() {
        let db = Database::open_in_memory().expect("open in-memory db");
        db.set_setting("theme", &json!("obsidian"))
            .expect("set theme");
        db.set_setting("leftSidebarWidth", &json!(264))
            .expect("set width");
        db.set_setting("theme", &json!("papyrus"))
            .expect("update theme");

        let settings = db.get_all_settings().expect("get settings");
        assert_eq!(settings.get("theme"), Some(&json!("papyrus")));
        assert_eq!(settings.get("leftSidebarWidth"), Some(&json!(264)));
    }

    #[test]
    fn foreign_keys_cascade_highlights_on_document_delete() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let conn = db.conn().expect("lock");
        let now = Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'paper', 'pdf', 'Test Paper', ?4, ?4)",
            params!["doc-1", "/tmp/test.pdf", "abc123", now],
        )
        .expect("insert document");

        conn.execute(
            "INSERT INTO highlights (id, document_id, color, kind, page_number, location_json, quote_text, note_md, created_at, updated_at)
             VALUES (?1, ?2, 'amber', 'text', 1, '{}', 'quote', 'note', ?3, ?3)",
            params!["hl-1", "doc-1", now],
        )
        .expect("insert highlight");

        conn.execute("DELETE FROM documents WHERE id = 'doc-1'", [])
            .expect("delete document");

        let hl_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM highlights", [], |row| row.get(0))
            .expect("count highlights");
        assert_eq!(hl_count, 0);
    }
}
