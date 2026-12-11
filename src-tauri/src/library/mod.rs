pub mod folders;
pub mod metadata_lookup;
pub mod watcher;

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::{Database, DbError};
use crate::formats::{compute_sha256, extract_metadata, DocumentFormat};

#[derive(Debug, Clone)]
pub struct LibraryPaths {
    pub covers_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagItem {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentItem {
    pub id: String,
    pub file_path: String,
    pub content_hash: String,
    pub kind: String,
    pub format: String,
    pub title: String,
    pub authors: String,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub cover_path: Option<String>,
    pub page_count: i64,
    pub word_count: i64,
    pub status: String,
    pub progress_pct: f64,
    pub last_location: Option<String>,
    pub total_active_seconds: i64,
    pub created_at: String,
    pub updated_at: String,
    pub last_opened_at: Option<String>,
    pub tags: Vec<TagItem>,
    pub collection_ids: Vec<String>,
    pub file_exists: bool,
    pub folder_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedFolder {
    pub id: String,
    pub path: String,
    pub default_kind: String,
    pub enabled: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub imported: usize,
    pub moved_relinked: usize,
    pub skipped: usize,
    pub failed: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgressEvent {
    pub current: usize,
    pub total: usize,
    pub filename: String,
    pub imported: usize,
    pub moved_relinked: usize,
    pub skipped: usize,
    pub failed: usize,
    pub done: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryQuery {
    pub kind: Option<String>,
    pub status: Option<String>,
    pub tag_id: Option<String>,
    pub collection_id: Option<String>,
    pub search: Option<String>,
    pub sort_by: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentPatch {
    pub title: Option<String>,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportOutcome {
    Imported,
    MovedRelinked,
    Skipped,
}

fn infer_document_kind(
    format: DocumentFormat,
    kind_override: Option<&str>,
    doi: &Option<String>,
    arxiv_id: &Option<String>,
    page_count: i64,
) -> &'static str {
    if let Some(k) = kind_override {
        if k == "paper" {
            return "paper";
        }
        if k == "book" {
            return "book";
        }
    }
    match format {
        DocumentFormat::Epub => "book",
        DocumentFormat::Pdf => {
            if doi.is_some() || arxiv_id.is_some() || (page_count > 0 && page_count <= 45) {
                "paper"
            } else {
                "book"
            }
        }
    }
}

fn upsert_document_fts(
    conn: &rusqlite::Connection,
    doc_id: &str,
    title: &str,
    body: &str,
) -> Result<(), DbError> {
    conn.execute(
        "DELETE FROM search_fts WHERE entity_type = 'document' AND document_id = ?1",
        params![doc_id],
    )?;
    conn.execute(
        "INSERT INTO search_fts (entity_type, entity_id, document_id, title, body) VALUES ('document', ?1, ?1, ?2, ?3)",
        params![doc_id, title, body],
    )?;
    Ok(())
}

pub fn import_single_file(
    db: &Database,
    covers_dir: &Path,
    path: &Path,
    kind_override: Option<&str>,
) -> Result<ImportOutcome, String> {
    import_single_file_in_folder(db, covers_dir, path, kind_override, None)
}

pub fn import_single_file_in_folder(
    db: &Database,
    covers_dir: &Path,
    path: &Path,
    kind_override: Option<&str>,
    folder_id: Option<&str>,
) -> Result<ImportOutcome, String> {
    let format = DocumentFormat::from_path(path)
        .ok_or_else(|| format!("Unsupported file type: {}", path.display()))?;
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let path_str = canonical.to_string_lossy().to_string();
    let folder_id = folder_id.filter(|f| !f.is_empty());

    let hash = compute_sha256(&canonical).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();

    {
        let conn = db.conn().map_err(|e| e.to_string())?;

        // Check if this exact path is already registered.
        let existing_by_path: Option<(String, String)> = conn
            .query_row(
                "SELECT id, content_hash FROM documents WHERE file_path = ?1",
                params![&path_str],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some((doc_id, old_hash)) = existing_by_path {
            if let Some(fid) = folder_id {
                conn.execute(
                    "UPDATE documents SET folder_id = COALESCE(folder_id, ?1) WHERE id = ?2",
                    params![fid, &doc_id],
                )
                .map_err(|e| e.to_string())?;
            }
            if old_hash == hash {
                return Ok(ImportOutcome::Skipped);
            }
            conn.execute(
                "UPDATE documents SET content_hash = ?1, updated_at = ?2 WHERE id = ?3",
                params![hash, now, doc_id],
            )
            .map_err(|e| e.to_string())?;
            return Ok(ImportOutcome::MovedRelinked);
        }

        // Move-resilient check: look up by content_hash.
        let existing_by_hash: Option<(String, String)> = conn
            .query_row(
                "SELECT id, file_path FROM documents WHERE content_hash = ?1 LIMIT 1",
                params![&hash],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some((doc_id, old_path)) = existing_by_hash {
            if let Some(fid) = folder_id {
                conn.execute(
                    "UPDATE documents SET folder_id = COALESCE(folder_id, ?1) WHERE id = ?2",
                    params![fid, &doc_id],
                )
                .map_err(|e| e.to_string())?;
            }
            if !Path::new(&old_path).exists() {
                conn.execute(
                    "UPDATE documents SET file_path = ?1, updated_at = ?2 WHERE id = ?3",
                    params![&path_str, &now, &doc_id],
                )
                .map_err(|e| e.to_string())?;
                return Ok(ImportOutcome::MovedRelinked);
            }
            return Ok(ImportOutcome::Skipped);
        }
    }

    let meta = extract_metadata(&canonical, format).map_err(|e| e.to_string())?;
    let doc_id = Uuid::new_v4().to_string();
    let kind = infer_document_kind(
        format,
        kind_override,
        &meta.doi,
        &meta.arxiv_id,
        meta.page_count,
    );

    let cover_filename = if let Some(cover) = &meta.cover {
        std::fs::create_dir_all(covers_dir).map_err(|e| e.to_string())?;
        let filename = format!("{}.{}", doc_id, cover.extension);
        let target = covers_dir.join(&filename);
        std::fs::write(&target, &cover.bytes).map_err(|e| e.to_string())?;
        Some(filename)
    } else {
        None
    };

    let fts_body = if meta.authors.is_empty() {
        meta.text_body
    } else {
        format!("{}\n{}", meta.authors, meta.text_body)
    };

    let conn = db.conn().map_err(|e| e.to_string())?;
    conn.execute(
        "
        INSERT INTO documents (
            id, file_path, content_hash, kind, format, title, authors, year,
            doi, arxiv_id, cover_path, page_count, word_count, status,
            progress_pct, total_active_seconds, folder_id, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'unread', 0.0, 0, ?14, ?15, ?15)
        ",
        params![
            doc_id,
            path_str,
            hash,
            kind,
            format.as_str(),
            meta.title,
            meta.authors,
            meta.year,
            meta.doi,
            meta.arxiv_id,
            cover_filename,
            meta.page_count,
            meta.word_count,
            folder_id,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    upsert_document_fts(&conn, &doc_id, &meta.title, &fts_body).map_err(|e| e.to_string())?;

    Ok(ImportOutcome::Imported)
}

pub fn collect_importable_entries(paths: &[PathBuf]) -> Vec<(PathBuf, Vec<String>)> {
    let mut entries = Vec::new();
    for path in paths {
        if path.is_dir() {
            let root_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);

            let walker = WalkDir::new(path).into_iter().filter_entry(|e| {
                e.depth() == 0
                    || !e
                        .file_name()
                        .to_str()
                        .is_some_and(|n| n.starts_with('.'))
            });

            for entry in walker.filter_map(|e| e.ok()) {
                let p = entry.path();
                if p.is_file() && DocumentFormat::from_path(p).is_some() {
                    let mut segments = Vec::new();
                    if let Some(root) = &root_name {
                        segments.push(root.clone());
                    }
                    if let Some(rel_parent) =
                        p.parent().and_then(|parent| parent.strip_prefix(path).ok())
                    {
                        for comp in rel_parent.components() {
                            if let Component::Normal(os) = comp {
                                if let Some(s) = os.to_str().map(str::trim).filter(|s| !s.is_empty())
                                {
                                    segments.push(s.to_string());
                                }
                            }
                        }
                    }
                    entries.push((p.to_path_buf(), segments));
                }
            }
        } else if path.is_file() && DocumentFormat::from_path(path).is_some() {
            entries.push((path.to_path_buf(), Vec::new()));
        }
    }
    entries
}

pub fn collect_importable_files(paths: &[PathBuf]) -> Vec<PathBuf> {
    collect_importable_entries(paths)
        .into_iter()
        .map(|(p, _)| p)
        .collect()
}

pub fn import_paths_in_folder_with_progress<F>(
    db: &Database,
    covers_dir: &Path,
    paths: &[PathBuf],
    default_kind: Option<&str>,
    target_folder_id: Option<&str>,
    preserve_folders: bool,
    mut on_progress: F,
) -> ImportReport
where
    F: FnMut(&ImportProgressEvent),
{
    let mut report = ImportReport::default();
    let entries = collect_importable_entries(paths);
    let total = entries.len();
    let target_folder_id = target_folder_id.filter(|f| !f.is_empty());
    let mut folder_cache: HashMap<Vec<String>, String> = HashMap::new();

    on_progress(&ImportProgressEvent {
        current: 0,
        total,
        filename: String::new(),
        imported: 0,
        moved_relinked: 0,
        skipped: 0,
        failed: 0,
        done: total == 0,
    });

    for (idx, (file_path, segments)) in entries.into_iter().enumerate() {
        let filename = file_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("file")
            .to_string();

        let resolved_folder_id = if preserve_folders && !segments.is_empty() {
            let mut parent = target_folder_id.map(str::to_string);
            let mut failed_folder = false;
            for depth in 0..segments.len() {
                let prefix = &segments[..=depth];
                if let Some(cached) = folder_cache.get(prefix) {
                    parent = Some(cached.clone());
                    continue;
                }
                match folders::find_or_create_folder(db, &segments[depth], parent.as_deref()) {
                    Ok(folder) => {
                        folder_cache.insert(prefix.to_vec(), folder.id.clone());
                        parent = Some(folder.id);
                    }
                    Err(err) => {
                        report
                            .failed
                            .push(format!("{}: {}", file_path.display(), err));
                        failed_folder = true;
                        break;
                    }
                }
            }
            if failed_folder {
                on_progress(&ImportProgressEvent {
                    current: idx + 1,
                    total,
                    filename,
                    imported: report.imported,
                    moved_relinked: report.moved_relinked,
                    skipped: report.skipped,
                    failed: report.failed.len(),
                    done: idx + 1 == total,
                });
                continue;
            }
            parent
        } else {
            target_folder_id.map(str::to_string)
        };

        match import_single_file_in_folder(
            db,
            covers_dir,
            &file_path,
            default_kind,
            resolved_folder_id.as_deref(),
        ) {
            Ok(ImportOutcome::Imported) => report.imported += 1,
            Ok(ImportOutcome::MovedRelinked) => report.moved_relinked += 1,
            Ok(ImportOutcome::Skipped) => report.skipped += 1,
            Err(err) => report.failed.push(format!("{}: {}", file_path.display(), err)),
        }

        on_progress(&ImportProgressEvent {
            current: idx + 1,
            total,
            filename,
            imported: report.imported,
            moved_relinked: report.moved_relinked,
            skipped: report.skipped,
            failed: report.failed.len(),
            done: idx + 1 == total,
        });
    }

    report
}

pub fn import_paths_with_progress<F>(
    db: &Database,
    covers_dir: &Path,
    paths: &[PathBuf],
    default_kind: Option<&str>,
    on_progress: F,
) -> ImportReport
where
    F: FnMut(&ImportProgressEvent),
{
    import_paths_in_folder_with_progress(
        db,
        covers_dir,
        paths,
        default_kind,
        None,
        false,
        on_progress,
    )
}

pub fn import_paths(
    db: &Database,
    covers_dir: &Path,
    paths: &[PathBuf],
    default_kind: Option<&str>,
) -> ImportReport {
    import_paths_with_progress(db, covers_dir, paths, default_kind, |_| {})
}

pub fn list_documents(db: &Database, query: &LibraryQuery) -> Result<Vec<DocumentItem>, DbError> {
    let conn = db.conn()?;

    let mut sql = String::from(
        "
        SELECT
            d.id, d.file_path, d.content_hash, d.kind, d.format, d.title, d.authors,
            d.year, d.venue, d.doi, d.arxiv_id, d.cover_path, d.page_count, d.word_count,
            d.status, d.progress_pct, d.last_location, d.total_active_seconds,
            d.created_at, d.updated_at, d.last_opened_at, d.folder_id
        FROM documents d
        WHERE 1 = 1
        ",
    );

    let mut owned_params: Vec<String> = Vec::new();

    if let Some(kind) = query.kind.as_deref().filter(|k| *k == "book" || *k == "paper") {
        owned_params.push(kind.to_string());
        sql.push_str(&format!(" AND d.kind = ?{}", owned_params.len()));
    }

    if let Some(status) = query
        .status
        .as_deref()
        .filter(|s| matches!(*s, "unread" | "reading" | "finished" | "archived"))
    {
        owned_params.push(status.to_string());
        sql.push_str(&format!(" AND d.status = ?{}", owned_params.len()));
    }

    if let Some(tag_id) = query.tag_id.as_deref().filter(|s| !s.is_empty()) {
        owned_params.push(tag_id.to_string());
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM document_tags dt WHERE dt.document_id = d.id AND dt.tag_id = ?{})",
            owned_params.len()
        ));
    }

    if let Some(collection_id) = query.collection_id.as_deref().filter(|s| !s.is_empty()) {
        owned_params.push(collection_id.to_string());
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM collection_documents cd WHERE cd.document_id = d.id AND cd.collection_id = ?{})",
            owned_params.len()
        ));
    }

    if let Some(search) = query.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        owned_params.push(format!("%{}%", search.to_lowercase()));
        let idx = owned_params.len();
        sql.push_str(&format!(
            " AND (lower(d.title) LIKE ?{idx} OR lower(d.authors) LIKE ?{idx} OR lower(COALESCE(d.venue, '')) LIKE ?{idx} OR lower(COALESCE(d.doi, '')) LIKE ?{idx} OR lower(COALESCE(d.arxiv_id, '')) LIKE ?{idx})"
        ));
    }

    let order_by = match query.sort_by.as_deref() {
        Some("created_at") => "d.created_at DESC",
        Some("title") => "lower(d.title) ASC",
        Some("progress") => "d.progress_pct DESC, d.updated_at DESC",
        Some("reading_time") => "d.total_active_seconds DESC, d.updated_at DESC",
        _ => "COALESCE(d.last_opened_at, d.created_at) DESC",
    };
    sql.push_str(" ORDER BY ");
    sql.push_str(order_by);

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::ToSql> = owned_params
        .iter()
        .map(|s| s as &dyn rusqlite::ToSql)
        .collect();

    let rows = stmt.query_map(params_refs.as_slice(), |row| {
        let file_path: String = row.get(1)?;
        let file_exists = Path::new(&file_path).exists();
        Ok(DocumentItem {
            id: row.get(0)?,
            file_path,
            content_hash: row.get(2)?,
            kind: row.get(3)?,
            format: row.get(4)?,
            title: row.get(5)?,
            authors: row.get(6)?,
            year: row.get(7)?,
            venue: row.get(8)?,
            doi: row.get(9)?,
            arxiv_id: row.get(10)?,
            cover_path: row.get(11)?,
            page_count: row.get(12)?,
            word_count: row.get(13)?,
            status: row.get(14)?,
            progress_pct: row.get(15)?,
            last_location: row.get(16)?,
            total_active_seconds: row.get(17)?,
            created_at: row.get(18)?,
            updated_at: row.get(19)?,
            last_opened_at: row.get(20)?,
            tags: Vec::new(),
            collection_ids: Vec::new(),
            file_exists,
            folder_id: row.get(21)?,
        })
    })?;

    let mut docs: Vec<DocumentItem> = Vec::new();
    for r in rows {
        docs.push(r?);
    }

    if docs.is_empty() {
        return Ok(docs);
    }

    let mut tag_map: HashMap<String, Vec<TagItem>> = HashMap::new();
    {
        let mut tag_stmt = conn.prepare(
            "SELECT dt.document_id, t.id, t.name, t.color
             FROM document_tags dt
             JOIN tags t ON t.id = dt.tag_id
             ORDER BY lower(t.name) ASC",
        )?;
        let tag_rows = tag_stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                TagItem {
                    id: row.get(1)?,
                    name: row.get(2)?,
                    color: row.get(3)?,
                    document_count: 0,
                },
            ))
        })?;
        for r in tag_rows {
            let (doc_id, tag) = r?;
            tag_map.entry(doc_id).or_default().push(tag);
        }
    }

    let mut col_map: HashMap<String, Vec<String>> = HashMap::new();
    {
        let mut col_stmt =
            conn.prepare("SELECT document_id, collection_id FROM collection_documents")?;
        let col_rows = col_stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        for r in col_rows {
            let (doc_id, col_id) = r?;
            col_map.entry(doc_id).or_default().push(col_id);
        }
    }

    for doc in &mut docs {
        if let Some(tags) = tag_map.remove(&doc.id) {
            doc.tags = tags;
        }
        if let Some(cols) = col_map.remove(&doc.id) {
            doc.collection_ids = cols;
        }
    }

    Ok(docs)
}

