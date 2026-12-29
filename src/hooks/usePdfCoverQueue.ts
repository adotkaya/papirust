import { useCallback, useEffect, useRef } from "react";
import { openPdfDocument, pdfjsLib } from "../lib/pdfWorker";
import {
  isTauriRuntime,
  readDocumentBytes,
  saveDocumentCover,
} from "../lib/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

const MAX_AUTO_COVER_FILE_BYTES = 50 * 1024 * 1024;

function getPendingPdfCovers(attempted: Set<string>) {
  return useLibraryStore
    .getState()
    .documents.filter(
      (d) =>
        d.format === "pdf" &&
        !d.coverPath &&
        d.fileExists &&
        !attempted.has(d.id),
    );
}

export function usePdfCoverQueue() {
  const missingCoverCount = useLibraryStore(
    (s) =>
      s.documents.filter(
        (d) => d.format === "pdf" && !d.coverPath && d.fileExists,
      ).length,
  );
  const isReadingDocument = useWorkspaceStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.type === "document",
  );
  const attemptedRef = useRef<Set<string>>(new Set());
  const runningRef = useRef(false);
  const pausedRef = useRef(
    isReadingDocument ||
      (typeof document !== "undefined" && document.visibilityState !== "visible"),
  );
  const unmountedRef = useRef(false);
  const startupTimerRef = useRef<number | null>(null);
  const activeRenderTaskRef = useRef<{ cancel: () => void } | null>(null);

  const drainQueue = useCallback(async () => {
    if (
      !isTauriRuntime() ||
      pausedRef.current ||
      unmountedRef.current ||
      runningRef.current
    ) {
      return;
    }

    runningRef.current = true;
    try {
      while (!pausedRef.current && !unmountedRef.current) {
        const pending = getPendingPdfCovers(attemptedRef.current);
        useLibraryStore.getState().setCoverQueueRemaining(pending.length);
        if (pending.length === 0) break;

        const doc = pending[0];
        let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

        try {
          const bytes = await readDocumentBytes(doc.id);
          if (pausedRef.current || unmountedRef.current) break;
          if (bytes.byteLength > MAX_AUTO_COVER_FILE_BYTES) {
            attemptedRef.current.add(doc.id);
            continue;
          }

          loadingTask = openPdfDocument(bytes, {
            canvasMaxAreaInBytes: 2 * 1024 * 1024,
          });
          const pdf = await loadingTask.promise;
          if (pausedRef.current || unmountedRef.current) break;

          const firstPage = await pdf.getPage(1);
          try {
            const baseVp = firstPage.getViewport({ scale: 1 });
            const targetWidth = 240;
            const scale = targetWidth / Math.max(1, baseVp.width);
            const vp = firstPage.getViewport({ scale });

            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.floor(vp.width));
            canvas.height = Math.max(1, Math.floor(vp.height));
            const ctx = canvas.getContext("2d");

            if (ctx) {
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, canvas.width, canvas.height);

              const renderTask = firstPage.render({
                canvas,
                canvasContext: ctx,
                viewport: vp,
              });
              activeRenderTaskRef.current = renderTask;
              try {
                await renderTask.promise;
              } finally {
                activeRenderTaskRef.current = null;
              }

              if (pausedRef.current || unmountedRef.current) {
                canvas.width = 0;
                canvas.height = 0;
                break;
              }

              const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, "image/png"),
              );
              canvas.width = 0;
              canvas.height = 0;

              if (blob && !pausedRef.current && !unmountedRef.current) {
                const buf = new Uint8Array(await blob.arrayBuffer());
                const savedFilename = await saveDocumentCover(doc.id, buf);
                if (savedFilename) {
                  useLibraryStore
                    .getState()
                    .patchDocumentLocal(doc.id, { coverPath: savedFilename });
                }
              }
              if (!pausedRef.current && !unmountedRef.current) {
                attemptedRef.current.add(doc.id);
              }
            }
          } finally {
            firstPage.cleanup();
          }
        } catch {
          // Skip unreadable PDFs cleanly; if aborted due to pause/unmount, retry on resume.
          if (!pausedRef.current && !unmountedRef.current) {
            attemptedRef.current.add(doc.id);
          }
        } finally {
          activeRenderTaskRef.current = null;
          if (loadingTask) {
            try {
              await loadingTask.destroy();
            } catch {
              // Ignore worker teardown errors.
            }
          }
        }

        await new Promise<void>((resolve) => {
          const ric = (
            window as Window & {
              requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            }
          ).requestIdleCallback;
          if (typeof ric === "function") {
            ric(() => window.setTimeout(resolve, 450), { timeout: 1200 });
          } else {
            window.setTimeout(resolve, 450);
          }
        });
      }
    } finally {
      runningRef.current = false;
      if (
        !pausedRef.current &&
        !unmountedRef.current &&
        getPendingPdfCovers(attemptedRef.current).length > 0
      ) {
        void drainQueue();
      } else {
        useLibraryStore.getState().setCoverQueueRemaining(0);
      }
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    const onVisibility = () => {
      const hidden = document.visibilityState !== "visible";
      pausedRef.current = isReadingDocument || hidden;
      if (pausedRef.current) {
        activeRenderTaskRef.current?.cancel();
      } else {
        void drainQueue();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unmountedRef.current = true;
      if (startupTimerRef.current !== null) {
        window.clearTimeout(startupTimerRef.current);
        startupTimerRef.current = null;
      }
      document.removeEventListener("visibilitychange", onVisibility);
      activeRenderTaskRef.current?.cancel();
    };
  }, [drainQueue, isReadingDocument]);

  useEffect(() => {
    if (startupTimerRef.current !== null) {
      window.clearTimeout(startupTimerRef.current);
      startupTimerRef.current = null;
    }
    const hidden =
      typeof document !== "undefined" && document.visibilityState !== "visible";
    pausedRef.current = isReadingDocument || hidden;
    if (pausedRef.current) {
      activeRenderTaskRef.current?.cancel();
      return;
    }
    if (missingCoverCount === 0) return;

    startupTimerRef.current = window.setTimeout(() => {
      startupTimerRef.current = null;
      void drainQueue();
    }, 1500);

    return () => {
      if (startupTimerRef.current !== null) {
        window.clearTimeout(startupTimerRef.current);
        startupTimerRef.current = null;
      }
    };
  }, [missingCoverCount, isReadingDocument, drainQueue]);
}
