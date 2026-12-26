import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  FolderInput,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { getCoverUrl } from "../../lib/tauri";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import type { DocumentItem } from "../../types/library";
import { beginLibraryDrag } from "./LibraryDrag";
import { MoveToFolderMenu } from "./MoveToFolderMenu";

export function formatReadingTime(seconds: number): string {
  if (seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs === 0) return `${Math.max(1, mins)}m`;
  return `${hrs}h ${mins}m`;
}

function openDocumentTab(doc: DocumentItem) {
  useWorkspaceStore.getState().openTab({
    id: `doc-${doc.id}`,
    type: "document",
    title: doc.title,
    closable: true,
    documentId: doc.id,
    format: doc.format,
  });
}

interface DocumentEntryProps {
  doc: DocumentItem;
  /** Allow dragging the entry onto folders (only meaningful in folder view). */
  enableDrag?: boolean;
}

function useMoveMenu(doc: DocumentItem) {
  const moveDocumentsToFolder = useLibraryStore((s) => s.moveDocumentsToFolder);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return {
    anchor,
    toggle: (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      setAnchor((prev) => (prev ? null : e.currentTarget));
    },
    menu: anchor ? (
      <MoveToFolderMenu
        anchor={anchor}
        currentFolderId={doc.folderId}
        onClose={() => setAnchor(null)}
        onSelect={(folderId) => {
          setAnchor(null);
          void moveDocumentsToFolder([doc.id], folderId);
        }}
      />
    ) : null,
  };
}

function startDocumentDrag(e: React.PointerEvent, doc: DocumentItem) {
  beginLibraryDrag(e, {
    type: "document",
    id: doc.id,
    label: doc.title,
    parentId: doc.folderId,
  });
}

