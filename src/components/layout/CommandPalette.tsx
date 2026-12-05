import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  BookOpen,
  FileText,
  Library,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Sun,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const theme = useWorkspaceStore((s) => s.theme);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const openAnalyticsTab = useWorkspaceStore((s) => s.openAnalyticsTab);
  const toggleTheme = useWorkspaceStore((s) => s.toggleTheme);
  const toggleLeftSidebar = useWorkspaceStore((s) => s.toggleLeftSidebar);
  const toggleRightPane = useWorkspaceStore((s) => s.toggleRightPane);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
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

    return [...base, ...tabActions];
  }, [
    openAnalyticsTab,
    setActiveTab,
    setLibraryKind,
    tabs,
    theme,
    toggleLeftSidebar,
    toggleRightPane,
    toggleTheme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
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
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-[14vh] backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{ boxShadow: "var(--shadow-soft)" }}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or jump to a tab..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-metrics text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              No matching commands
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
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                    selected
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {action.icon}
                    <span>{action.label}</span>
                  </span>
                  {action.hint && (
                    <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-metrics text-[var(--text-muted)]">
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
