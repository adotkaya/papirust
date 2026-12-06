use tauri::State;

use crate::db::Database;
use crate::search::{self, SearchResultItem};

#[tauri::command]
pub fn global_search(
    db: State<'_, Database>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<SearchResultItem>, String> {
    search::global_search(&db, &query, limit.unwrap_or(20)).map_err(|e| e.to_string())
}
