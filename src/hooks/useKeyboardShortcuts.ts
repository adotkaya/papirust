import { useEffect } from "react";
import { useReaderStore } from "../stores/useReaderStore";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const state = useWorkspaceStore.getState();

      if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (activeTab?.type === "document" && activeTab.documentId) {
          event.preventDefault();
          useReaderStore
            .getState()
            .navigateHistory(
              activeTab.documentId,
              event.key === "ArrowLeft" ? -1 : 1,
            );
          return;
        }
      }

      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;

      const key = event.key.toLowerCase();

      if (key === "k" || event.code === "KeyK") {
        event.preventDefault();
        state.setCommandPaletteOpen(!state.commandPaletteOpen);
        return;
      }

      if (event.code === "Backslash" || key === "\\" || key === "|") {
        event.preventDefault();
        if (event.shiftKey) {
          state.toggleRightPane();
        } else {
          state.toggleLeftSidebar();
        }
        return;
      }

      if ((key === "w" || event.code === "KeyW") && !event.shiftKey) {
        event.preventDefault();
        state.closeTab(state.activeTabId);
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        state.cycleTab(event.shiftKey ? -1 : 1);
        return;
      }

      if ((key === "t" || event.code === "KeyT") && event.shiftKey) {
        event.preventDefault();
        state.toggleTheme();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
