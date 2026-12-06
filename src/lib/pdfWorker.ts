import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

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
