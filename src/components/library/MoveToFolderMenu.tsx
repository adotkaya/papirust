import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Folder, FolderPlus, Library } from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { flattenFolderTree, getDescendantFolderIds, nextUntitledFolderName } from "./folderUtils";

interface MoveToFolderMenuProps {
  anchor: HTMLElement;
  /** Folder currently containing the item(s). */
  currentFolderId: string | null;
  /** When moving a folder, it and its descendants are not valid destinations. */
  movingFolderId?: string;
  onSelect: (folderId: string | null) => void;
  onClose: () => void;
}

const MENU_WIDTH = 240;

export function MoveToFolderMenu({
  anchor,
  currentFolderId,
  movingFolderId,
  onSelect,
  onClose,
}: MoveToFolderMenuProps) {
  const folders = useLibraryStore((s) => s.folders);
  const createFolder = useLibraryStore((s) => s.createFolder);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const rows = useMemo(() => {
    const excluded = movingFolderId
      ? getDescendantFolderIds(folders, movingFolderId)
      : new Set<string>();
    return flattenFolderTree(folders).filter((r) => !excluded.has(r.folder.id));
  }, [folders, movingFolderId]);

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? 280;
    let left = rect.right - MENU_WIDTH;
    left = Math.max(8, Math.min(left, window.innerWidth - MENU_WIDTH - 8));
    let top = rect.bottom + 6;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 6);
    }
    setPos({ top, left });
  }, [anchor, rows.length, creating]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, onClose]);

  const submitNewFolder = async () => {
    const name = newName.trim() || nextUntitledFolderName(folders, null);
    const created = await createFolder(name, null);
    if (created) onSelect(created.id);
  };

  const itemClass = (active: boolean, disabled = false) =>
    `flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
      disabled
        ? "cursor-default text-[var(--text-muted)]"
        : active
          ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
    }`;

  return createPortal(
    <div
      ref={menuRef}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ top: pos.top, left: pos.left, width: MENU_WIDTH, boxShadow: "var(--shadow-soft)" }}
      className="fixed z-[70] flex max-h-80 flex-col rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1"
    >
      <div className="px-2 pt-1 pb-1.5 text-[10px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
        Move to
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <button
          type="button"
          disabled={currentFolderId === null}
          onClick={() => onSelect(null)}
          className={itemClass(false, currentFolderId === null)}
        >
          <Library className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 truncate">Library (top level)</span>
          {currentFolderId === null && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
        </button>
        {rows.map(({ folder, depth }) => {
          const isCurrent = folder.id === currentFolderId;
          return (
            <button
              key={folder.id}
              type="button"
              disabled={isCurrent}
              onClick={() => onSelect(folder.id)}
              style={{ paddingLeft: 8 + depth * 14 }}
              className={itemClass(false, isCurrent)}
            >
              <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]/85" />
              <span className="flex-1 truncate">{folder.name}</span>
              {isCurrent && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
            </button>
          );
        })}
      </div>
      <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
        {creating ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitNewFolder();
            }}
            className="flex items-center gap-1.5 px-1 py-0.5"
          >
            <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Folder name"
              maxLength={120}
              className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </form>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className={itemClass(false)}>
            <FolderPlus className="h-3.5 w-3.5 shrink-0" />
            <span>New folder…</span>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
