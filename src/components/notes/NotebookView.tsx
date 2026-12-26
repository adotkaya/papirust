import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { ArrowUpRight, Highlighter, RefreshCw, Search, Trash2 } from "lucide-react";
import { listAllHighlights } from "../../lib/tauri";
import { useAnnotationStore } from "../../stores/useAnnotationStore";
import { useReaderStore } from "../../stores/useReaderStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  getHighlightPreset,
  HIGHLIGHT_PRESETS,
  type EpubHighlightLocation,
  type GlobalHighlightItem,
  type HighlightColor,
} from "../../types/annotations";

export function NotebookView({ isActive = true }: { isActive?: boolean }) {
  const openTab = useWorkspaceStore((s) => s.openTab);
  const requestJump = useReaderStore((s) => s.requestJump);
  const setFocusedHighlightId = useAnnotationStore((s) => s.setFocusedHighlightId);
  const removeHighlight = useAnnotationStore((s) => s.removeHighlight);

  const [items, setItems] = useState<GlobalHighlightItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "book" | "paper">("all");
  const [colorFilter, setColorFilter] = useState<HighlightColor | "all">("all");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listAllHighlights();
      setItems(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isActive) {
      void reload();
    }
  }, [isActive, reload]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== "all" && item.documentKind !== kindFilter) return false;
      if (colorFilter !== "all" && item.color !== colorFilter) return false;
      if (q) {
        const hay = `${item.documentTitle} ${item.quoteText} ${item.noteMd}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [colorFilter, items, kindFilter, query]);

  const jumpToItem = (item: GlobalHighlightItem) => {
    setFocusedHighlightId(item.id);
    openTab({
      id: `doc-${item.documentId}`,
      type: "document",
      title: item.documentTitle,
      closable: true,
      documentId: item.documentId,
      format: item.documentFormat === "epub" ? "epub" : "pdf",
    });

    if (item.documentFormat === "epub") {
      try {
        const loc = JSON.parse(item.locationJson) as EpubHighlightLocation;
        requestJump(item.documentId, { spineIndex: loc.spineIndex, scrollRatio: 0 });
      } catch {
        if (item.pageNumber) {
          requestJump(item.documentId, { spineIndex: item.pageNumber - 1, scrollRatio: 0 });
        }
      }
    } else if (item.pageNumber) {
      requestJump(item.documentId, { page: item.pageNumber });
    }
  };

  const handleDelete = async (item: GlobalHighlightItem) => {
    await removeHighlight(item.documentId, item.id);
    setItems((prev) => prev.filter((x) => x.id !== item.id));
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] px-8 py-7">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-serif-reader">
              Highlights &amp; Notes Inbox
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Every highlight and note across all books and papers in one searchable view.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter highlights, notes, titles..."
                className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
              {(["all", "book", "paper"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                    kindFilter === k
                      ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {k === "all" ? "All" : `${k}s`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5">
              <button
                type="button"
                onClick={() => setColorFilter("all")}
                className={`rounded px-1.5 py-0.5 text-[11px] ${
                  colorFilter === "all"
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                All
              </button>
              {HIGHLIGHT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.label}
                  onClick={() =>
                    setColorFilter(colorFilter === p.id ? "all" : p.id)
                  }
                  className={`h-3 w-3 rounded-full transition-transform ${
                    colorFilter === p.id
                      ? "scale-125 ring-1 ring-[var(--text-primary)]"
                      : "opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: p.dotHex }}
                />
              ))}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void reload()}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/30 p-12 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--accent)]">
              <Highlighter className="h-5 w-5" strokeWidth={1.6} />
            </div>
            <p className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              {items.length === 0
                ? "No highlights or notes yet"
                : "No matching highlights"}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[var(--text-muted)]">
              {items.length === 0
                ? "Select text or draw an area box while reading to collect highlights and notes here."
                : "Try clearing your search or color filter."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filtered.map((item) => {
              const preset = getHighlightPreset(item.color);
              const locLabel = item.pageNumber
                ? item.documentFormat === "epub"
                  ? `Ch ${item.pageNumber}`
                  : `p. ${item.pageNumber}`
                : "Note";
              return (
                <article
                  key={item.id}
                  className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs transition-colors hover:border-[var(--border-strong)]"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => jumpToItem(item)}
                        className="flex min-w-0 items-center gap-1.5 text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] font-serif-reader"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: preset.dotHex }}
                        />
                        <span className="truncate">{item.documentTitle}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono-metrics text-[10px] text-[var(--text-muted)]">
                          {locLabel}
                        </span>
                        <button
                          type="button"
                          title="Delete highlight"
                          onClick={() => void handleDelete(item)}
                          className="rounded p-1 text-[var(--text-muted)] opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {item.quoteText && (
                      <blockquote
                        onClick={() => jumpToItem(item)}
                        style={{ borderLeftColor: preset.dotHex }}
                        className="mb-2.5 cursor-pointer border-l-2 pl-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)] italic"
                      >
                        {item.quoteText}
                      </blockquote>
                    )}

                    {item.noteMd.trim() && (
                      <div className="markdown-preview rounded-lg bg-[var(--bg-canvas)]/70 p-2.5 text-[11px]">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm, remarkMath]}
                          rehypePlugins={[rehypeKatex]}
                        >
                          {item.noteMd}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
