import { memo, useMemo, useState } from "react";
import {
  BookOpen,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderUp,
  LayoutGrid,
  Library,
  List,
  Search,
  X,
} from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { LibraryKind, useWorkspaceStore } from "../../stores/useWorkspaceStore";
import type { LibrarySortBy } from "../../types/library";
import { SelectDropdown } from "../ui/SelectDropdown";
import { DocumentGridCard, DocumentListRow } from "./DocumentCard";
import { FolderBreadcrumbs } from "./FolderBreadcrumbs";
import { FolderGridCard, FolderListRow } from "./FolderCard";
import { computeFolderStats, nextUntitledFolderName } from "./folderUtils";
import { LibraryDragGhost } from "./LibraryDrag";

export const LibraryView = memo(function LibraryView({
  isActive: _isActive = true,
}: {
  isActive?: boolean;
}) {
  const libraryKind = useWorkspaceStore((s) => s.libraryKind);
  const libraryViewMode = useWorkspaceStore((s) => s.libraryViewMode);
  const libraryStatusFilter = useWorkspaceStore((s) => s.libraryStatusFilter);
  const librarySearch = useWorkspaceStore((s) => s.librarySearch);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const setLibraryViewMode = useWorkspaceStore((s) => s.setLibraryViewMode);
  const setLibraryStatusFilter = useWorkspaceStore((s) => s.setLibraryStatusFilter);
  const setLibrarySearch = useWorkspaceStore((s) => s.setLibrarySearch);

  const documents = useLibraryStore((s) => s.documents);
  const tags = useLibraryStore((s) => s.tags);
  const collections = useLibraryStore((s) => s.collections);
  const activeTagId = useLibraryStore((s) => s.activeTagId);
  const activeCollectionId = useLibraryStore((s) => s.activeCollectionId);
  const sortBy = useLibraryStore((s) => s.sortBy);
  const loading = useLibraryStore((s) => s.loading);
  const importing = useLibraryStore((s) => s.importing);
  const setActiveTagId = useLibraryStore((s) => s.setActiveTagId);
  const setActiveCollectionId = useLibraryStore((s) => s.setActiveCollectionId);
  const setSortBy = useLibraryStore((s) => s.setSortBy);
  const importFilesDialog = useLibraryStore((s) => s.importFilesDialog);
  const importFoldersDialog = useLibraryStore((s) => s.importFoldersDialog);
  const addWatchedFolderDialog = useLibraryStore((s) => s.addWatchedFolderDialog);
  const folders = useLibraryStore((s) => s.folders);
  const currentFolderId = useLibraryStore((s) => s.currentFolderId);
  const createFolder = useLibraryStore((s) => s.createFolder);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);

  const filteredDocuments = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return documents.filter((doc) => {
      if (libraryKind !== "all" && doc.kind !== libraryKind) return false;
      if (libraryStatusFilter !== "all" && doc.status !== libraryStatusFilter)
        return false;
      if (activeTagId && !doc.tags.some((t) => t.id === activeTagId)) return false;
      if (activeCollectionId && !doc.collectionIds.includes(activeCollectionId))
        return false;
      if (q) {
        const haystack = [
          doc.title,
          doc.authors,
          doc.venue ?? "",
          doc.doi ?? "",
          doc.arxivId ?? "",
          ...doc.tags.map((t) => t.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeCollectionId,
    activeTagId,
    documents,
    libraryKind,
    librarySearch,
    libraryStatusFilter,
  ]);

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

  const activeTag = tags.find((t) => t.id === activeTagId);
  const activeCollection = collections.find((c) => c.id === activeCollectionId);
  const hasFilters =
    libraryStatusFilter !== "all" || Boolean(activeTag) || Boolean(activeCollection);

  // Folders are an organizational layer for the unfiltered library. As soon as any
  // filter or search is active, folders dissolve and their matching files are shown flat.
  const folderMode =
    libraryKind === "all" &&
    !hasFilters &&
    librarySearch.trim() === "" &&
    !activeTagId &&
    !activeCollectionId;

  const folderStats = useMemo(
    () => computeFolderStats(folders, documents),
    [documents, folders],
  );

  const visibleFolders = useMemo(
    () => (folderMode ? folders.filter((f) => f.parentId === currentFolderId) : []),
    [currentFolderId, folderMode, folders],
  );

  const visibleDocuments = useMemo(
    () =>
      folderMode
        ? filteredDocuments.filter((d) => (d.folderId ?? null) === currentFolderId)
        : filteredDocuments,
    [currentFolderId, filteredDocuments, folderMode],
  );

  const handleNewFolder = async () => {
    const created = await createFolder(
      nextUntitledFolderName(folders, currentFolderId),
      currentFolderId,
    );
    if (created) setRenamingFolderId(created.id);
  };

  const folderEntryProps = (folderId: string) => ({
    renaming: renamingFolderId === folderId,
    onStartRename: () => setRenamingFolderId(folderId),
    onStopRename: () => setRenamingFolderId(null),
  });

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] px-8 py-7">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-serif-reader">
              Reading Table
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                className="h-8 w-52 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <SelectDropdown<LibrarySortBy>
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="Sort library"
              options={[
                { value: "last_opened", label: "Recently Opened" },
                { value: "created_at", label: "Recently Added" },
                { value: "title", label: "Title (A–Z)" },
                { value: "progress", label: "Progress" },
                { value: "reading_time", label: "Reading Time" },
              ]}
            />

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

            <button
              type="button"
              disabled={importing}
              onClick={() =>
                void importFoldersDialog(libraryKind === "all" ? undefined : libraryKind)
              }
              title="Import folders (keeps folder structure and skips non-PDF/EPUB files)"
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <FolderUp className="h-3.5 w-3.5" />
              <span>Import Folder</span>
            </button>

            <button
              type="button"
              disabled={importing}
              onClick={() =>
                void importFilesDialog(libraryKind === "all" ? undefined : libraryKind)
              }
              className="flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>{importing ? "Importing..." : "Import"}</span>
            </button>
          </div>
        </div>

        {hasFilters && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--text-muted)]">Filters:</span>
            {libraryStatusFilter !== "all" && (
              <button
                type="button"
                onClick={() => setLibraryStatusFilter("all")}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <span>Status: {libraryStatusFilter}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {activeCollection && (
              <button
                type="button"
                onClick={() => setActiveCollectionId(null)}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <span>Collection: {activeCollection.name}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {activeTag && (
              <button
                type="button"
                onClick={() => setActiveTagId(null)}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <span>Tag: {activeTag.name}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {folderMode && documents.length > 0 && (
          <FolderBreadcrumbs onNewFolder={() => void handleNewFolder()} />
        )}

        {!folderMode && folders.length > 0 && documents.length > 0 && (
          <p className="mb-3 text-[11px] text-[var(--text-muted)]">
            Showing matching files from all folders
          </p>
        )}

        {loading && documents.length === 0 ? null : !loading && documents.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/45 px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent)]">
              <BookOpen className="h-5 w-5" strokeWidth={1.6} />
            </div>
            <h2 className="text-lg font-medium text-[var(--text-primary)] font-serif-reader">
              Your reading table is clear
            </h2>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              Import or drag-and-drop EPUB and PDF files here, or add a watched folder.
              Papirust tracks files by content hash so highlights, notes, and reading
              stats stay intact even if files move.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void importFilesDialog()}
                className="flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>Import EPUB or PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void importFoldersDialog()}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <FolderUp className="h-3.5 w-3.5" />
                <span>Import Folders</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void addWatchedFolderDialog(
                    libraryKind === "paper" ? "paper" : "book",
                  )
                }
                className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add Watched Folder</span>
              </button>
            </div>
          </div>
        ) : folderMode && visibleFolders.length === 0 && visibleDocuments.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/30 p-12 text-center">
            <FolderOpen className="mb-3 h-6 w-6 text-[var(--accent)]/80" strokeWidth={1.5} />
            <p className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              This folder is empty
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Drag files onto a folder, or use the move button on any card.
            </p>
          </div>
        ) : visibleDocuments.length === 0 && visibleFolders.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/30 p-12 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              No matching books or papers
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Try clearing your search or active sidebar filters.
            </p>
          </div>
        ) : libraryViewMode === "grid" ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {visibleFolders.map((folder) => (
              <FolderGridCard
                key={folder.id}
                folder={folder}
                stats={folderStats.get(folder.id)}
                {...folderEntryProps(folder.id)}
              />
            ))}
            {visibleDocuments.map((doc) => (
              <DocumentGridCard key={doc.id} doc={doc} enableDrag={folderMode} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {visibleFolders.map((folder) => (
              <FolderListRow
                key={folder.id}
                folder={folder}
                stats={folderStats.get(folder.id)}
                {...folderEntryProps(folder.id)}
              />
            ))}
            {visibleDocuments.map((doc) => (
              <DocumentListRow key={doc.id} doc={doc} enableDrag={folderMode} />
            ))}
          </div>
        )}
      </div>
      <LibraryDragGhost />
    </div>
  );
}, (prev, next) => prev.isActive === next.isActive && !next.isActive);
