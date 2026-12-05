use std::collections::HashMap;

use tauri::State;

use crate::db::{AppInfo, Database};

#[tauri::command]
pub fn get_app_info(db: State<'_, Database>) -> Result<AppInfo, String> {
    db.get_app_info().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn get_settings(db: State<'_, Database>) -> Result<HashMap<String, serde_json::Value>, String> {
    db.get_all_settings().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn set_setting(
    db: State<'_, Database>,
    key: String,
    value: serde_json::Value,
) -> Result<(), String> {
    db.set_setting(&key, &value).map_err(|err| err.to_string())
}
