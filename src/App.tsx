import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { AnalyticsView } from "./components/analytics/AnalyticsView";
import { CommandPalette } from "./components/layout/CommandPalette";
import { NotebookView } from "./components/notes/NotebookView";
import { ErrorBoundary } from "./components/layout/ErrorBoundary";
import { IconRail } from "./components/layout/IconRail";
import { ResizeHandle } from "./components/layout/ResizeHandle";
import { RightPane } from "./components/layout/RightPane";
import { SidebarLeft } from "./components/layout/SidebarLeft";
import { StartupSplash } from "./components/layout/StartupSplash";
import { TabBar } from "./components/layout/TabBar";
import { DocumentInspectorModal } from "./components/library/DocumentInspectorModal";
import { ImportProgressBanner } from "./components/library/ImportProgressBanner";
import { LibraryView } from "./components/library/LibraryView";
import { DocumentReader } from "./components/reader/DocumentReader";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useLibraryEvents } from "./hooks/useLibraryEvents";
import { usePdfCoverQueue } from "./hooks/usePdfCoverQueue";
import { useReadingTimer } from "./hooks/useReadingTimer";
import { openExternalUrl } from "./lib/tauri";
import { useLibraryStore } from "./stores/useLibraryStore";
import { useReaderStore } from "./stores/useReaderStore";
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

  const loadAll = useLibraryStore((s) => s.loadAll);
  const toast = useLibraryStore((s) => s.toast);
  const clearToast = useLibraryStore((s) => s.clearToast);
  const [bootPhase, setBootPhase] = useState<"loading" | "exiting" | "ready">("loading");

  useKeyboardShortcuts();
  useReadingTimer();
  usePdfCoverQueue();
  const { isDraggingFiles } = useLibraryEvents();

  useEffect(() => {
    let cancelled = false;
    let fadeTimer: number | undefined;
    void Promise.all([
      hydrateSettings(),
      useReaderStore.getState().hydrateReaderPrefs(),
      loadAll(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 420)),
    ]).then(() => {
      if (cancelled) return;
      setBootPhase("exiting");
      fadeTimer = window.setTimeout(() => {
        if (!cancelled) setBootPhase("ready");
      }, 320);
    });
    return () => {
      cancelled = true;
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer);
    };
  }, [hydrateSettings, loadAll]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.backgroundColor = "";
  }, [theme]);

  // Prevent any external http(s)/mailto link anywhere in the app from hijacking the Tauri webview.
  useEffect(() => {
    const handleCaptureClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a[href]");
      if (!anchor) return;
      const href = (anchor.getAttribute("href") ?? "").trim();
      if (/^(https?:|mailto:)/i.test(href)) {
        e.preventDefault();
        e.stopPropagation();
        void openExternalUrl(href);
      }
    };
    document.addEventListener("click", handleCaptureClick, true);
    return () => document.removeEventListener("click", handleCaptureClick, true);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => clearToast(), 3600);
    return () => window.clearTimeout(timer);
  }, [clearToast, toast]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const openDocTabs = tabs.filter(
    (t) => t.type === "document" && Boolean(t.documentId),
  );
  const hasAnalyticsTab = tabs.some((t) => t.type === "analytics");
  const hasNotebookTab = tabs.some((t) => t.type === "notebook");

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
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

          <main className="relative min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
            <div
              aria-hidden={activeTab?.type !== "library"}
              inert={activeTab?.type !== "library" || undefined}
              className={
                activeTab?.type === "library"
                  ? "absolute inset-0 z-10 visible"
                  : "absolute inset-0 z-0 invisible pointer-events-none"
              }
            >
              <LibraryView isActive={activeTab?.type === "library"} />
            </div>

            {hasAnalyticsTab && (
              <div
                aria-hidden={activeTab?.type !== "analytics"}
                inert={activeTab?.type !== "analytics" || undefined}
                className={
                  activeTab?.type === "analytics"
                    ? "absolute inset-0 z-10 visible"
                    : "absolute inset-0 z-0 invisible pointer-events-none"
                }
              >
                <AnalyticsView isActive={activeTab?.type === "analytics"} />
              </div>
            )}

            {hasNotebookTab && (
              <div
                aria-hidden={activeTab?.type !== "notebook"}
                inert={activeTab?.type !== "notebook" || undefined}
                className={
                  activeTab?.type === "notebook"
                    ? "absolute inset-0 z-10 visible"
                    : "absolute inset-0 z-0 invisible pointer-events-none"
                }
              >
                <NotebookView isActive={activeTab?.type === "notebook"} />
              </div>
            )}

            {openDocTabs.map((tab) => {
              const isActive = tab.id === activeTab?.id;
              return (
                <div
                  key={tab.id}
                  aria-hidden={!isActive}
                  inert={!isActive || undefined}
                  className={
                    isActive
                      ? "absolute inset-0 z-10 visible"
                      : "absolute inset-0 z-0 invisible pointer-events-none"
                  }
                >
                  <ErrorBoundary label="Reader">
                    <DocumentReader documentId={tab.documentId!} isActive={isActive} />
                  </ErrorBoundary>
                </div>
              );
            })}
          </main>

          {rightPaneOpen && (
            <>
              <ResizeHandle
                side="right"
                currentWidth={rightPaneWidth}
                onResize={setRightPaneWidth}
              />
              <ErrorBoundary label="Right Pane">
                <RightPane />
              </ErrorBoundary>
            </>
          )}
        </div>
      </div>

      <CommandPalette />
      <DocumentInspectorModal />
      <ImportProgressBanner />

      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)]/85 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-10 py-8 text-center">
            <Upload className="h-8 w-8 text-[var(--accent)]" strokeWidth={1.75} />
            <div className="text-base font-medium text-[var(--text-primary)] font-serif-reader">
              Drop EPUB or PDF files to add to Papirust
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Folders are scanned recursively for books and papers
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{ boxShadow: "var(--shadow-soft)" }}
          className="fixed bottom-4 right-4 z-40 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
        >
          {toast}
        </div>
      )}

      {bootPhase !== "ready" && <StartupSplash exiting={bootPhase === "exiting"} />}
    </div>
  );
}
