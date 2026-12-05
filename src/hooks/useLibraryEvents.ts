import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauriRuntime } from "../lib/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";

export function useLibraryEvents() {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlistenLibrary: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;

    void listen("library:updated", () => {
      void useLibraryStore.getState().refreshDocuments();
    }).then((fn) => {
      unlistenLibrary = fn;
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
      unlistenLibrary?.();
      unlistenDrop?.();
    };
  }, []);

  return { isDraggingFiles };
}
