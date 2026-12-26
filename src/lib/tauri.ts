import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AnalyticsDashboard,
  RecordHeartbeatInput,
  SectionTimingItem,
} from "../types/analytics";
import type {
  CreateHighlightInput,
  DocumentNote,
  GlobalHighlightItem,
  HighlightItem,
  UpdateHighlightInput,
} from "../types/annotations";
import type {
  BookmarkItem,
  EpubChapter,
  EpubManifest,
} from "../types/reader";
import type {
  CollectionItem,
  DocumentItem,
  DocumentKind,
  DocumentPatch,
  FolderItem,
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

export async function pickFoldersToImport(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const selected = await openDialog({
    multiple: true,
    directory: true,
    title: "Import Folders",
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
  targetFolderId?: string | null,
): Promise<ImportReport> {
  if (!isTauriRuntime()) {
    return { imported: 0, movedRelinked: 0, skipped: 0, failed: [] };
  }
  return invoke<ImportReport>("import_paths", {
    paths,
    defaultKind: defaultKind ?? null,
    targetFolderId: targetFolderId ?? null,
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

export async function listFolders(): Promise<FolderItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<FolderItem[]>("list_folders");
}

export async function createFolder(
  name: string,
  parentId: string | null,
): Promise<FolderItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<FolderItem>("create_folder", { name, parentId });
}

export async function renameFolder(id: string, name: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("rename_folder", { id, name });
}

export async function moveFolder(id: string, parentId: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("move_folder", { id, parentId });
}

export async function deleteFolder(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_folder", { id });
}

export async function setDocumentsFolder(
  documentIds: string[],
  folderId: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_documents_folder", { documentIds, folderId });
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

export async function readDocumentBytes(documentId: string): Promise<Uint8Array> {
  if (!isTauriRuntime()) {
    throw new Error("Document reading requires the desktop Tauri runtime.");
  }
  const buffer = await invoke<ArrayBuffer>("read_document_bytes", { documentId });
  return new Uint8Array(buffer);
}

export function getEpubAssetBaseUrl(): string {
  if (!isTauriRuntime()) return "";
  return convertFileSrc("", "papirust-epub").replace(/\/$/, "");
}

export async function getEpubManifest(documentId: string): Promise<EpubManifest> {
  if (!isTauriRuntime()) return { spine: [], toc: [] };
  return invoke<EpubManifest>("get_epub_manifest", { documentId });
}

export async function getEpubChapter(
  documentId: string,
  spineIndex: number,
): Promise<EpubChapter> {
  return invoke<EpubChapter>("get_epub_chapter", {
    documentId,
    spineIndex,
    assetBaseUrl: getEpubAssetBaseUrl(),
  });
}

export async function saveReadingProgress(
  documentId: string,
  progressPct: number,
  lastLocation: string,
  pageCount?: number,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_reading_progress", {
    documentId,
    progressPct,
    lastLocation,
    pageCount: pageCount ?? null,
  });
}

export async function saveDocumentCover(
  documentId: string,
  pngBytes: Uint8Array,
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string>("save_document_cover", {
    documentId,
    pngBytes: Array.from(pngBytes),
  });
}

export async function listBookmarks(documentId: string): Promise<BookmarkItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<BookmarkItem[]>("list_bookmarks", { documentId });
}

export async function createBookmark(
  documentId: string,
  pageNumber: number | null,
  locationJson: string,
  label: string,
): Promise<BookmarkItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<BookmarkItem>("create_bookmark", {
    documentId,
    pageNumber,
    locationJson,
    label,
  });
}

export async function deleteBookmark(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_bookmark", { id });
}

export async function listHighlights(documentId: string): Promise<HighlightItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HighlightItem[]>("list_highlights", { documentId });
}

export async function listAllHighlights(): Promise<GlobalHighlightItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<GlobalHighlightItem[]>("list_all_highlights");
}

export async function createHighlight(
  input: CreateHighlightInput,
): Promise<HighlightItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<HighlightItem>("create_highlight", { input });
}

export async function updateHighlight(
  id: string,
  patch: UpdateHighlightInput,
): Promise<HighlightItem | null> {
  if (!isTauriRuntime()) return null;
  return invoke<HighlightItem | null>("update_highlight", { id, patch });
}

export async function deleteHighlight(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_highlight", { id });
}

export async function getDocumentNote(documentId: string): Promise<DocumentNote> {
  if (!isTauriRuntime()) {
    return {
      documentId,
      contentMd: "",
      updatedAt: "",
      outgoingLinks: [],
      backlinks: [],
    };
  }
  return invoke<DocumentNote>("get_document_note", { documentId });
}

export async function saveDocumentNote(
  documentId: string,
  contentMd: string,
): Promise<DocumentNote> {
  return invoke<DocumentNote>("save_document_note", { documentId, contentMd });
}

export async function exportDocumentMarkdown(documentId: string): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("export_document_markdown", { documentId });
}

export async function saveMarkdownExport(
  documentId: string,
  targetPath: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_markdown_export", { documentId, targetPath });
}

export async function pickMarkdownSavePath(
  defaultFileName: string,
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await saveDialog({
    title: "Export Notes & Highlights as Markdown",
    defaultPath: defaultFileName,
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  return selected ?? null;
}

export async function recordReadingHeartbeat(
  input: RecordHeartbeatInput,
): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("record_reading_heartbeat", { input });
}

export async function getAnalyticsDashboard(): Promise<AnalyticsDashboard | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AnalyticsDashboard>("get_analytics_dashboard");
}

export async function getDocumentSectionTimings(
  documentId: string,
): Promise<SectionTimingItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SectionTimingItem[]>("get_document_section_timings", {
    documentId,
  });
}

export async function openExternalUrl(rawUrl: string): Promise<void> {
  const url = rawUrl.trim();
  if (!/^(https?:|mailto:)/i.test(url)) return;

  if (isTauriRuntime()) {
    try {
      await openUrl(url);
      return;
    } catch {
      // Fallback to window.open if opener fails.
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export interface SearchResultItem {
  entityType: "document" | "highlight" | "note" | string;
  entityId: string;
  documentId: string;
  documentTitle: string;
  documentKind: string;
  documentFormat: "pdf" | "epub";
  pageNumber: number | null;
  snippet: string;
  rank: number;
}

export async function globalSearch(
  query: string,
  limit = 20,
): Promise<SearchResultItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SearchResultItem[]>("global_search", { query, limit });
}
