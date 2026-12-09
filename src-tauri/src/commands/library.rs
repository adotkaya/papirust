use std::path::PathBuf;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::Database;
use crate::library::folders::{self, FolderItem};
use crate::library::metadata_lookup::lookup_paper_metadata;
use crate::library::watcher::FolderWatcher;
use crate::library::{
    self, CollectionItem, DocumentItem, DocumentPatch, ImportReport, LibraryPaths, LibraryQuery,
    TagItem, WatchedFolder,
};

#[tauri::command]
pub fn list_documents(
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
    query: Option<LibraryQuery>,
) -> Result<Vec<DocumentItem>, String> {
    let mut docs = library::list_documents(&db, &query.unwrap_or_default()).map_err(|e| e.to_string())?;
    for doc in &mut docs {
        if doc.format == "pdf" {
            if let Some(cover) = &doc.cover_path {
                let cover_file = paths_state.covers_dir.join(cover);
                let size = std::fs::metadata(&cover_file).map(|m| m.len()).unwrap_or(0);
                if size < 3072 {
                    doc.cover_path = None;
                }
            }
        }
    }
    Ok(docs)
}

#[tauri::command]
pub async fn import_paths(
    app: AppHandle,
    paths: Vec<String>,
    default_kind: Option<String>,
    target_folder_id: Option<String>,
) -> Result<ImportReport, String> {
    let buf_paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Database>();
        let paths_state = app.state::<LibraryPaths>();
        let mut last_notified_changes = 0usize;

        let report = library::import_paths_in_folder_with_progress(
            &db,
            &paths_state.covers_dir,
            &buf_paths,
            default_kind.as_deref(),
            target_folder_id.as_deref(),
            true,
            |progress| {
                let _ = app.emit("library:import-progress", progress);
                let changes = progress.imported + progress.moved_relinked;
                if changes >= last_notified_changes + 3 || (progress.done && changes > last_notified_changes) {
                    last_notified_changes = changes;
                    let _ = app.emit("library:updated", ());
                }
            },
        );
        let _ = app.emit("library:updated", ());
        report
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_document(
    db: State<'_, Database>,
    id: String,
    patch: DocumentPatch,
) -> Result<Option<DocumentItem>, String> {
    library::update_document(&db, &id, &patch).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_document(
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
    id: String,
) -> Result<(), String> {
    library::delete_document(&db, &paths_state.covers_dir, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_tags(db: State<'_, Database>) -> Result<Vec<TagItem>, String> {
    library::list_tags(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_tag(
    db: State<'_, Database>,
    name: String,
    color: Option<String>,
) -> Result<TagItem, String> {
    library::create_tag(&db, &name, color.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_tag(db: State<'_, Database>, id: String) -> Result<(), String> {
    library::delete_tag(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_document_tag(
    db: State<'_, Database>,
    document_id: String,
    tag_id: String,
    attached: bool,
) -> Result<(), String> {
    library::set_document_tag(&db, &document_id, &tag_id, attached).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_collections(db: State<'_, Database>) -> Result<Vec<CollectionItem>, String> {
    library::list_collections(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_collection(
    db: State<'_, Database>,
    name: String,
    description: Option<String>,
) -> Result<CollectionItem, String> {
    library::create_collection(&db, &name, description.as_deref().unwrap_or(""))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_collection(db: State<'_, Database>, id: String) -> Result<(), String> {
    library::delete_collection(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_document_collection(
    db: State<'_, Database>,
    document_id: String,
    collection_id: String,
    attached: bool,
) -> Result<(), String> {
    library::set_document_collection(&db, &document_id, &collection_id, attached)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_watched_folders(db: State<'_, Database>) -> Result<Vec<WatchedFolder>, String> {
    library::list_watched_folders(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_watched_folder(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, FolderWatcher>,
    path: String,
    default_kind: String,
) -> Result<WatchedFolder, String> {
    let folder = library::add_watched_folder(&db, &path, &default_kind).map_err(|e| e.to_string())?;
    watcher.reload(app.clone());

    let folder_path = PathBuf::from(&folder.path);
    let kind = folder.default_kind.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Database>();
        let paths_state = app.state::<LibraryPaths>();
        let mut last_notified_changes = 0usize;

        library::import_paths_with_progress(
            &db,
            &paths_state.covers_dir,
            &[folder_path],
            Some(&kind),
            |progress| {
                let _ = app.emit("library:import-progress", progress);
                let changes = progress.imported + progress.moved_relinked;
                if changes >= last_notified_changes + 3 || (progress.done && changes > last_notified_changes) {
                    last_notified_changes = changes;
                    let _ = app.emit("library:updated", ());
                }
            },
        );
        let _ = app.emit("library:updated", ());
    });

    Ok(folder)
}

#[tauri::command]
pub fn remove_watched_folder(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, FolderWatcher>,
    id: String,
) -> Result<(), String> {
    library::remove_watched_folder(&db, &id).map_err(|e| e.to_string())?;
    watcher.reload(app);
    Ok(())
}

#[tauri::command]
pub fn toggle_watched_folder(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, FolderWatcher>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    library::toggle_watched_folder(&db, &id, enabled).map_err(|e| e.to_string())?;
    watcher.reload(app);
    Ok(())
}

#[tauri::command]
pub async fn scan_watched_folders(app: AppHandle) -> Result<ImportReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Database>();
        let paths_state = app.state::<LibraryPaths>();
        let folders = library::list_watched_folders(&db).map_err(|e| e.to_string())?;
        let mut combined = ImportReport::default();

        for folder in folders.into_iter().filter(|f| f.enabled) {
            let p = PathBuf::from(&folder.path);
            if !p.exists() {
                continue;
            }
            let report = library::import_paths_with_progress(
                &db,
                &paths_state.covers_dir,
                &[p],
                Some(&folder.default_kind),
                |progress| {
                    let _ = app.emit("library:import-progress", progress);
                },
            );
            combined.imported += report.imported;
            combined.moved_relinked += report.moved_relinked;
            combined.skipped += report.skipped;
            combined.failed.extend(report.failed);
        }
        let _ = app.emit("library:updated", ());
        Ok::<ImportReport, String>(combined)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn lookup_and_apply_paper_metadata(
    db: State<'_, Database>,
    id: String,
    doi: Option<String>,
    arxiv_id: Option<String>,
) -> Result<Option<DocumentItem>, String> {
    let fetched = lookup_paper_metadata(doi, arxiv_id).await?;
    let patch = DocumentPatch {
        title: fetched.title,
        authors: fetched.authors,
        year: fetched.year,
        venue: fetched.venue,
        doi: fetched.doi,
        arxiv_id: fetched.arxiv_id,
        kind: Some("paper".to_string()),
        status: None,
    };
    library::update_document(&db, &id, &patch).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_folders(db: State<'_, Database>) -> Result<Vec<FolderItem>, String> {
    folders::list_folders(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_folder(
    db: State<'_, Database>,
    name: String,
    parent_id: Option<String>,
) -> Result<FolderItem, String> {
    folders::create_folder(&db, &name, parent_id.as_deref())
}

#[tauri::command]
pub fn rename_folder(db: State<'_, Database>, id: String, name: String) -> Result<(), String> {
    folders::rename_folder(&db, &id, &name)
}

#[tauri::command]
pub fn move_folder(
    db: State<'_, Database>,
    id: String,
    parent_id: Option<String>,
) -> Result<(), String> {
    folders::move_folder(&db, &id, parent_id.as_deref())
}

#[tauri::command]
pub fn delete_folder(db: State<'_, Database>, id: String) -> Result<(), String> {
    folders::delete_folder(&db, &id)
}

#[tauri::command]
pub fn set_documents_folder(
    db: State<'_, Database>,
    document_ids: Vec<String>,
    folder_id: Option<String>,
) -> Result<(), String> {
    folders::set_documents_folder(&db, &document_ids, folder_id.as_deref())
}
