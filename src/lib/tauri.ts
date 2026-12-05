import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type {
  CollectionItem,
  DocumentItem,
  DocumentKind,
  DocumentPatch,
  ImportReport,
  LibraryQuery,
  TagItem,
  WatchedFolder,
} from "../types/library";

export interface AppInfo {
  version: string;
  dbPath: string;
  totalDocuments: number;
  bookCount: number;
  paperCount: number;
}

export type SettingsMap = Record<string, unknown>;

const LOCAL_SETTINGS_KEY = "papirust.settings.v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readLocalSettings(): SettingsMap {
  try {
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as SettingsMap) : {};
  } catch {
    return {};
  }
}

function writeLocalSettings(settings: SettingsMap): void {
  try {
    window.localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors in browser preview.
  }
}

export async function getAppInfo(): Promise<AppInfo> {
  if (!isTauriRuntime()) {
    return {
      version: "0.1.0",
      dbPath: "browser-preview",
      totalDocuments: 0,
      bookCount: 0,
      paperCount: 0,
    };
  }
  return invoke<AppInfo>("get_app_info");
}

export async function getSettings(): Promise<SettingsMap> {
  if (!isTauriRuntime()) {
    return readLocalSettings();
  }
  return invoke<SettingsMap>("get_settings");
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  if (!isTauriRuntime()) {
    const current = readLocalSettings();
    current[key] = value;
    writeLocalSettings(current);
    return;
  }
  await invoke("set_setting", { key, value });
}

export function getCoverUrl(coverPath: string | null): string | null {
  if (!coverPath || !isTauriRuntime()) return null;
  return convertFileSrc(coverPath, "papirust-cover");
}

export async function pickFilesToImport(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const selected = await openDialog({
    multiple: true,
    directory: false,
    title: "Import Books or Papers",
    filters: [{ name: "Books & Papers", extensions: ["pdf", "epub"] }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickFolderToWatch(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    multiple: false,
    directory: true,
    title: "Select Folder to Watch",
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export async function listDocuments(query?: LibraryQuery): Promise<DocumentItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<DocumentItem[]>("list_documents", { query: query ?? {} });
}

export async function importPaths(
  paths: string[],
  defaultKind?: DocumentKind,
): Promise<ImportReport> {
  if (!isTauriRuntime()) {
    return { imported: 0, movedRelinked: 0, skipped: 0, failed: [] };
  }
  return invoke<ImportReport>("import_paths", {
    paths,
    defaultKind: defaultKind ?? null,
  });
}

export async function updateDocument(
  id: string,
  patch: DocumentPatch,
): Promise<DocumentItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DocumentItem | null>("update_document", { id, patch });
}

export async function deleteDocument(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_document", { id });
}

export async function listTags(): Promise<TagItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<TagItem[]>("list_tags");
}

export async function createTag(name: string, color?: string): Promise<TagItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TagItem>("create_tag", { name, color: color ?? null });
}

export async function deleteTag(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_tag", { id });
}

export async function setDocumentTag(
  documentId: string,
  tagId: string,
  attached: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_document_tag", { documentId, tagId, attached });
}

export async function listCollections(): Promise<CollectionItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CollectionItem[]>("list_collections");
}

export async function createCollection(
  name: string,
  description?: string,
): Promise<CollectionItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<CollectionItem>("create_collection", {
    name,
    description: description ?? null,
  });
}

export async function deleteCollection(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_collection", { id });
}

export async function setDocumentCollection(
  documentId: string,
  collectionId: string,
  attached: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_document_collection", {
    documentId,
    collectionId,
    attached,
  });
}

export async function listWatchedFolders(): Promise<WatchedFolder[]> {
  if (!isTauriRuntime()) return [];
  return invoke<WatchedFolder[]>("list_watched_folders");
}

export async function addWatchedFolder(
  path: string,
  defaultKind: DocumentKind,
): Promise<WatchedFolder | null> {
  if (!isTauriRuntime()) return null;
  return invoke<WatchedFolder>("add_watched_folder", { path, defaultKind });
}

export async function removeWatchedFolder(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("remove_watched_folder", { id });
}

export async function toggleWatchedFolder(id: string, enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("toggle_watched_folder", { id, enabled });
}

export async function scanWatchedFolders(): Promise<ImportReport> {
  if (!isTauriRuntime()) {
    return { imported: 0, movedRelinked: 0, skipped: 0, failed: [] };
  }
  return invoke<ImportReport>("scan_watched_folders");
}

export async function lookupAndApplyPaperMetadata(
  id: string,
  doi?: string | null,
  arxivId?: string | null,
): Promise<DocumentItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DocumentItem | null>("lookup_and_apply_paper_metadata", {
    id,
    doi: doi ?? null,
    arxivId: arxivId ?? null,
  });
}
