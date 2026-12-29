import { memo, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, PageViewport, RenderTask } from "pdfjs-dist";
import { Loader2, RotateCw } from "lucide-react";
import { pdfjsLib } from "../../../lib/pdfWorker";
import {
  computeCanvasCrop,
  generateThumbnailFromCanvas,
  getCachedPdfPage,
  getCachedPdfThumbnail,
  makePdfPageCacheKey,
  PDF_PRIORITY_CURRENT,
  PdfQueueCancelledError,
  pdfRenderQueue,
  setCachedPdfPage,
  setCachedPdfThumbnail,
  type CropBox,
} from "../../../lib/pdfRenderQueue";
import {
  getHighlightPreset,
  type HighlightItem,
  type NormalizedRect,
  type PdfHighlightLocation,
} from "../../../types/annotations";
import type { ReaderSurface } from "../../../types/reader";

export interface PdfSelectionPayload {
  pageNumber: number;
  rects: NormalizedRect[];
  quoteText: string;
  anchorX: number;
  anchorY: number;
}

export interface PdfHighlightClickPayload {
  highlightId: string;
  x: number;
  y: number;
}

interface PdfPageCanvasProps {
  docId: string;
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  initialWidth?: number;
  initialHeight?: number;
  marginCrop: boolean;
  surface: ReaderSurface;
  appTheme: "papyrus" | "obsidian";
  isActive?: boolean;
  priority?: number;
  highlights?: HighlightItem[];
  focusedHighlightId?: string | null;
  editingHighlightId?: string | null;
  areaSelectMode?: boolean;
  searchQuery?: string;
  onTextSelection?: (payload: PdfSelectionPayload) => void;
  onCreateAreaHighlight?: (
    pageNumber: number,
    rect: NormalizedRect,
    anchor: { x: number; y: number },
  ) => void;
  onSelectHighlight?: (payload: PdfHighlightClickPayload) => void;
  onStartEditAreaHighlight?: (highlightId: string) => void;
  onCommitAreaHighlightNote?: (highlightId: string, noteMd: string) => void;
  onCancelEditAreaHighlight?: () => void;
}

function applySearchHighlights(textEl: HTMLDivElement | null, query: string): void {
  if (!textEl) return;
  const needle = query.trim().toLowerCase();
  const spans = textEl.querySelectorAll("span");
  spans.forEach((span) => {
    if (!needle) {
      span.classList.remove("pdf-search-match");
      return;
    }
    const text = (span.textContent ?? "").toLowerCase();
    span.classList.toggle("pdf-search-match", text.includes(needle));
  });
}

export function getSurfaceFilter(
  surface: ReaderSurface,
  appTheme: "papyrus" | "obsidian",
): string {
  const effective = surface === "match" ? appTheme : surface;
  switch (effective) {
    case "papyrus":
      return "sepia(0.14) brightness(0.98) contrast(1.01)";
    case "sepia":
      return "sepia(0.32) brightness(0.95) contrast(1.02)";
    case "obsidian":
      return "invert(0.89) hue-rotate(180deg) brightness(0.95) contrast(0.94)";
    default:
      return "none";
  }
}

