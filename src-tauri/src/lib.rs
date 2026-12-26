pub mod analytics;
pub mod annotations;
pub mod commands;
pub mod db;
pub mod formats;
pub mod library;
pub mod reader;
pub mod search;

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
            let valid_filename = !filename.is_empty()
                && !filename.starts_with('.')
                && !filename.contains("..")
                && filename
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));

            if !valid_filename {
                return Response::builder()
                    .status(StatusCode::BAD_REQUEST)
                    .body(Vec::new())
                    .unwrap();
            }

            let paths = ctx.app_handle().state::<LibraryPaths>();
            let Ok(canonical_covers) = paths.covers_dir.canonicalize() else {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap();
            };
            let full_path = canonical_covers.join(filename);
            let Ok(canonical_file) = full_path.canonicalize() else {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap();
            };
            if !canonical_file.starts_with(&canonical_covers) {
                return Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap();
            }

            match std::fs::read(&canonical_file) {
                Ok(bytes) => Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", mime_from_ext(filename))
                    .header("X-Content-Type-Options", "nosniff")
                    .header("Cache-Control", "max-age=86400")
                    .body(bytes)
                    .unwrap(),
                Err(_) => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap(),
            }
        })
        .register_uri_scheme_protocol("papirust-epub", |ctx, request| {
            let raw_path = request.uri().path().trim_start_matches('/');
            let Some((doc_id, entry_path)) = raw_path.split_once('/') else {
                return Response::builder()
                    .status(StatusCode::BAD_REQUEST)
                    .body(Vec::new())
                    .unwrap();
            };

            if doc_id.is_empty()
                || entry_path.is_empty()
                || entry_path.contains("..")
                || entry_path.contains('\\')
            {
                return Response::builder()
                    .status(StatusCode::BAD_REQUEST)
                    .body(Vec::new())
                    .unwrap();
            }

            let db = ctx.app_handle().state::<Database>();
            let Ok(file_path) = reader::get_document_file_path(&db, doc_id) else {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Vec::new())
                    .unwrap();
            };

            match formats::epub::read_epub_resource(&file_path, entry_path) {
                Some((bytes, mime)) => Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", mime)
                    .header("X-Content-Type-Options", "nosniff")
                    .header("Cache-Control", "max-age=86400")
                    .body(bytes)
                    .unwrap(),
                None => Response::builder()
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
            commands::library::list_folders,
            commands::library::create_folder,
            commands::library::rename_folder,
            commands::library::move_folder,
            commands::library::delete_folder,
            commands::library::set_documents_folder,
            commands::library::list_watched_folders,
            commands::library::add_watched_folder,
            commands::library::remove_watched_folder,
            commands::library::toggle_watched_folder,
            commands::library::scan_watched_folders,
            commands::library::lookup_and_apply_paper_metadata,
            commands::reader::read_document_bytes,
            commands::reader::get_epub_manifest,
            commands::reader::get_epub_chapter,
            commands::reader::save_reading_progress,
            commands::reader::save_document_cover,
            commands::reader::list_bookmarks,
            commands::reader::create_bookmark,
            commands::reader::delete_bookmark,
            commands::annotations::list_highlights,
            commands::annotations::list_all_highlights,
            commands::annotations::create_highlight,
            commands::annotations::update_highlight,
            commands::annotations::delete_highlight,
            commands::annotations::get_document_note,
            commands::annotations::save_document_note,
            commands::annotations::export_document_markdown,
            commands::annotations::save_markdown_export,
            commands::analytics::record_reading_heartbeat,
            commands::analytics::get_analytics_dashboard,
            commands::analytics::get_document_section_timings,
            commands::search::global_search,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Papirust");
}
