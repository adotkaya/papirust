import { useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ArrowUpRight, ChevronLeft, ChevronRight, Pin, X, ZoomIn, ZoomOut } from "lucide-react";
import type { ReaderSurface } from "../../../types/reader";
import { PdfPageCanvas } from "./PdfPageCanvas";

interface PdfSplitPeekProps {
  docId: string;
  pdf: PDFDocumentProxy;
  pinnedPage: number;
  totalPages: number;
  surface: ReaderSurface;
  appTheme: "papyrus" | "obsidian";
  isActive?: boolean;
  onChangePage: (page: number) => void;
  onJumpMain: (page: number) => void;
  onClose: () => void;
}

export function PdfSplitPeek({
  docId,
  pdf,
  pinnedPage,
  totalPages,
  surface,
  appTheme,
  isActive = true,
  onChangePage,
  onJumpMain,
  onClose,
}: PdfSplitPeekProps) {
  const [peekScale, setPeekScale] = useState(0.85);

  return (
    <div className="flex h-[38%] min-h-[200px] shrink-0 flex-col border-t-2 border-[var(--accent)]/45 bg-[var(--bg-surface)]">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 text-xs select-none">
        <div className="flex items-center gap-2">
          <Pin className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="font-medium text-[var(--text-primary)]">
            Pinned Reference
          </span>
          <div className="flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1 py-0.5">
            <button
              type="button"
              disabled={pinnedPage <= 1}
              onClick={() => onChangePage(Math.max(1, pinnedPage - 1))}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono-metrics text-[11px] text-[var(--text-primary)]">
              p.{pinnedPage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={pinnedPage >= totalPages}
              onClick={() => onChangePage(Math.min(totalPages, pinnedPage + 1))}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Zoom out peek"
            onClick={() => setPeekScale((s) => Math.max(0.45, Number((s - 0.1).toFixed(2))))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono-metrics text-[11px] text-[var(--text-muted)]">
            {Math.round(peekScale * 100)}%
          </span>
          <button
            type="button"
            title="Zoom in peek"
            onClick={() => setPeekScale((s) => Math.min(2.0, Number((s + 0.1).toFixed(2))))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Jump main view to this page"
            onClick={() => onJumpMain(pinnedPage)}
            className="ml-1 flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowUpRight className="h-3 w-3" />
            <span>Go to page</span>
          </button>
          <button
            type="button"
            title="Unpin reference"
            onClick={onClose}
            className="ml-1 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 justify-center overflow-auto bg-[var(--bg-canvas)]/60 p-4">
        <PdfPageCanvas
          docId={docId}
          pdf={pdf}
          pageNumber={pinnedPage}
          scale={peekScale}
          marginCrop={false}
          surface={surface}
          appTheme={appTheme}
          isActive={isActive}
        />
      </div>
    </div>
  );
}
