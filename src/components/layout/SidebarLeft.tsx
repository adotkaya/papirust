import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  Hash,
  Layers,
  Library,
  ListTree,
  CircleDashed,
} from "lucide-react";
import {
  LibraryKind,
  LibraryStatusFilter,
  useWorkspaceStore,
} from "../../stores/useWorkspaceStore";

export function SidebarLeft() {
  const width = useWorkspaceStore((s) => s.leftSidebarWidth);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const libraryKind = useWorkspaceStore((s) => s.libraryKind);
  const libraryStatusFilter = useWorkspaceStore((s) => s.libraryStatusFilter);
  const leftReaderTab = useWorkspaceStore((s) => s.leftReaderTab);
  const appInfo = useWorkspaceStore((s) => s.appInfo);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const setLibraryStatusFilter = useWorkspaceStore((s) => s.setLibraryStatusFilter);
  const setLeftReaderTab = useWorkspaceStore((s) => s.setLeftReaderTab);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isDocumentTab = activeTab?.type === "document";

  const kindItems: Array<{
    id: LibraryKind;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      id: "all",
      label: "All Files",
      count: appInfo?.totalDocuments ?? 0,
      icon: <Library className="h-3.5 w-3.5" />,
    },
    {
      id: "book",
      label: "Books",
      count: appInfo?.bookCount ?? 0,
      icon: <BookOpen className="h-3.5 w-3.5" />,
    },
    {
      id: "paper",
      label: "Papers",
      count: appInfo?.paperCount ?? 0,
      icon: <FileText className="h-3.5 w-3.5" />,
    },
  ];

  const statusItems: Array<{
    id: LibraryStatusFilter;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: "all", label: "Any Status", icon: <Layers className="h-3.5 w-3.5" /> },
    { id: "reading", label: "Reading", icon: <Clock className="h-3.5 w-3.5" /> },
    { id: "unread", label: "Unread", icon: <CircleDashed className="h-3.5 w-3.5" /> },
    { id: "finished", label: "Finished", icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      style={{ width }}
      className="flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none"
    >
      {isDocumentTab ? (
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] p-2">
            {(
              [
                { id: "outline", label: "Outline", icon: <ListTree className="h-3.5 w-3.5" /> },
                { id: "thumbnails", label: "Pages", icon: <Layers className="h-3.5 w-3.5" /> },
                { id: "bookmarks", label: "Marks", icon: <Bookmark className="h-3.5 w-3.5" /> },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLeftReaderTab(item.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-xs transition-colors ${
                  leftReaderTab === item.id
                    ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-1 items-center justify-center p-5 text-center text-xs text-[var(--text-muted)]">
            Document {leftReaderTab} will appear here once readers are wired in Stage 3.
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-3">
          <section>
            <div className="mb-1.5 px-2 text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
              Library
            </div>
            <div className="flex flex-col gap-0.5">
              {kindItems.map((item) => {
                const active = libraryKind === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLibraryKind(item.id)}
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                      active
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    <span className="font-mono-metrics text-[11px] opacity-75">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <div className="mb-1.5 px-2 text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
              Reading Status
            </div>
            <div className="flex flex-col gap-0.5">
              {statusItems.map((item) => {
                const active = libraryStatusFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLibraryStatusFilter(item.id)}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                      active
                        ? "bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <div className="mb-1.5 px-2 text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
              Collections & Tags
            </div>
            <div className="rounded-md border border-dashed border-[var(--border-subtle)] px-2.5 py-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
              <div className="mb-1 flex items-center gap-1.5 text-[var(--text-secondary)]">
                <Hash className="h-3 w-3" />
                <span>No tags yet</span>
              </div>
              Collections and tags appear here as you organize books and papers.
            </div>
          </section>

          <section className="mt-auto">
            <div className="mb-1.5 px-2 text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
              Watched Folders
            </div>
            <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
              <span>Auto-scan folders in Stage 2</span>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
