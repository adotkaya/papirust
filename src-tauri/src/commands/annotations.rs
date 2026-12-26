use tauri::State;

use crate::annotations::{
    self, CreateHighlightInput, DocumentNote, GlobalHighlightItem, HighlightItem,
    UpdateHighlightInput,
};
use crate::db::Database;

#[tauri::command]
pub fn list_highlights(
    db: State<'_, Database>,
    document_id: String,
) -> Result<Vec<HighlightItem>, String> {
    annotations::list_highlights(&db, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_highlights(db: State<'_, Database>) -> Result<Vec<GlobalHighlightItem>, String> {
    annotations::list_all_highlights(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_highlight(
    db: State<'_, Database>,
    input: CreateHighlightInput,
) -> Result<HighlightItem, String> {
    annotations::create_highlight(&db, input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_highlight(
    db: State<'_, Database>,
    id: String,
    patch: UpdateHighlightInput,
) -> Result<Option<HighlightItem>, String> {
    annotations::update_highlight(&db, &id, patch).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_highlight(db: State<'_, Database>, id: String) -> Result<(), String> {
    annotations::delete_highlight(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_document_note(
    db: State<'_, Database>,
    document_id: String,
) -> Result<DocumentNote, String> {
    annotations::get_document_note(&db, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_document_note(
    db: State<'_, Database>,
    document_id: String,
    content_md: String,
) -> Result<DocumentNote, String> {
    annotations::save_document_note(&db, &document_id, &content_md).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_document_markdown(
    db: State<'_, Database>,
    document_id: String,
) -> Result<String, String> {
    annotations::build_document_markdown(&db, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_markdown_export(
    db: State<'_, Database>,
    document_id: String,
    target_path: String,
) -> Result<(), String> {
    let md = annotations::build_document_markdown(&db, &document_id).map_err(|e| e.to_string())?;
    std::fs::write(&target_path, md).map_err(|e| format!("Failed to write export file: {e}"))
}