function CoverOrSpine({ doc }: { doc: DocumentItem }) {
  const coverUrl = getCoverUrl(doc.coverPath);
  const coverQueueRemaining = useLibraryStore((s) => s.coverQueueRemaining);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  if (coverUrl && !imgFailed) {
    return (
      <div className="relative h-full w-full bg-[var(--bg-elevated)]">
        <img
          src={coverUrl}
          alt={doc.title}
          decoding="async"
          draggable={false}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02] [html[data-theme='obsidian']_&]:brightness-[0.94] [html[data-theme='obsidian']_&]:contrast-[1.02]"
        />
      </div>
    );
  }

  const isRenderingPdfThumb =
    doc.format === "pdf" && !doc.coverPath && doc.fileExists && coverQueueRemaining > 0;

  return (
    <div
      className={`flex h-full w-full flex-col justify-between bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-surface)] to-[var(--bg-canvas)] p-3.5 ${
        isRenderingPdfThumb ? "animate-pulse" : ""
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="rounded bg-[var(--bg-canvas)]/80 px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-[var(--text-secondary)] uppercase font-mono-metrics">
          {doc.format}
        </span>
        <span className="text-[var(--accent)]">
          {doc.kind === "paper" ? (
            <FileText className="h-3.5 w-3.5" />
          ) : (
            <BookOpen className="h-3.5 w-3.5" />
          )}
        </span>
      </div>

      <div className="my-auto flex flex-col items-center justify-center gap-2 py-2 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 text-[var(--accent)]/85">
          {doc.kind === "paper" ? (
            <FileText className="h-5 w-5" strokeWidth={1.5} />
          ) : (
            <BookOpen className="h-5 w-5" strokeWidth={1.5} />
          )}
        </div>
        {isRenderingPdfThumb && (
          <span className="text-[10px] text-[var(--text-muted)]">
            Rendering preview...
          </span>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--text-muted)] font-mono-metrics">
        <span>{doc.kind === "paper" ? "Paper" : "Book"}</span>
        <span>{doc.pageCount > 0 ? `${doc.pageCount}p` : "—"}</span>
      </div>
    </div>
  );
}

export function DocumentGridCard({ doc, enableDrag = false }: DocumentEntryProps) {
  const setEditingDocumentId = useLibraryStore((s) => s.setEditingDocumentId);
  const updateDocument = useLibraryStore((s) => s.updateDocument);
  const deleteDocument = useLibraryStore((s) => s.deleteDocument);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const moveMenu = useMoveMenu(doc);

  const toggleKind = (e: React.MouseEvent) => {
    e.stopPropagation();
    void updateDocument(doc.id, {
      kind: doc.kind === "book" ? "paper" : "book",
    });
  };

  const toggleFinished = (e: React.MouseEvent) => {
    e.stopPropagation();
    void updateDocument(doc.id, {
      status: doc.status === "finished" ? "reading" : "finished",
    });
  };

  return (
    <article
      onClick={() => openDocumentTab(doc)}
      onPointerDown={enableDrag ? (e) => startDocumentDrag(e, doc) : undefined}
      onDragStart={(e) => e.preventDefault()}
      className="group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/45"
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
        <CoverOrSpine doc={doc} />

        {!doc.fileExists && (
          <div
            title="File missing on disk"
            className="absolute left-2 top-2 flex items-center gap-1 rounded bg-amber-950/85 px-1.5 py-0.5 text-[10px] text-amber-200"
          >
            <AlertTriangle className="h-3 w-3" />
            <span>Missing</span>
          </div>
        )}

        {doc.status === "finished" && (
          <div
            title="Marked as Finished"
            className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/85 px-2 py-0.5 text-[10px] font-medium text-emerald-200 shadow-xs backdrop-blur-xs"
          >
            <CheckCircle2 className="h-3 w-3" />
            <span>Finished</span>
          </div>
        )}

        <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            title={doc.status === "finished" ? "Mark as Reading" : "Mark as Finished"}
            onClick={toggleFinished}
            className={`rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 backdrop-blur-xs hover:border-[var(--accent)] ${
              doc.status === "finished" ? "text-emerald-500" : "text-[var(--text-primary)]"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={doc.kind === "book" ? "Mark as Paper" : "Mark as Book"}
            onClick={toggleKind}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 px-1.5 py-1 text-[10px] font-medium text-[var(--text-primary)] backdrop-blur-xs hover:border-[var(--accent)]"
          >
            {doc.kind === "book" ? "Book" : "Paper"}
          </button>
          <button
            type="button"
            title="Move to folder"
            onClick={moveMenu.toggle}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 text-[var(--text-primary)] backdrop-blur-xs hover:border-[var(--accent)]"
          >
            <FolderInput className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Edit metadata & tags"
            onClick={(e) => {
              e.stopPropagation();
              setEditingDocumentId(doc.id);
            }}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 text-[var(--text-primary)] backdrop-blur-xs hover:border-[var(--accent)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          {confirmDelete ? (
            <button
              type="button"
              title="Confirm remove from library"
              onClick={(e) => {
                e.stopPropagation();
                void deleteDocument(doc.id);
              }}
              className="rounded-md bg-red-600 p-1 text-white"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              title="Remove from library"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete(true);
                setTimeout(() => setConfirmDelete(false), 3000);
              }}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 text-[var(--text-secondary)] backdrop-blur-xs hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-3">
        <div>
          <h3 className="line-clamp-2 text-xs leading-snug font-medium text-[var(--text-primary)] font-serif-reader">
            {doc.title}
          </h3>
          {(doc.authors || doc.year) && (
            <p className="mt-1 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
              {[doc.authors, doc.year].filter(Boolean).join(" · ")}
            </p>
          )}
          {doc.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {doc.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: tag.color ?? "var(--accent)" }}
                  />
                  {tag.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-3 pt-2">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-mono-metrics text-[var(--text-muted)]">
            <span className="flex items-center gap-1">
              {doc.status === "finished" && (
                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
              )}
              <span>{Math.round(doc.progressPct)}%</span>
            </span>
            <span>{formatReadingTime(doc.totalActiveSeconds)}</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className={`h-full rounded-full transition-all ${
                doc.status === "finished" ? "bg-emerald-500" : "bg-[var(--accent)]"
              }`}
              style={{
                width: `${
                  doc.status === "finished"
                    ? 100
                    : Math.min(100, Math.max(0, doc.progressPct))
                }%`,
              }}
            />
          </div>
        </div>
      </div>
      {moveMenu.menu}
    </article>
  );
}

export function DocumentListRow({ doc, enableDrag = false }: DocumentEntryProps) {
  const setEditingDocumentId = useLibraryStore((s) => s.setEditingDocumentId);
  const updateDocument = useLibraryStore((s) => s.updateDocument);
  const deleteDocument = useLibraryStore((s) => s.deleteDocument);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const moveMenu = useMoveMenu(doc);

  return (
    <div
      onClick={() => openDocumentTab(doc)}
      onPointerDown={enableDrag ? (e) => startDocumentDrag(e, doc) : undefined}
      onDragStart={(e) => e.preventDefault()}
      className="group flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/45"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent)]">
          {doc.kind === "paper" ? (
            <FileText className="h-4 w-4" />
          ) : (
            <BookOpen className="h-4 w-4" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              {doc.title}
            </h3>
            {doc.status === "finished" && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 [html[data-theme='obsidian']_&]:text-emerald-300">
                <CheckCircle2 className="h-2.5 w-2.5" />
                <span>Finished</span>
              </span>
            )}
            {!doc.fileExists && (
              <span title="File missing on disk" className="shrink-0 text-amber-500">
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate">
              {doc.authors || "Unknown author"}
              {doc.year ? ` (${doc.year})` : ""}
            </span>
            {doc.venue && (
              <>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="truncate text-[var(--text-muted)]">{doc.venue}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-4">
        <div className="hidden items-center gap-1 md:flex">
          {doc.tags.slice(0, 2).map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tag.color ?? "var(--accent)" }}
              />
              {tag.name}
            </span>
          ))}
        </div>

        <span className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-mono-metrics uppercase text-[var(--text-muted)]">
          {doc.format}
        </span>

        <div className="w-24 text-right font-mono-metrics text-[11px] text-[var(--text-secondary)]">
          {Math.round(doc.progressPct)}% · {formatReadingTime(doc.totalActiveSeconds)}
        </div>

        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            title={doc.status === "finished" ? "Mark as Reading" : "Mark as Finished"}
            onClick={(e) => {
              e.stopPropagation();
              void updateDocument(doc.id, {
                status: doc.status === "finished" ? "reading" : "finished",
              });
            }}
            className={`rounded p-1 hover:bg-[var(--bg-canvas)] ${
              doc.status === "finished"
                ? "text-emerald-500"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Edit metadata"
            onClick={(e) => {
              e.stopPropagation();
              setEditingDocumentId(doc.id);
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Move to folder"
            onClick={moveMenu.toggle}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
          >
            <FolderInput className="h-3.5 w-3.5" />
          </button>
          {confirmDelete ? (
            <button
              type="button"
              title="Confirm remove"
              onClick={(e) => {
                e.stopPropagation();
                void deleteDocument(doc.id);
              }}
              className="rounded bg-red-600 p-1 text-white"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              title="Remove from library"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete(true);
                setTimeout(() => setConfirmDelete(false), 3000);
              }}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      {moveMenu.menu}
    </div>
  );
}
