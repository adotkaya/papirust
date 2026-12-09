//! Library folders: a purely organizational, nestable grouping of documents.
//!
//! Each document lives in at most one folder (`documents.folder_id`), and folders can be
//! nested via `folders.parent_id`. Folders never touch files on disk.

use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{Database, DbError};

const MAX_FOLDER_NAME_LEN: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderItem {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub created_at: String,
}

fn normalize_name(name: &str) -> Result<String, String> {
    let trimmed: String = name.trim().chars().take(MAX_FOLDER_NAME_LEN).collect();
    if trimmed.is_empty() {
        return Err("Folder name cannot be empty".to_string());
    }
    Ok(trimmed)
}

fn folder_exists(conn: &rusqlite::Connection, id: &str) -> Result<bool, DbError> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM folders WHERE id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

/// Returns true when `candidate` is `folder_id` itself or one of its descendants.
fn is_self_or_descendant(
    conn: &rusqlite::Connection,
    folder_id: &str,
    candidate: &str,
) -> Result<bool, DbError> {
    Ok(conn.query_row(
        "WITH RECURSIVE subtree(id) AS (
             SELECT ?1
             UNION
             SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
         )
         SELECT EXISTS(SELECT 1 FROM subtree WHERE id = ?2)",
        params![folder_id, candidate],
        |row| row.get(0),
    )?)
}

