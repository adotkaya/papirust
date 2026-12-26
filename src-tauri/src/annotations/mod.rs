use std::collections::HashSet;

use chrono::Utc;
use regex::Regex;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{Database, DbError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightItem {
    pub id: String,
    pub document_id: String,
    pub color: String,
    pub kind: String,
    pub page_number: Option<i64>,
    pub location_json: String,
    pub quote_text: String,
    pub note_md: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalHighlightItem {
    pub id: String,
    pub document_id: String,
    pub document_title: String,
    pub document_kind: String,
    pub document_format: String,
    pub color: String,
    pub kind: String,
    pub page_number: Option<i64>,
    pub location_json: String,
    pub quote_text: String,
    pub note_md: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateHighlightInput {
    pub document_id: String,
    pub color: String,
    pub kind: String,
    pub page_number: Option<i64>,
    pub location_json: String,
    pub quote_text: String,
    pub note_md: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateHighlightInput {
    pub color: Option<String>,
    pub note_md: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteLinkTarget {
    pub document_id: String,
    pub title: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentNote {
    pub document_id: String,
    pub content_md: String,
    pub updated_at: String,
    pub outgoing_links: Vec<NoteLinkTarget>,
    pub backlinks: Vec<NoteLinkTarget>,
}

fn sanitize_color(color: &str) -> &'static str {
    match color {
        "amber" => "amber",
        "sage" => "sage",
        "sky" => "sky",
        "rose" => "rose",
        "plum" => "plum",
        _ => "amber",
    }
}

fn color_meaning(color: &str) -> &'static str {
    match color {
        "amber" => "Key Idea",
        "sage" => "Definition",
        "sky" => "Evidence",
        "rose" => "Question",
        "plum" => "Reference",
        _ => "Highlight",
    }
}

pub fn list_highlights(db: &Database, doc_id: &str) -> Result<Vec<HighlightItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT id, document_id, color, kind, page_number, location_json, quote_text, note_md, created_at, updated_at
         FROM highlights
         WHERE document_id = ?1
         ORDER BY COALESCE(page_number, 0) ASC, created_at ASC",
    )?;
    let rows = stmt.query_map(params![doc_id], |row| {
        Ok(HighlightItem {
            id: row.get(0)?,
            document_id: row.get(1)?,
            color: row.get(2)?,
            kind: row.get(3)?,
            page_number: row.get(4)?,
            location_json: row.get(5)?,
            quote_text: row.get(6)?,
            note_md: row.get(7)?,
            created_at: row.get(8)?,
            updated_at: row.get(9)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

pub fn list_all_highlights(db: &Database) -> Result<Vec<GlobalHighlightItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT h.id, h.document_id, d.title, d.kind, d.format,
                h.color, h.kind, h.page_number, h.location_json,
                h.quote_text, h.note_md, h.created_at, h.updated_at
         FROM highlights h
         JOIN documents d ON d.id = h.document_id
         ORDER BY h.updated_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(GlobalHighlightItem {
            id: row.get(0)?,
            document_id: row.get(1)?,
            document_title: row.get(2)?,
            document_kind: row.get(3)?,
            document_format: row.get(4)?,
            color: row.get(5)?,
            kind: row.get(6)?,
            page_number: row.get(7)?,
            location_json: row.get(8)?,
            quote_text: row.get(9)?,
            note_md: row.get(10)?,
            created_at: row.get(11)?,
            updated_at: row.get(12)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

pub fn create_highlight(db: &Database, input: CreateHighlightInput) -> Result<HighlightItem, DbError> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let color = sanitize_color(&input.color).to_string();
    let kind = if input.kind == "area" { "area" } else { "text" }.to_string();

    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO highlights (id, document_id, color, kind, page_number, location_json, quote_text, note_md, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            input.document_id,
            color,
            kind,
            input.page_number,
            input.location_json,
            input.quote_text,
            input.note_md,
            now
        ],
    )?;

    conn.execute(
        "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body)
         VALUES ('highlight', ?1, ?2, ?3, ?4)",
        params![id, input.document_id, input.quote_text, input.note_md],
    )?;

    Ok(HighlightItem {
        id,
        document_id: input.document_id,
        color,
        kind,
        page_number: input.page_number,
        location_json: input.location_json,
        quote_text: input.quote_text,
        note_md: input.note_md,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn update_highlight(
    db: &Database,
    id: &str,
    patch: UpdateHighlightInput,
) -> Result<Option<HighlightItem>, DbError> {
    let conn = db.conn()?;
    let existing: Option<HighlightItem> = conn
        .query_row(
            "SELECT id, document_id, color, kind, page_number, location_json, quote_text, note_md, created_at, updated_at
             FROM highlights WHERE id = ?1",
            params![id],
            |row| {
                Ok(HighlightItem {
                    id: row.get(0)?,
                    document_id: row.get(1)?,
                    color: row.get(2)?,
                    kind: row.get(3)?,
                    page_number: row.get(4)?,
                    location_json: row.get(5)?,
                    quote_text: row.get(6)?,
                    note_md: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            },
        )
        .optional()?;

    let Some(mut item) = existing else {
        return Ok(None);
    };

    if let Some(c) = patch.color {
        item.color = sanitize_color(&c).to_string();
    }
    if let Some(note) = patch.note_md {
        item.note_md = note;
    }
    item.updated_at = Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE highlights SET color = ?1, note_md = ?2, updated_at = ?3 WHERE id = ?4",
        params![item.color, item.note_md, item.updated_at, id],
    )?;

    conn.execute(
        "DELETE FROM search_fts WHERE entity_type = 'highlight' AND entity_id = ?1",
        params![id],
    )?;
    conn.execute(
        "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body)
         VALUES ('highlight', ?1, ?2, ?3, ?4)",
        params![id, item.document_id, item.quote_text, item.note_md],
    )?;

    Ok(Some(item))
}

pub fn delete_highlight(db: &Database, id: &str) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute(
        "DELETE FROM search_fts WHERE entity_type = 'highlight' AND entity_id = ?1",
        params![id],
    )?;
    conn.execute("DELETE FROM highlights WHERE id = ?1", params![id])?;
    Ok(())
}

fn fetch_note_links(
    conn: &rusqlite::Connection,
    doc_id: &str,
) -> Result<(Vec<NoteLinkTarget>, Vec<NoteLinkTarget>), DbError> {
    let mut outgoing = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT d.id, d.title, d.kind
             FROM note_links nl
             JOIN documents d ON d.id = nl.target_doc_id
             WHERE nl.source_doc_id = ?1
             ORDER BY lower(d.title) ASC",
        )?;
        let rows = stmt.query_map(params![doc_id], |row| {
            Ok(NoteLinkTarget {
                document_id: row.get(0)?,
                title: row.get(1)?,
                kind: row.get(2)?,
            })
        })?;
        for r in rows {
            outgoing.push(r?);
        }
    }

    let mut backlinks = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT d.id, d.title, d.kind
             FROM note_links nl
             JOIN documents d ON d.id = nl.source_doc_id
             WHERE nl.target_doc_id = ?1
             ORDER BY lower(d.title) ASC",
        )?;
        let rows = stmt.query_map(params![doc_id], |row| {
            Ok(NoteLinkTarget {
                document_id: row.get(0)?,
                title: row.get(1)?,
                kind: row.get(2)?,
            })
        })?;
        for r in rows {
            backlinks.push(r?);
        }
    }

    Ok((outgoing, backlinks))
}

pub fn get_document_note(db: &Database, doc_id: &str) -> Result<DocumentNote, DbError> {
    let conn = db.conn()?;
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT content_md, updated_at FROM document_notes WHERE document_id = ?1",
            params![doc_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let (content_md, updated_at) = row.unwrap_or_default();
    let (outgoing_links, backlinks) = fetch_note_links(&conn, doc_id)?;

    Ok(DocumentNote {
        document_id: doc_id.to_string(),
        content_md,
        updated_at,
        outgoing_links,
        backlinks,
    })
}

pub fn save_document_note(
    db: &Database,
    doc_id: &str,
    content_md: &str,
) -> Result<DocumentNote, DbError> {
    let now = Utc::now().to_rfc3339();
    {
        let conn = db.conn()?;
        conn.execute(
            "INSERT INTO document_notes (document_id, content_md, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(document_id) DO UPDATE SET
                content_md = excluded.content_md,
                updated_at = excluded.updated_at",
            params![doc_id, content_md, now],
        )?;

        // Sync [[Title]] wiki-links into note_links.
        conn.execute(
            "DELETE FROM note_links WHERE source_doc_id = ?1",
            params![doc_id],
        )?;

        if let Ok(re) = Regex::new(r"\[\[([^\[\]]+)\]\]") {
            let mut seen_targets = HashSet::new();
            for cap in re.captures_iter(content_md) {
                let raw_title = cap.get(1).map(|m| m.as_str().trim()).unwrap_or("");
                if raw_title.is_empty() {
                    continue;
                }
                let target_id: Option<String> = conn
                    .query_row(
                        "SELECT id FROM documents WHERE lower(title) = lower(?1) AND id != ?2 LIMIT 1",
                        params![raw_title, doc_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(tid) = target_id {
                    if seen_targets.insert(tid.clone()) {
                        conn.execute(
                            "INSERT OR IGNORE INTO note_links (source_doc_id, target_doc_id) VALUES (?1, ?2)",
                            params![doc_id, tid],
                        )?;
                    }
                }
            }
        }

        let doc_title: String = conn
            .query_row(
                "SELECT title FROM documents WHERE id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_default();

        conn.execute(
            "DELETE FROM search_fts WHERE entity_type = 'note' AND entity_id = ?1",
            params![doc_id],
        )?;
        if !content_md.trim().is_empty() {
            conn.execute(
                "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body)
                 VALUES ('note', ?1, ?1, ?2, ?3)",
                params![doc_id, doc_title, content_md],
            )?;
        }
    }

    get_document_note(db, doc_id)
}

pub fn build_document_markdown(db: &Database, doc_id: &str) -> Result<String, DbError> {
    let (title, authors, year, kind, format, doi, arxiv_id, progress_pct) = {
        let conn = db.conn()?;
        conn.query_row(
            "SELECT title, authors, year, kind, format, doi, arxiv_id, progress_pct
             FROM documents WHERE id = ?1",
            params![doc_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<i32>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, f64>(7)?,
                ))
            },
        )?
    };

    let note = get_document_note(db, doc_id)?;
    let highlights = list_highlights(db, doc_id)?;

    let mut md = String::new();
    md.push_str("---\n");
    md.push_str(&format!("title: \"{}\"\n", title.replace('"', "\\\"")));
    if !authors.is_empty() {
        md.push_str(&format!("authors: \"{}\"\n", authors.replace('"', "\\\"")));
    }
    if let Some(y) = year {
        md.push_str(&format!("year: {y}\n"));
    }
    md.push_str(&format!("kind: {kind}\n"));
    md.push_str(&format!("format: {format}\n"));
    if let Some(d) = doi {
        md.push_str(&format!("doi: \"{d}\"\n"));
    }
    if let Some(a) = arxiv_id {
        md.push_str(&format!("arxiv_id: \"{a}\"\n"));
    }
    md.push_str(&format!("progress: {:.1}%\n", progress_pct));
    md.push_str("---\n\n");
    md.push_str(&format!("# {title}\n\n"));

    if !note.content_md.trim().is_empty() {
        md.push_str("## Document Notes\n\n");
        md.push_str(note.content_md.trim());
        md.push_str("\n\n");
    }

    if !highlights.is_empty() {
        md.push_str("## Highlights & Notes\n\n");
        for hl in highlights {
            let loc = hl
                .page_number
                .map(|p| {
                    if format == "epub" {
                        format!("Chapter {p}")
                    } else {
                        format!("Page {p}")
                    }
                })
                .unwrap_or_else(|| "Location".to_string());
            let meaning = color_meaning(&hl.color);
            md.push_str(&format!("### {loc} · {meaning}\n\n"));
            if hl.kind == "area" {
                md.push_str(&format!("> [Area / Figure Highlight: {}]\n\n", hl.quote_text));
            } else if !hl.quote_text.trim().is_empty() {
                for line in hl.quote_text.trim().lines() {
                    md.push_str(&format!("> {line}\n"));
                }
                md.push('\n');
            }
            if !hl.note_md.trim().is_empty() {
                md.push_str(hl.note_md.trim());
                md.push_str("\n\n");
            }
        }
    }

    Ok(md)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_doc(db: &Database, id: &str, title: &str) {
        let conn = db.conn().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, authors, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'paper', 'pdf', ?4, 'Ada Lovelace', ?5, ?5)",
            params![id, format!("/tmp/{id}.pdf"), format!("hash-{id}"), title, now],
        )
        .unwrap();
    }

    #[test]
    fn highlight_crud_and_fts_sync() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-1", "Transformer Paper");

        let hl = create_highlight(
            &db,
            CreateHighlightInput {
                document_id: "doc-1".to_string(),
                color: "amber".to_string(),
                kind: "text".to_string(),
                page_number: Some(3),
                location_json: "{\"page\":3,\"rects\":[]}".to_string(),
                quote_text: "Attention is all you need".to_string(),
                note_md: "Core thesis".to_string(),
            },
        )
        .unwrap();

        assert_eq!(list_highlights(&db, "doc-1").unwrap().len(), 1);

        let updated = update_highlight(
            &db,
            &hl.id,
            UpdateHighlightInput {
                color: Some("sage".to_string()),
                note_md: Some("Updated definition".to_string()),
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.color, "sage");

        {
            let conn = db.conn().unwrap();
            let hits: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM search_fts WHERE search_fts MATCH 'definition'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(hits, 1);
        }

        delete_highlight(&db, &hl.id).unwrap();
        assert!(list_highlights(&db, "doc-1").unwrap().is_empty());
    }

    #[test]
    fn document_note_resolves_wikilinks_and_backlinks() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-a", "Attention Paper");
        seed_doc(&db, "doc-b", "Deep Learning Book");

        let saved = save_document_note(
            &db,
            "doc-a",
            "See also [[Deep Learning Book]] for background.",
        )
        .unwrap();
        assert_eq!(saved.outgoing_links.len(), 1);
        assert_eq!(saved.outgoing_links[0].document_id, "doc-b");

        let target_note = get_document_note(&db, "doc-b").unwrap();
        assert_eq!(target_note.backlinks.len(), 1);
        assert_eq!(target_note.backlinks[0].document_id, "doc-a");
    }

    #[test]
    fn markdown_export_includes_frontmatter_notes_and_highlights() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-x", "Papyrus Essay");
        save_document_note(&db, "doc-x", "Summary: $E = mc^2$").unwrap();
        create_highlight(
            &db,
            CreateHighlightInput {
                document_id: "doc-x".to_string(),
                color: "sky".to_string(),
                kind: "text".to_string(),
                page_number: Some(2),
                location_json: "{}".to_string(),
                quote_text: "Measured result".to_string(),
                note_md: "Verify later".to_string(),
            },
        )
        .unwrap();

        let md = build_document_markdown(&db, "doc-x").unwrap();
        assert!(md.contains("title: \"Papyrus Essay\""));
        assert!(md.contains("## Document Notes"));
        assert!(md.contains("Summary: $E = mc^2$"));
        assert!(md.contains("## Highlights & Notes"));
        assert!(md.contains("> Measured result"));
        assert!(md.contains("Verify later"));
    }

    #[test]
    fn list_all_highlights_joins_document_metadata() {
        let db = Database::open_in_memory().unwrap();
        seed_doc(&db, "doc-1", "Distributed Systems");
        create_highlight(
            &db,
            CreateHighlightInput {
                document_id: "doc-1".to_string(),
                color: "sage".to_string(),
                kind: "text".to_string(),
                page_number: Some(4),
                location_json: "{}".to_string(),
                quote_text: "Consensus requires quorum".to_string(),
                note_md: "Key invariant".to_string(),
            },
        )
        .unwrap();

        let all = list_all_highlights(&db).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].document_title, "Distributed Systems");
        assert_eq!(all[0].document_kind, "paper");
        assert_eq!(all[0].note_md, "Key invariant");
    }
}
