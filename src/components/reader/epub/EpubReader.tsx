import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Palette,
  ScanLine,
  Search,
  Type,
  X,
} from "lucide-react";
import {
  getEpubChapter,
  getEpubManifest,
  openExternalUrl,
  saveReadingProgress,
} from "../../../lib/tauri";
import {
  EMPTY_HIGHLIGHTS,
  useAnnotationStore,
} from "../../../stores/useAnnotationStore";
import { useLibraryStore } from "../../../stores/useLibraryStore";
import { useReaderStore } from "../../../stores/useReaderStore";
import { useWorkspaceStore } from "../../../stores/useWorkspaceStore";
import type {
  EpubHighlightLocation,
  HighlightColor,
} from "../../../types/annotations";
import type { DocumentItem } from "../../../types/library";
import type {
  EpubChapter,
  EpubManifest,
  EpubTocItem,
  OutlineItem,
  ReaderSurface,
  SavedLocation,
} from "../../../types/reader";
import { HighlightActionPopover } from "../HighlightActionPopover";
import { HighlightToolbar } from "../HighlightToolbar";

interface EpubReaderProps {
  doc: DocumentItem;
  isActive?: boolean;
}

const SURFACES: Array<{ id: ReaderSurface; label: string }> = [
  { id: "match", label: "Match App" },
  { id: "papyrus", label: "Papyrus" },
  { id: "sepia", label: "Sepia" },
  { id: "obsidian", label: "Obsidian" },
];

function mapTocToOutline(items: EpubTocItem[], prefix = "toc"): OutlineItem[] {
  return items.map((item, idx) => ({
    id: `${prefix}-${idx}`,
    title: item.title,
    spineIndex: item.spineIndex ?? undefined,
    href: item.href,
    children: mapTocToOutline(item.children, `${prefix}-${idx}`),
  }));
}

