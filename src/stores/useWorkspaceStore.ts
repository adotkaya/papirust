import { create } from "zustand";
import { AppInfo, getAppInfo, getSettings, setSetting } from "../lib/tauri";

export type ThemeMode = "papyrus" | "obsidian";
export type LibraryKind = "all" | "book" | "paper";
export type LibraryViewMode = "grid" | "list";
export type LibraryStatusFilter = "all" | "unread" | "reading" | "finished";
export type RightPaneTab = "notes" | "highlights";
export type LeftReaderTab = "outline" | "thumbnails" | "bookmarks";

export interface WorkspaceTab {
  id: string;
  type: "library" | "analytics" | "notebook" | "document";
  title: string;
  closable: boolean;
  documentId?: string;
  format?: "pdf" | "epub";
}

const LIBRARY_TAB: WorkspaceTab = {
  id: "library",
  type: "library",
  title: "Library",
  closable: false,
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const THEME_CACHE_KEY = "papirust.theme";

function readCachedTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_CACHE_KEY);
    return saved === "obsidian" || saved === "papyrus" ? saved : "papyrus";
  } catch {
    return "papyrus";
  }
}

function writeCachedTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

interface WorkspaceState {
  theme: ThemeMode;
  tabs: WorkspaceTab[];
  activeTabId: string;
  libraryKind: LibraryKind;
  libraryViewMode: LibraryViewMode;
  libraryStatusFilter: LibraryStatusFilter;
  librarySearch: string;
  leftSidebarOpen: boolean;
  leftSidebarWidth: number;
  leftReaderTab: LeftReaderTab;
  rightPaneOpen: boolean;
  rightPaneWidth: number;
  rightPaneTab: RightPaneTab;
  commandPaletteOpen: boolean;
  appInfo: AppInfo | null;
  hydrated: boolean;

  hydrateSettings: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  openTab: (tab: WorkspaceTab) => void;
  updateTabTitle: (id: string, title: string) => void;
  openAnalyticsTab: () => void;
  openNotebookTab: () => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  cycleTab: (direction?: 1 | -1) => void;
  setLibraryKind: (kind: LibraryKind) => void;
  setLibraryViewMode: (mode: LibraryViewMode) => void;
  setLibraryStatusFilter: (status: LibraryStatusFilter) => void;
  setLibrarySearch: (search: string) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarWidth: (width: number, persist?: boolean) => void;
  setLeftReaderTab: (tab: LeftReaderTab) => void;
  toggleRightPane: () => void;
  setRightPaneWidth: (width: number, persist?: boolean) => void;
  setRightPaneTab: (tab: RightPaneTab) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  theme: readCachedTheme(),
  tabs: [LIBRARY_TAB],
  activeTabId: "library",
  libraryKind: "all",
  libraryViewMode: "grid",
  libraryStatusFilter: "all",
  librarySearch: "",
  leftSidebarOpen: true,
  leftSidebarWidth: 248,
  leftReaderTab: "outline",
  rightPaneOpen: true,
  rightPaneWidth: 340,
  rightPaneTab: "notes",
  commandPaletteOpen: false,
  appInfo: null,
  hydrated: false,

  hydrateSettings: async () => {
    try {
      const [settings, info] = await Promise.all([getSettings(), getAppInfo()]);
      const next: Partial<WorkspaceState> = {
        appInfo: info,
        hydrated: true,
      };
      if (settings.theme === "papyrus" || settings.theme === "obsidian") {
        next.theme = settings.theme;
        writeCachedTheme(settings.theme);
      }
      if (typeof settings.leftSidebarOpen === "boolean") {
        next.leftSidebarOpen = settings.leftSidebarOpen;
      }
      if (typeof settings.leftSidebarWidth === "number") {
        next.leftSidebarWidth = clamp(settings.leftSidebarWidth, 200, 380);
      }
      if (typeof settings.rightPaneOpen === "boolean") {
        next.rightPaneOpen = settings.rightPaneOpen;
      }
      if (typeof settings.rightPaneWidth === "number") {
        next.rightPaneWidth = clamp(settings.rightPaneWidth, 260, 520);
      }
      if (settings.libraryViewMode === "grid" || settings.libraryViewMode === "list") {
        next.libraryViewMode = settings.libraryViewMode;
      }
      set(next);
    } catch {
      set({ hydrated: true });
    }
  },

  setTheme: (theme) => {
    set({ theme });
    writeCachedTheme(theme);
    void setSetting("theme", theme);
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === "papyrus" ? "obsidian" : "papyrus";
    get().setTheme(next);
  },

  openTab: (tab) => {
    const { tabs } = get();
    const existing = tabs.find((t) => t.id === tab.id);
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }
    set({ tabs: [...tabs, tab], activeTabId: tab.id });
  },

  updateTabTitle: (id, title) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, title } : t)),
    }));
  },

  openAnalyticsTab: () => {
    get().openTab({
      id: "analytics",
      type: "analytics",
      title: "Reading Analytics",
      closable: true,
    });
  },

  openNotebookTab: () => {
    get().openTab({
      id: "notebook",
      type: "notebook",
      title: "Highlights & Notes",
      closable: true,
    });
  },

  closeTab: (id) => {
    const { tabs, activeTabId } = get();
    const target = tabs.find((t) => t.id === id);
    if (!target || !target.closable) return;
    const idx = tabs.findIndex((t) => t.id === id);
    const nextTabs = tabs.filter((t) => t.id !== id);
    let nextActive = activeTabId;
    if (activeTabId === id) {
      const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
      nextActive = fallback ? fallback.id : "library";
    }
    set({ tabs: nextTabs, activeTabId: nextActive });
  },

  setActiveTab: (id) => {
    set({ activeTabId: id });
  },

  cycleTab: (direction = 1) => {
    const { tabs, activeTabId } = get();
    if (tabs.length <= 1) return;
    const currentIndex = tabs.findIndex((t) => t.id === activeTabId);
    const nextIndex = (currentIndex + direction + tabs.length) % tabs.length;
    set({ activeTabId: tabs[nextIndex].id });
  },

  setLibraryKind: (libraryKind) => set({ libraryKind, activeTabId: "library" }),

  setLibraryViewMode: (libraryViewMode) => {
    set({ libraryViewMode });
    void setSetting("libraryViewMode", libraryViewMode);
  },

  setLibraryStatusFilter: (libraryStatusFilter) => set({ libraryStatusFilter }),

  setLibrarySearch: (librarySearch) => set({ librarySearch }),

  toggleLeftSidebar: () => {
    const next = !get().leftSidebarOpen;
    set({ leftSidebarOpen: next });
    void setSetting("leftSidebarOpen", next);
  },

  setLeftSidebarWidth: (width, persist = false) => {
    const clamped = clamp(width, 200, 380);
    set({ leftSidebarWidth: clamped });
    if (persist) {
      void setSetting("leftSidebarWidth", clamped);
    }
  },

  setLeftReaderTab: (leftReaderTab) => set({ leftReaderTab }),

  toggleRightPane: () => {
    const next = !get().rightPaneOpen;
    set({ rightPaneOpen: next });
    void setSetting("rightPaneOpen", next);
  },

  setRightPaneWidth: (width, persist = false) => {
    const clamped = clamp(width, 260, 520);
    set({ rightPaneWidth: clamped });
    if (persist) {
      void setSetting("rightPaneWidth", clamped);
    }
  },

  setRightPaneTab: (rightPaneTab) => set({ rightPaneTab }),

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
}));
