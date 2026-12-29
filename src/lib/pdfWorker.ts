import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export function openPdfDocument(
  data: Uint8Array,
  options?: { canvasMaxAreaInBytes?: number },
) {
  const origin = window.location.origin;
  return pdfjsLib.getDocument({
    data,
    wasmUrl: `${origin}/pdfjs/wasm/`,
    cMapUrl: `${origin}/pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${origin}/pdfjs/standard_fonts/`,
    useWasm: true,
    enableHWA: false,
    canvasMaxAreaInBytes: options?.canvasMaxAreaInBytes ?? 12 * 1024 * 1024,
  });
}

const docMap = new Map<string, PDFDocumentProxy>();

export const pdfDocRegistry = {
  get(docId: string): PDFDocumentProxy | undefined {
    return docMap.get(docId);
  },
  set(docId: string, doc: PDFDocumentProxy): void {
    docMap.set(docId, doc);
  },
  delete(docId: string): void {
    docMap.delete(docId);
  },
};

export { pdfjsLib };
