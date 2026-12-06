use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::{Database, DbError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultItem {
    pub entity_type: String,
    pub entity_id: String,
    pub document_id: String,
    pub document_title: String,
    pub document_kind: String,
    pub document_format: String,
    pub page_number: Option<i64>,
    pub snippet: String,
    pub rank: f64,
}

pub fn build_safe_fts_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .map(|part| {
            part.chars()
                .filter(|c| c.is_alphanumeric())
                .collect::<String>()
        })
        .filter(|tok| !tok.is_empty())
        .map(|tok| format!("\"{tok}\"*"))
        .collect();

    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" "))
    }
}

pub fn global_search(
    db: &Database,
    raw_query: &str,
    limit: usize,
) -> Result<Vec<SearchResultItem>, DbError> {
    let Some(fts_query) = build_safe_fts_query(raw_query) else {
        return Ok(Vec::new());
    };

    let capped = limit.clamp(1, 50) as i64;
    let conn = db.conn()?;

    let mut stmt = conn.prepare(
        "SELECT
            search_fts.entity_type,
            search_fts.entity_id,
            search_fts.document_id,
            d.title,
            d.kind,
            d.format,
            h.page_number,
            COALESCE(NULLIF(snippet(search_fts, 4, '«', '»', '…', 18), ''), search_fts.title) AS snippet_text,
            bm25(search_fts) AS rank_score
         FROM search_fts
         JOIN documents d ON d.id = search_fts.document_id
         LEFT JOIN highlights h ON search_fts.entity_type = 'highlight' AND h.id = search_fts.entity_id
         WHERE search_fts MATCH ?1
         ORDER BY rank_score ASC
         LIMIT ?2",
    )?;

    let rows = stmt.query_map(params![fts_query, capped], |row| {
        Ok(SearchResultItem {
            entity_type: row.get(0)?,
            entity_id: row.get(1)?,
            document_id: row.get(2)?,
            document_title: row.get(3)?,
            document_kind: row.get(4)?,
            document_format: row.get(5)?,
            page_number: row.get(6)?,
            snippet: row.get(7)?,
            rank: row.get(8)?,
        })
    })?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r?);
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::annotations::{create_highlight, save_document_note, CreateHighlightInput};
    use chrono::Utc;

    fn seed_doc(db: &Database, id: &str, title: &str, body: &str) {
        let conn = db.conn().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'paper', 'pdf', ?4, ?5, ?5)",
            params![id, format!("/tmp/{id}.pdf"), format!("hash-{id}"), title, now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body)
             VALUES ('document', ?1, ?1, ?2, ?3)",
            params![id, title, body],
        )
        .unwrap();
    }

    #[test]
    fn global_search_finds_documents_highlights_and_notes() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(
            &db,
            "doc-1",
            "Transformer Architecture",
            "Self-attention mechanisms enable parallelizable sequence modeling.",
        );
        create_highlight(
            &db,
            CreateHighlightInput {
                document_id: "doc-1".to_string(),
                color: "amber".to_string(),
                kind: "text".to_string(),
                page_number: Some(4),
                location_json: "{}".to_string(),
                quote_text: "Multi-head attention".to_string(),
                note_md: "Parallelizable subspaces".to_string(),
            },
        )
        .unwrap();
        save_document_note(&db, "doc-1", "Parallelizable attention layers.").unwrap();

        let hits = global_search(&db, "parallelizable", 20).unwrap();
        assert_eq!(hits.len(), 3);
        let types: Vec<&str> = hits.iter().map(|h| h.entity_type.as_str()).collect();
        assert!(types.contains(&"document"));
        assert!(types.contains(&"highlight"));
        assert!(types.contains(&"note"));
    }

    #[test]
    fn global_search_handles_special_punctuation_safely() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-2", "Rust Safety", "Ownership and borrowing.");

        let hits = global_search(&db, "ownership: (borrowing)* \"test\"", 10).unwrap();
        assert_eq!(hits.len(), 0);
        let valid = global_search(&db, "ownership: (borrowing)*", 10).unwrap();
        assert_eq!(valid.len(), 1);
    }
}