pub fn get_document_by_id(db: &Database, id: &str) -> Result<Option<DocumentItem>, DbError> {
    let all = list_documents(db, &LibraryQuery::default())?;
    Ok(all.into_iter().find(|d| d.id == id))
}

struct ExistingDocumentFields {
    title: String,
    authors: String,
    year: Option<i32>,
    venue: Option<String>,
    doi: Option<String>,
    arxiv_id: Option<String>,
    kind: String,
    status: String,
}

pub fn update_document(
    db: &Database,
    id: &str,
    patch: &DocumentPatch,
) -> Result<Option<DocumentItem>, DbError> {
    {
        let conn = db.conn()?;
        let now = Utc::now().to_rfc3339();

        let existing = conn
            .query_row(
                "SELECT title, authors, year, venue, doi, arxiv_id, kind, status FROM documents WHERE id = ?1",
                params![id],
                |row| {
                    Ok(ExistingDocumentFields {
                        title: row.get(0)?,
                        authors: row.get(1)?,
                        year: row.get(2)?,
                        venue: row.get(3)?,
                        doi: row.get(4)?,
                        arxiv_id: row.get(5)?,
                        kind: row.get(6)?,
                        status: row.get(7)?,
                    })
                },
            )
            .optional()?;

        let Some(current) = existing else {
            return Ok(None);
        };

        let next_title = patch.title.clone().unwrap_or(current.title);
        let next_authors = patch.authors.clone().unwrap_or(current.authors);
        let next_year = patch.year.or(current.year);
        let next_venue = patch.venue.clone().or(current.venue);
        let next_doi = patch.doi.clone().or(current.doi);
        let next_arxiv = patch.arxiv_id.clone().or(current.arxiv_id);
        let next_kind = patch
            .kind
            .as_deref()
            .filter(|k| *k == "book" || *k == "paper")
            .unwrap_or(&current.kind)
            .to_string();
        let next_status = patch
            .status
            .as_deref()
            .filter(|s| matches!(*s, "unread" | "reading" | "finished" | "archived"))
            .unwrap_or(&current.status)
            .to_string();

        conn.execute(
            "UPDATE documents
             SET title = ?1, authors = ?2, year = ?3, venue = ?4, doi = ?5, arxiv_id = ?6,
                 kind = ?7, status = ?8, updated_at = ?9
             WHERE id = ?10",
            params![
                next_title,
                next_authors,
                next_year,
                next_venue,
                next_doi,
                next_arxiv,
                next_kind,
                next_status,
                now,
                id
            ],
        )?;

        upsert_document_fts(&conn, id, &next_title, &next_authors)?;
    }

    get_document_by_id(db, id)
}

