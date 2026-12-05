use std::path::PathBuf;

use tauri::{AppHandle, State};

use crate::db::Database;
use crate::library::metadata_lookup::lookup_paper_metadata;
use crate::library::watcher::FolderWatcher;
use crate::library::{
    self, CollectionItem, DocumentItem, DocumentPatch, ImportReport, LibraryPaths, LibraryQuery,
    TagItem, WatchedFolder,
};

#[tauri::command]
pub fn list_documents(
    db: State<'_, Database>,
    query: Option<LibraryQuery>,
) -> Result<Vec<DocumentItem>, String> {
    library::list_documents(&db, &query.unwrap_or_default()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_paths(
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
    paths: Vec<String>,
    default_kind: Option<String>,
) -> Result<ImportReport, String> {
    let buf_paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    Ok(library::import_paths(
        &db,
        &paths_state.covers_dir,
        &buf_paths,
        default_kind.as_deref(),
    ))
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
pub fn add_watched_folder(
    app: AppHandle,
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
    watcher: State<'_, FolderWatcher>,
    path: String,
    default_kind: String,
) -> Result<WatchedFolder, String> {
    let folder = library::add_watched_folder(&db, &path, &default_kind).map_err(|e| e.to_string())?;
    let _ = library::import_paths(
        &db,
        &paths_state.covers_dir,
        &[PathBuf::from(&folder.path)],
        Some(&folder.default_kind),
    );
    watcher.reload(app);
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
pub fn scan_watched_folders(
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
) -> Result<ImportReport, String> {
    library::scan_watched_folders(&db, &paths_state.covers_dir).map_err(|e| e.to_string())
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
