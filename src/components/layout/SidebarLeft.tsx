import { useState } from "react";
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  CircleDashed,
  Clock,
  FileText,
  FolderOpen,
  FolderPlus,
  Hash,
  Layers,
  Library,
  ListTree,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useReaderStore } from "../../stores/useReaderStore";
import {
  LibraryKind,
  LibraryStatusFilter,
  useWorkspaceStore,
} from "../../stores/useWorkspaceStore";
import type { DocumentKind } from "../../types/library";
import { PdfThumbnails } from "../reader/pdf/PdfThumbnails";
import { ReaderSidebarContent } from "./ReaderSidebarContent";

const TAG_PALETTE = ["#B5653A", "#5E9468", "#4A86B8", "#C25C6C", "#8E66A8"];

export function SidebarLeft() {
  const width = useWorkspaceStore((s) => s.leftSidebarWidth);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const libraryKind = useWorkspaceStore((s) => s.libraryKind);
  const libraryStatusFilter = useWorkspaceStore((s) => s.libraryStatusFilter);
  const leftReaderTab = useWorkspaceStore((s) => s.leftReaderTab);
  const setLibraryKind = useWorkspaceStore((s) => s.setLibraryKind);
  const setLibraryStatusFilter = useWorkspaceStore((s) => s.setLibraryStatusFilter);
  const setLeftReaderTab = useWorkspaceStore((s) => s.setLeftReaderTab);

  const documents = useLibraryStore((s) => s.documents);
  const tags = useLibraryStore((s) => s.tags);
  const collections = useLibraryStore((s) => s.collections);
  const watchedFolders = useLibraryStore((s) => s.watchedFolders);
  const activeTagId = useLibraryStore((s) => s.activeTagId);
  const activeCollectionId = useLibraryStore((s) => s.activeCollectionId);
  const scanning = useLibraryStore((s) => s.scanning);
  const setActiveTagId = useLibraryStore((s) => s.setActiveTagId);
  const setActiveCollectionId = useLibraryStore((s) => s.setActiveCollectionId);
  const createTag = useLibraryStore((s) => s.createTag);
  const deleteTag = useLibraryStore((s) => s.deleteTag);
  const createCollection = useLibraryStore((s) => s.createCollection);
  const deleteCollection = useLibraryStore((s) => s.deleteCollection);
  const addWatchedFolderDialog = useLibraryStore((s) => s.addWatchedFolderDialog);
  const removeWatchedFolder = useLibraryStore((s) => s.removeWatchedFolder);
  const toggleWatchedFolder = useLibraryStore((s) => s.toggleWatchedFolder);
  const scanWatchedFolders = useLibraryStore((s) => s.scanWatchedFolders);

  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState(TAG_PALETTE[0]);
  const [folderKind, setFolderKind] = useState<DocumentKind>("book");

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isDocumentTab = activeTab?.type === "document";
  const activeDocId = isDocumentTab ? activeTab.documentId : undefined;
  const activeReaderSession = useReaderStore((s) =>
    activeDocId ? s.sessions[activeDocId] : undefined,
  );
  const outlineLoaded = activeReaderSession?.outlineLoaded ?? false;
  const hasOutline = (activeReaderSession?.outline.length ?? 0) > 0;
  const showOutlineTab = !outlineLoaded || hasOutline;
  const effectiveLeftReaderTab =
    !showOutlineTab && leftReaderTab === "outline" ? "thumbnails" : leftReaderTab;

  const totalCount = documents.length;
  const bookCount = documents.filter((d) => d.kind === "book").length;
  const paperCount = documents.filter((d) => d.kind === "paper").length;

  const kindItems: Array<{
    id: LibraryKind;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      id: "all",
      label: "All Files",
      count: totalCount,
      icon: <Library className="h-3.5 w-3.5" />,
    },
    {
      id: "book",
      label: "Books",
      count: bookCount,
      icon: <BookOpen className="h-3.5 w-3.5" />,
    },
    {
      id: "paper",
      label: "Papers",
      count: paperCount,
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

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    await createCollection(newCollectionName.trim());
    setNewCollectionName("");
    setAddingCollection(false);
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    await createTag(newTagName.trim(), newTagColor);
    setNewTagName("");
    setAddingTag(false);
  };

  return (
    <aside
      style={{ width, maxWidth: "35vw" }}
      className="flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none"
    >
      {isDocumentTab ? (
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] p-2">
            {(
              [
                ...(showOutlineTab
                  ? ([
                      {
                        id: "outline",
                        label: "Outline",
                        icon: <ListTree className="h-3.5 w-3.5" />,
                      },
                    ] as const)
                  : []),
                { id: "thumbnails", label: "Pages", icon: <Layers className="h-3.5 w-3.5" /> },
                { id: "bookmarks", label: "Marks", icon: <Bookmark className="h-3.5 w-3.5" /> },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLeftReaderTab(item.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-xs transition-colors ${
                  effectiveLeftReaderTab === item.id
                    ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <ReaderSidebarContent
            docId={activeTab.documentId ?? ""}
            format={activeTab.format ?? "pdf"}
            activeTab={effectiveLeftReaderTab}
            thumbnailSlot={
              activeTab.format === "pdf" && activeTab.documentId ? (
                <PdfThumbnails docId={activeTab.documentId} />
              ) : undefined
            }
          />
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
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                Collections
              </span>
              <button
                type="button"
                title="New collection"
                onClick={() => setAddingCollection((v) => !v)}
                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {addingCollection && (
              <form onSubmit={handleCreateCollection} className="mb-2 flex gap-1 px-1">
                <input
                  autoFocus
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  placeholder="Collection name..."
                  className="min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-[var(--accent-fg)]"
                >
                  Add
                </button>
              </form>
            )}

            {collections.length === 0 ? (
              <div className="px-2 text-[11px] text-[var(--text-muted)]">
                No collections yet
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {collections.map((col) => {
                  const active = activeCollectionId === col.id;
                  return (
                    <div
                      key={col.id}
                      onClick={() => setActiveCollectionId(active ? null : col.id)}
                      className={`group flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                        active
                          ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="truncate">{col.name}</span>
                      <span className="flex items-center gap-1.5">
                        <span className="font-mono-metrics text-[11px] opacity-70">
                          {col.documentCount}
                        </span>
                        <button
                          type="button"
                          title="Delete collection"
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteCollection(col.id);
                          }}
                          className="rounded p-0.5 text-[var(--text-muted)] opacity-0 hover:text-red-500 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                Tags
              </span>
              <button
                type="button"
                title="New tag"
                onClick={() => setAddingTag((v) => !v)}
                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {addingTag && (
              <form onSubmit={handleCreateTag} className="mb-2 space-y-1.5 px-1">
                <div className="flex gap-1">
                  <input
                    autoFocus
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="Tag name..."
                    className="min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-[var(--accent-fg)]"
                  >
                    Add
                  </button>
                </div>
                <div className="flex items-center gap-1.5 px-0.5">
                  {TAG_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewTagColor(c)}
                      className={`h-3.5 w-3.5 rounded-full transition-transform ${
                        newTagColor === c ? "scale-125 ring-1 ring-[var(--text-primary)]" : ""
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </form>
            )}

            {tags.length === 0 ? (
              <div className="flex items-center gap-1.5 px-2 text-[11px] text-[var(--text-muted)]">
                <Hash className="h-3 w-3" />
                <span>No tags yet</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 px-1">
                {tags.map((tag) => {
                  const active = activeTagId === tag.id;
                  return (
                    <div
                      key={tag.id}
                      onClick={() => setActiveTagId(active ? null : tag.id)}
                      className={`group inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: tag.color ?? "var(--accent)" }}
                      />
                      <span>{tag.name}</span>
                      <button
                        type="button"
                        title="Delete tag"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteTag(tag.id);
                        }}
                        className="hidden text-[var(--text-muted)] hover:text-red-500 group-hover:inline"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-auto border-t border-[var(--border-subtle)] pt-3">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                Watched Folders
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Scan watched folders now"
                  disabled={scanning || watchedFolders.length === 0}
                  onClick={() => void scanWatchedFolders()}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  title="Add watched folder"
                  onClick={() => void addWatchedFolderDialog(folderKind)}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mb-2 flex items-center gap-1 px-2 text-[10px] text-[var(--text-muted)]">
              <span>Default on add:</span>
              <button
                type="button"
                onClick={() => setFolderKind(folderKind === "book" ? "paper" : "book")}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                {folderKind === "book" ? "Books" : "Papers"}
              </button>
            </div>

            {watchedFolders.length === 0 ? (
              <button
                type="button"
                onClick={() => void addWatchedFolderDialog(folderKind)}
                className="flex w-full items-center gap-2 rounded-md border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-left text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Add a folder to auto-index</span>
              </button>
            ) : (
              <div className="flex flex-col gap-1">
                {watchedFolders.map((folder) => {
                  const shortName =
                    folder.path.split("/").filter(Boolean).pop() ?? folder.path;
                  return (
                    <div
                      key={folder.id}
                      title={folder.path}
                      className="group flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 px-2 py-1.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void toggleWatchedFolder(folder.id, !folder.enabled)
                        }
                        className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${
                          folder.enabled
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] line-through"
                        }`}
                      >
                        <FolderOpen className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                        <span className="truncate">{shortName}</span>
                      </button>
                      <button
                        type="button"
                        title="Stop watching folder"
                        onClick={() => void removeWatchedFolder(folder.id)}
                        className="ml-1 rounded p-0.5 text-[var(--text-muted)] opacity-0 hover:text-red-500 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </aside>
  );
}
