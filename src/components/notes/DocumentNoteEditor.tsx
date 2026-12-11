import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { ArrowUpRight, Download, Eye, Link2, Pencil, SplitSquareHorizontal } from "lucide-react";
import { useAnnotationStore } from "../../stores/useAnnotationStore";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

type NoteViewMode = "edit" | "split" | "preview";

function preprocessWikiLinks(md: string): string {
  return md.replace(/\[\[([^\[\]]+)\]\]/g, (_match, rawTitle: string) => {
    const clean = rawTitle.trim();
    return `[${clean}](#papirust-link-${encodeURIComponent(clean)})`;
  });
}

export function DocumentNoteEditor({ documentId }: { documentId: string }) {
  const doc = useLibraryStore((s) => s.documents.find((d) => d.id === documentId));
  const documents = useLibraryStore((s) => s.documents);
  const note = useAnnotationStore((s) => s.notesByDoc[documentId]);
  const saveNote = useAnnotationStore((s) => s.saveNote);
  const exportMarkdownDialog = useAnnotationStore((s) => s.exportMarkdownDialog);
  const openTab = useWorkspaceStore((s) => s.openTab);

  const [mode, setMode] = useState<NoteViewMode>("edit");
  const [draft, setDraft] = useState("");
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [wikiQuery, setWikiQuery] = useState<string | null>(null);
  const [wikiStartIdx, setWikiStartIdx] = useState<number>(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<number | null>(null);
  const hydratedDocRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const latestDraftRef = useRef("");
  const saveSeqRef = useRef(0);
  const activeDocIdRef = useRef(documentId);
  activeDocIdRef.current = documentId;

  useEffect(() => {
    // Flush any pending save for the previous document before switching.
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      if (hydratedDocRef.current && dirtyRef.current) {
        void saveNote(hydratedDocRef.current, latestDraftRef.current);
      }
    }
    hydratedDocRef.current = null;
    dirtyRef.current = false;
    const initial = note?.contentMd ?? "";
    latestDraftRef.current = initial;
    setDraft(initial);
    if (note !== undefined) {
      hydratedDocRef.current = documentId;
    }
    setSaveState("saved");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId]);

  useEffect(() => {
    if (
      note !== undefined &&
      hydratedDocRef.current !== documentId &&
      !dirtyRef.current
    ) {
      hydratedDocRef.current = documentId;
      latestDraftRef.current = note.contentMd;
      setDraft(note.contentMd);
      setSaveState("saved");
    }
  }, [documentId, note]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        if (dirtyRef.current) {
          void saveNote(activeDocIdRef.current, latestDraftRef.current);
        }
      }
    };
  }, [saveNote]);

  const scheduleSave = (nextContent: string) => {
    dirtyRef.current = true;
    latestDraftRef.current = nextContent;
    setSaveState("saving");
    if (timerRef.current) window.clearTimeout(timerRef.current);
    const seq = ++saveSeqRef.current;
    const targetDocId = documentId;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void saveNote(targetDocId, nextContent).then(() => {
        if (saveSeqRef.current === seq) {
          dirtyRef.current = false;
          setSaveState("saved");
        }
      });
    }, 500);
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setDraft(val);
    scheduleSave(val);

    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const openIdx = beforeCursor.lastIndexOf("[[");
    const closeIdx = beforeCursor.lastIndexOf("]]");
    if (openIdx !== -1 && openIdx > closeIdx) {
      const q = beforeCursor.slice(openIdx + 2);
      if (!q.includes("\n")) {
        setWikiStartIdx(openIdx);
        setWikiQuery(q);
        return;
      }
    }
    setWikiQuery(null);
  };

  const wikiCandidates = useMemo(() => {
    if (wikiQuery === null) return [];
    const q = wikiQuery.trim().toLowerCase();
    return documents
      .filter((d) => d.id !== documentId)
      .filter((d) => !q || d.title.toLowerCase().includes(q))
      .slice(0, 6);
  }, [documentId, documents, wikiQuery]);

  const insertWikiLink = (targetTitle: string) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? draft.length;
    const before = draft.slice(0, wikiStartIdx);
    const after = draft.slice(cursor);
    const inserted = `[[${targetTitle}]]`;
    const next = `${before}${inserted}${after}`;
    setDraft(next);
    setWikiQuery(null);
    scheduleSave(next);
    requestAnimationFrame(() => {
      if (el) {
        const pos = before.length + inserted.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const openDocumentByTitle = (title: string) => {
    const target = documents.find(
      (d) => d.title.toLowerCase() === title.trim().toLowerCase(),
    );
    if (!target) return;
    openTab({
      id: `doc-${target.id}`,
      type: "document",
      title: target.title,
      closable: true,
      documentId: target.id,
      format: target.format,
    });
  };

  const outgoing = note?.outgoingLinks ?? [];
  const backlinks = note?.backlinks ?? [];
  const processedMd = useMemo(() => preprocessWikiLinks(draft), [draft]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-2.5 text-[11px] select-none">
        <div className="flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
          <button
            type="button"
            title="Edit Markdown"
            onClick={() => setMode("edit")}
            className={`flex items-center gap-1 rounded px-2 py-0.5 ${
              mode === "edit"
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Pencil className="h-3 w-3" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            title="Split view"
            onClick={() => setMode("split")}
            className={`flex items-center gap-1 rounded px-2 py-0.5 ${
              mode === "split"
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <SplitSquareHorizontal className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Preview Markdown & LaTeX"
            onClick={() => setMode("preview")}
            className={`flex items-center gap-1 rounded px-2 py-0.5 ${
              mode === "preview"
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>Preview</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono-metrics text-[10px] text-[var(--text-muted)]">
            {saveState === "saving" ? "Saving..." : "Saved"}
          </span>
          <button
            type="button"
            title="Export notes & highlights as .md"
            onClick={() =>
              void exportMarkdownDialog(documentId, doc?.title ?? "notes")
            }
            className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3 w-3" />
            <span>.md</span>
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {(mode === "edit" || mode === "split") && (
          <div
            className={`relative flex flex-col ${
              mode === "split" ? "h-1/2 border-b border-[var(--border-subtle)]" : "flex-1"
            }`}
          >
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={handleChange}
              placeholder="Write Markdown notes, $LaTeX$ math, or [[Link another book or paper]]..."
              className="h-full w-full resize-none bg-[var(--bg-canvas)]/55 p-3.5 font-mono-metrics text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />

            {wikiQuery !== null && wikiCandidates.length > 0 && (
              <div
                style={{ boxShadow: "var(--shadow-soft)" }}
                className="absolute bottom-2 left-2 right-2 z-20 max-h-44 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1"
              >
                <div className="px-2 py-1 text-[10px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                  Link Document
                </div>
                {wikiCandidates.map((cand) => (
                  <button
                    key={cand.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertWikiLink(cand.title);
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  >
                    <span className="truncate">{cand.title}</span>
                    <span className="ml-2 shrink-0 font-mono-metrics text-[10px] uppercase text-[var(--text-muted)]">
                      {cand.kind}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {(mode === "preview" || mode === "split") && (
          <div
            className={`overflow-y-auto bg-[var(--bg-canvas)]/35 p-4 ${
              mode === "split" ? "h-1/2" : "flex-1"
            }`}
          >
            {draft.trim() ? (
              <div className="markdown-preview">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                  components={{
                    a: ({ href, children }) => {
                      if (href?.startsWith("#papirust-link-")) {
                        const targetTitle = decodeURIComponent(
                          href.replace("#papirust-link-", ""),
                        );
                        return (
                          <button
                            type="button"
                            onClick={() => openDocumentByTitle(targetTitle)}
                            className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent)] hover:underline"
                          >
                            <span>{children}</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        );
                      }
                      return (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--accent)] underline"
                        >
                          {children}
                        </a>
                      );
                    },
                  }}
                >
                  {processedMd}
                </ReactMarkdown>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                Nothing written yet. Switch to Edit to start taking notes.
              </div>
            )}
          </div>
        )}
      </div>

      {(outgoing.length > 0 || backlinks.length > 0) && (
        <div className="shrink-0 space-y-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[11px]">
          {outgoing.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="flex items-center gap-1 text-[var(--text-muted)]">
                <Link2 className="h-3 w-3" />
                <span>Links:</span>
              </span>
              {outgoing.map((link) => (
                <button
                  key={link.documentId}
                  type="button"
                  onClick={() => openDocumentByTitle(link.title)}
                  className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--accent)] hover:underline"
                >
                  {link.title}
                </button>
              ))}
            </div>
          )}
          {backlinks.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[var(--text-muted)]">Referenced by:</span>
              {backlinks.map((link) => (
                <button
                  key={link.documentId}
                  type="button"
                  onClick={() => openDocumentByTitle(link.title)}
                  className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--accent)]"
                >
                  {link.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
