import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauriRuntime } from "../lib/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import type { ImportProgress } from "../types/library";

export function useLibraryEvents() {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const refreshTimerRef = useRef<number | null>(null);
  const clearProgressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlistenLibrary: (() => void) | undefined;
    let unlistenProgress: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;

    void listen("library:updated", () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => {
        void useLibraryStore.getState().refreshDocuments();
      }, 150);
    }).then((fn) => {
      unlistenLibrary = fn;
    });

    void listen<ImportProgress>("library:import-progress", (event) => {
      const payload = event.payload;
      useLibraryStore.getState().setImportProgress(payload);
      if (clearProgressTimerRef.current) {
        window.clearTimeout(clearProgressTimerRef.current);
      }
      if (payload.done) {
        clearProgressTimerRef.current = window.setTimeout(() => {
          useLibraryStore.getState().setImportProgress(null);
        }, 1600);
      }
    }).then((fn) => {
      unlistenProgress = fn;
    });

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setIsDraggingFiles(true);
        } else if (event.payload.type === "leave") {
          setIsDraggingFiles(false);
        } else if (event.payload.type === "drop") {
          setIsDraggingFiles(false);
          void useLibraryStore.getState().importDroppedPaths(event.payload.paths);
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      });

    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      if (clearProgressTimerRef.current) window.clearTimeout(clearProgressTimerRef.current);
      unlistenLibrary?.();
      unlistenProgress?.();
      unlistenDrop?.();
    };
  }, []);

  return { isDraggingFiles };
}