function resolveRelativeZipPath(currentHref: string, targetHref: string): string {
  const cleanTarget = targetHref.split("#")[0].split("?")[0].trim();
  let decoded = cleanTarget;
  try {
    decoded = decodeURIComponent(cleanTarget);
  } catch {
    decoded = cleanTarget;
  }
  const baseParts = currentHref.includes("/")
    ? currentHref.split("/").slice(0, -1)
    : [];
  const stack: string[] = [];
  if (!decoded.startsWith("/")) {
    for (const p of baseParts) {
      if (p) stack.push(p);
    }
  }
  for (const seg of decoded.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  return stack.join("/");
}

function loadChapterScrollMap(docId: string): Record<number, number> {
  try {
    const raw = window.localStorage.getItem(`papirust.epub.chapterScroll.${docId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const idx = Number.parseInt(k, 10);
      if (Number.isFinite(idx) && typeof v === "number" && Number.isFinite(v)) {
        out[idx] = Math.min(1, Math.max(0, v));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveChapterScrollMap(docId: string, map: Record<number, number>): void {
  try {
    window.localStorage.setItem(
      `papirust.epub.chapterScroll.${docId}`,
      JSON.stringify(map),
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function getEpubSurfaceColors(
  surface: ReaderSurface,
  appTheme: "papyrus" | "obsidian",
): { bg: string; fg: string } {
  const effective = surface === "match" ? appTheme : surface;
  switch (effective) {
    case "papyrus":
      return { bg: "#FAF6EE", fg: "#24201B" };
    case "sepia":
      return { bg: "#F4ECD8", fg: "#3A2F22" };
    case "obsidian":
      return { bg: "#161513", fg: "#E8E2D5" };
    default:
      return { bg: "var(--bg-canvas)", fg: "var(--text-primary)" };
  }
}

export function EpubReader({ doc, isActive = true }: EpubReaderProps) {
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const appTheme = useWorkspaceStore((s) => s.theme);
  const readerSurface = useReaderStore((s) => s.readerSurface);
  const epubFontFamily = useReaderStore((s) => s.epubFontFamily);
  const epubFontSize = useReaderStore((s) => s.epubFontSize);
  const epubLineHeight = useReaderStore((s) => s.epubLineHeight);
  const epubMaxWidth = useReaderStore((s) => s.epubMaxWidth);
  const session = useReaderStore((s) => s.sessions[doc.id]);

  const setReaderSurface = useReaderStore((s) => s.setReaderSurface);
  const setEpubFontFamily = useReaderStore((s) => s.setEpubFontFamily);
  const setEpubFontSize = useReaderStore((s) => s.setEpubFontSize);
  const setEpubLineHeight = useReaderStore((s) => s.setEpubLineHeight);
  const setEpubMaxWidth = useReaderStore((s) => s.setEpubMaxWidth);
  const initSession = useReaderStore((s) => s.initSession);
  const updateSession = useReaderStore((s) => s.updateSession);
  const setOutline = useReaderStore((s) => s.setOutline);
  const loadBookmarks = useReaderStore((s) => s.loadBookmarks);
  const pushJumpHistory = useReaderStore((s) => s.pushJumpHistory);
  const navigateHistory = useReaderStore((s) => s.navigateHistory);

  const [manifest, setManifest] = useState<EpubManifest | null>(null);
  const [chapter, setChapter] = useState<EpubChapter | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typoOpen, setTypoOpen] = useState(false);
  const [surfaceOpen, setSurfaceOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchCount, setMatchCount] = useState(0);
  const [readingRuler, setReadingRuler] = useState(false);
  const rulerRef = useRef<HTMLDivElement>(null);
  const [chapterScrollRatio, setChapterScrollRatio] = useState(0);
  const [pendingSelection, setPendingSelection] = useState<{
    quote: string;
    prefix: string;
    suffix: string;
    anchorX: number;
    anchorY: number;
  } | null>(null);
  const [activeHighlightPopover, setActiveHighlightPopover] = useState<{
    highlightId: string;
    x: number;
    y: number;
  } | null>(null);

  const highlights =
    useAnnotationStore((s) => s.highlightsByDoc[doc.id]) ?? EMPTY_HIGHLIGHTS;
  const focusedHighlightId = useAnnotationStore((s) => s.focusedHighlightId);
  const addHighlight = useAnnotationStore((s) => s.addHighlight);
  const editHighlight = useAnnotationStore((s) => s.editHighlight);
  const removeHighlight = useAnnotationStore((s) => s.removeHighlight);
  const setFocusedHighlightId = useAnnotationStore((s) => s.setFocusedHighlightId);

  const scrollRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const pendingScrollRatioRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<string | null>(null);
  const progressTimerRef = useRef<number | null>(null);
  const handledJumpNonceRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const chapterScrollMapRef = useRef<Record<number, number>>(loadChapterScrollMap(doc.id));

  useEffect(() => {
    chapterScrollMapRef.current = loadChapterScrollMap(doc.id);
    return () => {
      saveChapterScrollMap(doc.id, chapterScrollMapRef.current);
    };
  }, [doc.id]);

  useEffect(() => {
    if (!typoOpen && !surfaceOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTypoOpen(false);
        setSurfaceOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-epub-toolbar-menu]")) {
        setTypoOpen(false);
        setSurfaceOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [surfaceOpen, typoOpen]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (isActiveRef.current) {
        lastScrollTopRef.current = el.scrollTop;
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!isActive) {
      setPendingSelection(null);
      setActiveHighlightPopover(null);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(() => {
      if (el.scrollTop === 0 && lastScrollTopRef.current > 0) {
        el.scrollTop = lastScrollTopRef.current;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) {
        window.clearTimeout(progressTimerRef.current);
      }
    };
  }, []);

  const initialLocation = useMemo<SavedLocation>(() => {
    if (!doc.lastLocation) return { spineIndex: 0, scrollRatio: 0 };
    try {
      const parsed = JSON.parse(doc.lastLocation) as SavedLocation;
      return {
        spineIndex: parsed.spineIndex ?? 0,
        scrollRatio: parsed.scrollRatio ?? 0,
      };
    } catch {
      return { spineIndex: 0, scrollRatio: 0 };
    }
  }, [doc.lastLocation]);

  const currentSpineIndex = session?.currentSpineIndex ?? initialLocation.spineIndex ?? 0;
  const totalChapters = manifest?.spine.length ?? session?.totalChapters ?? 0;
  const canGoBack = (session?.jumpIndex ?? -1) > 0;
  const canGoForward =
    session !== undefined && session.jumpIndex < session.jumpHistory.length - 1;

  const getScrollRatio = () => {
    const el = scrollRef.current;
    if (!el) return 0;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) return 0;
    return Math.min(1, Math.max(0, el.scrollTop / maxScroll));
  };

  const persistProgress = useCallback(
    (spineIdx: number, scrollRatio: number, chapCount: number) => {
      if (chapCount <= 0) return;
      const pct = ((spineIdx + scrollRatio) / chapCount) * 100;
      updateSession(doc.id, {
        currentSpineIndex: spineIdx,
        progressPct: pct,
      });
      if (progressTimerRef.current) {
        window.clearTimeout(progressTimerRef.current);
      }
      progressTimerRef.current = window.setTimeout(() => {
        const lastLocation = JSON.stringify({ spineIndex: spineIdx, scrollRatio });
        void saveReadingProgress(doc.id, pct, lastLocation, chapCount).then(() => {
          useLibraryStore.getState().patchDocumentLocal(doc.id, {
            progressPct: pct,
            lastLocation,
          });
        });
      }, 600);
    },
    [doc.id, updateSession],
  );

  // Load EPUB manifest and bookmarks.
  // Intentionally depends only on doc.id so progress saves never reload the book.
  useEffect(() => {
    let cancelled = false;
    const loadManifest = async () => {
      setLoading(true);
      setError(null);

      const snapshot = useLibraryStore
        .getState()
        .documents.find((d) => d.id === doc.id);
      let startSpine = 0;
      let startRatio = 0;
      if (snapshot?.lastLocation) {
        try {
          const parsed = JSON.parse(snapshot.lastLocation) as SavedLocation;
          startSpine = parsed.spineIndex ?? 0;
          startRatio = parsed.scrollRatio ?? 0;
        } catch {
          // Ignore invalid JSON.
        }
      }

      try {
        const m = await getEpubManifest(doc.id);
        if (cancelled) return;
        setManifest(m);

        const safeSpine = Math.min(
          Math.max(0, startSpine),
          Math.max(0, m.spine.length - 1),
        );
        pendingScrollRatioRef.current = startRatio;

        initSession(doc.id, {
          currentSpineIndex: safeSpine,
          totalChapters: m.spine.length,
          progressPct:
            m.spine.length > 0
              ? ((safeSpine + startRatio) / m.spine.length) * 100
              : 0,
        });

        setOutline(doc.id, mapTocToOutline(m.toc));
        await loadBookmarks(doc.id);
        await useAnnotationStore.getState().loadDocumentAnnotations(doc.id);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load EPUB");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadManifest();
    return () => {
      cancelled = true;
    };
  }, [doc.id, initSession, loadBookmarks, setOutline]);

  const scrollToAnchor = useCallback((rawAnchor: string): boolean => {
    const container = articleRef.current;
    if (!container || !rawAnchor) return false;
    let id = rawAnchor;
    try {
      id = decodeURIComponent(rawAnchor);
    } catch {
      id = rawAnchor;
    }
    if (!id) return false;
    const escaped = CSS.escape(id);
    const dest =
      container.querySelector(`[id="${escaped}"]`) ??
      container.querySelector(`a[name="${escaped}"]`);
    if (!dest) return false;
    dest.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  }, []);

  // Load current chapter HTML whenever spineIndex changes.
  useEffect(() => {
    if (!manifest || manifest.spine.length === 0) return;
    let cancelled = false;

    const loadChap = async () => {
      try {
        const ch = await getEpubChapter(doc.id, currentSpineIndex);
        if (cancelled) return;
        setChapter(ch);
        requestAnimationFrame(() => {
          const anchor = pendingAnchorRef.current;
          pendingAnchorRef.current = null;
          if (anchor && scrollToAnchor(anchor)) {
            pendingScrollRatioRef.current = null;
            setChapterScrollRatio(getScrollRatio());
            return;
          }
          const el = scrollRef.current;
          if (!el) return;
          const targetRatio = pendingScrollRatioRef.current ?? 0;
          pendingScrollRatioRef.current = null;
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
          el.scrollTop = Math.round(maxScroll * targetRatio);
          setChapterScrollRatio(targetRatio);
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load chapter");
        }
      }
    };

    void loadChap();
    return () => {
      cancelled = true;
    };
  }, [currentSpineIndex, doc.id, manifest, scrollToAnchor]);

  const goToChapter = useCallback(
    (
      targetSpine: number,
      scrollRatio?: number,
      recordHistory = false,
      anchor?: string,
    ) => {
      if (totalChapters <= 0) return;
      const clamped = Math.min(totalChapters - 1, Math.max(0, targetSpine));
      const currRatio = getScrollRatio();
      if (clamped !== currentSpineIndex) {
        chapterScrollMapRef.current[currentSpineIndex] = currRatio;
        saveChapterScrollMap(doc.id, chapterScrollMapRef.current);
      }
      if (recordHistory && (clamped !== currentSpineIndex || Boolean(anchor))) {
        pushJumpHistory(doc.id, {
          spineIndex: currentSpineIndex,
          scrollRatio: currRatio,
          label: `Chapter ${currentSpineIndex + 1}`,
        });
      }
      if (clamped === currentSpineIndex && anchor) {
        scrollToAnchor(anchor);
        return;
      }
      const targetRatio = scrollRatio ?? chapterScrollMapRef.current[clamped] ?? 0;
      pendingAnchorRef.current = anchor ?? null;
      pendingScrollRatioRef.current = targetRatio;
      persistProgress(clamped, targetRatio, totalChapters);
    },
    [currentSpineIndex, doc.id, persistProgress, pushJumpHistory, scrollToAnchor, totalChapters],
  );

  const scrollToTop = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: "smooth" });
    lastScrollTopRef.current = 0;
    chapterScrollMapRef.current[currentSpineIndex] = 0;
    saveChapterScrollMap(doc.id, chapterScrollMapRef.current);
    if (totalChapters > 0) {
      persistProgress(currentSpineIndex, 0, totalChapters);
    }
  }, [currentSpineIndex, doc.id, persistProgress, totalChapters]);

  // Handle jumps from Outline / Bookmarks / History.
  useEffect(() => {
    const jump = session?.pendingJump;
    if (!jump || typeof jump.spineIndex !== "number") return;
    if (handledJumpNonceRef.current === jump.nonce) return;
    handledJumpNonceRef.current = jump.nonce;
    goToChapter(jump.spineIndex, jump.scrollRatio, false, jump.anchor);
  }, [goToChapter, session?.pendingJump]);

  // Reader keyboard shortcuts: search, font zoom, and chapter skipping.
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
          setEpubFontSize(epubFontSize + 1);
          return;
        }
        if (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract") {
          e.preventDefault();
          setEpubFontSize(epubFontSize - 1);
          return;
        }
        if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") {
          e.preventDefault();
          setEpubFontSize(18);
          return;
        }
        return;
      }

      if (e.altKey || isTypingTarget(e.target)) return;

      const scroller = scrollRef.current;
      if (e.key === "ArrowDown" && scroller) {
        e.preventDefault();
        scroller.scrollBy({ top: 110, behavior: "auto" });
        return;
      }
      if (e.key === "ArrowUp" && scroller) {
        e.preventDefault();
        scroller.scrollBy({ top: -110, behavior: "auto" });
        return;
      }
      if (e.key === " " && scroller) {
        e.preventDefault();
        const delta = Math.round(scroller.clientHeight * 0.8);
        scroller.scrollBy({ top: e.shiftKey ? -delta : delta, behavior: "auto" });
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        goToChapter(currentSpineIndex + 1, undefined, true);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToChapter(currentSpineIndex - 1, undefined, true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentSpineIndex, epubFontSize, goToChapter, isActive, setEpubFontSize]);

  useEffect(() => {
    if (!searchOpen || !searchQuery.trim() || !articleRef.current) {
      setMatchCount(0);
      return;
    }
    const text = articleRef.current.textContent?.toLowerCase() ?? "";
    const needle = searchQuery.trim().toLowerCase();
    let count = 0;
    let idx = text.indexOf(needle);
    while (idx !== -1) {
      count += 1;
      idx = text.indexOf(needle, idx + needle.length);
    }
    setMatchCount(count);
  }, [chapter, searchOpen, searchQuery]);

  // Reflow-safe highlight application onto chapter DOM after chapter/highlights change.
  useEffect(() => {
    const root = articleRef.current;
    if (!root || !chapter) return;

    // Unwrap any previously injected highlight marks first.
    const existingMarks = root.querySelectorAll("mark[data-highlight-id]");
    existingMarks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      parent.normalize();
    });

    const chapterHighlights = highlights.filter((hl) => {
      try {
        const loc = JSON.parse(hl.locationJson) as EpubHighlightLocation;
        return loc.spineIndex === currentSpineIndex;
      } catch {
        return hl.pageNumber === currentSpineIndex + 1;
      }
    });

    if (chapterHighlights.length === 0) return;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let node = walker.nextNode();
    while (node) {
      if (node instanceof Text && node.nodeValue && node.nodeValue.trim().length > 0) {
        textNodes.push(node);
      }
      node = walker.nextNode();
    }

    for (const hl of chapterHighlights) {
      let quote = hl.quoteText.trim();
      let prefix = "";
      try {
        const loc = JSON.parse(hl.locationJson) as EpubHighlightLocation;
        if (loc.quote) quote = loc.quote;
        prefix = loc.prefix ?? "";
      } catch {
        // Fallback to quoteText.
      }
      if (!quote) continue;

      for (const textNode of textNodes) {
        if (!textNode.isConnected) continue;
        const val = textNode.nodeValue ?? "";
        let idx = val.indexOf(quote);
        if (idx === -1) continue;

        if (prefix && idx > 0) {
          const before = val.slice(Math.max(0, idx - prefix.length), idx);
          if (before && !before.endsWith(prefix.slice(-8))) {
            const altIdx = val.indexOf(quote, idx + 1);
            if (altIdx !== -1) idx = altIdx;
          }
        }

        const range = document.createRange();
        range.setStart(textNode, idx);
        range.setEnd(textNode, idx + quote.length);
        const mark = document.createElement("mark");
        mark.setAttribute("data-highlight-id", hl.id);
        mark.className = `epub-highlight epub-hl-${hl.color}${
          focusedHighlightId === hl.id ? " epub-highlight-focused" : ""
        }`;
        try {
          range.surroundContents(mark);
        } catch {
          // Skip ranges crossing element boundaries cleanly.
        }
        break;
      }
    }
  }, [chapter, currentSpineIndex, focusedHighlightId, highlights]);

  const handleMouseUpArticle = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const root = articleRef.current;
    if (!root) return;

    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const quote = selection.toString().trim();
    if (!quote) return;

    const containerText = range.startContainer.textContent ?? "";
    const prefix = containerText.slice(Math.max(0, range.startOffset - 24), range.startOffset);
    const suffix = containerText.slice(
      range.endOffset,
      Math.min(containerText.length, range.endOffset + 24),
    );
    const rect = range.getBoundingClientRect();
    setPendingSelection({
      quote,
      prefix,
      suffix,
      anchorX: rect.left + rect.width / 2,
      anchorY: rect.top,
    });
  };

  const handleCommitHighlight = async (color: HighlightColor, openNote: boolean) => {
    if (!pendingSelection) return;
    const sel = pendingSelection;
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();

    const loc: EpubHighlightLocation = {
      spineIndex: currentSpineIndex,
      quote: sel.quote,
      prefix: sel.prefix,
      suffix: sel.suffix,
    };
    await addHighlight({
      documentId: doc.id,
      color,
      kind: "text",
      pageNumber: currentSpineIndex + 1,
      locationJson: JSON.stringify(loc),
      quoteText: sel.quote,
      noteMd: "",
    });
    if (openNote) {
      const ws = useWorkspaceStore.getState();
      if (!ws.rightPaneOpen) ws.toggleRightPane();
      ws.setRightPaneTab("highlights");
    }
  };

  // Intercept internal chapter links and highlight mark clicks.
  const handleArticleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    const mark = target?.closest("mark[data-highlight-id]");
    if (mark) {
      const hlId = mark.getAttribute("data-highlight-id");
      if (hlId) {
        const rect = mark.getBoundingClientRect();
        setFocusedHighlightId(hlId);
        setActiveHighlightPopover({
          highlightId: hlId,
          x: rect.left + rect.width / 2,
          y: rect.top,
        });
        return;
      }
    }

    const anchor = target?.closest("a");
    if (!anchor) return;
    const href = (anchor.getAttribute("href") ?? "").trim();
    if (!href) return;

    e.preventDefault();

    if (/^(https?:|mailto:)/i.test(href)) {
      void openExternalUrl(href);
      return;
    }

    if (href.startsWith("#")) {
      const id = href.slice(1);
      if (id) {
        pushJumpHistory(doc.id, {
          spineIndex: currentSpineIndex,
          scrollRatio: getScrollRatio(),
          label: `Chapter ${currentSpineIndex + 1}`,
        });
        scrollToAnchor(id);
      }
      return;
    }

    const hashIdx = href.indexOf("#");
    const rawPath = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
    const rawFragment = hashIdx >= 0 ? href.slice(hashIdx + 1) : "";

    if (!rawPath && rawFragment) {
      pushJumpHistory(doc.id, {
        spineIndex: currentSpineIndex,
        scrollRatio: getScrollRatio(),
        label: `Chapter ${currentSpineIndex + 1}`,
      });
      scrollToAnchor(rawFragment);
      return;
    }

    if (manifest) {
      const currentHref = manifest.spine[currentSpineIndex]?.href ?? "";
      const resolved = resolveRelativeZipPath(currentHref, rawPath);
      const baseName = resolved.split("/").pop() ?? resolved;
      const found =
        manifest.spine.find((s) => s.href === resolved) ??
        manifest.spine.find((s) => {
          try {
            return decodeURIComponent(s.href) === resolved;
          } catch {
            return false;
          }
        }) ??
        manifest.spine.find((s) => s.href.endsWith(`/${resolved}`)) ??
        manifest.spine.find((s) => (s.href.split("/").pop() ?? s.href) === baseName);

      if (found) {
        goToChapter(found.index, rawFragment ? 0 : undefined, true, rawFragment || undefined);
        return;
      }
    }

    if (rawFragment) {
      scrollToAnchor(rawFragment);
    }
  };

  const surfaceColors = getEpubSurfaceColors(readerSurface, appTheme);
  const fontFamilyCss =
    epubFontFamily === "serif"
      ? "var(--font-serif)"
      : epubFontFamily === "mono"
        ? "var(--font-mono)"
        : "var(--font-sans)";

  useEffect(() => {
    setActiveHighlightPopover(null);
  }, [currentSpineIndex]);

  const activePopoverHighlight = activeHighlightPopover
    ? highlights.find((h) => h.id === activeHighlightPopover.highlightId) ?? null
    : null;

  const epubProgressPct =
    totalChapters > 0
      ? Math.min(100, ((currentSpineIndex + chapterScrollRatio) / totalChapters) * 100)
      : 0;

  const remainingLabel = useMemo(() => {
    if (!chapter?.html) return null;
    const plain = chapter.html.replace(/<[^>]+>/g, " ").trim();
    if (!plain) return null;
    const words = plain.split(/\s+/).length;
    const mins = Math.ceil((words * Math.max(0, 1 - chapterScrollRatio)) / 220);
    return mins > 0 ? `~${mins}m left in ch.` : null;
  }, [chapter?.html, chapterScrollRatio]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Calm EPUB Toolbar */}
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
            disabled={currentSpineIndex <= 0}
            title="Previous chapter"
            onClick={() => goToChapter(currentSpineIndex - 1, undefined, true)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="px-1.5 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
            Ch {totalChapters > 0 ? currentSpineIndex + 1 : "—"} / {totalChapters || "—"}
          </span>
          <button
            type="button"
            disabled={currentSpineIndex >= totalChapters - 1}
            title="Next chapter"
            onClick={() => goToChapter(currentSpineIndex + 1, undefined, true)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="hidden max-w-xs items-center gap-2 truncate text-xs font-medium text-[var(--text-secondary)] md:flex font-serif-reader">
          <span className="truncate">{chapter?.title ?? doc.title}</span>
          {remainingLabel && (
            <span className="shrink-0 font-mono-metrics text-[10px] font-normal text-[var(--text-muted)]">
              {remainingLabel}
            </span>
          )}
        </div>

        <div data-epub-toolbar-menu className="relative flex items-center gap-1">
          <button
            type="button"
            title="Typography settings"
            onClick={() => {
              setTypoOpen((v) => !v);
              setSurfaceOpen(false);
            }}
            className={`rounded p-1.5 transition-colors ${
              typoOpen
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Type className="h-3.5 w-3.5" />
          </button>

          {typoOpen && (
            <div
              style={{ boxShadow: "var(--shadow-soft)" }}
              className="absolute right-0 top-9 z-30 w-64 space-y-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-xs"
            >
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  Font Family
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                  {(["serif", "sans", "mono"] as const).map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      onClick={() => setEpubFontFamily(fam)}
                      className={`rounded py-1 capitalize ${
                        epubFontFamily === fam
                          ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {fam}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Font Size</span>
                  <span className="font-mono-metrics">{epubFontSize}px</span>
                </div>
                <input
                  type="range"
                  min={13}
                  max={28}
                  value={epubFontSize}
                  onChange={(e) => setEpubFontSize(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Line Height</span>
                  <span className="font-mono-metrics">{epubLineHeight}</span>
                </div>
                <input
                  type="range"
                  min={1.35}
                  max={2.2}
                  step={0.05}
                  value={epubLineHeight}
                  onChange={(e) => setEpubLineHeight(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Measure Width</span>
                  <span className="font-mono-metrics">{epubMaxWidth}px</span>
                </div>
                <input
                  type="range"
                  min={540}
                  max={920}
                  step={20}
                  value={epubMaxWidth}
                  onChange={(e) => setEpubMaxWidth(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            title="Reader surface theme"
            onClick={() => {
              setSurfaceOpen((v) => !v);
              setTypoOpen(false);
            }}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>

          {surfaceOpen && (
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
                    setSurfaceOpen(false);
                  }}
                  className={`flex w-full items-center rounded px-2.5 py-1.5 text-left text-xs ${
                    readerSurface === s.id
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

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
            title="Scroll to top of chapter"
            onClick={scrollToTop}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Find in chapter (Ctrl+F)"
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
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 text-xs">
          <div className="flex items-center gap-2">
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
              placeholder="Find in current chapter..."
              className="w-64 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
            <span>{matchCount} matches in chapter</span>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="rounded p-1 hover:bg-[var(--bg-hover)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle 2px reading progress bar */}
      <div className="h-[2px] w-full shrink-0 bg-[var(--border-subtle)]/50">
        <div
          className="h-full bg-[var(--accent)] transition-all duration-200"
          style={{ width: `${epubProgressPct}%` }}
        />
      </div>

      {/* Reflowable Reading Surface */}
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
        ref={scrollRef}
        tabIndex={-1}
        onScroll={() => {
          const ratio = getScrollRatio();
          setChapterScrollRatio(ratio);
          chapterScrollMapRef.current[currentSpineIndex] = ratio;
          if (totalChapters > 0) {
            persistProgress(currentSpineIndex, ratio, totalChapters);
          }
        }}
        style={{ backgroundColor: surfaceColors.bg, color: surfaceColors.fg }}
        className="flex-1 overflow-y-auto px-8 py-10 transition-colors focus:outline-none"
      >
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
            <span>Opening {doc.title}...</span>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-secondary)]">
            {error}
          </div>
        ) : chapter ? (
          <div
            style={{ maxWidth: `${epubMaxWidth}px` }}
            className="mx-auto flex flex-col"
          >
            <article
              ref={articleRef}
              onClick={handleArticleClick}
              onMouseUp={handleMouseUpArticle}
              style={{
                fontFamily: fontFamilyCss,
                fontSize: `${epubFontSize}px`,
                lineHeight: epubLineHeight,
              }}
              className="epub-content"
              dangerouslySetInnerHTML={{ __html: chapter.html }}
            />

            <div className="mt-14 flex items-center justify-between border-t border-[var(--border-subtle)] pt-6 text-xs">
              <button
                type="button"
                disabled={currentSpineIndex <= 0}
                onClick={() => goToChapter(currentSpineIndex - 1, undefined, true)}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 hover:border-[var(--border-strong)] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous Chapter</span>
              </button>

              <button
                type="button"
                title="Scroll to top of chapter"
                onClick={scrollToTop}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <ArrowUpToLine className="h-3.5 w-3.5" />
                <span>Top</span>
              </button>

              {currentSpineIndex >= totalChapters - 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const nextStatus = doc.status === "finished" ? "reading" : "finished";
                    void useLibraryStore
                      .getState()
                      .updateDocument(doc.id, { status: nextStatus });
                  }}
                  className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs transition-colors ${
                    doc.status === "finished"
                      ? "border-emerald-500/40 bg-emerald-500/15 font-medium text-emerald-600 [html[data-theme='obsidian']_&]:text-emerald-300"
                      : "border-[var(--accent)]/50 bg-[var(--accent-soft)] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{doc.status === "finished" ? "Finished" : "Mark as Finished"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => goToChapter(currentSpineIndex + 1, undefined, true)}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 hover:border-[var(--border-strong)]"
                >
                  <span>Next Chapter</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>
      </div>

      {pendingSelection && (
        <HighlightToolbar
          x={pendingSelection.anchorX}
          y={pendingSelection.anchorY}
          onSelectColor={(color, openNote) =>
            void handleCommitHighlight(color, openNote)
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
            void removeHighlight(doc.id, id);
          }}
          onClose={() => setActiveHighlightPopover(null)}
        />
      )}
    </div>
  );
}