pub fn delete_document(db: &Database, covers_dir: &Path, id: &str) -> Result<(), DbError> {
    let cover_path: Option<String> = {
        let conn = db.conn()?;
        let cover: Option<Option<String>> = conn
            .query_row(
                "SELECT cover_path FROM documents WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        conn.execute("DELETE FROM search_fts WHERE document_id = ?1", params![id])?;
        conn.execute("DELETE FROM documents WHERE id = ?1", params![id])?;
        cover.flatten()
    };

    if let Some(filename) = cover_path {
        if !filename.contains("..") && !filename.contains('/') && !filename.contains('\\') {
            let target = covers_dir.join(filename);
            let _ = std::fs::remove_file(target);
        }
    }

    Ok(())
}

pub fn list_tags(db: &Database) -> Result<Vec<TagItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name, t.color, COUNT(dt.document_id)
         FROM tags t
         LEFT JOIN document_tags dt ON dt.tag_id = t.id
         GROUP BY t.id
         ORDER BY lower(t.name) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(TagItem {
            id: row.get(0)?,
            name: row.get(1)?,
            color: row.get(2)?,
            document_count: row.get(3)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

pub fn create_tag(db: &Database, name: &str, color: Option<&str>) -> Result<TagItem, DbError> {
    let clean = name.trim();
    let id = Uuid::new_v4().to_string();
    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO tags (id, name, color) VALUES (?1, ?2, ?3)",
        params![id, clean, color],
    )?;
    Ok(TagItem {
        id,
        name: clean.to_string(),
        color: color.map(|s| s.to_string()),
        document_count: 0,
    })
}

pub fn delete_tag(db: &Database, id: &str) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute("DELETE FROM tags WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn set_document_tag(
    db: &Database,
    doc_id: &str,
    tag_id: &str,
    attached: bool,
) -> Result<(), DbError> {
    let conn = db.conn()?;
    if attached {
        conn.execute(
            "INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?1, ?2)",
            params![doc_id, tag_id],
        )?;
    } else {
        conn.execute(
            "DELETE FROM document_tags WHERE document_id = ?1 AND tag_id = ?2",
            params![doc_id, tag_id],
        )?;
    }
    Ok(())
}

pub fn list_collections(db: &Database) -> Result<Vec<CollectionItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.description, c.created_at, COUNT(cd.document_id)
         FROM collections c
         LEFT JOIN collection_documents cd ON cd.collection_id = c.id
         GROUP BY c.id
         ORDER BY lower(c.name) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(CollectionItem {
            id: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            created_at: row.get(3)?,
            document_count: row.get(4)?,
        })
    })?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

