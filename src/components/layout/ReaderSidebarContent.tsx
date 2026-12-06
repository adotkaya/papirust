import { useState } from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Pin,
  Plus,
  Trash2,
} from "lucide-react";
import { useReaderStore } from "../../stores/useReaderStore";
import type { LeftReaderTab } from "../../stores/useWorkspaceStore";
import type { OutlineItem } from "../../types/reader";

interface ReaderSidebarContentProps {
  docId: string;
  format: "pdf" | "epub";
  activeTab: LeftReaderTab;
  thumbnailSlot?: React.ReactNode;
}

function OutlineBranch({
  item,
  depth,
  onJump,
}: {
  item: OutlineItem;
  depth: number;
  onJump: (item: OutlineItem) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = item.children.length > 0;

  return (
    <div>
      <div
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className="group flex items-center gap-1 rounded-md py-1 pr-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}

        <button
          type="button"
          onClick={() => onJump(item)}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <span className="truncate">{item.title}</span>
          {typeof item.page === "number" && (
            <span className="shrink-0 font-mono-metrics text-[10px] text-[var(--text-muted)]">
              {item.page}
            </span>
          )}
        </button>
      </div>

      {hasChildren && expanded && (
        <div>
          {item.children.map((child) => (
            <OutlineBranch
              key={child.id}
              item={child}
              depth={depth + 1}
              onJump={onJump}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ReaderSidebarContent({
  docId,
  format,
  activeTab,
  thumbnailSlot,
}: ReaderSidebarContentProps) {
  const session = useReaderStore((s) => s.sessions[docId]);
  const pushJumpHistory = useReaderStore((s) => s.pushJumpHistory);
  const requestJump = useReaderStore((s) => s.requestJump);
  const setPinnedPage = useReaderStore((s) => s.setPinnedPage);
  const addBookmark = useReaderStore((s) => s.addBookmark);
  const removeBookmark = useReaderStore((s) => s.removeBookmark);

  const outline = session?.outline ?? [];
  const bookmarks = session?.bookmarks ?? [];
  const currentPage = session?.currentPage ?? 1;
  const totalPages = session?.totalPages ?? 0;
  const currentSpineIndex = session?.currentSpineIndex ?? 0;
  const pinnedPage = session?.pinnedPage ?? null;

  const pushCurrentLocation = () => {
    if (format === "pdf") {
      pushJumpHistory(docId, {
        page: currentPage,
        label: `Page ${currentPage}`,
      });
    } else {
      pushJumpHistory(docId, {
        spineIndex: currentSpineIndex,
        label: `Chapter ${currentSpineIndex + 1}`,
      });
    }
  };

  const handleOutlineJump = (item: OutlineItem) => {
    pushCurrentLocation();
    if (format === "pdf" && typeof item.page === "number") {
      requestJump(docId, { page: item.page });
    } else if (format === "epub" && typeof item.spineIndex === "number") {
      const hashIdx = item.href?.indexOf("#") ?? -1;
      const anchor =
        hashIdx >= 0 && item.href ? item.href.slice(hashIdx + 1) : undefined;
      requestJump(docId, {
        spineIndex: item.spineIndex,
        scrollRatio: 0,
        anchor: anchor || undefined,
      });
    }
  };

  const handleAddBookmark = async () => {
    if (format === "pdf") {
      await addBookmark(
        docId,
        currentPage,
        JSON.stringify({ page: currentPage }),
        `Page ${currentPage}`,
      );
    } else {
      await addBookmark(
        docId,
        currentSpineIndex + 1,
        JSON.stringify({ spineIndex: currentSpineIndex, scrollRatio: 0 }),
        `Chapter ${currentSpineIndex + 1}`,
      );
    }
  };

  if (activeTab === "outline") {
    return (
      <div className="flex-1 overflow-y-auto p-2">
        {outline.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-[var(--text-muted)]">
            {session?.outlineLoaded
              ? `No table of contents found in this ${format.toUpperCase()}.`
              : "Loading table of contents..."}
          </div>
        ) : (
          outline.map((item) => (
            <OutlineBranch
              key={item.id}
              item={item}
              depth={0}
              onJump={handleOutlineJump}
            />
          ))
        )}
      </div>
    );
  }

  if (activeTab === "thumbnails") {
    if (format === "pdf") {
      if (thumbnailSlot) {
        return <div className="flex-1 overflow-y-auto p-2">{thumbnailSlot}</div>;
      }
      const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
      return (
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {pages.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--text-muted)]">
              Loading pages...
            </div>
          ) : (
            pages.map((p) => (
              <div
                key={p}
                onClick={() => {
                  pushCurrentLocation();
                  requestJump(docId, { page: p });
                }}
                className={`group flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-xs ${
                  currentPage === p
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="font-mono-metrics">Page {p}</span>
                <button
                  type="button"
                  title="Pin to Split Peek"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinnedPage(docId, pinnedPage === p ? null : p);
                  }}
                  className={`rounded p-1 ${
                    pinnedPage === p
                      ? "text-[var(--accent)]"
                      : "text-[var(--text-muted)] opacity-0 hover:text-[var(--text-primary)] group-hover:opacity-100"
                  }`}
                >
                  <Pin className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      );
    }

    return (
      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {outline.map((item, idx) => {
          const active = item.spineIndex === currentSpineIndex;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleOutlineJump(item)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                active
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <span className="truncate">{item.title}</span>
              <span className="ml-2 font-mono-metrics text-[10px] opacity-70">
                {idx + 1}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] p-2">
        <button
          type="button"
          onClick={() => void handleAddBookmark()}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Bookmark Here</span>
        </button>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {bookmarks.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-[var(--text-muted)]">
            No bookmarks saved for this document yet.
          </div>
        ) : (
          bookmarks.map((bm) => (
            <div
              key={bm.id}
              onClick={() => {
                pushCurrentLocation();
                try {
                  const parsed = JSON.parse(bm.locationJson) as {
                    page?: number;
                    spineIndex?: number;
                    scrollRatio?: number;
                  };
                  requestJump(docId, parsed);
                } catch {
                  if (bm.pageNumber) {
                    requestJump(docId, { page: bm.pageNumber });
                  }
                }
              }}
              className="group flex cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 px-2.5 py-2 text-xs hover:border-[var(--border-strong)]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Bookmark className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate text-[var(--text-primary)]">{bm.label}</span>
              </div>
              <button
                type="button"
                title="Remove bookmark"
                onClick={(e) => {
                  e.stopPropagation();
                  void removeBookmark(docId, bm.id);
                }}
                className="rounded p-0.5 text-[var(--text-muted)] opacity-0 hover:text-red-500 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
