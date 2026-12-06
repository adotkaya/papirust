import { create } from "zustand";
import {
  addWatchedFolder,
  createCollection,
  createTag,
  deleteCollection,
  deleteDocument,
  deleteTag,
  importPaths,
  listCollections,
  listDocuments,
  listTags,
  listWatchedFolders,
  lookupAndApplyPaperMetadata,
  pickFilesToImport,
  pickFolderToWatch,
  removeWatchedFolder,
  scanWatchedFolders,
  setDocumentCollection,
  setDocumentTag,
  toggleWatchedFolder,
  updateDocument,
} from "../lib/tauri";
import type {
  CollectionItem,
  DocumentItem,
  DocumentKind,
  DocumentPatch,
  ImportProgress,
  ImportReport,
  LibrarySortBy,
  TagItem,
  WatchedFolder,
} from "../types/library";
import { useWorkspaceStore } from "./useWorkspaceStore";

function formatImportReport(report: ImportReport): string {
  const parts: string[] = [];
  if (report.imported > 0) parts.push(`${report.imported} imported`);
  if (report.movedRelinked > 0) parts.push(`${report.movedRelinked} relinked`);
  if (report.skipped > 0) parts.push(`${report.skipped} already in library`);
  if (report.failed.length > 0) parts.push(`${report.failed.length} failed`);
  return parts.length > 0 ? parts.join(" · ") : "No supported EPUB or PDF files found";
}

interface LibraryState {
  documents: DocumentItem[];
  tags: TagItem[];
  collections: CollectionItem[];
  watchedFolders: WatchedFolder[];
  activeTagId: string | null;
  activeCollectionId: string | null;
  sortBy: LibrarySortBy;
  loading: boolean;
  importing: boolean;
  scanning: boolean;
  importProgress: ImportProgress | null;
  coverQueueRemaining: number;
  toast: string | null;
  editingDocumentId: string | null;

  loadAll: () => Promise<void>;
  refreshDocuments: () => Promise<void>;
  setImportProgress: (progress: ImportProgress | null) => void;
  setCoverQueueRemaining: (count: number) => void;
  setActiveTagId: (tagId: string | null) => void;
  setActiveCollectionId: (collectionId: string | null) => void;
  setSortBy: (sortBy: LibrarySortBy) => void;
  setEditingDocumentId: (id: string | null) => void;
  importFilesDialog: (defaultKind?: DocumentKind) => Promise<void>;
  importDroppedPaths: (paths: string[], defaultKind?: DocumentKind) => Promise<void>;
  addWatchedFolderDialog: (defaultKind: DocumentKind) => Promise<void>;
  removeWatchedFolder: (id: string) => Promise<void>;
  toggleWatchedFolder: (id: string, enabled: boolean) => Promise<void>;
  scanWatchedFolders: () => Promise<void>;
  updateDocument: (id: string, patch: DocumentPatch) => Promise<DocumentItem | null>;
  patchDocumentLocal: (id: string, patch: Partial<DocumentItem>) => void;
  deleteDocument: (id: string) => Promise<void>;
  lookupPaperMetadata: (
    id: string,
    doi?: string | null,
    arxivId?: string | null,
  ) => Promise<DocumentItem | null>;
  createTag: (name: string, color?: string) => Promise<void>;
  deleteTag: (id: string) => Promise<void>;
  toggleDocumentTag: (docId: string, tagId: string, attached: boolean) => Promise<void>;
  createCollection: (name: string, description?: string) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  toggleDocumentCollection: (
    docId: string,
    collectionId: string,
    attached: boolean,
  ) => Promise<void>;
  showToast: (message: string) => void;
  clearToast: () => void;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  documents: [],
  tags: [],
  collections: [],
  watchedFolders: [],
  activeTagId: null,
  activeCollectionId: null,
  sortBy: "last_opened",
  loading: false,
  importing: false,
  scanning: false,
  importProgress: null,
  coverQueueRemaining: 0,
  toast: null,
  editingDocumentId: null,

  loadAll: async () => {
    set({ loading: true });
    try {
      const { sortBy } = get();
      const [documents, tags, collections, watchedFolders] = await Promise.all([
        listDocuments({ sortBy }),
        listTags(),
        listCollections(),
        listWatchedFolders(),
      ]);
      set({ documents, tags, collections, watchedFolders, loading: false });
      void useWorkspaceStore.getState().hydrateSettings();
    } catch (err) {
      set({ loading: false });
      get().showToast(err instanceof Error ? err.message : "Failed to load library");
    }
  },

