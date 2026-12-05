use std::path::PathBuf;
use std::sync::Mutex;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager};

use crate::db::Database;
use crate::formats::DocumentFormat;
use crate::library::{import_single_file, list_watched_folders, ImportOutcome, LibraryPaths};

pub struct FolderWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl FolderWatcher {
    pub fn new() -> Self {
        Self {
            watcher: Mutex::new(None),
        }
    }

    pub fn reload(&self, app_handle: AppHandle) {
        let folders = {
            let db = app_handle.state::<Database>();
            list_watched_folders(&db).unwrap_or_default()
        };

        let enabled_folders: Vec<(PathBuf, String)> = folders
            .into_iter()
            .filter(|f| f.enabled)
            .map(|f| (PathBuf::from(f.path), f.default_kind))
            .filter(|(p, _)| p.exists())
            .collect();

        let mut guard = match self.watcher.lock() {
            Ok(g) => g,
            Err(_) => return,
        };

        if enabled_folders.is_empty() {
            *guard = None;
            return;
        }

        let handle_for_cb = app_handle.clone();
        let folders_for_cb = enabled_folders.clone();

        let mut watcher = match notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            let Ok(event) = res else {
                return;
            };
            if !matches!(
                event.kind,
                EventKind::Create(_) | EventKind::Modify(_)
            ) {
                return;
            }

            let db = handle_for_cb.state::<Database>();
            let paths = handle_for_cb.state::<LibraryPaths>();
            let mut changed = false;

            for path in event.paths {
                if !path.is_file() || DocumentFormat::from_path(&path).is_none() {
                    continue;
                }
                let default_kind = folders_for_cb
                    .iter()
                    .find(|(root, _)| path.starts_with(root))
                    .map(|(_, kind)| kind.as_str());

                if let Ok(ImportOutcome::Imported | ImportOutcome::MovedRelinked) =
                    import_single_file(&db, &paths.covers_dir, &path, default_kind)
                {
                    changed = true;
                }
            }

            if changed {
                let _ = handle_for_cb.emit("library:updated", ());
            }
        }) {
            Ok(w) => w,
            Err(_) => return,
        };

        for (dir, _) in &enabled_folders {
            let _ = watcher.watch(dir, RecursiveMode::Recursive);
        }

        *guard = Some(watcher);
    }
}
