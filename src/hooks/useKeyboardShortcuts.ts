import { useEffect } from "react";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;

      const key = event.key.toLowerCase();
      const state = useWorkspaceStore.getState();

      if (key === "k") {
        event.preventDefault();
        state.setCommandPaletteOpen(!state.commandPaletteOpen);
        return;
      }

      if (key === "\\") {
        event.preventDefault();
        if (event.shiftKey) {
          state.toggleRightPane();
        } else {
          state.toggleLeftSidebar();
        }
        return;
      }

      if (key === "w" && !event.shiftKey) {
        event.preventDefault();
        state.closeTab(state.activeTabId);
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        state.cycleTab(event.shiftKey ? -1 : 1);
        return;
      }

      if (key === "t" && event.shiftKey) {
        event.preventDefault();
        state.toggleTheme();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
