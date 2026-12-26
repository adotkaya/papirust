import { useEffect, useState } from "react";
import { Copy, Loader2, Sparkles, X } from "lucide-react";
import {
  copyTextToClipboard,
  formatBibtex,
  formatPlainCitation,
} from "../../lib/citations";
import { useLibraryStore } from "../../stores/useLibraryStore";
import type { DocumentKind, DocumentStatus } from "../../types/library";
import { SelectDropdown } from "../ui/SelectDropdown";

export function DocumentInspectorModal() {
  const editingDocumentId = useLibraryStore((s) => s.editingDocumentId);
  const documents = useLibraryStore((s) => s.documents);
  const tags = useLibraryStore((s) => s.tags);
  const collections = useLibraryStore((s) => s.collections);
  const setEditingDocumentId = useLibraryStore((s) => s.setEditingDocumentId);
  const updateDocument = useLibraryStore((s) => s.updateDocument);
  const lookupPaperMetadata = useLibraryStore((s) => s.lookupPaperMetadata);
  const toggleDocumentTag = useLibraryStore((s) => s.toggleDocumentTag);
  const toggleDocumentCollection = useLibraryStore((s) => s.toggleDocumentCollection);

  const doc = documents.find((d) => d.id === editingDocumentId) ?? null;

  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState("");
  const [year, setYear] = useState("");
  const [venue, setVenue] = useState("");
  const [doi, setDoi] = useState("");
  const [arxivId, setArxivId] = useState("");
  const [kind, setKind] = useState<DocumentKind>("book");
  const [status, setStatus] = useState<DocumentStatus>("unread");
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!doc) return;
    setTitle(doc.title);
    setAuthors(doc.authors);
    setYear(doc.year ? String(doc.year) : "");
    setVenue(doc.venue ?? "");
    setDoi(doc.doi ?? "");
    setArxivId(doc.arxivId ?? "");
    setKind(doc.kind);
    setStatus(doc.status);
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        setEditingDocumentId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [doc, saving, setEditingDocumentId]);

  if (!doc) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedYear = year.trim() ? Number.parseInt(year.trim(), 10) : null;
      await updateDocument(doc.id, {
        title: title.trim() || doc.title,
        authors: authors.trim(),
        year: Number.isFinite(parsedYear) ? parsedYear : null,
        venue: venue.trim() || null,
        doi: doi.trim() || null,
        arxivId: arxivId.trim() || null,
        kind,
        status,
      });
      setEditingDocumentId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleLookup = async () => {
    setFetching(true);
    try {
      const updated = await lookupPaperMetadata(
        doc.id,
        doi.trim() || null,
        arxivId.trim() || null,
      );
      if (updated) {
        setTitle(updated.title);
        setAuthors(updated.authors);
        setYear(updated.year ? String(updated.year) : "");
        setVenue(updated.venue ?? "");
        setKind(updated.kind);
      }
    } finally {
      setFetching(false);
    }
  };

  return (
    <div
      onClick={() => setEditingDocumentId(null)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "var(--shadow-soft)" }}
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] font-serif-reader">
            Document Metadata & Organization
          </h2>
          <button
            type="button"
            onClick={() => setEditingDocumentId(null)}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
              Title
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Authors
              </label>
              <input
                value={authors}
                onChange={(e) => setAuthors(e.target.value)}
                placeholder="Author One, Author Two"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Year
              </label>
              <input
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2025"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono-metrics text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Kind
              </label>
              <SelectDropdown<DocumentKind>
                value={kind}
                onChange={setKind}
                ariaLabel="Document kind"
                options={[
                  { value: "book", label: "Book" },
                  { value: "paper", label: "Paper" },
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Status
              </label>
              <SelectDropdown<DocumentStatus>
                value={status}
                onChange={setStatus}
                ariaLabel="Reading status"
                options={[
                  { value: "unread", label: "Unread" },
                  { value: "reading", label: "Reading" },
                  { value: "finished", label: "Finished" },
                  { value: "archived", label: "Archived" },
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Venue / Publisher
              </label>
              <input
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="NeurIPS, O'Reilly..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Paper Identifiers (DOI / arXiv)
              </span>
              <button
                type="button"
                disabled={fetching || (!doi.trim() && !arxivId.trim())}
                onClick={handleLookup}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {fetching ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                <span>Fetch Metadata</span>
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                value={doi}
                onChange={(e) => setDoi(e.target.value)}
                placeholder="DOI (e.g. 10.1145/...)"
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono-metrics text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <input
                value={arxivId}
                onChange={(e) => setArxivId(e.target.value)}
                placeholder="arXiv ID (e.g. 1706.03762)"
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono-metrics text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          {tags.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const attached = doc.tags.some((t) => t.id === tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => void toggleDocumentTag(doc.id, tag.id, !attached)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                        attached
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: tag.color ?? "var(--accent)" }}
                      />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {collections.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Collections
              </div>
              <div className="flex flex-wrap gap-1.5">
                {collections.map((col) => {
                  const attached = doc.collectionIds.includes(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() =>
                        void toggleDocumentCollection(doc.id, col.id, !attached)
                      }
                      className={`rounded-md border px-2.5 py-1 text-[11px] transition-colors ${
                        attached
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      {col.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-2.5 text-[11px] font-mono-metrics text-[var(--text-muted)]">
            <div className="truncate" title={doc.filePath}>
              Path: {doc.filePath}
            </div>
            <div className="mt-1 flex flex-wrap gap-3">
              <span>Format: {doc.format.toUpperCase()}</span>
              <span>Pages: {doc.pageCount}</span>
              <span>SHA-256: {doc.contentHash.slice(0, 12)}…</span>
              <span>{doc.fileExists ? "On disk" : "Missing"}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(formatBibtex(doc)).then((ok) => {
                    useLibraryStore
                      .getState()
                      .showToast(ok ? "Copied BibTeX to clipboard" : "Could not copy BibTeX");
                  });
                }}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <Copy className="h-3 w-3" />
                <span>Copy BibTeX</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(formatPlainCitation(doc)).then((ok) => {
                    useLibraryStore
                      .getState()
                      .showToast(ok ? "Copied citation to clipboard" : "Could not copy citation");
                  });
                }}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <Copy className="h-3 w-3" />
                <span>Copy Citation</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingDocumentId(null)}
                className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
