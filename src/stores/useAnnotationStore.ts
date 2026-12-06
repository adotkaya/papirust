import { create } from "zustand";
import {
  createHighlight,
  deleteHighlight,
  getDocumentNote,
  listHighlights,
  pickMarkdownSavePath,
  saveDocumentNote,
  saveMarkdownExport,
  updateHighlight,
} from "../lib/tauri";
import type {
  CreateHighlightInput,
  DocumentNote,
  HighlightColor,
  HighlightItem,
  UpdateHighlightInput,
} from "../types/annotations";
import { useLibraryStore } from "./useLibraryStore";

export const EMPTY_HIGHLIGHTS: HighlightItem[] = [];

interface AnnotationState {
  highlightsByDoc: Record<string, HighlightItem[]>;
  notesByDoc: Record<string, DocumentNote>;
  focusedHighlightId: string | null;
  areaSelectMode: boolean;
  colorFilter: HighlightColor | "all";

  loadDocumentAnnotations: (docId: string) => Promise<void>;
  addHighlight: (input: CreateHighlightInput) => Promise<HighlightItem | null>;
  editHighlight: (
    docId: string,
    id: string,
    patch: UpdateHighlightInput,
  ) => Promise<void>;
  removeHighlight: (docId: string, id: string) => Promise<void>;
  saveNote: (docId: string, contentMd: string) => Promise<void>;
  setFocusedHighlightId: (id: string | null) => void;
  setAreaSelectMode: (enabled: boolean) => void;
  toggleAreaSelectMode: () => void;
  setColorFilter: (color: HighlightColor | "all") => void;
  exportMarkdownDialog: (docId: string, title: string) => Promise<void>;
}

export const useAnnotationStore = create<AnnotationState>((set, get) => ({
  highlightsByDoc: {},
  notesByDoc: {},
  focusedHighlightId: null,
  areaSelectMode: false,
  colorFilter: "all",

  loadDocumentAnnotations: async (docId) => {
    const [highlights, note] = await Promise.all([
      listHighlights(docId),
      getDocumentNote(docId),
    ]);
    set((state) => ({
      highlightsByDoc: { ...state.highlightsByDoc, [docId]: highlights },
      notesByDoc: { ...state.notesByDoc, [docId]: note },
    }));
  },

  addHighlight: async (input) => {
    const created = await createHighlight(input);
    if (!created) return null;
    set((state) => {
      const existing = state.highlightsByDoc[input.documentId] ?? [];
      return {
        highlightsByDoc: {
          ...state.highlightsByDoc,
          [input.documentId]: [...existing, created],
        },
        focusedHighlightId: created.id,
      };
    });
    return created;
  },

  editHighlight: async (docId, id, patch) => {
    const updated = await updateHighlight(id, patch);
    if (!updated) return;
    set((state) => ({
      highlightsByDoc: {
        ...state.highlightsByDoc,
        [docId]: (state.highlightsByDoc[docId] ?? []).map((h) =>
          h.id === id ? updated : h,
        ),
      },
    }));
  },

  removeHighlight: async (docId, id) => {
    await deleteHighlight(id);
    set((state) => ({
      highlightsByDoc: {
        ...state.highlightsByDoc,
        [docId]: (state.highlightsByDoc[docId] ?? []).filter((h) => h.id !== id),
      },
      focusedHighlightId:
        state.focusedHighlightId === id ? null : state.focusedHighlightId,
    }));
  },

  saveNote: async (docId, contentMd) => {
    const saved = await saveDocumentNote(docId, contentMd);
    set((state) => ({
      notesByDoc: { ...state.notesByDoc, [docId]: saved },
    }));
  },

  setFocusedHighlightId: (focusedHighlightId) => set({ focusedHighlightId }),
  setAreaSelectMode: (areaSelectMode) => set({ areaSelectMode }),
  toggleAreaSelectMode: () => set({ areaSelectMode: !get().areaSelectMode }),
  setColorFilter: (colorFilter) => set({ colorFilter }),

  exportMarkdownDialog: async (docId, title) => {
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "papirust-notes";
    const targetPath = await pickMarkdownSavePath(`${slug}.md`);
    if (!targetPath) return;
    await saveMarkdownExport(docId, targetPath);
    useLibraryStore.getState().showToast("Exported notes & highlights to Markdown");
  },
}));
