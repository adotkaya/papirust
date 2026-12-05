import {
  BookOpen,
  FilePlus2,
  FileText,
  FolderPlus,
  LayoutGrid,
  Library,
  List,
  Search,
} from "lucide-react";
import { LibraryKind, useWorkspaceStore } from "../../stores/useWorkspaceStore";

export function LibraryView() {
  const libraryKind = useWorkspaceStore((s) => s.libraryKind);
  const libraryViewMode = useWorkspaceStore((s) => s.libraryViewMode);
  const librarySearch = useWorkspaceStore((s) => s.librarySearch);
  const appInfo = useWorkspaceStore((s) => s.appInfo);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const setLibraryViewMode = useWorkspaceStore((s) => s.setLibraryViewMode);
  const setLibrarySearch = useWorkspaceStore((s) => s.setLibrarySearch);

  const kindOptions: Array<{
    id: LibraryKind;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: "all", label: "Together", icon: <Library className="h-3.5 w-3.5" /> },
    { id: "book", label: "Books", icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: "paper", label: "Papers", icon: <FileText className="h-3.5 w-3.5" /> },
  ];

  const subtitle =
    libraryKind === "book"
      ? "EPUB & PDF books in your collection"
      : libraryKind === "paper"
        ? "Research papers & articles"
        : "Books and papers together in one calm space";

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] px-8 py-7">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-serif-reader">
              Reading Table
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
              {kindOptions.map((opt) => {
                const active = libraryKind === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLibraryKind(opt.id)}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors ${
                      active
                        ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={librarySearch}
                onChange={(e) => setLibrarySearch(e.target.value)}
                placeholder="Filter by title, author, tag..."
                className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
              <button
                type="button"
                title="Grid view"
                aria-label="Grid view"
                onClick={() => setLibraryViewMode("grid")}
                className={`rounded-md p-1.5 transition-colors ${
                  libraryViewMode === "grid"
                    ? "bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="List view"
                aria-label="List view"
                onClick={() => setLibraryViewMode("list")}
                className={`rounded-md p-1.5 transition-colors ${
                  libraryViewMode === "list"
                    ? "bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/45 px-6 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent)]">
            <BookOpen className="h-5 w-5" strokeWidth={1.6} />
          </div>
          <h2 className="text-lg font-medium text-[var(--text-primary)] font-serif-reader">
            Your reading table is clear
          </h2>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
            Add local folders or drop EPUB and PDF files here. Papirust tracks your
            books and papers by content hash so your highlights, notes, and reading
            time stay intact even if files move.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled
              title="File import will be enabled in Stage 2"
              className="flex cursor-not-allowed items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] opacity-60"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Import Files (Stage 2)</span>
            </button>
            <button
              type="button"
              disabled
              title="Watched folders will be enabled in Stage 2"
              className="flex cursor-not-allowed items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] opacity-65"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Add Watched Folder (Stage 2)</span>
            </button>
          </div>

          {appInfo && (
            <div className="mt-8 flex items-center gap-3 text-[11px] font-mono-metrics text-[var(--text-muted)]">
              <span>Papirust v{appInfo.version}</span>
              <span>·</span>
              <span className="max-w-sm truncate" title={appInfo.dbPath}>
                DB: {appInfo.dbPath}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
