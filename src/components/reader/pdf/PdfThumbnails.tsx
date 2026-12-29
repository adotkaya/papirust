import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { Pin } from "lucide-react";
import { pdfDocRegistry } from "../../../lib/pdfWorker";
import {
  getCachedPdfThumbnail,
  PDF_PRIORITY_BACKGROUND,
  PdfQueueCancelledError,
  pdfRenderQueue,
  setCachedPdfThumbnail,
  subscribePdfThumbnail,
} from "../../../lib/pdfRenderQueue";
import { useReaderStore } from "../../../stores/useReaderStore";

const ThumbnailItem = memo(function ThumbnailItem({
  docId,
  pdf,
  pageNumber,
  inView,
  active,
  pinned,
  registerNode,
  onSelect,
  onPin,
}: {
  docId: string;
  pdf: PDFDocumentProxy;
  pageNumber: number;
  inView: boolean;
  active: boolean;
  pinned: boolean;
  registerNode: (pageNumber: number, el: HTMLDivElement | null) => void;
  onSelect: () => void;
  onPin: () => void;
}) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(
    () => getCachedPdfThumbnail(docId, pageNumber) ?? null,
  );
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    setThumbSrc(getCachedPdfThumbnail(docId, pageNumber) ?? null);
    return subscribePdfThumbnail(docId, pageNumber, (url) => {
      setThumbSrc(url);
    });
  }, [docId, pageNumber]);

  useEffect(() => {
    if (!inView || thumbSrc) return;
    let cancelled = false;
    let retryTimer: number | null = null;
    let task: RenderTask | null = null;

    const handle = pdfRenderQueue.enqueue({
      priority: PDF_PRIORITY_BACKGROUND,
      preemptible: true,
      run: async (signal) => {
        if (cancelled || signal.aborted || getCachedPdfThumbnail(docId, pageNumber)) {
          return;
        }
        let page: PDFPageProxy | null = null;
        try {
          page = await pdf.getPage(pageNumber);
          if (cancelled || signal.aborted) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = 148;
          const scale = targetWidth / baseViewport.width;
          const viewport = page.getViewport({ scale });

          const offscreen = document.createElement("canvas");
          offscreen.width = Math.floor(viewport.width);
          offscreen.height = Math.floor(viewport.height);
          const ctx = offscreen.getContext("2d");
          if (!ctx) return;

          task = page.render({ canvas: offscreen, canvasContext: ctx, viewport });
          const onAbort = () => task?.cancel();
          signal.addEventListener("abort", onAbort, { once: true });
          try {
            await task.promise;
          } finally {
            signal.removeEventListener("abort", onAbort);
          }

          if (!cancelled && !signal.aborted) {
            const dataUrl = offscreen.toDataURL("image/jpeg", 0.72);
            setCachedPdfThumbnail(docId, pageNumber, dataUrl);
          }
          offscreen.width = 0;
          offscreen.height = 0;
        } finally {
          page?.cleanup();
        }
      },
    });

    void handle.promise.catch((err) => {
      if (cancelled || getCachedPdfThumbnail(docId, pageNumber)) return;
      if (
        err instanceof PdfQueueCancelledError ||
        (err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException")
      ) {
        // Preempted while still in view: re-queue after current page finishes.
        retryTimer = window.setTimeout(() => {
          if (!cancelled && !getCachedPdfThumbnail(docId, pageNumber)) {
            setRetryNonce((n) => n + 1);
          }
        }, 600);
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
  }, [docId, inView, pageNumber, pdf, retryNonce, thumbSrc]);

  return (
    <div
      data-thumb-page={pageNumber}
      ref={(el) => registerNode(pageNumber, el)}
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

      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt={`Page ${pageNumber}`}
          className="w-[148px] rounded-2xs bg-white shadow-xs"
        />
      ) : (
        <div className="h-[190px] w-[148px] rounded-2xs bg-[var(--bg-surface)]/80 shadow-xs" />
      )}
      <span className="mt-1.5 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
        {pageNumber}
      </span>
    </div>
  );
});

export function PdfThumbnails({ docId }: { docId: string }) {
  const session = useReaderStore((s) => s.sessions[docId]);
  const pushJumpHistory = useReaderStore((s) => s.pushJumpHistory);
  const requestJump = useReaderStore((s) => s.requestJump);
  const setPinnedPage = useReaderStore((s) => s.setPinnedPage);

  const pdf = pdfDocRegistry.get(docId);
  const totalPages = session?.totalPages ?? pdf?.numPages ?? 0;
  const currentPage = session?.currentPage ?? 1;
  const pinnedPage = session?.pinnedPage ?? null;

  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set());
  const itemNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          let next: Set<number> | null = null;
          for (const entry of entries) {
            const attr = entry.target.getAttribute("data-thumb-page");
            if (!attr) continue;
            const pageNum = Number.parseInt(attr, 10);
            if (!Number.isFinite(pageNum)) continue;
            if (entry.isIntersecting) {
              if (!prev.has(pageNum)) {
                next ??= new Set(prev);
                next.add(pageNum);
              }
            } else if (prev.has(pageNum)) {
              next ??= new Set(prev);
              next.delete(pageNum);
            }
          }
          return next ?? prev;
        });
      },
      { rootMargin: "120px" },
    );
    observerRef.current = observer;
    for (const el of itemNodesRef.current.values()) {
      observer.observe(el);
    }
    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [docId, totalPages]);

  const registerNode = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    const prevEl = itemNodesRef.current.get(pageNum);
    if (prevEl && prevEl !== el) {
      observerRef.current?.unobserve(prevEl);
      itemNodesRef.current.delete(pageNum);
    }
    if (el) {
      itemNodesRef.current.set(pageNum, el);
      observerRef.current?.observe(el);
    }
  }, []);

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
          docId={docId}
          pdf={pdf}
          pageNumber={pageNum}
          inView={visiblePages.has(pageNum)}
          active={currentPage === pageNum}
          pinned={pinnedPage === pageNum}
          registerNode={registerNode}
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
