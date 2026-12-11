import { useEffect, useRef } from "react";
import { recordReadingHeartbeat } from "../lib/tauri";
import { useAnalyticsStore } from "../stores/useAnalyticsStore";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useReaderStore } from "../stores/useReaderStore";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

const IDLE_THRESHOLD_MS = 120_000;
const HEARTBEAT_INTERVAL_SECONDS = 15;

export function useReadingTimer() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeDocId =
    activeTab?.type === "document" && activeTab.documentId
      ? activeTab.documentId
      : null;
  const activeFormat = activeTab?.format ?? "pdf";

  const lastActivityRef = useRef<number>(Date.now());
  const windowFocusedRef = useRef<boolean>(
    typeof document !== "undefined" ? document.hasFocus() : true,
  );
  const pendingSecondsRef = useRef<number>(0);
  const sessionSecondsRef = useRef<number>(0);
  const elapsedByDocRef = useRef<Record<string, number>>({});
  const lastSectionPosRef = useRef<number | null>(null);
  const pagesCoveredRef = useRef<number>(0);

  useEffect(() => {
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const onFocus = () => {
      windowFocusedRef.current = true;
      lastActivityRef.current = Date.now();
    };
    const onBlur = () => {
      windowFocusedRef.current = false;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        windowFocusedRef.current = true;
        lastActivityRef.current = Date.now();
      } else {
        windowFocusedRef.current = false;
      }
    };

    const events = ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "scroll"];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!activeDocId) {
      useAnalyticsStore.getState().setTimerState({
        activeDocId: null,
        sessionSeconds: 0,
        timerStatus: "idle",
      });
      return;
    }

    const doc = useLibraryStore
      .getState()
      .documents.find((d) => d.id === activeDocId);
    const initialSeconds = Math.max(
      doc?.totalActiveSeconds ?? 0,
      elapsedByDocRef.current[activeDocId] ?? 0,
    );

    pendingSecondsRef.current = 0;
    sessionSecondsRef.current = initialSeconds;
    elapsedByDocRef.current[activeDocId] = initialSeconds;
    lastSectionPosRef.current = null;
    pagesCoveredRef.current = 0;
    lastActivityRef.current = Date.now();

    useAnalyticsStore.getState().setTimerState({
      activeDocId,
      sessionSeconds: initialSeconds,
      timerStatus: "active",
    });

    const flushHeartbeat = (docId: string) => {
      const secs = pendingSecondsRef.current;
      if (secs <= 0) return;
      pendingSecondsRef.current = 0;
      const pagesDelta = pagesCoveredRef.current;
      pagesCoveredRef.current = 0;

      const readerSession = useReaderStore.getState().sessions[docId];
      const doc = useLibraryStore.getState().documents.find((d) => d.id === docId);
      const progressPct = readerSession?.progressPct ?? doc?.progressPct ?? 0;

      const sectionPos =
        activeFormat === "epub"
          ? (readerSession?.currentSpineIndex ?? 0) + 1
          : readerSession?.currentPage ?? 1;
      const sectionKey =
        activeFormat === "epub" ? `chapter-${sectionPos}` : `page-${sectionPos}`;
      const sectionLabel =
        activeFormat === "epub" ? `Chapter ${sectionPos}` : `Page ${sectionPos}`;

      void recordReadingHeartbeat({
        documentId: docId,
        activeSeconds: secs,
        progressPct,
        pagesCovered: pagesDelta,
        sectionKey,
        sectionLabel,
      }).then((updatedTotal) => {
        if (updatedTotal > 0) {
          elapsedByDocRef.current[docId] = Math.max(
            elapsedByDocRef.current[docId] ?? 0,
            updatedTotal,
          );
          useLibraryStore
            .getState()
            .patchDocumentLocal(docId, { totalActiveSeconds: updatedTotal });
        }
      });
    };

    const interval = window.setInterval(() => {
      const isIdle = Date.now() - lastActivityRef.current >= IDLE_THRESHOLD_MS;
      const isFocused =
        windowFocusedRef.current && document.visibilityState === "visible";

      if (!isFocused || isIdle) {
        useAnalyticsStore.getState().setTimerState({ timerStatus: "paused" });
        if (pendingSecondsRef.current > 0) {
          flushHeartbeat(activeDocId);
        }
        return;
      }

      const readerSession = useReaderStore.getState().sessions[activeDocId];
      const currentPos =
        activeFormat === "epub"
          ? (readerSession?.currentSpineIndex ?? 0) + 1
          : readerSession?.currentPage ?? 1;
      if (
        lastSectionPosRef.current !== null &&
        currentPos !== lastSectionPosRef.current
      ) {
        pagesCoveredRef.current += Math.abs(currentPos - lastSectionPosRef.current);
      }
      lastSectionPosRef.current = currentPos;

      pendingSecondsRef.current += 1;
      sessionSecondsRef.current += 1;
      elapsedByDocRef.current[activeDocId] = sessionSecondsRef.current;

      useAnalyticsStore.getState().setTimerState({
        timerStatus: "active",
        sessionSeconds: sessionSecondsRef.current,
      });

      if (pendingSecondsRef.current >= HEARTBEAT_INTERVAL_SECONDS) {
        flushHeartbeat(activeDocId);
      }
    }, 1000);

    const onBeforeUnload = () => flushHeartbeat(activeDocId);
    window.addEventListener("beforeunload", onBeforeUnload);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("beforeunload", onBeforeUnload);
      flushHeartbeat(activeDocId);
    };
  }, [activeDocId, activeFormat]);
}
