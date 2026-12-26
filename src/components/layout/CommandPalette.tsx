import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  BookOpen,
  FilePlus2,
  FileText,
  FolderPlus,
  Highlighter,
  Library,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Sun,
} from "lucide-react";
import { globalSearch, type SearchResultItem } from "../../lib/tauri";
import { useAnnotationStore } from "../../stores/useAnnotationStore";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useReaderStore } from "../../stores/useReaderStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  snippet?: string;
  icon: React.ReactNode;
  run: () => void;
}

function HighlightedSnippet({ text }: { text: string }) {
  const parts = text.split(/(«[^»]+»)/g);
  return (
    <span className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
      {parts.map((part, idx) =>
        part.startsWith("«") && part.endsWith("»") ? (
          <mark
            key={idx}
            className="rounded-2xs bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--accent)]"
          >
            {part.slice(1, -1)}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </span>
  );
}

export function CommandPalette() {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const theme = useWorkspaceStore((s) => s.theme);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const openAnalyticsTab = useWorkspaceStore((s) => s.openAnalyticsTab);
  const openNotebookTab = useWorkspaceStore((s) => s.openNotebookTab);
  const toggleTheme = useWorkspaceStore((s) => s.toggleTheme);
  const toggleLeftSidebar = useWorkspaceStore((s) => s.toggleLeftSidebar);
  const toggleRightPane = useWorkspaceStore((s) => s.toggleRightPane);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const documents = useLibraryStore((s) => s.documents);
  const importFilesDialog = useLibraryStore((s) => s.importFilesDialog);
  const addWatchedFolderDialog = useLibraryStore((s) => s.addWatchedFolderDialog);
  const scanWatchedFolders = useLibraryStore((s) => s.scanWatchedFolders);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [ftsResults, setFtsResults] = useState<SearchResultItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setFtsResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void globalSearch(q, 18).then((res) => {
        if (!cancelled) setFtsResults(res);
      });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const baseActions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      {
        id: "import-files",
        label: "Import EPUB or PDF Files...",
        icon: <FilePlus2 className="h-4 w-4" />,
        run: () => void importFilesDialog(),
      },
      {
        id: "add-folder",
        label: "Add Watched Folder...",
        icon: <FolderPlus className="h-4 w-4" />,
        run: () => void addWatchedFolderDialog("book"),
      },
      {
        id: "scan-folders",
        label: "Scan Watched Folders Now",
        icon: <RefreshCw className="h-4 w-4" />,
        run: () => void scanWatchedFolders(),
      },
      {
        id: "kind-all",
        label: "Library: Show Books & Papers Together",
        icon: <Library className="h-4 w-4" />,
        run: () => setLibraryKind("all"),
      },
      {
        id: "kind-books",
        label: "Library: Show Books Only",
        icon: <BookOpen className="h-4 w-4" />,
        run: () => setLibraryKind("book"),
      },
      {
        id: "kind-papers",
        label: "Library: Show Papers Only",
        icon: <FileText className="h-4 w-4" />,
        run: () => setLibraryKind("paper"),
      },
      {
        id: "open-notebook",
        label: "Open All Highlights & Notes",
        icon: <Highlighter className="h-4 w-4" />,
        run: () => openNotebookTab(),
      },
      {
        id: "open-analytics",
        label: "Open Reading Analytics",
        icon: <BarChart3 className="h-4 w-4" />,
        run: () => openAnalyticsTab(),
      },
      {
        id: "toggle-theme",
        label:
          theme === "papyrus"
            ? "Switch Theme to Obsidian Ink (Dark)"
            : "Switch Theme to Papyrus (Light)",
        hint: "Ctrl+Shift+T",
        icon:
          theme === "papyrus" ? (
            <Moon className="h-4 w-4" />
          ) : (
            <Sun className="h-4 w-4" />
          ),
        run: () => toggleTheme(),
      },
      {
        id: "toggle-left",
        label: "Toggle Left Sidebar",
        hint: "Ctrl+\\",
        icon: <PanelLeft className="h-4 w-4" />,
        run: () => toggleLeftSidebar(),
      },
      {
        id: "toggle-right",
        label: "Toggle Right Notes Pane",
        hint: "Ctrl+Shift+\\",
        icon: <PanelRight className="h-4 w-4" />,
        run: () => toggleRightPane(),
      },
    ];

    const tabActions: PaletteAction[] = tabs.map((tab) => ({
      id: `tab-${tab.id}`,
      label: `Switch Tab: ${tab.title}`,
      icon: <BookOpen className="h-4 w-4" />,
      run: () => setActiveTab(tab.id),
    }));

    const docActions: PaletteAction[] = documents.slice(0, 40).map((doc) => ({
      id: `open-doc-${doc.id}`,
      label: `Open ${doc.kind === "paper" ? "Paper" : "Book"}: ${doc.title}`,
      hint: doc.format.toUpperCase(),
      icon:
        doc.kind === "paper" ? (
          <FileText className="h-4 w-4" />
        ) : (
          <BookOpen className="h-4 w-4" />
        ),
      run: () =>
        openTab({
          id: `doc-${doc.id}`,
          type: "document",
          title: doc.title,
          closable: true,
          documentId: doc.id,
          format: doc.format,
        }),
    }));

    return [...base, ...tabActions, ...docActions];
  }, [
    addWatchedFolderDialog,
    documents,
    importFilesDialog,
    openAnalyticsTab,
    openTab,
    scanWatchedFolders,
    setActiveTab,
    setLibraryKind,
    tabs,
    theme,
    toggleLeftSidebar,
    toggleRightPane,
    toggleTheme,
  ]);

  const ftsActions = useMemo<PaletteAction[]>(() => {
    return ftsResults.map((hit, i) => {
      const typeLabel =
        hit.entityType === "highlight"
          ? hit.pageNumber
            ? `Highlight · p.${hit.pageNumber}`
            : "Highlight"
          : hit.entityType === "note"
            ? "Note"
            : `${hit.documentKind.toUpperCase()} Text`;

      const icon =
        hit.entityType === "highlight" ? (
          <Highlighter className="h-4 w-4 text-[var(--accent)]" />
        ) : hit.entityType === "note" ? (
          <NotebookPen className="h-4 w-4 text-[var(--accent)]" />
        ) : (
          <FileText className="h-4 w-4" />
        );

      return {
        id: `fts-${hit.entityType}-${hit.entityId}-${i}`,
        label: hit.documentTitle,
        hint: typeLabel,
        snippet: hit.snippet,
        icon,
        run: () => {
          openTab({
            id: `doc-${hit.documentId}`,
            type: "document",
            title: hit.documentTitle,
            closable: true,
            documentId: hit.documentId,
            format: hit.documentFormat,
          });
          if (hit.entityType === "highlight") {
            const ws = useWorkspaceStore.getState();
            if (!ws.rightPaneOpen) ws.toggleRightPane();
            ws.setRightPaneTab("highlights");
            useAnnotationStore.getState().setFocusedHighlightId(hit.entityId);
            if (hit.pageNumber) {
              window.setTimeout(() => {
                useReaderStore.getState().requestJump(
                  hit.documentId,
                  hit.documentFormat === "epub"
                    ? { spineIndex: hit.pageNumber! - 1, scrollRatio: 0 }
                    : { page: hit.pageNumber! },
                );
              }, 80);
            }
          } else if (hit.entityType === "note") {
            const ws = useWorkspaceStore.getState();
            if (!ws.rightPaneOpen) ws.toggleRightPane();
            ws.setRightPaneTab("notes");
          }
        },
      };
    });
  }, [ftsResults, openTab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return baseActions;
    const localMatches = baseActions.filter((a) =>
      a.label.toLowerCase().includes(q),
    );
    return [...ftsActions, ...localMatches];
  }, [baseActions, ftsActions, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setFtsResults([]);
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (action: PaletteAction | undefined) => {
    if (!action) return;
    action.run();
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) =>
        filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(filtered[selectedIndex]);
    }
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-[12vh] backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{ boxShadow: "var(--shadow-soft)" }}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands, books, papers, highlights, and notes..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-metrics text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              No matching commands, documents, highlights, or notes
            </div>
          ) : (
            filtered.map((action, idx) => {
              const selected = idx === selectedIndex;
              return (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(action)}
                  className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-xs transition-colors ${
                    selected
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 shrink-0">{action.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{action.label}</div>
                      {action.snippet && <HighlightedSnippet text={action.snippet} />}
                    </div>
                  </div>
                  {action.hint && (
                    <kbd className="shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-metrics text-[var(--text-muted)]">
                      {action.hint}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
