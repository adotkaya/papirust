pub mod commands;
pub mod db;
pub mod formats;
pub mod library;

use tauri::http::{Response, StatusCode};
use tauri::Manager;

use db::Database;
use library::watcher::FolderWatcher;
use library::LibraryPaths;

fn mime_from_ext(filename: &str) -> &'static str {
    match filename
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "image/jpeg",
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("papirust-cover", |ctx, request| {
            let filename = request.uri().path().trim_start_matches('/');
            if filename.is_empty()
                || filename.contains("..")
                || filename.contains('/')
                || filename.contains('\\')
            {
                return Response::builder()
                    .status(StatusCode::BAD_REQUEST)
                    .body(Vec::new())
                    .unwrap();
            }
            let paths = ctx.app_handle().state::<LibraryPaths>();
            let full_path = paths.covers_dir.join(filename);
            match std::fs::read(&full_path) {
                Ok(bytes) => Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", mime_from_ext(filename))
                    .header("Cache-Control", "max-age=86400")
                    .body(bytes)
                    .unwrap(),
                Err(_) => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap(),
            }
        })
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let covers_dir = app_data_dir.join("covers");
            std::fs::create_dir_all(&covers_dir).expect("failed to create covers directory");

            let database =
                Database::open(&app_data_dir).expect("failed to initialize Papirust database");
            app.manage(database);
            app.manage(LibraryPaths { covers_dir });

            let watcher = FolderWatcher::new();
            app.manage(watcher);
            app.state::<FolderWatcher>()
                .reload(app.handle().clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings::get_app_info,
            commands::settings::get_settings,
            commands::settings::set_setting,
            commands::library::list_documents,
            commands::library::import_paths,
            commands::library::update_document,
            commands::library::delete_document,
            commands::library::list_tags,
            commands::library::create_tag,
            commands::library::delete_tag,
            commands::library::set_document_tag,
            commands::library::list_collections,
            commands::library::create_collection,
            commands::library::delete_collection,
            commands::library::set_document_collection,
            commands::library::list_watched_folders,
            commands::library::add_watched_folder,
            commands::library::remove_watched_folder,
            commands::library::toggle_watched_folder,
            commands::library::scan_watched_folders,
            commands::library::lookup_and_apply_paper_metadata,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Papirust");
}