pub fn create_collection(
    db: &Database,
    name: &str,
    description: &str,
) -> Result<CollectionItem, DbError> {
    let clean = name.trim();
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO collections (id, name, description, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, clean, description.trim(), now],
    )?;
    Ok(CollectionItem {
        id,
        name: clean.to_string(),
        description: description.trim().to_string(),
        created_at: now,
        document_count: 0,
    })
}

pub fn delete_collection(db: &Database, id: &str) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute("DELETE FROM collections WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn set_document_collection(
    db: &Database,
    doc_id: &str,
    collection_id: &str,
    attached: bool,
) -> Result<(), DbError> {
    let conn = db.conn()?;
    if attached {
        conn.execute(
            "INSERT OR IGNORE INTO collection_documents (collection_id, document_id, added_at) VALUES (?1, ?2, ?3)",
            params![collection_id, doc_id, Utc::now().to_rfc3339()],
        )?;
    } else {
        conn.execute(
            "DELETE FROM collection_documents WHERE collection_id = ?1 AND document_id = ?2",
            params![collection_id, doc_id],
        )?;
    }
    Ok(())
}

pub fn list_watched_folders(db: &Database) -> Result<Vec<WatchedFolder>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT id, path, default_kind, enabled, created_at FROM watched_folders ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        let enabled_int: i64 = row.get(3)?;
        Ok(WatchedFolder {
            id: row.get(0)?,
            path: row.get(1)?,
            default_kind: row.get(2)?,
            enabled: enabled_int != 0,
            created_at: row.get(4)?,
        })
    })?;
    let mut folders = Vec::new();
    for r in rows {
        folders.push(r?);
    }
    Ok(folders)
}

