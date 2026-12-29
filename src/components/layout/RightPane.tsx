import { Highlighter, NotebookPen } from "lucide-react";
import { useAnnotationStore } from "../../stores/useAnnotationStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { DocumentNoteEditor } from "../notes/DocumentNoteEditor";
import { HighlightsPanel } from "../notes/HighlightsPanel";

export function RightPane() {
  const width = useWorkspaceStore((s) => s.rightPaneWidth);
  const rightPaneTab = useWorkspaceStore((s) => s.rightPaneTab);
  const setRightPaneTab = useWorkspaceStore((s) => s.setRightPaneTab);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isDocument = activeTab?.type === "document" && Boolean(activeTab.documentId);
  const docId = activeTab?.documentId ?? "";
  const highlightCount = useAnnotationStore(
    (s) => (docId ? s.highlightsByDoc[docId]?.length ?? 0 : 0),
  );

  return (
    <aside
      style={{ width, maxWidth: "40vw" }}
      className="flex h-full shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] p-2 select-none">
        <button
          type="button"
          onClick={() => setRightPaneTab("notes")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
            rightPaneTab === "notes"
              ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Notes</span>
        </button>

        <button
          type="button"
          onClick={() => setRightPaneTab("highlights")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
            rightPaneTab === "highlights"
              ? "bg-[var(--bg-canvas)] font-medium text-[var(--text-primary)] shadow-2xs"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <Highlighter className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Highlights</span>
          {isDocument && highlightCount > 0 && (
            <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.2 font-mono-metrics text-[10px] text-[var(--text-secondary)]">
              {highlightCount}
            </span>
          )}
        </button>
      </div>

      {isDocument ? (
        rightPaneTab === "notes" ? (
          <DocumentNoteEditor documentId={docId} />
        ) : (
          <HighlightsPanel documentId={docId} />
        )
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          {rightPaneTab === "notes" ? (
            <>
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--accent)]">
                <NotebookPen className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <h3 className="mb-1.5 text-sm font-medium text-[var(--text-primary)] font-serif-reader">
                Document Notes
              </h3>
              <p className="max-w-[240px] text-xs leading-relaxed text-[var(--text-muted)]">
                Open a book or paper to write Markdown notes, LaTeX equations, and{" "}
                <span className="font-mono-metrics text-[var(--text-secondary)]">
                  [[links]]
                </span>{" "}
                alongside your reading.
              </p>
            </>
          ) : (
            <>
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--accent)]">
                <Highlighter className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <h3 className="mb-1.5 text-sm font-medium text-[var(--text-primary)] font-serif-reader">
                Anchored Highlights
              </h3>
              <p className="max-w-[240px] text-xs leading-relaxed text-[var(--text-muted)]">
                Select passages or draw area boxes over figures and equations to attach
                dedicated notes here.
              </p>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
