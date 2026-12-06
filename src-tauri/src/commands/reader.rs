use tauri::ipc::Response;
use tauri::State;

use crate::db::Database;
use crate::formats::epub::{self, EpubChapter, EpubManifest};
use crate::library::LibraryPaths;
use crate::reader::{self, BookmarkItem};

#[tauri::command]
pub fn read_document_bytes(db: State<'_, Database>, document_id: String) -> Result<Response, String> {
    let path = reader::get_document_file_path(&db, &document_id)?;
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed to read file: {e}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn get_epub_manifest(
    db: State<'_, Database>,
    document_id: String,
) -> Result<EpubManifest, String> {
    let path = reader::get_document_file_path(&db, &document_id)?;
    epub::load_epub_manifest(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_epub_chapter(
    db: State<'_, Database>,
    document_id: String,
    spine_index: usize,
    asset_base_url: String,
) -> Result<EpubChapter, String> {
    let path = reader::get_document_file_path(&db, &document_id)?;
    epub::load_epub_chapter(&path, &document_id, spine_index, &asset_base_url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_reading_progress(
    db: State<'_, Database>,
    document_id: String,
    progress_pct: f64,
    last_location: String,
    page_count: Option<i64>,
) -> Result<(), String> {
    reader::save_reading_progress(&db, &document_id, progress_pct, &last_location, page_count)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_document_cover(
    db: State<'_, Database>,
    paths_state: State<'_, LibraryPaths>,
    document_id: String,
    png_bytes: Vec<u8>,
) -> Result<String, String> {
    reader::save_document_cover(&db, &paths_state.covers_dir, &document_id, &png_bytes)
}

#[tauri::command]
pub fn list_bookmarks(
    db: State<'_, Database>,
    document_id: String,
) -> Result<Vec<BookmarkItem>, String> {
    reader::list_bookmarks(&db, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_bookmark(
    db: State<'_, Database>,
    document_id: String,
    page_number: Option<i64>,
    location_json: String,
    label: String,
) -> Result<BookmarkItem, String> {
    reader::create_bookmark(&db, &document_id, page_number, &location_json, &label)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_bookmark(db: State<'_, Database>, id: String) -> Result<(), String> {
    reader::delete_bookmark(&db, &id).map_err(|e| e.to_string())
}
