export const PDF_PRIORITY_CURRENT = 0;
export const PDF_PRIORITY_NEXT = 1;
export const PDF_PRIORITY_PREV = 2;
export const PDF_PRIORITY_BACKGROUND = 3;

export interface CropBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface CachedRenderedPage {
  canvas: HTMLCanvasElement;
  cssWidth: number;
  cssHeight: number;
  cropBox: CropBox | null;
}

const MAX_CACHED_PAGES = 10;
const pageCache = new Map<string, CachedRenderedPage>();
const thumbnailCache = new Map<string, string>();
const thumbnailListeners = new Map<string, Set<(dataUrl: string) => void>>();

function makeThumbnailKey(docId: string, pageNumber: number): string {
  return `${docId}:${pageNumber}`;
}

export function getCachedPdfThumbnail(
  docId: string,
  pageNumber: number,
): string | undefined {
  return thumbnailCache.get(makeThumbnailKey(docId, pageNumber));
}

export function setCachedPdfThumbnail(
  docId: string,
  pageNumber: number,
  dataUrl: string,
): void {
  const key = makeThumbnailKey(docId, pageNumber);
  thumbnailCache.set(key, dataUrl);
  const listeners = thumbnailListeners.get(key);
  if (listeners) {
    for (const cb of listeners) {
      cb(dataUrl);
    }
  }
}

export function subscribePdfThumbnail(
  docId: string,
  pageNumber: number,
  cb: (dataUrl: string) => void,
): () => void {
  const key = makeThumbnailKey(docId, pageNumber);
  let set = thumbnailListeners.get(key);
  if (!set) {
    set = new Set();
    thumbnailListeners.set(key, set);
  }
  set.add(cb);
  return () => {
    const current = thumbnailListeners.get(key);
    if (!current) return;
    current.delete(cb);
    if (current.size === 0) {
      thumbnailListeners.delete(key);
    }
  };
}

export function generateThumbnailFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetWidth = 148,
): string | null {
  if (sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return null;
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = targetWidth;
  thumbCanvas.height = Math.max(
    1,
    Math.round((sourceCanvas.height / sourceCanvas.width) * targetWidth),
  );
  const ctx = thumbCanvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(sourceCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const dataUrl = thumbCanvas.toDataURL("image/jpeg", 0.72);
  thumbCanvas.width = 0;
  thumbCanvas.height = 0;
  return dataUrl;
}

export function clearDocPdfThumbnails(docId: string): void {
  const prefix = `${docId}:`;
  for (const key of thumbnailCache.keys()) {
    if (key.startsWith(prefix)) {
      thumbnailCache.delete(key);
    }
  }
  for (const key of thumbnailListeners.keys()) {
    if (key.startsWith(prefix)) {
      thumbnailListeners.delete(key);
    }
  }
}

export function makePdfPageCacheKey(
  docId: string,
  pageNumber: number,
  scale: number,
  dpr: number,
  marginCrop: boolean,
): string {
  return `${docId}:${pageNumber}:${scale.toFixed(2)}:${dpr.toFixed(2)}:${marginCrop ? 1 : 0}`;
}

export function getCachedPdfPage(key: string): CachedRenderedPage | undefined {
  const entry = pageCache.get(key);
  if (!entry) return undefined;
  // Refresh LRU recency.
  pageCache.delete(key);
  pageCache.set(key, entry);
  return entry;
}

export function setCachedPdfPage(key: string, entry: CachedRenderedPage): void {
  const existing = pageCache.get(key);
  if (existing && existing.canvas !== entry.canvas) {
    existing.canvas.width = 0;
    existing.canvas.height = 0;
  }
  pageCache.delete(key);
  pageCache.set(key, entry);

  while (pageCache.size > MAX_CACHED_PAGES) {
    const oldestKey = pageCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = pageCache.get(oldestKey);
    pageCache.delete(oldestKey);
    if (evicted) {
      evicted.canvas.width = 0;
      evicted.canvas.height = 0;
    }
  }
}

export function clearDocPdfPageCache(docId: string): void {
  const prefix = `${docId}:`;
  for (const [key, entry] of pageCache.entries()) {
    if (key.startsWith(prefix)) {
      pageCache.delete(key);
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
  }
}

export function computeCanvasCrop(canvas: HTMLCanvasElement): CropBox | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 40 || h < 40) return null;

  const data = ctx.getImageData(0, 0, w, h).data;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 280));

  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      if (a < 20) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Treat non-near-white pixels as page ink/content.
      if (r < 242 || g < 242 || b < 242) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!found || maxX <= minX || maxY <= minY) return null;

  const padX = Math.round(w * 0.025);
  const padY = Math.round(h * 0.02);
  const cx = Math.max(0, minX - padX);
  const cy = Math.max(0, minY - padY);
  const cw = Math.min(w - cx, maxX - minX + padX * 2);
  const ch = Math.min(h - cy, maxY - minY + padY * 2);

  if (cw / w > 0.94 && ch / h > 0.94) return null;

  return {
    leftPct: (cx / w) * 100,
    topPct: (cy / h) * 100,
    widthPct: (cw / w) * 100,
    heightPct: (ch / h) * 100,
  };
}

