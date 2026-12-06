import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { pdfjsLib } from "../../../lib/pdfWorker";
import type { ReaderSurface } from "../../../types/reader";

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  marginCrop: boolean;
  surface: ReaderSurface;
  appTheme: "papyrus" | "obsidian";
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
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: Math.round(612 * scale),
    height: Math.round(792 * scale),
  });
  const [cropBox, setCropBox] = useState<CropBox | null>(null);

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
        style={{
          width: `${size.width}px`,
          height: `${size.height}px`,
          transform: `translate(${Math.round(offsetX)}px, ${Math.round(offsetY)}px)`,
        }}
        className="relative"
      >
        <canvas ref={canvasRef} style={{ filter }} className="block" />
        <div ref={textLayerRef} className="pdf-text-layer" />
      </div>
    </div>
  );
}
