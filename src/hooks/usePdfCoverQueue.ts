import { useEffect, useRef } from "react";
import { openPdfDocument, pdfjsLib } from "../lib/pdfWorker";
import {
  isTauriRuntime,
  readDocumentBytes,
  saveDocumentCover,
} from "../lib/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

export function usePdfCoverQueue() {
  const documents = useLibraryStore((s) => s.documents);
  const isReadingDocument = useWorkspaceStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.type === "document",
  );
  const attemptedRef = useRef<Set<string>>(new Set());
  const runningRef = useRef(false);

  useEffect(() => {
    if (!isTauriRuntime() || isReadingDocument || runningRef.current) return;

    const pending = documents.filter(
      (d) =>
        d.format === "pdf" &&
        !d.coverPath &&
        d.fileExists &&
        !attemptedRef.current.has(d.id),
    );

    if (pending.length === 0) {
      useLibraryStore.getState().setCoverQueueRemaining(0);
      return;
    }

    let cancelled = false;
    runningRef.current = true;

    const processQueue = async () => {
      try {
        for (let i = 0; i < pending.length; i += 1) {
          if (cancelled) break;
          const doc = pending[i];
          if (attemptedRef.current.has(doc.id)) continue;

          useLibraryStore
            .getState()
            .setCoverQueueRemaining(pending.length - i);

          let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
          try {
            const bytes = await readDocumentBytes(doc.id);
            if (cancelled) break;

            loadingTask = openPdfDocument(bytes);
            const pdf = await loadingTask.promise;
            if (cancelled) {
              void loadingTask.destroy();
              break;
            }

            const firstPage = await pdf.getPage(1);
            try {
              const baseVp = firstPage.getViewport({ scale: 1 });
              const targetWidth = 320;
              const scale = targetWidth / Math.max(1, baseVp.width);
              const vp = firstPage.getViewport({ scale });

              const canvas = document.createElement("canvas");
              canvas.width = Math.floor(vp.width);
              canvas.height = Math.floor(vp.height);
              const ctx = canvas.getContext("2d");

              if (ctx) {
                await firstPage.render({
                  canvas,
                  canvasContext: ctx,
                  viewport: vp,
                }).promise;

                const blob = await new Promise<Blob | null>((resolve) =>
                  canvas.toBlob(resolve, "image/png"),
                );
                canvas.width = 0;
                canvas.height = 0;
                if (blob && !cancelled) {
                  const buf = new Uint8Array(await blob.arrayBuffer());
                  const savedFilename = await saveDocumentCover(doc.id, buf);
                  if (savedFilename) {
                    useLibraryStore
                      .getState()
                      .patchDocumentLocal(doc.id, { coverPath: savedFilename });
                  }
                  attemptedRef.current.add(doc.id);
                }
              }
            } finally {
              firstPage.cleanup();
            }
          } catch {
            // Skip unreadable PDFs cleanly and keep processing queue.
            attemptedRef.current.add(doc.id);
          } finally {
            if (loadingTask) {
              void loadingTask.destroy();
            }
          }

          await new Promise((r) => window.setTimeout(r, 40));
        }
      } finally {
        runningRef.current = false;
        useLibraryStore.getState().setCoverQueueRemaining(0);
      }
    };

    void processQueue();

    return () => {
      cancelled = true;
    };
  }, [documents, isReadingDocument]);
}
