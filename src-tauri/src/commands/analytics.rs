use tauri::State;

use crate::analytics::{
    self, AnalyticsDashboard, RecordHeartbeatInput, SectionTimingItem,
};
use crate::db::Database;

#[tauri::command]
pub fn record_reading_heartbeat(
    db: State<'_, Database>,
    input: RecordHeartbeatInput,
) -> Result<i64, String> {
    analytics::record_reading_heartbeat(&db, input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_analytics_dashboard(db: State<'_, Database>) -> Result<AnalyticsDashboard, String> {
    analytics::get_analytics_dashboard(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_document_section_timings(
    db: State<'_, Database>,
    document_id: String,
) -> Result<Vec<SectionTimingItem>, String> {
    analytics::get_document_section_timings(&db, &document_id).map_err(|e| e.to_string())
}
