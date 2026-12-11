import { useEffect } from "react";
import { NotebookPen, Pencil, Trash2 } from "lucide-react";
import {
  HIGHLIGHT_PRESETS,
  type HighlightColor,
  type HighlightItem,
} from "../../types/annotations";

export interface HighlightActionPopoverProps {
  x: number;
  y: number;
  highlight: HighlightItem;
  onChangeColor: (color: HighlightColor) => void;
  onEditInline?: () => void;
  onOpenInPane: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function HighlightActionPopover({
  x,
  y,
  highlight,
  onChangeColor,
  onEditInline,
  onOpenInPane,
  onDelete,
  onClose,
}: HighlightActionPopoverProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-highlight-action-popover]")) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [onClose]);

  const widthEstimate = onEditInline ? 280 : 225;
  const left = Math.max(12, Math.min(window.innerWidth - widthEstimate, x - widthEstimate / 2));
  const top = Math.max(52, y - 46);
  const hasNote = highlight.noteMd.trim().length > 0;

  return (
    <div
      data-highlight-action-popover
      style={{
        left: `${left}px`,
        top: `${top}px`,
        boxShadow: "var(--shadow-soft)",
      }}
      className="fixed z-40 flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5"
    >
      {HIGHLIGHT_PRESETS.map((preset) => {
        const active = highlight.color === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            title={`${preset.label} highlight`}
            onClick={() => onChangeColor(preset.id)}
            className={`h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-125 ${
              active ? "ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-surface)]" : ""
            }`}
            style={{ backgroundColor: preset.dotHex }}
          />
        );
      })}

      <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

      {onEditInline && (
        <button
          type="button"
          title={hasNote ? "Edit text in box" : "Write in box"}
          onClick={onEditInline}
          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Pencil className="h-3 w-3 text-[var(--accent)]" />
          <span>{hasNote ? "Edit" : "Write"}</span>
        </button>
      )}

      <button
        type="button"
        title="Open in right pane"
        onClick={onOpenInPane}
        className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <NotebookPen className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        title="Remove highlight"
        onClick={onDelete}
        className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-red-500"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
