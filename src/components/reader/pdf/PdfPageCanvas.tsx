import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { pdfjsLib } from "../../../lib/pdfWorker";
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
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  marginCrop: boolean;
  surface: ReaderSurface;
  appTheme: "papyrus" | "obsidian";
  highlights?: HighlightItem[];
  focusedHighlightId?: string | null;
  areaSelectMode?: boolean;
  onTextSelection?: (payload: PdfSelectionPayload) => void;
  onCreateAreaHighlight?: (pageNumber: number, rect: NormalizedRect) => void;
  onSelectHighlight?: (highlightId: string) => void;
}

interface CropBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

function computeCanvasCrop(canvas: HTMLCanvasElement): CropBox | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 40 || h < 40) return null;

  const data = ctx.getImageData(0, 0, w, h).data;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 280));

  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      if (a < 20) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Treat non-near-white pixels as page ink/content.
      if (r < 242 || g < 242 || b < 242) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!found || maxX <= minX || maxY <= minY) return null;

  const padX = Math.round(w * 0.025);
  const padY = Math.round(h * 0.02);
  const cx = Math.max(0, minX - padX);
  const cy = Math.max(0, minY - padY);
  const cw = Math.min(w - cx, maxX - minX + padX * 2);
  const ch = Math.min(h - cy, maxY - minY + padY * 2);

  if (cw / w > 0.94 && ch / h > 0.94) return null;

  return {
    leftPct: (cx / w) * 100,
    topPct: (cy / h) * 100,
    widthPct: (cw / w) * 100,
    heightPct: (ch / h) * 100,
  };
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
  pdf,
  pageNumber,
  scale,
  marginCrop,
  surface,
  appTheme,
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
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayerInstance: InstanceType<typeof pdfjsLib.TextLayer> | null = null;

    const renderPage = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        setSize({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height),
        });

        const offscreen = document.createElement("canvas");
        offscreen.width = Math.floor(viewport.width * dpr);
        offscreen.height = Math.floor(viewport.height * dpr);
        const offCtx = offscreen.getContext("2d");
        if (!offCtx) return;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvas: offscreen,
          canvasContext: offCtx,
          viewport,
          transform,
        });

        await renderTask.promise;
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = offscreen.width;
        canvas.height = offscreen.height;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        ctx.drawImage(offscreen, 0, 0);

        if (marginCrop) {
          setCropBox(computeCanvasCrop(offscreen));
        } else {
          setCropBox(null);
        }

        const textEl = textLayerRef.current;
        if (textEl) {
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
        }
      } catch (err) {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException"
        ) {
          return;
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayerInstance?.cancel();
    };
  }, [marginCrop, pageNumber, pdf, scale]);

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
