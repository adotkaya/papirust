import { create } from "zustand";
import {
  createBookmark,
  deleteBookmark,
  getSettings,
  listBookmarks,
  setSetting,
} from "../lib/tauri";
import type {
  BookmarkItem,
  EpubFontFamily,
  JumpPoint,
  OutlineItem,
  PdfViewMode,
  PdfZoomMode,
  ReaderSurface,
} from "../types/reader";

export interface DocumentReaderSession {
  currentPage: number;
  totalPages: number;
  currentSpineIndex: number;
  totalChapters: number;
  progressPct: number;
  outline: OutlineItem[];
  outlineLoaded: boolean;
  bookmarks: BookmarkItem[];
  jumpHistory: JumpPoint[];
  jumpIndex: number;
  pendingJump: {
    page?: number;
    spineIndex?: number;
    scrollRatio?: number;
    anchor?: string;
    nonce: number;
  } | null;
  pinnedPage: number | null;
}

const DEFAULT_SESSION: DocumentReaderSession = {
  currentPage: 1,
  totalPages: 0,
  currentSpineIndex: 0,
  totalChapters: 0,
  progressPct: 0,
  outline: [],
  outlineLoaded: false,
  bookmarks: [],
  jumpHistory: [],
  jumpIndex: -1,
  pendingJump: null,
  pinnedPage: null,
};

const clamp = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

interface ReaderState {
  readerSurface: ReaderSurface;
  pdfViewMode: PdfViewMode;
  pdfZoomMode: PdfZoomMode;
  pdfScale: number;
  pdfMarginCrop: boolean;
  epubFontFamily: EpubFontFamily;
  epubFontSize: number;
  epubLineHeight: number;
  epubMaxWidth: number;
  sessions: Record<string, DocumentReaderSession>;

  hydrateReaderPrefs: () => Promise<void>;
  setReaderSurface: (surface: ReaderSurface) => void;
  setPdfViewMode: (mode: PdfViewMode) => void;
  setPdfZoomMode: (mode: PdfZoomMode) => void;
  setPdfScale: (scale: number) => void;
  togglePdfMarginCrop: () => void;
  setEpubFontFamily: (family: EpubFontFamily) => void;
  setEpubFontSize: (size: number) => void;
  setEpubLineHeight: (lh: number) => void;
  setEpubMaxWidth: (width: number) => void;

  initSession: (docId: string, partial?: Partial<DocumentReaderSession>) => void;
  updateSession: (docId: string, partial: Partial<DocumentReaderSession>) => void;
  setOutline: (docId: string, outline: OutlineItem[]) => void;
  loadBookmarks: (docId: string) => Promise<void>;
  addBookmark: (
    docId: string,
    pageNumber: number | null,
    locationJson: string,
    label: string,
  ) => Promise<void>;
  removeBookmark: (docId: string, bookmarkId: string) => Promise<void>;
  pushJumpHistory: (docId: string, point: JumpPoint) => void;
  navigateHistory: (docId: string, delta: -1 | 1) => void;
  requestJump: (
    docId: string,
    target: { page?: number; spineIndex?: number; scrollRatio?: number; anchor?: string },
  ) => void;
  setPinnedPage: (docId: string, page: number | null) => void;
}

