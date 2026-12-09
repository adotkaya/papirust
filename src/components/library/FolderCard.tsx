import { useEffect, useRef, useState } from "react";
import { Check, Folder, FolderInput, Pencil, Trash2 } from "lucide-react";
import { getCoverUrl } from "../../lib/tauri";
import { useLibraryStore } from "../../stores/useLibraryStore";
import type { FolderItem } from "../../types/library";
import type { FolderStats } from "./folderUtils";
import { beginLibraryDrag, useIsDropTarget } from "./LibraryDrag";
import { MoveToFolderMenu } from "./MoveToFolderMenu";

interface FolderEntryProps {
  folder: FolderItem;
  stats: FolderStats | undefined;
  renaming: boolean;
  onStartRename: () => void;
  onStopRename: () => void;
}

function describeContents(stats: FolderStats | undefined): string {
  const docs = stats?.documentCount ?? 0;
  const subs = stats?.subfolderCount ?? 0;
  const parts: string[] = [];
  if (subs > 0) parts.push(`${subs} folder${subs === 1 ? "" : "s"}`);
  parts.push(`${docs} file${docs === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function FolderNameInput({
  folder,
  onDone,
  className,
}: {
  folder: FolderItem;
  onDone: () => void;
  className: string;
}) {
  const renameFolder = useLibraryStore((s) => s.renameFolder);
  const [value, setValue] = useState(folder.name);
  const ref = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    const next = value.trim();
    if (next && next !== folder.name) void renameFolder(folder.id, next);
    onDone();
  };

  return (
    <input
      ref={ref}
      value={value}
      maxLength={120}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          committedRef.current = true;
          onDone();
        }
      }}
      className={className}
    />
  );
}

function useFolderActions(folder: FolderItem) {
  const deleteFolder = useLibraryStore((s) => s.deleteFolder);
  const moveFolder = useLibraryStore((s) => s.moveFolder);
  const setCurrentFolderId = useLibraryStore((s) => s.setCurrentFolderId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!confirmDelete) return;
    const t = window.setTimeout(() => setConfirmDelete(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmDelete]);

  return {
    open: () => setCurrentFolderId(folder.id),
    confirmDelete,
    requestDelete: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (confirmDelete) void deleteFolder(folder.id);
      else setConfirmDelete(true);
    },
    menuAnchor,
    toggleMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      setMenuAnchor((prev) => (prev ? null : e.currentTarget));
    },
    closeMenu: () => setMenuAnchor(null),
    moveTo: (parentId: string | null) => {
      setMenuAnchor(null);
      void moveFolder(folder.id, parentId);
    },
    startDrag: (e: React.PointerEvent) =>
      beginLibraryDrag(e, {
        type: "folder",
        id: folder.id,
        label: folder.name,
        parentId: folder.parentId,
      }),
  };
}

function FolderMosaic({ coverPaths }: { coverPaths: string[] }) {
  const urls = coverPaths.map((p) => getCoverUrl(p)).filter((u): u is string => Boolean(u));
  if (urls.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Folder className="h-12 w-12 text-[var(--accent)]/70" strokeWidth={1.25} />
      </div>
    );
  }
  // Fanned stack of up to three covers, like papers resting in a folder.
  const stack = urls.slice(0, 3);
  return (
    <div className="relative h-full w-full">
      {stack.map((url, i) => {
        const offset = (i - (stack.length - 1) / 2) * 16;
        const rotate = (i - (stack.length - 1) / 2) * 6;
        return (
          <img
            key={url}
            src={url}
            alt=""
            draggable={false}
            decoding="async"
            style={{
              transform: `translateX(calc(-50% + ${offset}px)) rotate(${rotate}deg)`,
              zIndex: i,
            }}
            className="absolute bottom-[14%] left-1/2 h-[62%] w-auto rounded-[3px] border border-black/10 object-cover object-top shadow-md [html[data-theme='obsidian']_&]:brightness-[0.94]"
          />
        );
      })}
    </div>
  );
}

const hoverButton =
  "rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 text-[var(--text-primary)] backdrop-blur-xs hover:border-[var(--accent)]";

export function FolderGridCard({
  folder,
  stats,
  renaming,
  onStartRename,
  onStopRename,
}: FolderEntryProps) {
  const isDropTarget = useIsDropTarget(folder.id);
  const actions = useFolderActions(folder);

  return (
    <article
      data-folder-drop={folder.id}
      onClick={renaming ? undefined : actions.open}
      onPointerDown={renaming ? undefined : actions.startDrag}
      onDragStart={(e) => e.preventDefault()}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition-all hover:bg-[var(--bg-elevated)]/45 ${
        isDropTarget
          ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      }`}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden border-b border-[var(--border-subtle)] bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-surface)] to-[var(--bg-canvas)]">
        {/* Folder tab silhouette */}
        <div className="absolute top-3.5 left-3.5 flex items-center gap-1 rounded bg-[var(--bg-canvas)]/80 px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-[var(--text-secondary)] uppercase font-mono-metrics">
          <Folder className="h-3 w-3 text-[var(--accent)]" />
          Folder
        </div>
        <FolderMosaic coverPaths={stats?.coverPaths ?? []} />

        <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            title="Rename folder"
            onClick={(e) => {
              e.stopPropagation();
              onStartRename();
            }}
            className={hoverButton}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Move folder" onClick={actions.toggleMenu} className={hoverButton}>
            <FolderInput className="h-3.5 w-3.5" />
          </button>
          {actions.confirmDelete ? (
            <button
              type="button"
              title="Confirm: remove folder (files are kept)"
              onClick={actions.requestDelete}
              className="rounded-md bg-red-600 p-1 text-white"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              title="Remove folder (files are kept)"
              onClick={actions.requestDelete}
              className={`${hoverButton} text-[var(--text-secondary)] hover:text-red-500`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-3">
        {renaming ? (
          <FolderNameInput
            folder={folder}
            onDone={onStopRename}
            className="h-7 w-full rounded-md border border-[var(--accent)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        ) : (
          <h3
            onDoubleClick={(e) => {
              e.stopPropagation();
              onStartRename();
            }}
            className="line-clamp-2 text-xs leading-snug font-medium text-[var(--text-primary)] font-serif-reader"
          >
            {folder.name}
          </h3>
        )}
        <p className="mt-3 pt-2 text-[10px] font-mono-metrics text-[var(--text-muted)]">
          {describeContents(stats)}
        </p>
      </div>

      {actions.menuAnchor && (
        <MoveToFolderMenu
          anchor={actions.menuAnchor}
          currentFolderId={folder.parentId}
          movingFolderId={folder.id}
          onSelect={actions.moveTo}
          onClose={actions.closeMenu}
        />
      )}
    </article>
  );
}

export function FolderListRow({
  folder,
  stats,
  renaming,
  onStartRename,
  onStopRename,
}: FolderEntryProps) {
  const isDropTarget = useIsDropTarget(folder.id);
  const actions = useFolderActions(folder);

  return (
    <div
      data-folder-drop={folder.id}
      onClick={renaming ? undefined : actions.open}
      onPointerDown={renaming ? undefined : actions.startDrag}
      onDragStart={(e) => e.preventDefault()}
      className={`group flex cursor-pointer items-center justify-between gap-4 rounded-lg border bg-[var(--bg-surface)] px-3.5 py-2.5 transition-colors hover:bg-[var(--bg-elevated)]/45 ${
        isDropTarget
          ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent)]">
          <Folder className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          {renaming ? (
            <FolderNameInput
              folder={folder}
              onDone={onStopRename}
              className="h-7 w-full max-w-sm rounded-md border border-[var(--accent)] bg-[var(--bg-canvas)] px-2 text-sm text-[var(--text-primary)] focus:outline-none"
            />
          ) : (
            <h3 className="truncate text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              {folder.name}
            </h3>
          )}
          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            {describeContents(stats)}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          title="Rename folder"
          onClick={(e) => {
            e.stopPropagation();
            onStartRename();
          }}
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Move folder"
          onClick={actions.toggleMenu}
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
        >
          <FolderInput className="h-3.5 w-3.5" />
        </button>
        {actions.confirmDelete ? (
          <button
            type="button"
            title="Confirm: remove folder (files are kept)"
            onClick={actions.requestDelete}
            className="rounded bg-red-600 p-1 text-white"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            title="Remove folder (files are kept)"
            onClick={actions.requestDelete}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-red-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {actions.menuAnchor && (
        <MoveToFolderMenu
          anchor={actions.menuAnchor}
          currentFolderId={folder.parentId}
          movingFolderId={folder.id}
          onSelect={actions.moveTo}
          onClose={actions.closeMenu}
        />
      )}
    </div>
  );
}
