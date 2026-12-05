import {
  BarChart3,
  BookOpen,
  Library,
  PanelLeft,
  PanelRight,
  Search,
  X,
} from "lucide-react";
import { useWorkspaceStore, WorkspaceTab } from "../../stores/useWorkspaceStore";

function TabIcon({ tab }: { tab: WorkspaceTab }) {
  if (tab.type === "library") {
    return <Library className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />;
  }
  if (tab.type === "analytics") {
    return <BarChart3 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />;
  }
  return <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />;
}

export function TabBar() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const leftSidebarOpen = useWorkspaceStore((s) => s.leftSidebarOpen);
  const rightPaneOpen = useWorkspaceStore((s) => s.rightPaneOpen);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const toggleLeftSidebar = useWorkspaceStore((s) => s.toggleLeftSidebar);
  const toggleRightPane = useWorkspaceStore((s) => s.toggleRightPane);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  return (
    <header className="flex h-[38px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 select-none">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <button
          type="button"
          title="Toggle Left Sidebar (Ctrl+\)"
          aria-label="Toggle Left Sidebar"
          onClick={toggleLeftSidebar}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors ${
            leftSidebarOpen
              ? "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <nav className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pt-1">
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`group flex h-[30px] max-w-[200px] shrink-0 cursor-pointer items-center gap-2 rounded-t-md border px-2.5 text-xs transition-colors ${
                  active
                    ? "border-[var(--border-subtle)] border-b-[var(--bg-canvas)] bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)]"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]"
                }`}
              >
                <span className={active ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}>
                  <TabIcon tab={tab} />
                </span>
                <span className="truncate">{tab.title}</span>
                {tab.closable && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    className="ml-0.5 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 pl-2">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex h-7 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-2.5 text-xs text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Quick actions</span>
          <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-metrics text-[var(--text-secondary)]">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          title="Toggle Right Notes Pane (Ctrl+Shift+\)"
          aria-label="Toggle Right Notes Pane"
          onClick={toggleRightPane}
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
            rightPaneOpen
              ? "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          <PanelRight className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
