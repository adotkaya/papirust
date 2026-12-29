import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Crop,
  File,
  Highlighter,
  Loader2,
  Palette,
  Pin,
  Rows3,
  ScanLine,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { openPdfDocument, pdfDocRegistry, pdfjsLib } from "../../../lib/pdfWorker";
import {
  clearDocPdfPageCache,
  clearDocPdfThumbnails,
  computeCanvasCrop,
  generateThumbnailFromCanvas,
  getCachedPdfPage,
  getCachedPdfThumbnail,
  makePdfPageCacheKey,
  PDF_PRIORITY_BACKGROUND,
  PDF_PRIORITY_CURRENT,
  PDF_PRIORITY_NEXT,
  PDF_PRIORITY_PREV,
  pdfRenderQueue,
  setCachedPdfPage,
  setCachedPdfThumbnail,
} from "../../../lib/pdfRenderQueue";
import {
  readDocumentBytes,
  saveDocumentCover,
  saveReadingProgress,
} from "../../../lib/tauri";
import {
  EMPTY_HIGHLIGHTS,
  useAnnotationStore,
} from "../../../stores/useAnnotationStore";
import { useAnalyticsStore } from "../../../stores/useAnalyticsStore";
import { useLibraryStore } from "../../../stores/useLibraryStore";
import { useReaderStore } from "../../../stores/useReaderStore";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";
import type { HighlightColor, NormalizedRect } from "../../../types/annotations";
import type { DocumentItem } from "../../../types/library";
import type { OutlineItem, ReaderSurface, SavedLocation } from "../../../types/reader";
import { HighlightActionPopover } from "../HighlightActionPopover";
import { HighlightToolbar } from "../HighlightToolbar";
import {
  PdfPageCanvas,
  type PdfHighlightClickPayload,
  type PdfSelectionPayload,
} from "./PdfPageCanvas";
import { PdfSplitPeek } from "./PdfSplitPeek";

interface PdfReaderProps {
  doc: DocumentItem;
  isActive?: boolean;
}

const SURFACES: Array<{ id: ReaderSurface; label: string }> = [
  { id: "match", label: "Match App" },
  { id: "papyrus", label: "Papyrus" },
  { id: "sepia", label: "Sepia" },
  { id: "obsidian", label: "Obsidian" },
];

async function resolvePdfOutline(pdf: PDFDocumentProxy): Promise<OutlineItem[]> {
  const rawOutline = await pdf.getOutline();
  if (!rawOutline || rawOutline.length === 0) return [];

  let counter = 0;
  const mapItems = async (
    items: NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>,
  ): Promise<OutlineItem[]> => {
    const out: OutlineItem[] = [];
    for (const item of items) {
      counter += 1;
      let pageNum: number | undefined;
      try {
        let dest = item.dest;
        if (typeof dest === "string") {
          dest = await pdf.getDestination(dest);
        }
        if (Array.isArray(dest) && dest[0]) {
          const ref = dest[0];
          const idx = await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
          pageNum = idx + 1;
        }
      } catch {
        // Ignore unresolvable outline destinations.
      }
      const children = item.items?.length ? await mapItems(item.items) : [];
      out.push({
        id: `outline-${counter}`,
        title: item.title || "Untitled Section",
        page: pageNum,
        children,
      });
    }
    return out;
  };

  return mapItems(rawOutline);
}

