import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { Pin } from "lucide-react";
import { pdfDocRegistry } from "../../../lib/pdfWorker";
import {
  PDF_PRIORITY_BACKGROUND,
  PdfQueueCancelledError,
  pdfRenderQueue,
} from "../../../lib/pdfRenderQueue";
import { useReaderStore } from "../../../stores/useReaderStore";

function ThumbnailItem({
  pdf,
  pageNumber,
  active,
  pinned,
  onSelect,
  onPin,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  pinned: boolean;
  onSelect: () => void;
  onPin: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderedRef = useRef(false);
  const [inView, setInView] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    renderedRef.current = false;
  }, [pageNumber, pdf]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const nextInView = entries.some((e) => e.isIntersecting);
        setInView(nextInView);
      },
      { rootMargin: "80px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || renderedRef.current) return;
    let cancelled = false;
    let retryTimer: number | null = null;
    let task: RenderTask | null = null;

    const handle = pdfRenderQueue.enqueue({
      priority: PDF_PRIORITY_BACKGROUND,
      preemptible: true,
      run: async (signal) => {
        if (cancelled || signal.aborted || renderedRef.current) return;
        let page: PDFPageProxy | null = null;
        try {
          page = await pdf.getPage(pageNumber);
          if (cancelled || signal.aborted) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = 148;
          const scale = targetWidth / baseViewport.width;
          const viewport = page.getViewport({ scale });

          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          task = page.render({ canvas, canvasContext: ctx, viewport });
          const onAbort = () => task?.cancel();
          signal.addEventListener("abort", onAbort, { once: true });
          try {
            await task.promise;
          } finally {
            signal.removeEventListener("abort", onAbort);
          }

          if (!cancelled && !signal.aborted) {
            renderedRef.current = true;
          }
        } finally {
          page?.cleanup();
        }
      },
    });

    void handle.promise.catch((err) => {
      if (cancelled || renderedRef.current) return;
      if (
        err instanceof PdfQueueCancelledError ||
        (err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException")
      ) {
        // Preempted while still in view: re-queue after current page finishes.
        retryTimer = window.setTimeout(() => {
          if (!cancelled && !renderedRef.current) {
            setRetryNonce((n) => n + 1);
          }
        }, 120);
      }
    });

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      handle.cancel();
      task?.cancel();
    };
  }, [inView, pageNumber, pdf, retryNonce]);

  return (
    <div
      ref={containerRef}
      onClick={onSelect}
      className={`group relative flex cursor-pointer flex-col items-center rounded-lg border p-2 transition-colors ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 hover:border-[var(--border-strong)]"
      }`}
    >
      <button
        type="button"
        title="Pin to Split Peek"
        onClick={(e) => {
          e.stopPropagation();
          onPin();
        }}
        className={`absolute right-2 top-2 z-10 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)]/90 p-1 transition-opacity ${
          pinned
            ? "text-[var(--accent)] opacity-100"
            : "text-[var(--text-secondary)] opacity-0 hover:text-[var(--text-primary)] group-hover:opacity-100"
        }`}
      >
        <Pin className="h-3 w-3" />
      </button>

      <canvas
        ref={canvasRef}
        className="min-h-[160px] w-[148px] rounded-2xs bg-white shadow-xs"
      />
      <span className="mt-1.5 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
        {pageNumber}
      </span>
    </div>
  );
}

export function PdfThumbnails({ docId }: { docId: string }) {
  const session = useReaderStore((s) => s.sessions[docId]);
  const pushJumpHistory = useReaderStore((s) => s.pushJumpHistory);
  const requestJump = useReaderStore((s) => s.requestJump);
  const setPinnedPage = useReaderStore((s) => s.setPinnedPage);

  const pdf = pdfDocRegistry.get(docId);
  const totalPages = session?.totalPages ?? pdf?.numPages ?? 0;
  const currentPage = session?.currentPage ?? 1;
  const pinnedPage = session?.pinnedPage ?? null;

  if (!pdf || totalPages === 0) {
    return (
      <div className="p-4 text-center text-xs text-[var(--text-muted)]">
        Loading page thumbnails...
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
        <ThumbnailItem
          key={pageNum}
          pdf={pdf}
          pageNumber={pageNum}
          active={currentPage === pageNum}
          pinned={pinnedPage === pageNum}
          onSelect={() => {
            pushJumpHistory(docId, {
              page: currentPage,
              label: `Page ${currentPage}`,
            });
            requestJump(docId, { page: pageNum });
          }}
          onPin={() => setPinnedPage(docId, pinnedPage === pageNum ? null : pageNum)}
        />
      ))}
    </div>
  );
}