export const PdfPageCanvas = memo(function PdfPageCanvas({
  docId,
  pdf,
  pageNumber,
  scale,
  initialWidth = 612,
  initialHeight = 792,
  marginCrop,
  surface,
  appTheme,
  isActive = true,
  priority = PDF_PRIORITY_CURRENT,
  highlights = [],
  focusedHighlightId = null,
  editingHighlightId = null,
  areaSelectMode = false,
  searchQuery = "",
  onTextSelection,
  onCreateAreaHighlight,
  onSelectHighlight,
  onStartEditAreaHighlight,
  onCommitAreaHighlightNote,
  onCancelEditAreaHighlight,
}: PdfPageCanvasProps) {
  const pageLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>(() => ({
    width: Math.round(initialWidth * scale),
    height: Math.round(initialHeight * scale),
  }));
  const [cropBox, setCropBox] = useState<CropBox | null>(null);
  const [status, setStatus] = useState<"rendering" | "ready" | "error">("rendering");
  const [repaintNonce, setRepaintNonce] = useState(0);
  const renderingRef = useRef(false);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const [areaDraft, setAreaDraft] = useState("");
  const areaCancelBlurRef = useRef(false);
  const wasActiveRef = useRef(isActive);
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const priorityRef = useRef(priority);
  priorityRef.current = priority;
  const queueHandleRef = useRef<{
    cancel: () => void;
    reprioritize: (nextPriority: number) => void;
  } | null>(null);

  useEffect(() => {
    queueHandleRef.current?.reprioritize(priority);
  }, [priority]);

  useEffect(() => {
    applySearchHighlights(textLayerRef.current, searchQuery);
  }, [searchQuery]);

  // Repaint canvas when returning to a tab or restoring window visibility in WebKitGTK.
  useEffect(() => {
    let rafId: number | null = null;

    const scheduleRepaint = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const cacheKey = makePdfPageCacheKey(docId, pageNumber, scale, dpr, marginCrop);
        const cached = getCachedPdfPage(cacheKey);
        const canvas = canvasRef.current;
        if (cached && canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            canvas.width = cached.canvas.width;
            canvas.height = cached.canvas.height;
            canvas.style.width = `${cached.cssWidth}px`;
            canvas.style.height = `${cached.cssHeight}px`;
            ctx.drawImage(cached.canvas, 0, 0);
            setStatus("ready");
            return;
          }
        }
        if (!renderingRef.current) {
          setRepaintNonce((n) => n + 1);
        }
      });
    };

    const wasActive = wasActiveRef.current;
    wasActiveRef.current = isActive;
    if (isActive && !wasActive) {
      scheduleRepaint();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && isActive) {
        scheduleRepaint();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [docId, isActive, marginCrop, pageNumber, scale]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let queueHandle: { cancel: () => void } | null = null;
    let textLayerInstance: InstanceType<typeof pdfjsLib.TextLayer> | null = null;

    const blitCanvas = (
      source: HTMLCanvasElement,
      cssWidth: number,
      cssHeight: number,
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = source.width;
      canvas.height = source.height;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      ctx.drawImage(source, 0, 0);
    };

    const renderTextLayer = async (page: PDFPageProxy, viewport: PageViewport) => {
      const textEl = textLayerRef.current;
      if (!textEl || cancelled) return;
      textEl.innerHTML = "";
      textEl.style.setProperty("--scale-factor", String(viewport.scale));
      const textContent = await page.getTextContent();
      if (cancelled) return;
      textLayerInstance = new pdfjsLib.TextLayer({
        textContentSource: textContent,
        container: textEl,
        viewport,
      });
      await textLayerInstance.render();
      if (!cancelled) {
        applySearchHighlights(textEl, searchQueryRef.current);
      }
    };

    const renderPage = async () => {
      let pageToCleanup: PDFPageProxy | null = null;
      renderingRef.current = true;
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const cacheKey = makePdfPageCacheKey(docId, pageNumber, scale, dpr, marginCrop);
        const cached = getCachedPdfPage(cacheKey);

        if (cached) {
          setSize({ width: cached.cssWidth, height: cached.cssHeight });
          blitCanvas(cached.canvas, cached.cssWidth, cached.cssHeight);
          setCropBox(marginCrop ? cached.cropBox : null);
          setStatus("ready");

          const page = await pdf.getPage(pageNumber);
          pageToCleanup = page;
          if (cancelled) return;
          const viewport = page.getViewport({ scale });
          await renderTextLayer(page, viewport);
          return;
        }

        setStatus("rendering");

        const handle = pdfRenderQueue.enqueue<{
          page: PDFPageProxy;
          viewport: PageViewport;
        } | null>({
          priority: priorityRef.current,
          run: async (signal) => {
            if (signal.aborted || cancelled) return null;
            const page = await pdf.getPage(pageNumber);
            if (signal.aborted || cancelled) {
              page.cleanup();
              return null;
            }

            const viewport = page.getViewport({ scale });
            const cssWidth = Math.floor(viewport.width);
            const cssHeight = Math.floor(viewport.height);
            setSize({ width: cssWidth, height: cssHeight });

            const offscreen = document.createElement("canvas");
            offscreen.width = Math.floor(viewport.width * dpr);
            offscreen.height = Math.floor(viewport.height * dpr);
            const offCtx = offscreen.getContext("2d");
            if (!offCtx) {
              page.cleanup();
              return null;
            }

            const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
            renderTask = page.render({
              canvas: offscreen,
              canvasContext: offCtx,
              viewport,
              transform,
            });
            const onAbort = () => renderTask?.cancel();
            signal.addEventListener("abort", onAbort, { once: true });

            try {
              await renderTask.promise;
            } finally {
              signal.removeEventListener("abort", onAbort);
            }

            if (signal.aborted || cancelled) {
              offscreen.width = 0;
              offscreen.height = 0;
              page.cleanup();
              return null;
            }

            const nextCrop = marginCrop ? computeCanvasCrop(offscreen) : null;
            setCachedPdfPage(cacheKey, {
              canvas: offscreen,
              cssWidth,
              cssHeight,
              cropBox: nextCrop,
            });
            if (!getCachedPdfThumbnail(docId, pageNumber)) {
              const thumbUrl = generateThumbnailFromCanvas(offscreen);
              if (thumbUrl) {
                setCachedPdfThumbnail(docId, pageNumber, thumbUrl);
              }
            }
            blitCanvas(offscreen, cssWidth, cssHeight);
            setCropBox(nextCrop);
            setStatus("ready");

            return { page, viewport };
          },
        });
        queueHandle = handle;
        queueHandleRef.current = handle;

        const result = await handle.promise;
        if (queueHandleRef.current === handle) {
          queueHandleRef.current = null;
        }
        if (!result || cancelled) return;
        pageToCleanup = result.page;
        await renderTextLayer(result.page, result.viewport);
      } catch (err) {
        if (err instanceof PdfQueueCancelledError) {
          return;
        }
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException"
        ) {
          return;
        }
        if (!cancelled) {
          setStatus("error");
        }
      } finally {
        renderingRef.current = false;
        if (queueHandleRef.current === queueHandle) {
          queueHandleRef.current = null;
        }
        pageToCleanup?.cleanup();
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      queueHandle?.cancel();
      if (queueHandleRef.current === queueHandle) {
        queueHandleRef.current = null;
      }
      renderTask?.cancel();
      textLayerInstance?.cancel();
    };
  }, [docId, marginCrop, pageNumber, pdf, repaintNonce, scale]);

  const filter = getSurfaceFilter(surface, appTheme);

  const croppedWidth = cropBox ? (size.width * cropBox.widthPct) / 100 : size.width;
  const croppedHeight = cropBox ? (size.height * cropBox.heightPct) / 100 : size.height;
  const offsetX = cropBox ? -(size.width * cropBox.leftPct) / 100 : 0;
  const offsetY = cropBox ? -(size.height * cropBox.topPct) / 100 : 0;

  const pageHighlights = highlights.filter((h) => h.pageNumber === pageNumber);
  const textHighlights = pageHighlights.filter((h) => h.kind !== "area");
  const areaHighlights = pageHighlights.filter((h) => h.kind === "area");
  const highlightsRef = useRef(highlights);
  highlightsRef.current = highlights;

  useEffect(() => {
    if (!editingHighlightId) return;
    const target = highlightsRef.current.find(
      (h) => h.id === editingHighlightId && h.kind === "area" && h.pageNumber === pageNumber,
    );
    if (target) {
      areaCancelBlurRef.current = false;
      setAreaDraft(target.noteMd);
    }
  }, [editingHighlightId, pageNumber]);

  const handleMouseUpText = () => {
    if (areaSelectMode || !onTextSelection) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;

    const layerEl = pageLayerRef.current;
    const textEl = textLayerRef.current;
    if (!layerEl || !textEl) return;

    const range = selection.getRangeAt(0);
    if (!textEl.contains(range.commonAncestorContainer)) return;

    const quote = selection.toString().trim();
    if (!quote) return;

    const layerRect = layerEl.getBoundingClientRect();
    if (layerRect.width <= 0 || layerRect.height <= 0) return;

    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1,
    );
    if (clientRects.length === 0) return;

    const rects: NormalizedRect[] = clientRects.map((r) => ({
      x: Math.max(0, Math.min(1, (r.left - layerRect.left) / layerRect.width)),
      y: Math.max(0, Math.min(1, (r.top - layerRect.top) / layerRect.height)),
      w: Math.max(0, Math.min(1, r.width / layerRect.width)),
      h: Math.max(0, Math.min(1, r.height / layerRect.height)),
    }));

    const first = clientRects[0];
    onTextSelection({
      pageNumber,
      rects,
      quoteText: quote,
      anchorX: first.left + first.width / 2,
      anchorY: first.top,
    });
  };

  const handleAreaMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!areaSelectMode) return;
    const layerEl = pageLayerRef.current;
    if (!layerEl) return;
    const rect = layerEl.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragBox({ startX: x, startY: y, currX: x, currY: y });
  };

  const handleAreaMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragBox) return;
    const layerEl = pageLayerRef.current;
    if (!layerEl) return;
    const rect = layerEl.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragBox((prev) => (prev ? { ...prev, currX: x, currY: y } : null));
  };

  const handleAreaMouseUp = () => {
    if (!dragBox) return;
    const layerEl = pageLayerRef.current;
    const box = dragBox;
    setDragBox(null);
    if (!layerEl || !onCreateAreaHighlight) return;

    const rect = layerEl.getBoundingClientRect();
    const minX = Math.min(box.startX, box.currX);
    const minY = Math.min(box.startY, box.currY);
    const w = Math.abs(box.currX - box.startX);
    const h = Math.abs(box.currY - box.startY);
    if (w < 14 || h < 14 || rect.width <= 0 || rect.height <= 0) return;

    onCreateAreaHighlight(
      pageNumber,
      {
        x: minX / rect.width,
        y: minY / rect.height,
        w: w / rect.width,
        h: h / rect.height,
      },
      {
        x: rect.left + minX + w / 2,
        y: rect.top + minY,
      },
    );
  };

  const handlePageLayerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (areaSelectMode || !onSelectHighlight || textHighlights.length === 0) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;

    const layerEl = pageLayerRef.current;
    if (!layerEl) return;
    const rect = layerEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    for (const hl of textHighlights) {
      let rects: NormalizedRect[] = [];
      try {
        const parsed = JSON.parse(hl.locationJson) as PdfHighlightLocation;
        rects = parsed.rects ?? [];
      } catch {
        rects = [];
      }
      const hit = rects.some(
        (r) => nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h,
      );
      if (hit) {
        onSelectHighlight({ highlightId: hl.id, x: e.clientX, y: e.clientY });
        return;
      }
    }
  };

  const previewRect = dragBox
    ? {
        left: Math.min(dragBox.startX, dragBox.currX),
        top: Math.min(dragBox.startY, dragBox.currY),
        width: Math.abs(dragBox.currX - dragBox.startX),
        height: Math.abs(dragBox.currY - dragBox.startY),
      }
    : null;

  return (
    <div
      style={{
        width: `${Math.round(croppedWidth)}px`,
        height: `${Math.round(croppedHeight)}px`,
        boxShadow: "var(--shadow-soft)",
      }}
      className="relative overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div
        ref={pageLayerRef}
        onClick={handlePageLayerClick}
        onMouseUp={handleMouseUpText}
        style={{
          width: `${size.width}px`,
          height: `${size.height}px`,
          transform: `translate(${Math.round(offsetX)}px, ${Math.round(offsetY)}px)`,
        }}
        className="relative"
      >
        <canvas ref={canvasRef} style={{ filter }} className="block" />

        {status === "rendering" && (
          <div className="pointer-events-none absolute inset-0 z-[1] flex flex-col items-center justify-center gap-2 bg-[var(--bg-surface)]/45 text-[11px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]/75" />
            <span className="font-mono-metrics">Page {pageNumber}</span>
          </div>
        )}

        {status === "error" && (
          <div className="absolute inset-0 z-[4] flex flex-col items-center justify-center gap-2 bg-[var(--bg-surface)]/90 p-4 text-center text-xs text-[var(--text-secondary)]">
            <span>Failed to render page {pageNumber}</span>
            <button
              type="button"
              onClick={() => {
                setStatus("rendering");
                setRepaintNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
            >
              <RotateCw className="h-3 w-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Saved text highlight overlays */}
        <div className="pointer-events-none absolute inset-0 z-[1]">
          {textHighlights.map((hl) => {
            let rects: NormalizedRect[] = [];
            try {
              const parsed = JSON.parse(hl.locationJson) as PdfHighlightLocation;
              rects = parsed.rects ?? [];
            } catch {
              rects = [];
            }
            const preset = getHighlightPreset(hl.color);
            const focused = focusedHighlightId === hl.id;
            return rects.map((r, idx) => (
              <div
                key={`${hl.id}-${idx}`}
                style={{
                  left: `${r.x * 100}%`,
                  top: `${r.y * 100}%`,
                  width: `${r.w * 100}%`,
                  height: `${r.h * 100}%`,
                  backgroundColor: preset.cssVar,
                }}
                className={`absolute rounded-[2px] transition-all ${
                  focused ? "ring-2 ring-[var(--accent)]" : ""
                }`}
              />
            ));
          })}
        </div>

        <div ref={textLayerRef} className="pdf-text-layer" />

        {/* Area / box highlight overlays (above text layer so clicks & inline typing work) */}
        <div className="pointer-events-none absolute inset-0 z-[3]">
          {areaHighlights.map((hl) => {
            let box: NormalizedRect | null = null;
            try {
              const parsed = JSON.parse(hl.locationJson) as PdfHighlightLocation;
              box = parsed.rects?.[0] ?? null;
            } catch {
              box = null;
            }
            if (!box) return null;

            const preset = getHighlightPreset(hl.color);
            const focused = focusedHighlightId === hl.id;
            const isEditing = editingHighlightId === hl.id;
            const hasNote = hl.noteMd.trim().length > 0;

            return (
              <div
                key={hl.id}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isEditing) return;
                  const boxRect = e.currentTarget.getBoundingClientRect();
                  onSelectHighlight?.({
                    highlightId: hl.id,
                    x: boxRect.left + boxRect.width / 2,
                    y: boxRect.top,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!isEditing) {
                    onStartEditAreaHighlight?.(hl.id);
                  }
                }}
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                  backgroundColor: preset.cssVar,
                }}
                className={`pointer-events-auto absolute rounded-[3px] transition-all ${
                  isEditing
                    ? "z-[4] border-2 border-[var(--accent)]"
                    : hasNote
                      ? "cursor-pointer border border-[var(--accent)]/65"
                      : "cursor-pointer border border-dashed border-[var(--accent)]"
                } ${focused && !isEditing ? "ring-2 ring-[var(--accent)]" : ""}`}
              >
                {isEditing ? (
                  <textarea
                    autoFocus
                    value={areaDraft}
                    placeholder="Write in box..."
                    onChange={(e) => setAreaDraft(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Escape") {
                        e.preventDefault();
                        areaCancelBlurRef.current = true;
                        onCancelEditAreaHighlight?.();
                      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        areaCancelBlurRef.current = true;
                        onCommitAreaHighlightNote?.(hl.id, areaDraft.trim());
                      }
                    }}
                    onBlur={() => {
                      if (areaCancelBlurRef.current) {
                        areaCancelBlurRef.current = false;
                        return;
                      }
                      onCommitAreaHighlightNote?.(hl.id, areaDraft.trim());
                    }}
                    className="h-full w-full resize-none bg-[var(--bg-canvas)]/95 p-1.5 text-[11px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                ) : hasNote ? (
                  <div className="h-full w-full overflow-y-auto whitespace-pre-wrap break-words bg-[var(--bg-canvas)]/82 p-1.5 text-[11px] leading-snug text-[var(--text-primary)]">
                    {hl.noteMd}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {areaSelectMode && (
          <div
            onMouseDown={handleAreaMouseDown}
            onMouseMove={handleAreaMouseMove}
            onMouseUp={handleAreaMouseUp}
            className="absolute inset-0 z-[5] cursor-crosshair bg-[var(--accent)]/5"
          >
            {previewRect && (
              <div
                style={{
                  left: `${previewRect.left}px`,
                  top: `${previewRect.top}px`,
                  width: `${previewRect.width}px`,
                  height: `${previewRect.height}px`,
                }}
                className="pointer-events-none absolute rounded-sm border-2 border-dashed border-[var(--accent)] bg-[var(--accent-soft)]"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
});