export const useReaderStore = create<ReaderState>((set, get) => ({
  readerSurface: "match",
  pdfViewMode: "single",
  pdfZoomMode: "fit-width",
  pdfScale: 1.15,
  pdfMarginCrop: false,
  epubFontFamily: "serif",
  epubFontSize: 18,
  epubLineHeight: 1.75,
  epubMaxWidth: 700,
  sessions: {},

  hydrateReaderPrefs: async () => {
    try {
      const s = await getSettings();
      const next: Partial<ReaderState> = {};
      if (
        s.readerSurface === "match" ||
        s.readerSurface === "papyrus" ||
        s.readerSurface === "sepia" ||
        s.readerSurface === "obsidian"
      ) {
        next.readerSurface = s.readerSurface;
      }
      if (
        s.pdfViewMode === "continuous" ||
        s.pdfViewMode === "single" ||
        s.pdfViewMode === "two-page"
      ) {
        next.pdfViewMode = s.pdfViewMode;
      }
      if (
        s.pdfZoomMode === "fit-width" ||
        s.pdfZoomMode === "fit-page" ||
        s.pdfZoomMode === "custom"
      ) {
        next.pdfZoomMode = s.pdfZoomMode;
      }
      if (typeof s.pdfScale === "number") {
        next.pdfScale = clamp(s.pdfScale, 0.5, 3.0);
      }
      if (typeof s.pdfMarginCrop === "boolean") {
        next.pdfMarginCrop = s.pdfMarginCrop;
      }
      if (
        s.epubFontFamily === "serif" ||
        s.epubFontFamily === "sans" ||
        s.epubFontFamily === "mono"
      ) {
        next.epubFontFamily = s.epubFontFamily;
      }
      if (typeof s.epubFontSize === "number") {
        next.epubFontSize = clamp(s.epubFontSize, 13, 28);
      }
      if (typeof s.epubLineHeight === "number") {
        next.epubLineHeight = clamp(s.epubLineHeight, 1.35, 2.2);
      }
      if (typeof s.epubMaxWidth === "number") {
        next.epubMaxWidth = clamp(s.epubMaxWidth, 540, 960);
      }
      set(next);
    } catch {
      // Ignore settings read failure.
    }
  },

  setReaderSurface: (readerSurface) => {
    set({ readerSurface });
    void setSetting("readerSurface", readerSurface);
  },

  setPdfViewMode: (pdfViewMode) => {
    set({ pdfViewMode });
    void setSetting("pdfViewMode", pdfViewMode);
  },

  setPdfZoomMode: (pdfZoomMode) => {
    set({ pdfZoomMode });
    void setSetting("pdfZoomMode", pdfZoomMode);
  },

  setPdfScale: (scale) => {
    const pdfScale = clamp(Number(scale.toFixed(2)), 0.5, 3.0);
    set({ pdfScale, pdfZoomMode: "custom" });
    void setSetting("pdfScale", pdfScale);
    void setSetting("pdfZoomMode", "custom");
  },

  togglePdfMarginCrop: () => {
    const next = !get().pdfMarginCrop;
    set({ pdfMarginCrop: next });
    void setSetting("pdfMarginCrop", next);
  },

  setEpubFontFamily: (epubFontFamily) => {
    set({ epubFontFamily });
    void setSetting("epubFontFamily", epubFontFamily);
  },

  setEpubFontSize: (size) => {
    const epubFontSize = clamp(size, 13, 28);
    set({ epubFontSize });
    void setSetting("epubFontSize", epubFontSize);
  },

  setEpubLineHeight: (lh) => {
    const epubLineHeight = clamp(Number(lh.toFixed(2)), 1.35, 2.2);
    set({ epubLineHeight });
    void setSetting("epubLineHeight", epubLineHeight);
  },

  setEpubMaxWidth: (width) => {
    const epubMaxWidth = clamp(width, 540, 960);
    set({ epubMaxWidth });
    void setSetting("epubMaxWidth", epubMaxWidth);
  },

  initSession: (docId, partial) => {
    set((state) => {
      const existing = state.sessions[docId] ?? { ...DEFAULT_SESSION };
      return {
        sessions: {
          ...state.sessions,
          [docId]: { ...existing, ...partial },
        },
      };
    });
  },

  updateSession: (docId, partial) => {
    set((state) => {
      const existing = state.sessions[docId] ?? { ...DEFAULT_SESSION };
      return {
        sessions: {
          ...state.sessions,
          [docId]: { ...existing, ...partial },
        },
      };
    });
  },

  setOutline: (docId, outline) => {
    get().updateSession(docId, { outline, outlineLoaded: true });
  },

  loadBookmarks: async (docId) => {
    const bookmarks = await listBookmarks(docId);
    get().updateSession(docId, { bookmarks });
  },

  addBookmark: async (docId, pageNumber, locationJson, label) => {
    const created = await createBookmark(docId, pageNumber, locationJson, label);
    if (!created) return;
    const current = get().sessions[docId]?.bookmarks ?? [];
    get().updateSession(docId, { bookmarks: [created, ...current] });
  },

  removeBookmark: async (docId, bookmarkId) => {
    await deleteBookmark(bookmarkId);
    const current = get().sessions[docId]?.bookmarks ?? [];
    get().updateSession(docId, {
      bookmarks: current.filter((b) => b.id !== bookmarkId),
    });
  },

  pushJumpHistory: (docId, point) => {
    const session = get().sessions[docId] ?? { ...DEFAULT_SESSION };
    const trimmed = session.jumpHistory.slice(0, session.jumpIndex + 1);
    const last = trimmed[trimmed.length - 1];
    if (
      last &&
      last.page === point.page &&
      last.spineIndex === point.spineIndex
    ) {
      return;
    }
    const nextHistory = [...trimmed, point].slice(-40);
    get().updateSession(docId, {
      jumpHistory: nextHistory,
      jumpIndex: nextHistory.length - 1,
    });
  },

  navigateHistory: (docId, delta) => {
    const session = get().sessions[docId];
    if (!session) return;
    const nextIdx = session.jumpIndex + delta;
    if (nextIdx < 0 || nextIdx >= session.jumpHistory.length) return;
    const target = session.jumpHistory[nextIdx];
    get().updateSession(docId, {
      jumpIndex: nextIdx,
      pendingJump: {
        page: target.page,
        spineIndex: target.spineIndex,
        scrollRatio: target.scrollRatio,
        nonce: Date.now() + Math.random(),
      },
    });
  },

  requestJump: (docId, target) => {
    get().updateSession(docId, {
      pendingJump: {
        ...target,
        nonce: Date.now() + Math.random(),
      },
    });
  },

  setPinnedPage: (docId, pinnedPage) => {
    get().updateSession(docId, { pinnedPage });
  },
}));