pub fn list_folders(db: &Database) -> Result<Vec<FolderItem>, DbError> {
    let conn = db.conn()?;
    let mut stmt = conn.prepare(
        "SELECT id, name, parent_id, created_at FROM folders ORDER BY lower(name) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(FolderItem {
            id: row.get(0)?,
            name: row.get(1)?,
            parent_id: row.get(2)?,
            created_at: row.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn create_folder(
    db: &Database,
    name: &str,
    parent_id: Option<&str>,
) -> Result<FolderItem, String> {
    let name = normalize_name(name)?;
    let conn = db.conn().map_err(|e| e.to_string())?;
    let parent_id = parent_id.filter(|p| !p.is_empty());
    if let Some(parent) = parent_id {
        if !folder_exists(&conn, parent).map_err(|e| e.to_string())? {
            return Err("Parent folder not found".to_string());
        }
    }
    let item = FolderItem {
        id: Uuid::new_v4().to_string(),
        name,
        parent_id: parent_id.map(str::to_string),
        created_at: Utc::now().to_rfc3339(),
    };
    conn.execute(
        "INSERT INTO folders (id, name, parent_id, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![item.id, item.name, item.parent_id, item.created_at],
    )
    .map_err(|e| e.to_string())?;
    Ok(item)
}

/// Finds an existing sibling folder by case-insensitive name under `parent_id`,
/// or creates it if none exists.
pub fn find_or_create_folder(
    db: &Database,
    name: &str,
    parent_id: Option<&str>,
) -> Result<FolderItem, String> {
    let name = normalize_name(name)?;
    let parent_id = parent_id.filter(|p| !p.is_empty());
    {
        let conn = db.conn().map_err(|e| e.to_string())?;
        let existing: Option<FolderItem> = conn
            .query_row(
                "SELECT id, name, parent_id, created_at FROM folders
                 WHERE parent_id IS ?1 AND lower(name) = lower(?2)
                 LIMIT 1",
                params![parent_id, &name],
                |row| {
                    Ok(FolderItem {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        parent_id: row.get(2)?,
                        created_at: row.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(found) = existing {
            return Ok(found);
        }
    }
    create_folder(db, &name, parent_id)
}

pub fn rename_folder(db: &Database, id: &str, name: &str) -> Result<(), String> {
    let name = normalize_name(name)?;
    let conn = db.conn().map_err(|e| e.to_string())?;
    conn.execute("UPDATE folders SET name = ?1 WHERE id = ?2", params![name, id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Moves a folder under `new_parent_id` (or to the library root). Rejects cycles.
pub fn move_folder(db: &Database, id: &str, new_parent_id: Option<&str>) -> Result<(), String> {
    let conn = db.conn().map_err(|e| e.to_string())?;
    let new_parent_id = new_parent_id.filter(|p| !p.is_empty());
    if !folder_exists(&conn, id).map_err(|e| e.to_string())? {
        return Err("Folder not found".to_string());
    }
    if let Some(parent) = new_parent_id {
        if !folder_exists(&conn, parent).map_err(|e| e.to_string())? {
            return Err("Target folder not found".to_string());
        }
        if is_self_or_descendant(&conn, id, parent).map_err(|e| e.to_string())? {
            return Err("A folder cannot be moved into itself".to_string());
        }
    }
    conn.execute(
        "UPDATE folders SET parent_id = ?1 WHERE id = ?2",
        params![new_parent_id, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Deletes a folder but never its contents: sub-folders and documents move up one level.
pub fn delete_folder(db: &Database, id: &str) -> Result<(), String> {
    let mut conn = db.conn().map_err(|e| e.to_string())?;
    let parent: Option<Option<String>> = conn
        .query_row(
            "SELECT parent_id FROM folders WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(parent_id) = parent else {
        return Ok(());
    };

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE folders SET parent_id = ?1 WHERE parent_id = ?2",
        params![parent_id, id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE documents SET folder_id = ?1 WHERE folder_id = ?2",
        params![parent_id, id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM folders WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// Places documents into `folder_id` (or back to the library root when `None`).
pub fn set_documents_folder(
    db: &Database,
    document_ids: &[String],
    folder_id: Option<&str>,
) -> Result<(), String> {
    let mut conn = db.conn().map_err(|e| e.to_string())?;
    let folder_id = folder_id.filter(|f| !f.is_empty());
    if let Some(folder) = folder_id {
        if !folder_exists(&conn, folder).map_err(|e| e.to_string())? {
            return Err("Folder not found".to_string());
        }
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for doc_id in document_ids {
        tx.execute(
            "UPDATE documents SET folder_id = ?1 WHERE id = ?2",
            params![folder_id, doc_id],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn insert_doc(db: &Database, id: &str) {
        let conn = db.conn().unwrap();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO documents (id, file_path, content_hash, kind, format, title, created_at, updated_at)
             VALUES (?1, ?2, 'hash', 'book', 'pdf', ?1, ?3, ?3)",
            params![id, format!("/tmp/{id}.pdf"), now],
        )
        .unwrap();
    }

    fn doc_folder(db: &Database, id: &str) -> Option<String> {
        db.conn()
            .unwrap()
            .query_row("SELECT folder_id FROM documents WHERE id = ?1", params![id], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn nested_folders_reject_cycles() {
        let db = Database::open_in_memory().unwrap();
        let a = create_folder(&db, "A", None).unwrap();
        let b = create_folder(&db, "B", Some(&a.id)).unwrap();
        let c = create_folder(&db, "C", Some(&b.id)).unwrap();

        assert!(move_folder(&db, &a.id, Some(&c.id)).is_err());
        assert!(move_folder(&db, &a.id, Some(&a.id)).is_err());
        assert!(move_folder(&db, &c.id, None).is_ok());
        assert!(create_folder(&db, "   ", None).is_err());
    }

    #[test]
    fn deleting_folder_moves_contents_up() {
        let db = Database::open_in_memory().unwrap();
        let parent = create_folder(&db, "Parent", None).unwrap();
        let child = create_folder(&db, "Child", Some(&parent.id)).unwrap();
        let grandchild = create_folder(&db, "Grandchild", Some(&child.id)).unwrap();
        insert_doc(&db, "doc-1");
        set_documents_folder(&db, &["doc-1".to_string()], Some(&child.id)).unwrap();

        delete_folder(&db, &child.id).unwrap();

        assert_eq!(doc_folder(&db, "doc-1"), Some(parent.id.clone()));
        let folders = list_folders(&db).unwrap();
        assert_eq!(folders.len(), 2);
        let gc = folders.iter().find(|f| f.id == grandchild.id).unwrap();
        assert_eq!(gc.parent_id.as_deref(), Some(parent.id.as_str()));

        set_documents_folder(&db, &["doc-1".to_string()], None).unwrap();
        assert_eq!(doc_folder(&db, "doc-1"), None);
    }
}