export class PdfQueueCancelledError extends Error {
  constructor() {
    super("PDF render queue task cancelled");
    this.name = "PdfQueueCancelledError";
  }
}

interface QueuedTask<T> {
  id: number;
  priority: number;
  preemptible: boolean;
  run: (signal: AbortSignal) => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  controller: AbortController;
}

class PdfRenderQueue {
  private nextId = 1;
  private queue: Array<QueuedTask<unknown>> = [];
  private active: QueuedTask<unknown> | null = null;
  private idleTimer: number | null = null;

  enqueue<T>(options: {
    priority: number;
    run: (signal: AbortSignal) => Promise<T>;
    preemptible?: boolean;
  }): {
    promise: Promise<T>;
    cancel: () => void;
    reprioritize: (nextPriority: number) => void;
  } {
    const controller = new AbortController();
    let taskRef: QueuedTask<T> | null = null;

    const promise = new Promise<T>((resolve, reject) => {
      const task: QueuedTask<T> = {
        id: this.nextId++,
        priority: options.priority,
        preemptible: options.preemptible ?? false,
        run: options.run,
        resolve,
        reject,
        controller,
      };
      taskRef = task;
      this.queue.push(task as QueuedTask<unknown>);

      // Preempt active background work immediately when any reader-page work arrives.
      if (
        options.priority < PDF_PRIORITY_BACKGROUND &&
        this.active &&
        this.active.preemptible &&
        !this.active.controller.signal.aborted
      ) {
        this.active.controller.abort();
      }

      // If we are waiting on a background idle yield and a higher-priority task arrives,
      // cancel the yield timer and pump immediately.
      if (options.priority < PDF_PRIORITY_BACKGROUND && this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }

      this.pump();
    });

    const cancel = () => {
      if (!taskRef) return;
      const idx = this.queue.indexOf(taskRef as QueuedTask<unknown>);
      if (idx !== -1) {
        this.queue.splice(idx, 1);
        taskRef.controller.abort();
        taskRef.reject(new PdfQueueCancelledError());
        return;
      }
      if (this.active === (taskRef as QueuedTask<unknown>)) {
        taskRef.controller.abort();
      }
    };

    const reprioritize = (nextPriority: number) => {
      if (!taskRef) return;
      const idx = this.queue.indexOf(taskRef as QueuedTask<unknown>);
      if (idx === -1) return;
      taskRef.priority = nextPriority;
      if (
        nextPriority < PDF_PRIORITY_BACKGROUND &&
        this.active &&
        this.active.preemptible &&
        !this.active.controller.signal.aborted
      ) {
        this.active.controller.abort();
      }
      if (nextPriority < PDF_PRIORITY_BACKGROUND && this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
      this.pump();
    };

    return { promise, cancel, reprioritize };
  }

  private pickNext(): QueuedTask<unknown> | null {
    if (this.queue.length === 0) return null;
    let bestIdx = 0;
    for (let i = 1; i < this.queue.length; i += 1) {
      const candidate = this.queue[i];
      const best = this.queue[bestIdx];
      if (
        candidate.priority < best.priority ||
        (candidate.priority === best.priority && candidate.id < best.id)
      ) {
        bestIdx = i;
      }
    }
    const [picked] = this.queue.splice(bestIdx, 1);
    return picked ?? null;
  }

  private pump(): void {
    if (this.active || this.idleTimer !== null) return;
    if (this.queue.length === 0) return;

    const hasUrgent = this.queue.some((t) => t.priority < PDF_PRIORITY_BACKGROUND);
    if (!hasUrgent) {
      // Yield briefly before starting background work so main-thread paint/input stays responsive.
      this.idleTimer = window.setTimeout(() => {
        this.idleTimer = null;
        this.startNext();
      }, 250);
      return;
    }

    this.startNext();
  }

  private startNext(): void {
    if (this.active) return;
    const task = this.pickNext();
    if (!task) return;

    if (task.controller.signal.aborted) {
      task.reject(new PdfQueueCancelledError());
      this.pump();
      return;
    }

    this.active = task;
    Promise.resolve()
      .then(() => task.run(task.controller.signal))
      .then(
        (res) => {
          task.resolve(res);
        },
        (err) => {
          task.reject(err);
        },
      )
      .finally(() => {
        if (this.active === task) {
          this.active = null;
        }
        this.pump();
      });
  }
}

export const pdfRenderQueue = new PdfRenderQueue();
