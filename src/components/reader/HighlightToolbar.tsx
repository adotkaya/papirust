import { useEffect } from "react";
import { NotebookPen } from "lucide-react";
import { HIGHLIGHT_PRESETS, type HighlightColor } from "../../types/annotations";

interface HighlightToolbarProps {
  x: number;
  y: number;
  onSelectColor: (color: HighlightColor, openNote: boolean) => void;
  onClose: () => void;
}

export function HighlightToolbar({
  x,
  y,
  onSelectColor,
  onClose,
}: HighlightToolbarProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-highlight-toolbar]")) {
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

  const left = Math.max(12, Math.min(window.innerWidth - 230, x - 105));
  const top = Math.max(52, y - 46);

  return (
    <div
      data-highlight-toolbar
      style={{
        left: `${left}px`,
        top: `${top}px`,
        boxShadow: "var(--shadow-soft)",
      }}
      className="fixed z-40 flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5"
    >
      {HIGHLIGHT_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          title={`${preset.label} highlight`}
          onClick={() => onSelectColor(preset.id, false)}
          className="h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-125"
          style={{ backgroundColor: preset.dotHex }}
        />
      ))}

      <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

      <button
        type="button"
        title="Highlight & add note"
        onClick={() => onSelectColor("amber", true)}
        className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        <NotebookPen className="h-3 w-3 text-[var(--accent)]" />
        <span>Note</span>
      </button>
    </div>
  );
}