export function PdfReader({ doc, isActive = true }: PdfReaderProps) {
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const appTheme = useWorkspaceStore((s) => s.theme);
  const readerSurface = useReaderStore((s) => s.readerSurface);
  const pdfViewMode = useReaderStore((s) => s.pdfViewMode);
  const pdfZoomMode = useReaderStore((s) => s.pdfZoomMode);
  const pdfScale = useReaderStore((s) => s.pdfScale);
  const pdfMarginCrop = useReaderStore((s) => s.pdfMarginCrop);
  const session = useReaderStore((s) => s.sessions[doc.id]);

  const setReaderSurface = useReaderStore((s) => s.setReaderSurface);
  const setPdfViewMode = useReaderStore((s) => s.setPdfViewMode);
  const setPdfZoomMode = useReaderStore((s) => s.setPdfZoomMode);
  const setPdfScale = useReaderStore((s) => s.setPdfScale);
  const togglePdfMarginCrop = useReaderStore((s) => s.togglePdfMarginCrop);
  const initSession = useReaderStore((s) => s.initSession);
  const updateSession = useReaderStore((s) => s.updateSession);
  const setOutline = useReaderStore((s) => s.setOutline);
  const loadBookmarks = useReaderStore((s) => s.loadBookmarks);
  const pushJumpHistory = useReaderStore((s) => s.pushJumpHistory);
  const navigateHistory = useReaderStore((s) => s.navigateHistory);
  const setPinnedPage = useReaderStore((s) => s.setPinnedPage);

  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [basePageSize, setBasePageSize] = useState({ width: 612, height: 792 });
  const [containerSize, setContainerSize] = useState({ width: 900, height: 700 });
  const [pageInput, setPageInput] = useState("1");
  const [surfaceMenuOpen, setSurfaceMenuOpen] = useState(false);
  const [readingRuler, setReadingRuler] = useState(false);
  const rulerRef = useRef<HTMLDivElement>(null);
  const dashboard = useAnalyticsStore((s) => s.dashboard);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [searchIdx, setSearchIdx] = useState(0);
  const [searching, setSearching] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<PdfSelectionPayload | null>(
    null,
  );
  const [activeHighlightPopover, setActiveHighlightPopover] =
    useState<PdfHighlightClickPayload | null>(null);
  const [editingAreaHighlightId, setEditingAreaHighlightId] = useState<string | null>(null);

  const highlights =
    useAnnotationStore((s) => s.highlightsByDoc[doc.id]) ?? EMPTY_HIGHLIGHTS;
  const focusedHighlightId = useAnnotationStore((s) => s.focusedHighlightId);
  const areaSelectMode = useAnnotationStore((s) => s.areaSelectMode);
  const addHighlight = useAnnotationStore((s) => s.addHighlight);
  const editHighlight = useAnnotationStore((s) => s.editHighlight);
  const removeHighlight = useAnnotationStore((s) => s.removeHighlight);
  const setFocusedHighlightId = useAnnotationStore((s) => s.setFocusedHighlightId);
  const toggleAreaSelectMode = useAnnotationStore((s) => s.toggleAreaSelectMode);
  const setAreaSelectMode = useAnnotationStore((s) => s.setAreaSelectMode);

  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const progressTimerRef = useRef<number | null>(null);
  const restoredRef = useRef(false);
  const currentPageRef = useRef(1);
  const handledJumpNonceRef = useRef<number | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const lastScrollTopRef = useRef(0);
  const pdfViewModeRef = useRef(pdfViewMode);
  pdfViewModeRef.current = pdfViewMode;
  const surfaceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!surfaceMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSurfaceMenuOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && !surfaceMenuRef.current?.contains(target)) {
        setSurfaceMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [surfaceMenuOpen]);

  const initialPage = useMemo(() => {
    if (!doc.lastLocation) return 1;
    try {
      const parsed = JSON.parse(doc.lastLocation) as SavedLocation;
      return parsed.page && parsed.page >= 1 ? parsed.page : 1;
    } catch {
      return 1;
    }
  }, [doc.lastLocation]);

  const [renderRange, setRenderRange] = useState<[number, number]>(() => [
    Math.max(1, initialPage - 1),
    initialPage + 2,
  ]);
  const scrollRafRef = useRef<number | null>(null);

  const currentPage = session?.currentPage ?? initialPage;
  currentPageRef.current = currentPage;
  const totalPages = session?.totalPages ?? pdf?.numPages ?? doc.pageCount ?? 0;
  const pinnedPage = session?.pinnedPage ?? null;
  const canGoBack = (session?.jumpIndex ?? -1) > 0;
  const canGoForward =
    session !== undefined && session.jumpIndex < session.jumpHistory.length - 1;

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) {
        window.clearTimeout(progressTimerRef.current);
      }
    };
  }, []);

  // Track container dimensions for Fit Width / Fit Page calculations.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      if (!isActiveRef.current) return;
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w < 100 || h < 100) continue;
        setContainerSize((prev) =>
          Math.abs(w - prev.width) > 16 || Math.abs(h - prev.height) > 16
            ? { width: w, height: h }
            : prev,
        );
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track scrollTop while active so tab switches never lose continuous scroll position.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onScroll = () => {
      if (isActiveRef.current) {
        lastScrollTopRef.current = el.scrollTop;
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Re-sync viewport dimensions and scroll position when returning to this tab.
  useEffect(() => {
    if (!isActive) {
      setPendingSelection(null);
      setActiveHighlightPopover(null);
      setEditingAreaHighlightId(null);
      return;
    }
    const el = viewportRef.current;
    if (!el) return;

    const w = Math.round(el.clientWidth);
    const h = Math.round(el.clientHeight);
    if (w >= 100 && h >= 100) {
      setContainerSize((prev) =>
        Math.abs(w - prev.width) > 16 || Math.abs(h - prev.height) > 16
          ? { width: w, height: h }
          : prev,
      );
    }

    const rafId = window.requestAnimationFrame(() => {
      if (
        pdfViewModeRef.current === "continuous" &&
        el.scrollTop === 0 &&
        lastScrollTopRef.current > 0
      ) {
        programmaticScrollUntilRef.current = Date.now() + 250;
        el.scrollTop = lastScrollTopRef.current;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive]);

  // Load PDF bytes, outline, bookmarks, and generate cover if missing.
  // Intentionally depends only on doc.id so progress/cover saves never reload the PDF.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    let coverQueueHandle: { cancel: () => void } | null = null;

    const loadPdf = async () => {
      setLoading(true);
      setError(null);
      restoredRef.current = false;

      const snapshot = useLibraryStore
        .getState()
        .documents.find((d) => d.id === doc.id);
      let startPage = 1;
      if (snapshot?.lastLocation) {
        try {
          const parsed = JSON.parse(snapshot.lastLocation) as SavedLocation;
          if (parsed.page && parsed.page >= 1) startPage = parsed.page;
        } catch {
          // Ignore invalid JSON.
        }
      }

      try {
        const bytes = await readDocumentBytes(doc.id);
        if (cancelled) return;
        loadingTask = openPdfDocument(bytes);
        const loadedDoc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        pdfDocRegistry.set(doc.id, loadedDoc);
        setPdf(loadedDoc);

        const firstPage = await loadedDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        firstPage.cleanup();
        if (!cancelled) {
          setBasePageSize({ width: vp.width, height: vp.height });
        }

        const safeInitial = Math.min(startPage, loadedDoc.numPages);
        initSession(doc.id, {
          currentPage: safeInitial,
          totalPages: loadedDoc.numPages,
          progressPct: (safeInitial / loadedDoc.numPages) * 100,
        });
        setPageInput(String(safeInitial));

        const outline = await resolvePdfOutline(loadedDoc);
        if (!cancelled) {
          setOutline(doc.id, outline);
        }
        await loadBookmarks(doc.id);
        await useAnnotationStore.getState().loadDocumentAnnotations(doc.id);

        // Schedule cover thumbnail generation in the background so opening stays instant.
        if (!snapshot?.coverPath) {
          const handle = pdfRenderQueue.enqueue({
            priority: PDF_PRIORITY_BACKGROUND,
            preemptible: true,
            run: async (signal) => {
              if (cancelled || signal.aborted) return;
              const coverPage = await loadedDoc.getPage(1);
              try {
                if (cancelled || signal.aborted) return;
                const baseVp = coverPage.getViewport({ scale: 1 });
                const thumbScale = 240 / Math.max(1, baseVp.width);
                const thumbVp = coverPage.getViewport({ scale: thumbScale });
                const offscreen = document.createElement("canvas");
                offscreen.width = Math.floor(thumbVp.width);
                offscreen.height = Math.floor(thumbVp.height);
                const ctx = offscreen.getContext("2d");
                if (!ctx) return;

                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, offscreen.width, offscreen.height);

                const task = coverPage.render({
                  canvas: offscreen,
                  canvasContext: ctx,
                  viewport: thumbVp,
                });
                const onAbort = () => task.cancel();
                signal.addEventListener("abort", onAbort, { once: true });
                try {
                  await task.promise;
                } finally {
                  signal.removeEventListener("abort", onAbort);
                }

                if (cancelled || signal.aborted) return;
                const blob = await new Promise<Blob | null>((resolve) =>
                  offscreen.toBlob(resolve, "image/png"),
                );
                offscreen.width = 0;
                offscreen.height = 0;
                if (blob && !cancelled) {
                  const buf = new Uint8Array(await blob.arrayBuffer());
                  const savedFilename = await saveDocumentCover(doc.id, buf);
                  if (savedFilename) {
                    useLibraryStore
                      .getState()
                      .patchDocumentLocal(doc.id, { coverPath: savedFilename });
                  }
                }
              } finally {
                coverPage.cleanup();
              }
            },
          });
          coverQueueHandle = handle;
          void handle.promise.catch(() => {
            // Ignore cancelled or failed background cover generation.
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load PDF");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      coverQueueHandle?.cancel();
      pageRefs.current = {};
      clearDocPdfPageCache(doc.id);
      clearDocPdfThumbnails(doc.id);
      pdfDocRegistry.delete(doc.id);
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [doc.id, initSession, loadBookmarks, setOutline]);

  const effectiveScale = useMemo(() => {
    let raw = pdfScale;
    if (pdfZoomMode === "fit-width") {
      const availWidth = Math.max(280, containerSize.width - 72);
      const divisor = pdfViewMode === "two-page" ? basePageSize.width * 2 + 20 : basePageSize.width;
      raw = Math.min(2.6, Math.max(0.45, availWidth / divisor));
    } else if (pdfZoomMode === "fit-page") {
      const availWidth = Math.max(280, containerSize.width - 72);
      const availHeight = Math.max(280, containerSize.height - 56);
      const divisor = pdfViewMode === "two-page" ? basePageSize.width * 2 + 20 : basePageSize.width;
      raw = Math.min(
        2.6,
        Math.max(0.45, Math.min(availWidth / divisor, availHeight / basePageSize.height)),
      );
    }
    return Math.round(raw * 100) / 100;
  }, [basePageSize, containerSize, pdfScale, pdfViewMode, pdfZoomMode]);

  // Pre-render the next page(s) in the background for instant page-turn in single/two-page modes.
  useEffect(() => {
    if (!isActive || !pdf || loading || pdfViewMode === "continuous" || totalPages <= 1) return;

    const targets: number[] = [];
    if (pdfViewMode === "single") {
      if (currentPage + 1 <= totalPages) targets.push(currentPage + 1);
    } else if (pdfViewMode === "two-page") {
      const left = currentPage % 2 === 1 ? currentPage : currentPage - 1;
      const right = left + 1;
      if (right + 1 <= totalPages) targets.push(right + 1);
      if (right + 2 <= totalPages) targets.push(right + 2);
    }
    if (targets.length === 0) return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const handles: Array<{ cancel: () => void }> = [];

    for (const targetPage of targets) {
      const cacheKey = makePdfPageCacheKey(
        doc.id,
        targetPage,
        effectiveScale,
        dpr,
        pdfMarginCrop,
      );
      if (getCachedPdfPage(cacheKey)) continue;

      const handle = pdfRenderQueue.enqueue({
        priority: PDF_PRIORITY_NEXT,
        run: async (signal) => {
          if (cancelled || signal.aborted) return;
          const page = await pdf.getPage(targetPage);
          try {
            if (cancelled || signal.aborted) return;
            const viewport = page.getViewport({ scale: effectiveScale });
            const offscreen = document.createElement("canvas");
            offscreen.width = Math.floor(viewport.width * dpr);
            offscreen.height = Math.floor(viewport.height * dpr);
            const offCtx = offscreen.getContext("2d");
            if (!offCtx) return;

            const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
            const task = page.render({
              canvas: offscreen,
              canvasContext: offCtx,
              viewport,
              transform,
            });
            const onAbort = () => task.cancel();
            signal.addEventListener("abort", onAbort, { once: true });
            try {
              await task.promise;
            } finally {
              signal.removeEventListener("abort", onAbort);
            }

            if (cancelled || signal.aborted) {
              offscreen.width = 0;
              offscreen.height = 0;
              return;
            }

            const cropBox = pdfMarginCrop ? computeCanvasCrop(offscreen) : null;
            setCachedPdfPage(cacheKey, {
              canvas: offscreen,
              cssWidth: Math.floor(viewport.width),
              cssHeight: Math.floor(viewport.height),
              cropBox,
            });
            if (!getCachedPdfThumbnail(doc.id, targetPage)) {
              const thumb = generateThumbnailFromCanvas(offscreen);
              if (thumb) {
                setCachedPdfThumbnail(doc.id, targetPage, thumb);
              }
            }
          } finally {
            page.cleanup();
          }
        },
      });
      handles.push(handle);
      void handle.promise.catch(() => {
        // Ignore cancelled/failed background prefetch.
      });
    }

    return () => {
      cancelled = true;
      for (const h of handles) h.cancel();
    };
  }, [
    currentPage,
    doc.id,
    effectiveScale,
    isActive,
    loading,
    pdf,
    pdfMarginCrop,
    pdfViewMode,
    totalPages,
  ]);

  const persistProgress = useCallback(
    (page: number, numPages: number) => {
      if (numPages <= 0) return;
      const pct = (page / numPages) * 100;
      updateSession(doc.id, { currentPage: page, progressPct: pct });
      if (progressTimerRef.current) {
        window.clearTimeout(progressTimerRef.current);
      }
      progressTimerRef.current = window.setTimeout(() => {
        const lastLocation = JSON.stringify({ page });
        void saveReadingProgress(doc.id, pct, lastLocation, numPages).then(() => {
          useLibraryStore.getState().patchDocumentLocal(doc.id, {
            progressPct: pct,
            lastLocation,
            pageCount: numPages,
          });
        });
      }, 600);
    },
    [doc.id, updateSession],
  );

  const recomputeVisiblePages = useCallback(() => {
    const root = viewportRef.current;
    if (!root || !pdf || loading || pdfViewMode !== "continuous" || totalPages <= 0) {
      return;
    }

    const rootRect = root.getBoundingClientRect();
    const viewHeight = root.clientHeight;
    if (viewHeight <= 0) return;

    let firstVisible: number | null = null;
    let lastVisible: number | null = null;
    let bestPage = currentPageRef.current;
    let bestOverlap = -1;
    let closestCenterDist = Number.POSITIVE_INFINITY;
    const viewCenter = viewHeight / 2;

    for (let p = 1; p <= totalPages; p += 1) {
      const el = pageRefs.current[p];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const top = rect.top - rootRect.top;
      const bottom = rect.bottom - rootRect.top;

      if (bottom >= -120 && top <= viewHeight + 120) {
        if (firstVisible === null) firstVisible = p;
        lastVisible = p;
      }

      const overlap = Math.min(bottom, viewHeight) - Math.max(top, 0);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestPage = p;
      }

      if (bestOverlap <= 0) {
        const centerDist = Math.abs((top + bottom) / 2 - viewCenter);
        if (centerDist < closestCenterDist) {
          closestCenterDist = centerDist;
          bestPage = p;
        }
      }
    }

    if (firstVisible !== null && lastVisible !== null) {
      const nextStart = Math.max(1, firstVisible - 1);
      const nextEnd = Math.min(totalPages, lastVisible + 2);
      setRenderRange((prev) =>
        prev[0] === nextStart && prev[1] === nextEnd ? prev : [nextStart, nextEnd],
      );
    }

    if (
      isActiveRef.current &&
      Date.now() >= programmaticScrollUntilRef.current &&
      bestPage !== currentPageRef.current
    ) {
      setPageInput(String(bestPage));
      persistProgress(bestPage, totalPages);
    }
  }, [loading, pdf, pdfViewMode, persistProgress, totalPages]);

  const jumpToPage = useCallback(
    (targetPage: number, recordHistory = false) => {
      if (totalPages <= 0) return;
      const clamped = Math.min(totalPages, Math.max(1, targetPage));
      if (recordHistory && clamped !== currentPage) {
        pushJumpHistory(doc.id, { page: currentPage, label: `Page ${currentPage}` });
      }
      setPageInput(String(clamped));
      persistProgress(clamped, totalPages);

      if (pdfViewMode === "continuous") {
        setRenderRange([
          Math.max(1, clamped - 1),
          Math.min(totalPages, clamped + 2),
        ]);
        programmaticScrollUntilRef.current = Date.now() + 300;
        const el = pageRefs.current[clamped];
        el?.scrollIntoView({ behavior: "auto", block: "start" });
        window.requestAnimationFrame(() => recomputeVisiblePages());
      } else if (viewportRef.current) {
        viewportRef.current.scrollTop = 0;
      }
    },
    [
      currentPage,
      doc.id,
      pdfViewMode,
      persistProgress,
      pushJumpHistory,
      recomputeVisiblePages,
      totalPages,
    ],
  );

  // Handle jumps requested from Outline / Thumbnails / Bookmarks / History.
  useEffect(() => {
    const jump = session?.pendingJump;
    if (!jump || typeof jump.page !== "number") return;
    if (handledJumpNonceRef.current === jump.nonce) return;
    handledJumpNonceRef.current = jump.nonce;
    jumpToPage(jump.page, false);
  }, [jumpToPage, session?.pendingJump]);

  // Restore saved page scroll position once loaded.
  useEffect(() => {
    if (!pdf || loading || restoredRef.current) return;
    restoredRef.current = true;
    if (pdfViewMode === "continuous") {
      setRenderRange([
        Math.max(1, initialPage - 1),
        Math.min(totalPages, initialPage + 2),
      ]);
      if (initialPage > 1) {
        programmaticScrollUntilRef.current = Date.now() + 300;
        requestAnimationFrame(() => {
          pageRefs.current[initialPage]?.scrollIntoView({ block: "start" });
          requestAnimationFrame(() => recomputeVisiblePages());
        });
      } else {
        requestAnimationFrame(() => recomputeVisiblePages());
      }
    }
  }, [initialPage, loading, pdf, pdfViewMode, recomputeVisiblePages, totalPages]);

  // Scroll-driven viewport virtualization & active-page tracking in continuous mode.
  useEffect(() => {
    if (!pdf || loading || pdfViewMode !== "continuous") return;
    const root = viewportRef.current;
    if (!root) return;

    const scheduleRecompute = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        recomputeVisiblePages();
      });
    };

    root.addEventListener("scroll", scheduleRecompute, { passive: true });
    scheduleRecompute();

    return () => {
      root.removeEventListener("scroll", scheduleRecompute);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [containerSize, effectiveScale, isActive, loading, pdf, pdfViewMode, recomputeVisiblePages]);

  // Reader keyboard & Ctrl+Wheel shortcuts: search, zoom, and page skipping.
  useEffect(() => {
    if (!isActive) return;
    const isTypingTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        useWorkspaceStore.getState().commandPaletteOpen ||
        Boolean(useLibraryStore.getState().editingDocumentId)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const key = e.key.toLowerCase();
        if (key === "f" || e.code === "KeyF") {
          e.preventDefault();
          setSearchOpen((v) => !v);
          return;
        }
        if (e.key === "=" || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd") {
          e.preventDefault();
          setPdfScale(effectiveScale + 0.15);
          return;
        }
        if (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract") {
          e.preventDefault();
          setPdfScale(effectiveScale - 0.15);
          return;
        }
        if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") {
          e.preventDefault();
          setPdfZoomMode("fit-width");
          return;
        }
        return;
      }

      if (e.altKey || isTypingTarget(e.target)) return;

      const vp = viewportRef.current;
      if (e.key === "ArrowDown" && vp) {
        e.preventDefault();
        vp.scrollBy({ top: 110, behavior: "auto" });
        return;
      }
      if (e.key === "ArrowUp" && vp) {
        e.preventDefault();
        vp.scrollBy({ top: -110, behavior: "auto" });
        return;
      }
      if (e.key === " " && vp) {
        e.preventDefault();
        const delta = Math.round(vp.clientHeight * 0.8);
        vp.scrollBy({ top: e.shiftKey ? -delta : delta, behavior: "auto" });
        return;
      }
      if (e.key === "Home" && vp) {
        e.preventDefault();
        vp.scrollTop = 0;
        return;
      }
      if (e.key === "End" && vp) {
        e.preventDefault();
        vp.scrollTop = vp.scrollHeight;
        return;
      }

      const step = pdfViewMode === "two-page" ? 2 : 1;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        jumpToPage(currentPage + step);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        jumpToPage(currentPage - step);
      }
    };

    const viewportEl = viewportRef.current;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setPdfScale(effectiveScale + delta);
    };

    window.addEventListener("keydown", onKeyDown);
    viewportEl?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      viewportEl?.removeEventListener("wheel", onWheel);
    };
  }, [currentPage, effectiveScale, isActive, jumpToPage, pdfViewMode, setPdfScale, setPdfZoomMode]);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdf || !searchQuery.trim()) {
      setSearchMatches([]);
      return;
    }
    setSearching(true);
    try {
      const needle = searchQuery.trim().toLowerCase();
      const hits: number[] = [];
      for (let p = 1; p <= pdf.numPages; p += 1) {
        const page = await pdf.getPage(p);
        try {
          const content = await page.getTextContent();
          const text = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .toLowerCase();
          if (text.includes(needle)) {
            hits.push(p);
          }
        } finally {
          page.cleanup();
        }
      }
      setSearchMatches(hits);
      setSearchIdx(0);
      if (hits.length > 0) {
        jumpToPage(hits[0], true);
      }
    } finally {
      setSearching(false);
    }
  };

  const stepSearch = (delta: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (searchIdx + delta + searchMatches.length) % searchMatches.length;
    setSearchIdx(nextIdx);
    jumpToPage(searchMatches[nextIdx], true);
  };

  const handleCommitTextHighlight = async (color: HighlightColor, openNote: boolean) => {
    if (!pendingSelection) return;
    const sel = pendingSelection;
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();
    await addHighlight({
      documentId: doc.id,
      color,
      kind: "text",
      pageNumber: sel.pageNumber,
      locationJson: JSON.stringify({ page: sel.pageNumber, rects: sel.rects }),
      quoteText: sel.quoteText,
      noteMd: "",
    });
    if (openNote) {
      const ws = useWorkspaceStore.getState();
      if (!ws.rightPaneOpen) ws.toggleRightPane();
      ws.setRightPaneTab("highlights");
    }
  };

  const handleCreateAreaHighlight = useCallback(
    async (
      pageNumber: number,
      rect: NormalizedRect,
      anchor: { x: number; y: number },
    ) => {
      setAreaSelectMode(false);
      const created = await addHighlight({
        documentId: doc.id,
        color: "amber",
        kind: "area",
        pageNumber,
        locationJson: JSON.stringify({ page: pageNumber, rects: [rect] }),
        quoteText: `Figure / Area on p. ${pageNumber}`,
        noteMd: "",
      });
      if (created) {
        setActiveHighlightPopover({ highlightId: created.id, x: anchor.x, y: anchor.y });
      }
    },
    [addHighlight, doc.id, setAreaSelectMode],
  );

  const handleSelectHighlight = useCallback(
    (payload: PdfHighlightClickPayload) => {
      setFocusedHighlightId(payload.highlightId);
      setActiveHighlightPopover(payload);
    },
    [setFocusedHighlightId],
  );

  const handleStartEditAreaHighlight = useCallback((id: string) => {
    setActiveHighlightPopover(null);
    setEditingAreaHighlightId(id);
  }, []);

  const handleCommitAreaNote = useCallback(
    (highlightId: string, noteMd: string) => {
      setEditingAreaHighlightId(null);
      void editHighlight(doc.id, highlightId, { noteMd });
    },
    [doc.id, editHighlight],
  );

  const handleCancelEditAreaHighlight = useCallback(() => {
    setEditingAreaHighlightId(null);
  }, []);

  const activePopoverHighlight = activeHighlightPopover
    ? highlights.find((h) => h.id === activeHighlightPopover.highlightId) ?? null
    : null;

  const visiblePages = useMemo(() => {
    if (totalPages <= 0) return [];
    if (pdfViewMode === "single") return [currentPage];
    if (pdfViewMode === "two-page") {
      const left = currentPage % 2 === 1 ? currentPage : currentPage - 1;
      return left + 1 <= totalPages ? [left, left + 1] : [left];
    }
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }, [currentPage, pdfViewMode, totalPages]);

  const approxPageHeight = Math.round(basePageSize.height * effectiveScale);
  const progressPct = totalPages > 0 ? Math.min(100, (currentPage / totalPages) * 100) : 0;

  const remainingLabel = useMemo(() => {
    if (totalPages <= 0 || currentPage >= totalPages) return null;
    const remainingPages = totalPages - currentPage;
    const docPace = dashboard?.documents.find((d) => d.documentId === doc.id)?.pagesPerHour;
    const pace = docPace && docPace > 0 ? docPace : dashboard?.overallPagesPerHour;
    const effectivePace = pace && pace > 0 ? pace : 20;
    const mins = Math.max(1, Math.round((remainingPages / effectivePace) * 60));
    if (mins < 60) return `~${mins}m left`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `~${hrs}h ${rem}m left` : `~${hrs}h left`;
  }, [currentPage, dashboard, doc.id, totalPages]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Calm Reader Toolbar */}
      <div className="flex h-10 min-w-0 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs select-none">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canGoBack}
            title="Back in jump history (Alt+Left)"
            onClick={() => navigateHistory(doc.id, -1)}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canGoForward}
            title="Forward in jump history (Alt+Right)"
            onClick={() => navigateHistory(doc.id, 1)}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => jumpToPage(currentPage - (pdfViewMode === "two-page" ? 2 : 1))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number.parseInt(pageInput, 10);
              if (Number.isFinite(parsed)) jumpToPage(parsed, true);
            }}
            className="flex items-center gap-1"
          >
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-10 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-center font-mono-metrics text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <span className="font-mono-metrics text-[11px] text-[var(--text-muted)]">
              / {totalPages || "—"}
            </span>
          </form>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => jumpToPage(currentPage + (pdfViewMode === "two-page" ? 2 : 1))}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Center: View Modes & Zoom */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              title="Continuous scroll"
              onClick={() => setPdfViewMode("continuous")}
              className={`rounded p-1 ${
                pdfViewMode === "continuous"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Rows3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Single page"
              onClick={() => setPdfViewMode("single")}
              className={`rounded p-1 ${
                pdfViewMode === "single"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <File className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Two-page spread"
              onClick={() => setPdfViewMode("two-page")}
              className={`rounded p-1 ${
                pdfViewMode === "two-page"
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1 py-0.5">
            <button
              type="button"
              title="Zoom out"
              onClick={() => setPdfScale(effectiveScale - 0.15)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono-metrics text-[11px] text-[var(--text-primary)]">
              {Math.round(effectiveScale * 100)}%
            </span>
            <button
              type="button"
              title="Zoom in"
              onClick={() => setPdfScale(effectiveScale + 0.15)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPdfZoomMode(pdfZoomMode === "fit-width" ? "fit-page" : "fit-width")}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {pdfZoomMode === "fit-page" ? "Fit Page" : "Fit Width"}
          </button>

          {remainingLabel && (
            <span className="hidden pl-1 font-mono-metrics text-[11px] text-[var(--text-muted)] lg:inline">
              {remainingLabel}
            </span>
          )}
        </div>

        {/* Right: Area Highlight, Margin Crop, Pin Peek, Surface, Search */}
        <div className="relative flex items-center gap-1">
          <button
            type="button"
            title="Draw box highlight over figure or equation"
            onClick={toggleAreaSelectMode}
            className={`rounded p-1.5 transition-colors ${
              areaSelectMode
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Highlighter className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Toggle reading ruler"
            onClick={() => {
              setReadingRuler((v) => !v);
              if (rulerRef.current) {
                rulerRef.current.style.opacity = "0";
              }
            }}
            className={`rounded p-1.5 transition-colors ${
              readingRuler
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <ScanLine className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Auto margin-crop"
            onClick={togglePdfMarginCrop}
            className={`rounded p-1.5 transition-colors ${
              pdfMarginCrop
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Crop className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Pin current page to Split Peek"
            onClick={() =>
              setPinnedPage(doc.id, pinnedPage === currentPage ? null : currentPage)
            }
            className={`rounded p-1.5 transition-colors ${
              pinnedPage !== null
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>

          <div ref={surfaceMenuRef} className="relative">
            <button
              type="button"
              title="Paper surface theme"
              onClick={() => setSurfaceMenuOpen((v) => !v)}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <Palette className="h-3.5 w-3.5" />
            </button>

            {surfaceMenuOpen && (
              <div
                style={{ boxShadow: "var(--shadow-soft)" }}
                className="absolute right-0 top-9 z-30 w-36 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1"
              >
                {SURFACES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setReaderSurface(s.id);
                      setSurfaceMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs ${
                      readerSurface === s.id
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            title="Search in PDF (Ctrl+F)"
            onClick={() => setSearchOpen((v) => !v)}
            className={`rounded p-1.5 transition-colors ${
              searchOpen
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <form
          onSubmit={runSearch}
          className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 text-xs"
        >
          <div className="flex flex-1 items-center gap-2">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSearchOpen(false);
                }
              }}
              placeholder="Find in PDF..."
              className="w-64 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="rounded bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-fg)]"
            >
              {searching ? "Searching..." : "Find"}
            </button>
          </div>
          <div className="flex items-center gap-1.5 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
            <span>
              {searchMatches.length > 0
                ? `${searchIdx + 1} / ${searchMatches.length} pages`
                : "0 matches"}
            </span>
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => stepSearch(-1)}
              className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => stepSearch(1)}
              className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="rounded p-1 hover:bg-[var(--bg-hover)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      )}

      {/* Subtle 2px reading progress bar */}
      <div className="h-[2px] w-full shrink-0 bg-[var(--border-subtle)]/50">
        <div
          className="h-full bg-[var(--accent)] transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Main PDF Viewport */}
      <div
        onMouseMove={(e) => {
          if (!readingRuler || !rulerRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          rulerRef.current.style.transform = `translate3d(0, ${Math.round(e.clientY - rect.top)}px, 0) translateY(-50%)`;
          rulerRef.current.style.opacity = "1";
        }}
        onMouseLeave={() => {
          if (rulerRef.current) rulerRef.current.style.opacity = "0";
        }}
        className="relative flex flex-1 flex-col overflow-hidden"
      >
      {readingRuler && (
        <div
          ref={rulerRef}
          style={{ top: 0, opacity: 0 }}
          className="pointer-events-none absolute inset-x-0 z-20 h-7 border-y border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] will-change-transform"
        />
      )}
      <div
        ref={viewportRef}
        tabIndex={-1}
        className="flex flex-1 flex-col items-center overflow-x-auto overflow-y-scroll bg-[var(--bg-canvas)] px-6 py-6 focus:outline-none"
      >
        {loading ? (
          <div className="my-auto flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
            <span>Opening {doc.title}...</span>
          </div>
        ) : error ? (
          <div className="my-auto max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-secondary)]">
            {error}
          </div>
        ) : pdf && pdfViewMode === "two-page" ? (
          <div className="flex items-start justify-center gap-5 py-2">
            {visiblePages.map((p) => (
              <PdfPageCanvas
                key={p}
                docId={doc.id}
                pdf={pdf}
                pageNumber={p}
                scale={effectiveScale}
                initialWidth={basePageSize.width}
                initialHeight={basePageSize.height}
                marginCrop={pdfMarginCrop}
                surface={readerSurface}
                appTheme={appTheme}
                isActive={isActive}
                priority={PDF_PRIORITY_CURRENT}
                highlights={highlights}
                focusedHighlightId={focusedHighlightId}
                editingHighlightId={editingAreaHighlightId}
                areaSelectMode={areaSelectMode}
                searchQuery={searchOpen ? searchQuery : ""}
                onTextSelection={setPendingSelection}
                onCreateAreaHighlight={handleCreateAreaHighlight}
                onSelectHighlight={handleSelectHighlight}
                onStartEditAreaHighlight={handleStartEditAreaHighlight}
                onCommitAreaHighlightNote={handleCommitAreaNote}
                onCancelEditAreaHighlight={handleCancelEditAreaHighlight}
              />
            ))}
          </div>
        ) : pdf && pdfViewMode === "single" ? (
          <div className="flex justify-center py-2">
            <PdfPageCanvas
              docId={doc.id}
              pdf={pdf}
              pageNumber={currentPage}
              scale={effectiveScale}
              initialWidth={basePageSize.width}
              initialHeight={basePageSize.height}
              marginCrop={pdfMarginCrop}
              surface={readerSurface}
              appTheme={appTheme}
              isActive={isActive}
              priority={PDF_PRIORITY_CURRENT}
              highlights={highlights}
              focusedHighlightId={focusedHighlightId}
              editingHighlightId={editingAreaHighlightId}
              areaSelectMode={areaSelectMode}
              searchQuery={searchOpen ? searchQuery : ""}
              onTextSelection={setPendingSelection}
              onCreateAreaHighlight={handleCreateAreaHighlight}
              onSelectHighlight={handleSelectHighlight}
              onStartEditAreaHighlight={handleStartEditAreaHighlight}
              onCommitAreaHighlightNote={handleCommitAreaNote}
              onCancelEditAreaHighlight={handleCancelEditAreaHighlight}
            />
          </div>
        ) : pdf ? (
          <div className="flex flex-col items-center gap-5">
            {visiblePages.map((p) => {
              const nearViewport = p >= renderRange[0] && p <= renderRange[1];
              const priority =
                p === currentPage
                  ? PDF_PRIORITY_CURRENT
                  : p === currentPage + 1
                    ? PDF_PRIORITY_NEXT
                    : PDF_PRIORITY_PREV;
              return (
                <div
                  key={p}
                  data-page={p}
                  ref={(el) => {
                    pageRefs.current[p] = el;
                  }}
                  style={
                    nearViewport
                      ? { minHeight: `${approxPageHeight}px` }
                      : {
                          width: `${Math.round(basePageSize.width * effectiveScale)}px`,
                          height: `${approxPageHeight}px`,
                        }
                  }
                  className="flex items-center justify-center"
                >
                  {nearViewport ? (
                    <PdfPageCanvas
                      docId={doc.id}
                      pdf={pdf}
                      pageNumber={p}
                      scale={effectiveScale}
                      initialWidth={basePageSize.width}
                      initialHeight={basePageSize.height}
                      marginCrop={pdfMarginCrop}
                      surface={readerSurface}
                      appTheme={appTheme}
                      isActive={isActive}
                      priority={priority}
                      highlights={highlights}
                      focusedHighlightId={focusedHighlightId}
                      editingHighlightId={editingAreaHighlightId}
                      areaSelectMode={areaSelectMode}
                      searchQuery={searchOpen ? searchQuery : ""}
                      onTextSelection={setPendingSelection}
                      onCreateAreaHighlight={handleCreateAreaHighlight}
                      onSelectHighlight={handleSelectHighlight}
                      onStartEditAreaHighlight={handleStartEditAreaHighlight}
                      onCommitAreaHighlightNote={handleCommitAreaNote}
                      onCancelEditAreaHighlight={handleCancelEditAreaHighlight}
                    />
                  ) : (
                    <div className="h-full w-full rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]/40" />
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      </div>

      {/* Pinned Reference / Split Peek */}
      {pdf && pinnedPage !== null && (
        <PdfSplitPeek
          docId={doc.id}
          pdf={pdf}
          pinnedPage={pinnedPage}
          totalPages={totalPages}
          surface={readerSurface}
          appTheme={appTheme}
          isActive={isActive}
          onChangePage={(p) => setPinnedPage(doc.id, p)}
          onJumpMain={(p) => jumpToPage(p, true)}
          onClose={() => setPinnedPage(doc.id, null)}
        />
      )}
      {pendingSelection && (
        <HighlightToolbar
          x={pendingSelection.anchorX}
          y={pendingSelection.anchorY}
          onSelectColor={(color, openNote) =>
            void handleCommitTextHighlight(color, openNote)
          }
          onClose={() => setPendingSelection(null)}
        />
      )}
      {activeHighlightPopover && activePopoverHighlight && (
        <HighlightActionPopover
          x={activeHighlightPopover.x}
          y={activeHighlightPopover.y}
          highlight={activePopoverHighlight}
          onChangeColor={(color) =>
            void editHighlight(doc.id, activePopoverHighlight.id, { color })
          }
          onEditInline={
            activePopoverHighlight.kind === "area"
              ? () => {
                  const id = activePopoverHighlight.id;
                  setActiveHighlightPopover(null);
                  setEditingAreaHighlightId(id);
                }
              : undefined
          }
          onOpenInPane={() => {
            setFocusedHighlightId(activePopoverHighlight.id);
            setActiveHighlightPopover(null);
            const ws = useWorkspaceStore.getState();
            if (!ws.rightPaneOpen) ws.toggleRightPane();
            ws.setRightPaneTab("highlights");
          }}
          onDelete={() => {
            const id = activePopoverHighlight.id;
            setActiveHighlightPopover(null);
            if (editingAreaHighlightId === id) setEditingAreaHighlightId(null);
            void removeHighlight(doc.id, id);
          }}
          onClose={() => setActiveHighlightPopover(null)}
        />
      )}
    </div>
  );
}
