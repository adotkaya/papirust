import { Loader2 } from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";

export function ImportProgressBanner() {
  const importProgress = useLibraryStore((s) => s.importProgress);
  const coverQueueRemaining = useLibraryStore((s) => s.coverQueueRemaining);

  if (importProgress && importProgress.total > 0) {
    const pct = Math.min(
      100,
      Math.round((importProgress.current / importProgress.total) * 100),
    );
    return (
      <div
        style={{ boxShadow: "var(--shadow-soft)" }}
        className="fixed bottom-4 right-4 z-40 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs"
      >
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            <span>{importProgress.done ? "Import complete" : "Importing files..."}</span>
          </span>
          <span className="font-mono-metrics text-[11px] text-[var(--text-secondary)]">
            {importProgress.current} / {importProgress.total}
          </span>
        </div>

        <div className="mb-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
          <span className="truncate">{importProgress.filename || "Scanning..."}</span>
          <span className="shrink-0 font-mono-metrics">
            +{importProgress.imported + importProgress.movedRelinked}
          </span>
        </div>
      </div>
    );
  }

  if (coverQueueRemaining > 0) {
    return (
      <div
        style={{ boxShadow: "var(--shadow-soft)" }}
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]"
      >
        <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
        <span>Rendering thumbnails ({coverQueueRemaining} left)</span>
      </div>
    );
  }

  return null;
}
