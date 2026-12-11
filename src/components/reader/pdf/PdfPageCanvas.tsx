import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, PageViewport, RenderTask } from "pdfjs-dist";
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

interface PdfPageCanvasProps {
  docId: string;
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  marginCrop: boolean;
  surface: ReaderSurface;
  appTheme: "papyrus" | "obsidian";
  isActive?: boolean;
  priority?: number;
  highlights?: HighlightItem[];
  focusedHighlightId?: string | null;
  areaSelectMode?: boolean;
  onTextSelection?: (payload: PdfSelectionPayload) => void;
  onCreateAreaHighlight?: (pageNumber: number, rect: NormalizedRect) => void;
  onSelectHighlight?: (highlightId: string) => void;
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

export function PdfPageCanvas({
  docId,
  pdf,
  pageNumber,
  scale,
  marginCrop,
  surface,
  appTheme,
  isActive = true,
  priority = PDF_PRIORITY_CURRENT,
  highlights = [],
  focusedHighlightId = null,
  areaSelectMode = false,
  onTextSelection,
  onCreateAreaHighlight,
  onSelectHighlight,
}: PdfPageCanvasProps) {
  const pageLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: Math.round(612 * scale),
    height: Math.round(792 * scale),
  });
  const [cropBox, setCropBox] = useState<CropBox | null>(null);
  const [repaintNonce, setRepaintNonce] = useState(0);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const wasActiveRef = useRef(isActive);
  const priorityRef = useRef(priority);
  priorityRef.current = priority;
  const queueHandleRef = useRef<{
    cancel: () => void;
    reprioritize: (nextPriority: number) => void;
  } | null>(null);

  useEffect(() => {
    queueHandleRef.current?.reprioritize(priority);
  }, [priority]);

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
            return;
          }
        }
        setRepaintNonce((n) => n + 1);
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
    };

    const renderPage = async () => {
      let pageToCleanup: PDFPageProxy | null = null;
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const cacheKey = makePdfPageCacheKey(docId, pageNumber, scale, dpr, marginCrop);
        const cached = getCachedPdfPage(cacheKey);

        if (cached) {
          setSize({ width: cached.cssWidth, height: cached.cssHeight });
          blitCanvas(cached.canvas, cached.cssWidth, cached.cssHeight);
          setCropBox(marginCrop ? cached.cropBox : null);

          const page = await pdf.getPage(pageNumber);
          pageToCleanup = page;
          if (cancelled) return;
          const viewport = page.getViewport({ scale });
          await renderTextLayer(page, viewport);
          return;
        }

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
      } finally {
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

    onCreateAreaHighlight(pageNumber, {
      x: minX / rect.width,
      y: minY / rect.height,
      w: w / rect.width,
      h: h / rect.height,
    });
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
        onMouseUp={handleMouseUpText}
        style={{
          width: `${size.width}px`,
          height: `${size.height}px`,
          transform: `translate(${Math.round(offsetX)}px, ${Math.round(offsetY)}px)`,
        }}
        className="relative"
      >
        <canvas ref={canvasRef} style={{ filter }} className="block" />

        {/* Saved highlight overlays */}
        <div className="pointer-events-none absolute inset-0 z-[1]">
          {pageHighlights.map((hl) => {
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
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectHighlight?.(hl.id);
                }}
                style={{
                  left: `${r.x * 100}%`,
                  top: `${r.y * 100}%`,
                  width: `${r.w * 100}%`,
                  height: `${r.h * 100}%`,
                  backgroundColor: preset.cssVar,
                }}
                className={`pointer-events-auto absolute cursor-pointer rounded-[2px] transition-all ${
                  hl.kind === "area" ? "border border-dashed border-[var(--accent)]" : ""
                } ${focused ? "ring-2 ring-[var(--accent)]" : ""}`}
              />
            ));
          })}
        </div>

        <div ref={textLayerRef} className="pdf-text-layer" />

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
}
