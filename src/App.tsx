import { useEffect } from "react";
import { CommandPalette } from "./components/layout/CommandPalette";
import { IconRail } from "./components/layout/IconRail";
import { ResizeHandle } from "./components/layout/ResizeHandle";
import { RightPane } from "./components/layout/RightPane";
import { SidebarLeft } from "./components/layout/SidebarLeft";
import { TabBar } from "./components/layout/TabBar";
import { AnalyticsView } from "./components/analytics/AnalyticsView";
import { LibraryView } from "./components/library/LibraryView";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useWorkspaceStore } from "./stores/useWorkspaceStore";

export default function App() {
  const theme = useWorkspaceStore((s) => s.theme);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const leftSidebarOpen = useWorkspaceStore((s) => s.leftSidebarOpen);
  const leftSidebarWidth = useWorkspaceStore((s) => s.leftSidebarWidth);
  const rightPaneOpen = useWorkspaceStore((s) => s.rightPaneOpen);
  const rightPaneWidth = useWorkspaceStore((s) => s.rightPaneWidth);
  const hydrateSettings = useWorkspaceStore((s) => s.hydrateSettings);
  const setLeftSidebarWidth = useWorkspaceStore((s) => s.setLeftSidebarWidth);
  const setRightPaneWidth = useWorkspaceStore((s) => s.setRightPaneWidth);

  useKeyboardShortcuts();

  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <IconRail />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TabBar />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {leftSidebarOpen && (
            <>
              <SidebarLeft />
              <ResizeHandle
                side="left"
                currentWidth={leftSidebarWidth}
                onResize={setLeftSidebarWidth}
              />
            </>
          )}

          <main className="min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
            {activeTab?.type === "analytics" ? (
              <AnalyticsView />
            ) : activeTab?.type === "document" ? (
              <div className="flex h-full items-center justify-center p-8 text-sm text-[var(--text-muted)]">
                Reader canvas for {activeTab.title} (Stage 3)
              </div>
            ) : (
              <LibraryView />
            )}
          </main>

          {rightPaneOpen && (
            <>
              <ResizeHandle
                side="right"
                currentWidth={rightPaneWidth}
                onResize={setRightPaneWidth}
              />
              <RightPane />
            </>
          )}
        </div>
      </div>

      <CommandPalette />
    </div>
  );
}
