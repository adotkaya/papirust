import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { ArrowUpRight, Download, Trash2 } from "lucide-react";
import {
  EMPTY_HIGHLIGHTS,
  useAnnotationStore,
} from "../../stores/useAnnotationStore";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useReaderStore } from "../../stores/useReaderStore";
import {
  getHighlightPreset,
  HIGHLIGHT_PRESETS,
  type EpubHighlightLocation,
  type HighlightColor,
  type HighlightItem,
} from "../../types/annotations";

function HighlightCard({
  hl,
  format,
  focused,
  onJump,
}: {
  hl: HighlightItem;
  format: "pdf" | "epub";
  focused: boolean;
  onJump: () => void;
}) {
  const editHighlight = useAnnotationStore((s) => s.editHighlight);
  const removeHighlight = useAnnotationStore((s) => s.removeHighlight);

  const [editingNote, setEditingNote] = useState(focused && !hl.noteMd);
  const [noteDraft, setNoteDraft] = useState(hl.noteMd);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNoteDraft(hl.noteMd);
  }, [hl.noteMd]);

  useEffect(() => {
    if (focused) {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      if (!hl.noteMd) {
        setEditingNote(true);
      }
    }
  }, [focused, hl.noteMd]);

  const preset = getHighlightPreset(hl.color);
  const locLabel = hl.pageNumber
    ? format === "epub"
      ? `Ch ${hl.pageNumber}`
      : `p. ${hl.pageNumber}`
    : "Note";

  const commitNote = () => {
    setEditingNote(false);
    if (noteDraft !== hl.noteMd) {
      void editHighlight(hl.documentId, hl.id, { noteMd: noteDraft });
    }
  };

  return (
    <div
      ref={cardRef}
      className={`group rounded-lg border bg-[var(--bg-canvas)]/70 p-2.5 text-xs transition-colors ${
        focused
          ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/40"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onJump}
          title="Jump to passage in document"
          className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)]"
        >
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: preset.dotHex }}
          />
          <span className="font-mono-metrics">{locLabel}</span>
          <span className="text-[var(--text-muted)]">· {preset.label}</span>
          {hl.kind === "area" && (
            <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[9px] uppercase text-[var(--text-muted)]">
              Box
            </span>
          )}
          <ArrowUpRight className="h-3 w-3 opacity-60" />
        </button>

        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          {HIGHLIGHT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.label}
              onClick={() =>
                void editHighlight(hl.documentId, hl.id, {
                  color: p.id as HighlightColor,
                })
              }
              className={`h-2.5 w-2.5 rounded-full ${
                hl.color === p.id ? "ring-1 ring-[var(--text-primary)]" : "opacity-65 hover:opacity-100"
              }`}
              style={{ backgroundColor: p.dotHex }}
            />
          ))}
          <button
            type="button"
            title="Delete highlight"
            onClick={() => void removeHighlight(hl.documentId, hl.id)}
            className="ml-1 rounded p-0.5 text-[var(--text-muted)] hover:text-red-500"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {hl.quoteText && (
        <blockquote
          onClick={onJump}
          style={{ borderLeftColor: preset.dotHex }}
          className="mb-2 cursor-pointer border-l-2 pl-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)] italic"
        >
          {hl.quoteText}
        </blockquote>
      )}

      {editingNote ? (
        <div className="space-y-1.5">
          <textarea
            autoFocus
            rows={3}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            placeholder="Add a note for this highlight (Markdown & $LaTeX$ supported)..."
            className="w-full resize-y rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commitNote();
              }}
              className="rounded bg-[var(--accent)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--accent-fg)]"
            >
              Done
            </button>
          </div>
        </div>
      ) : hl.noteMd ? (
        <div
          onClick={() => setEditingNote(true)}
          className="markdown-preview cursor-text rounded bg-[var(--bg-surface)]/70 p-2 text-[11px]"
        >
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeKatex]}
          >
            {hl.noteMd}
          </ReactMarkdown>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditingNote(true)}
          className="w-full rounded border border-dashed border-[var(--border-subtle)] py-1 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
        >
          + Add note to highlight
        </button>
      )}
    </div>
  );
}

export function HighlightsPanel({ documentId }: { documentId: string }) {
  const doc = useLibraryStore((s) => s.documents.find((d) => d.id === documentId));
  const highlights =
    useAnnotationStore((s) => s.highlightsByDoc[documentId]) ?? EMPTY_HIGHLIGHTS;
  const focusedHighlightId = useAnnotationStore((s) => s.focusedHighlightId);
  const colorFilter = useAnnotationStore((s) => s.colorFilter);
  const setColorFilter = useAnnotationStore((s) => s.setColorFilter);
  const setFocusedHighlightId = useAnnotationStore((s) => s.setFocusedHighlightId);
  const exportMarkdownDialog = useAnnotationStore((s) => s.exportMarkdownDialog);
  const requestJump = useReaderStore((s) => s.requestJump);

  const filtered =
    colorFilter === "all"
      ? highlights
      : highlights.filter((h) => h.color === colorFilter);

  const jumpToHighlight = (hl: HighlightItem) => {
    setFocusedHighlightId(hl.id);
    if (doc?.format === "epub") {
      try {
        const loc = JSON.parse(hl.locationJson) as EpubHighlightLocation;
        requestJump(documentId, { spineIndex: loc.spineIndex, scrollRatio: 0 });
      } catch {
        if (hl.pageNumber) {
          requestJump(documentId, { spineIndex: hl.pageNumber - 1, scrollRatio: 0 });
        }
      }
    } else if (hl.pageNumber) {
      requestJump(documentId, { page: hl.pageNumber });
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-2.5 text-[11px] select-none">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setColorFilter("all")}
            className={`rounded px-2 py-0.5 ${
              colorFilter === "all"
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            All ({highlights.length})
          </button>
          {HIGHLIGHT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.label}
              onClick={() =>
                setColorFilter(colorFilter === p.id ? "all" : p.id)
              }
              className={`h-3.5 w-3.5 rounded-full transition-transform ${
                colorFilter === p.id
                  ? "scale-125 ring-1 ring-[var(--text-primary)]"
                  : "opacity-70 hover:opacity-100"
              }`}
              style={{ backgroundColor: p.dotHex }}
            />
          ))}
        </div>

        <button
          type="button"
          title="Export notes & highlights as .md"
          onClick={() =>
            void exportMarkdownDialog(documentId, doc?.title ?? "highlights")
          }
          className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <Download className="h-3 w-3" />
          <span>.md</span>
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-[var(--text-muted)]">
            <p className="max-w-[220px] leading-relaxed">
              Select text in a book or paper—or use the PDF box-highlight tool—to
              create anchored highlights and notes here.
            </p>
          </div>
        ) : (
          filtered.map((hl) => (
            <HighlightCard
              key={hl.id}
              hl={hl}
              format={doc?.format ?? "pdf"}
              focused={focusedHighlightId === hl.id}
              onJump={() => jumpToHighlight(hl)}
            />
          ))
        )}
      </div>
    </div>
  );
}