pub fn add_watched_folder(
    db: &Database,
    path: &str,
    default_kind: &str,
) -> Result<WatchedFolder, DbError> {
    let kind = if default_kind == "paper" {
        "paper"
    } else {
        "book"
    };
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO watched_folders (id, path, default_kind, enabled, created_at) VALUES (?1, ?2, ?3, 1, ?4)",
        params![id, path, kind, now],
    )?;
    Ok(WatchedFolder {
        id,
        path: path.to_string(),
        default_kind: kind.to_string(),
        enabled: true,
        created_at: now,
    })
}

pub fn remove_watched_folder(db: &Database, id: &str) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute("DELETE FROM watched_folders WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn toggle_watched_folder(db: &Database, id: &str, enabled: bool) -> Result<(), DbError> {
    let conn = db.conn()?;
    conn.execute(
        "UPDATE watched_folders SET enabled = ?1 WHERE id = ?2",
        params![if enabled { 1 } else { 0 }, id],
    )?;
    Ok(())
}

pub fn scan_watched_folders(db: &Database, covers_dir: &Path) -> Result<ImportReport, DbError> {
    let folders = list_watched_folders(db)?;
    let mut combined = ImportReport::default();

    for folder in folders.into_iter().filter(|f| f.enabled) {
        let p = PathBuf::from(&folder.path);
        if !p.exists() {
            continue;
        }
        let report = import_paths(db, covers_dir, &[p], Some(&folder.default_kind));
        combined.imported += report.imported;
        combined.moved_relinked += report.moved_relinked;
        combined.skipped += report.skipped;
        combined.failed.extend(report.failed);
    }

    Ok(combined)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_temp_pdf(name: &str, content: &[u8]) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("papirust_{}_{}.pdf", uuid::Uuid::new_v4(), name));
        std::fs::write(&p, content).expect("write temp pdf");
        p
    }

    #[test]
    fn import_relinks_moved_file_by_content_hash() {
        let db = Database::open_in_memory().expect("open db");
        let covers_dir = std::env::temp_dir().join(format!("papirust_cov_{}", Uuid::new_v4()));

        let original = create_temp_pdf("paper_one", b"%PDF-1.4\nUnique Content For Relink Test");
        let outcome = import_single_file(&db, &covers_dir, &original, Some("paper"))
            .expect("import original");
        assert_eq!(outcome, ImportOutcome::Imported);

        let docs = list_documents(&db, &LibraryQuery::default()).expect("list");
        assert_eq!(docs.len(), 1);
        let original_id = docs[0].id.clone();

        // Simulate moving the file on disk.
        let moved = create_temp_pdf("paper_one_renamed", b"%PDF-1.4\nUnique Content For Relink Test");
        std::fs::remove_file(&original).expect("remove original");

        let relink_outcome = import_single_file(&db, &covers_dir, &moved, None)
            .expect("relink moved");
        assert_eq!(relink_outcome, ImportOutcome::MovedRelinked);

        let docs_after = list_documents(&db, &LibraryQuery::default()).expect("list after");
        assert_eq!(docs_after.len(), 1);
        assert_eq!(docs_after[0].id, original_id);
        assert_eq!(
            docs_after[0].file_path,
            moved.canonicalize().unwrap().to_string_lossy()
        );

        let _ = std::fs::remove_file(&moved);
        let _ = std::fs::remove_dir_all(&covers_dir);
    }

    #[test]
    fn tags_and_collections_filter_documents() {
        let db = Database::open_in_memory().expect("open db");
        let covers_dir = std::env::temp_dir().join(format!("papirust_cov_{}", Uuid::new_v4()));

        let p1 = create_temp_pdf("alpha", b"%PDF-1.4\nAlpha Paper");
        let p2 = create_temp_pdf("beta", b"%PDF-1.4\nBeta Book");
        import_single_file(&db, &covers_dir, &p1, Some("paper")).unwrap();
        import_single_file(&db, &covers_dir, &p2, Some("book")).unwrap();

        let docs = list_documents(&db, &LibraryQuery::default()).unwrap();
        let paper_id = docs.iter().find(|d| d.kind == "paper").unwrap().id.clone();

        let tag = create_tag(&db, "Systems", Some("#B5653A")).unwrap();
        set_document_tag(&db, &paper_id, &tag.id, true).unwrap();

        let col = create_collection(&db, "Reading List", "").unwrap();
        set_document_collection(&db, &paper_id, &col.id, true).unwrap();

        let filtered = list_documents(
            &db,
            &LibraryQuery {
                tag_id: Some(tag.id.clone()),
                collection_id: Some(col.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].id, paper_id);

        let _ = std::fs::remove_file(&p1);
        let _ = std::fs::remove_file(&p2);
        let _ = std::fs::remove_dir_all(&covers_dir);
    }

    #[test]
    fn update_and_delete_document_syncs_fts() {
        let db = Database::open_in_memory().expect("open db");
        let covers_dir = std::env::temp_dir().join(format!("papirust_cov_{}", Uuid::new_v4()));

        let p = create_temp_pdf("gamma", b"%PDF-1.4\nGamma");
        import_single_file(&db, &covers_dir, &p, Some("paper")).unwrap();
        let doc = list_documents(&db, &LibraryQuery::default()).unwrap().pop().unwrap();

        let updated = update_document(
            &db,
            &doc.id,
            &DocumentPatch {
                title: Some("A Calm Architecture".to_string()),
                authors: Some("Ada Lovelace".to_string()),
                ..Default::default()
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.title, "A Calm Architecture");

        {
            let conn = db.conn().unwrap();
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM search_fts WHERE search_fts MATCH 'Architecture'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(count, 1);
        }

        delete_document(&db, &covers_dir, &doc.id).unwrap();
        let remaining = list_documents(&db, &LibraryQuery::default()).unwrap();
        assert!(remaining.is_empty());

        let _ = std::fs::remove_file(&p);
        let _ = std::fs::remove_dir_all(&covers_dir);
    }

    #[test]
    fn bulk_folder_import_preserves_hierarchy_and_skips_unsupported_files() {
        let db = Database::open_in_memory().expect("open db");
        let covers_dir = std::env::temp_dir().join(format!("papirust_cov_{}", Uuid::new_v4()));
        let root_dir = std::env::temp_dir().join(format!("papirust_bulk_{}", Uuid::new_v4()));
        let sub_dir = root_dir.join("Nested");
        let empty_dir = root_dir.join("OnlyUnsupported");
        std::fs::create_dir_all(&sub_dir).unwrap();
        std::fs::create_dir_all(&empty_dir).unwrap();

        let root_pdf = root_dir.join("top.pdf");
        let nested_pdf = sub_dir.join("deep.pdf");
        let txt_file = root_dir.join("notes.txt");
        let jpg_file = empty_dir.join("cover.jpg");
        std::fs::write(&root_pdf, b"%PDF-1.4\nTop PDF").unwrap();
        std::fs::write(&nested_pdf, b"%PDF-1.4\nNested PDF").unwrap();
        std::fs::write(&txt_file, b"ignored text").unwrap();
        std::fs::write(&jpg_file, b"ignored image").unwrap();

        let report = import_paths_in_folder_with_progress(
            &db,
            &covers_dir,
            std::slice::from_ref(&root_dir),
            None,
            None,
            true,
            |_| {},
        );
        assert_eq!(report.imported, 2);
        assert!(report.failed.is_empty());
        // Unsupported files remain untouched on disk.
        assert!(txt_file.exists());
        assert!(jpg_file.exists());

        let all_folders = folders::list_folders(&db).unwrap();
        assert_eq!(all_folders.len(), 2);
        let root_folder = all_folders
            .iter()
            .find(|f| f.parent_id.is_none())
            .expect("root folder");
        let nested_folder = all_folders
            .iter()
            .find(|f| f.parent_id.as_deref() == Some(root_folder.id.as_str()))
            .expect("nested folder");
        assert_eq!(nested_folder.name, "Nested");

        let docs = list_documents(&db, &LibraryQuery::default()).unwrap();
        assert_eq!(docs.len(), 2);
        let top_doc = docs.iter().find(|d| d.title == "top").unwrap();
        let deep_doc = docs.iter().find(|d| d.title == "deep").unwrap();
        assert_eq!(top_doc.folder_id.as_deref(), Some(root_folder.id.as_str()));
        assert_eq!(
            deep_doc.folder_id.as_deref(),
            Some(nested_folder.id.as_str())
        );

        // Re-importing the same directory reuses existing folders without duplicating.
        let second = import_paths_in_folder_with_progress(
            &db,
            &covers_dir,
            std::slice::from_ref(&root_dir),
            None,
            None,
            true,
            |_| {},
        );
        assert_eq!(second.skipped, 2);
        assert_eq!(folders::list_folders(&db).unwrap().len(), 2);

        let _ = std::fs::remove_dir_all(&root_dir);
        let _ = std::fs::remove_dir_all(&covers_dir);
    }
}
