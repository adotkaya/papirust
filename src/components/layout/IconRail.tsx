import {
  BarChart3,
  BookOpen,
  FileText,
  Library,
  Moon,
  NotebookText,
  Search,
  Sun,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

interface RailButtonProps {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function RailButton({ label, active = false, onClick, children }: RailButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`relative flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      }`}
    >
      {active && (
        <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-[var(--accent)]" />
      )}
      {children}
    </button>
  );
}

export function IconRail() {
  const theme = useWorkspaceStore((s) => s.theme);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const libraryKind = useWorkspaceStore((s) => s.libraryKind);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const openAnalyticsTab = useWorkspaceStore((s) => s.openAnalyticsTab);
  const openNotebookTab = useWorkspaceStore((s) => s.openNotebookTab);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const toggleTheme = useWorkspaceStore((s) => s.toggleTheme);

  const onLibrary = activeTabId === "library";

  return (
    <aside className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 select-none">
      <div className="flex flex-col items-center gap-1.5">
        <div
          title="Papirust"
          className="mb-2 flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-semibold tracking-tight text-[var(--accent)] font-serif-reader"
        >
          P
        </div>

        <RailButton
          label="All Library"
          active={onLibrary && libraryKind === "all"}
          onClick={() => setLibraryKind("all")}
        >
          <Library className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>

        <RailButton
          label="Books (EPUB & PDF)"
          active={onLibrary && libraryKind === "book"}
          onClick={() => setLibraryKind("book")}
        >
          <BookOpen className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>

        <RailButton
          label="Papers (PDF)"
          active={onLibrary && libraryKind === "paper"}
          onClick={() => setLibraryKind("paper")}
        >
          <FileText className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>

        <div className="my-1 h-px w-5 bg-[var(--border-subtle)]" />

        <RailButton
          label="Command Palette (Ctrl+K)"
          onClick={() => setCommandPaletteOpen(true)}
        >
          <Search className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>

        <RailButton
          label="All Highlights & Notes"
          active={activeTabId === "notebook"}
          onClick={openNotebookTab}
        >
          <NotebookText className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>

        <RailButton
          label="Reading Analytics"
          active={activeTabId === "analytics"}
          onClick={openAnalyticsTab}
        >
          <BarChart3 className="h-[17px] w-[17px]" strokeWidth={1.75} />
        </RailButton>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <RailButton
          label={
            theme === "papyrus"
              ? "Switch to Obsidian Ink (Ctrl+Shift+T)"
              : "Switch to Papyrus Light (Ctrl+Shift+T)"
          }
          onClick={toggleTheme}
        >
          {theme === "papyrus" ? (
            <Moon className="h-[17px] w-[17px]" strokeWidth={1.75} />
          ) : (
            <Sun className="h-[17px] w-[17px]" strokeWidth={1.75} />
          )}
        </RailButton>
      </div>
    </aside>
  );
}
