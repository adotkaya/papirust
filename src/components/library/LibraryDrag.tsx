import { useEffect, useRef } from "react";
import { FileText, Folder } from "lucide-react";
import { create } from "zustand";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { getDescendantFolderIds, ROOT_DROP_ID } from "./folderUtils";

/**
 * Pointer-based drag & drop for moving library items into folders.
 *
 * Native HTML5 drag events are unreliable inside the Tauri webview (OS file drops are
 * intercepted), so this uses plain pointer events plus `elementFromPoint` hit-testing
 * against elements marked with `data-folder-drop="<folderId | __root__>"`.
 */

export interface LibraryDragItem {
  type: "document" | "folder";
  id: string;
  label: string;
  /** Folder that currently contains the item (null = library top level). */
  parentId: string | null;
}

interface LibraryDragState {
  item: LibraryDragItem | null;
  overTargetId: string | null;
  set: (patch: Partial<Pick<LibraryDragState, "item" | "overTargetId">>) => void;
}

export const useLibraryDragStore = create<LibraryDragState>((set) => ({
  item: null,
  overTargetId: null,
  set: (patch) => set(patch),
}));

const DRAG_THRESHOLD_PX = 6;
const pointer = { x: 0, y: 0 };
const pointerListeners = new Set<() => void>();

function isValidTarget(item: LibraryDragItem, targetId: string): boolean {
  const target = targetId === ROOT_DROP_ID ? null : targetId;
  if (target === item.parentId) return false;
  if (item.type === "folder" && target) {
    const folders = useLibraryStore.getState().folders;
    if (getDescendantFolderIds(folders, item.id).has(target)) return false;
  }
  return true;
}

function hitTest(x: number, y: number, item: LibraryDragItem): string | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const zone = el?.closest<HTMLElement>("[data-folder-drop]");
  const id = zone?.dataset.folderDrop;
  if (!id || !isValidTarget(item, id)) return null;
  return id;
}

function suppressNextClick() {
  const handler = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", handler, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", handler, true), 0);
}

/** Attach to a card's `onPointerDown`. Clicks without movement still behave normally. */
export function beginLibraryDrag(e: React.PointerEvent, item: LibraryDragItem) {
  if (e.button !== 0) return;
  const origin = e.target as HTMLElement;
  if (origin.closest("button, input, textarea, a, [data-no-drag]")) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;

  const onMove = (ev: PointerEvent) => {
    if (!active) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
      active = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      window.getSelection()?.removeAllRanges();
      useLibraryDragStore.getState().set({ item, overTargetId: null });
    }
    pointer.x = ev.clientX;
    pointer.y = ev.clientY;
    pointerListeners.forEach((fn) => fn());
    const over = hitTest(ev.clientX, ev.clientY, item);
    if (useLibraryDragStore.getState().overTargetId !== over) {
      useLibraryDragStore.getState().set({ overTargetId: over });
    }
  };

  const finish = (ev: PointerEvent | null) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey);
    if (!active) return;

    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    const target = ev ? hitTest(ev.clientX, ev.clientY, item) : null;
    useLibraryDragStore.getState().set({ item: null, overTargetId: null });
    if (ev) suppressNextClick();
    if (!target) return;

    const folderId = target === ROOT_DROP_ID ? null : target;
    const lib = useLibraryStore.getState();
    if (item.type === "document") {
      void lib.moveDocumentsToFolder([item.id], folderId);
    } else {
      void lib.moveFolder(item.id, folderId);
    }
  };

  const onUp = (ev: PointerEvent) => finish(ev);
  const onCancel = () => finish(null);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") finish(null);
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey);
}

/** True while `targetId` is the hovered, valid drop target. */
export function useIsDropTarget(targetId: string): boolean {
  return useLibraryDragStore((s) => s.overTargetId === targetId);
}

/** Floating label that follows the pointer during a drag. Mount once in the library. */
export function LibraryDragGhost() {
  const item = useLibraryDragStore((s) => s.item);
  const hasTarget = useLibraryDragStore((s) => s.overTargetId !== null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!item) return;
    const update = () => {
      if (ref.current) {
        ref.current.style.transform = `translate(${pointer.x + 14}px, ${pointer.y + 12}px)`;
      }
    };
    update();
    pointerListeners.add(update);
    return () => {
      pointerListeners.delete(update);
    };
  }, [item]);

  if (!item) return null;

  return (
    <div
      ref={ref}
      style={{ boxShadow: "var(--shadow-soft)" }}
      className={`pointer-events-none fixed left-0 top-0 z-[60] flex max-w-64 items-center gap-2 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] transition-colors ${
        hasTarget ? "border-[var(--accent)]" : "border-[var(--border-strong)] opacity-90"
      }`}
    >
      {item.type === "folder" ? (
        <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
      ) : (
        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
      )}
      <span className="truncate">{item.label}</span>
    </div>
  );
}