  refreshDocuments: async () => {
    const { sortBy } = get();
    const [documents, tags, collections] = await Promise.all([
      listDocuments({ sortBy }),
      listTags(),
      listCollections(),
    ]);
    set({ documents, tags, collections });
    void useWorkspaceStore.getState().hydrateSettings();
  },

  setImportProgress: (importProgress) => set({ importProgress }),
  setCoverQueueRemaining: (coverQueueRemaining) => set({ coverQueueRemaining }),

  setActiveTagId: (activeTagId) => set({ activeTagId }),
  setActiveCollectionId: (activeCollectionId) => set({ activeCollectionId }),

  setSortBy: (sortBy) => {
    set({ sortBy });
    void get().refreshDocuments();
  },

  setEditingDocumentId: (editingDocumentId) => set({ editingDocumentId }),

  importFilesDialog: async (defaultKind) => {
    const paths = await pickFilesToImport();
    if (paths.length === 0) return;
    await get().importDroppedPaths(paths, defaultKind);
  },

  importDroppedPaths: async (paths, defaultKind) => {
    if (paths.length === 0) return;
    set({ importing: true });
    try {
      const report = await importPaths(paths, defaultKind);
      await get().refreshDocuments();
      get().showToast(formatImportReport(report));
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : "Import failed");
    } finally {
      set({ importing: false });
    }
  },

  addWatchedFolderDialog: async (defaultKind) => {
    const folderPath = await pickFolderToWatch();
    if (!folderPath) return;
    set({ scanning: true });
    try {
      await addWatchedFolder(folderPath, defaultKind);
      await get().loadAll();
      get().showToast("Watched folder added and scanned");
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : "Failed to add watched folder");
    } finally {
      set({ scanning: false });
    }
  },

  removeWatchedFolder: async (id) => {
    await removeWatchedFolder(id);
    const watchedFolders = await listWatchedFolders();
    set({ watchedFolders });
  },

  toggleWatchedFolder: async (id, enabled) => {
    await toggleWatchedFolder(id, enabled);
    const watchedFolders = await listWatchedFolders();
    set({ watchedFolders });
  },

  scanWatchedFolders: async () => {
    set({ scanning: true });
    try {
      const report = await scanWatchedFolders();
      await get().refreshDocuments();
      get().showToast(formatImportReport(report));
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : "Folder scan failed");
    } finally {
      set({ scanning: false });
    }
  },

  updateDocument: async (id, patch) => {
    const updated = await updateDocument(id, patch);
    await get().refreshDocuments();
    return updated;
  },

  patchDocumentLocal: (id, patch) => {
    set((state) => ({
      documents: state.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  },

  deleteDocument: async (id) => {
    await deleteDocument(id);
    if (get().editingDocumentId === id) {
      set({ editingDocumentId: null });
    }
    useWorkspaceStore.getState().closeTab(`doc-${id}`);
    await get().refreshDocuments();
    get().showToast("Removed from library");
  },

  lookupPaperMetadata: async (id, doi, arxivId) => {
    const updated = await lookupAndApplyPaperMetadata(id, doi, arxivId);
    await get().refreshDocuments();
    get().showToast(updated ? "Metadata updated" : "No metadata found");
    return updated;
  },

  createTag: async (name, color) => {
    if (!name.trim()) return;
    await createTag(name, color);
    const tags = await listTags();
    set({ tags });
  },

  deleteTag: async (id) => {
    await deleteTag(id);
    if (get().activeTagId === id) {
      set({ activeTagId: null });
    }
    await get().refreshDocuments();
  },

  toggleDocumentTag: async (docId, tagId, attached) => {
    await setDocumentTag(docId, tagId, attached);
    await get().refreshDocuments();
  },

  createCollection: async (name, description) => {
    if (!name.trim()) return;
    await createCollection(name, description);
    const collections = await listCollections();
    set({ collections });
  },

  deleteCollection: async (id) => {
    await deleteCollection(id);
    if (get().activeCollectionId === id) {
      set({ activeCollectionId: null });
    }
    await get().refreshDocuments();
  },

  toggleDocumentCollection: async (docId, collectionId, attached) => {
    await setDocumentCollection(docId, collectionId, attached);
    await get().refreshDocuments();
  },

  showToast: (toast) => set({ toast }),
  clearToast: () => set({ toast: null }),
}));
