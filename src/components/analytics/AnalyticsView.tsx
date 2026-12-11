import { Fragment, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Flame,
  Gauge,
  RefreshCw,
} from "lucide-react";
import { useAnalyticsStore } from "../../stores/useAnalyticsStore";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import type { DailyActivityItem, DocumentAnalyticsRow } from "../../types/analytics";
import { SelectDropdown } from "../ui/SelectDropdown";

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs === 0) return `${Math.max(1, mins)}m`;
  return `${hrs}h ${mins}m`;
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildHeatmapColumns(items: DailyActivityItem[]): DailyActivityItem[][] {
  const map = new Map(items.map((i) => [i.date, i]));
  const totalDays = 140; // 20 weeks
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const cells: DailyActivityItem[] = [];
  for (let offset = totalDays - 1; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const key = d.toISOString().slice(0, 10);
    cells.push(
      map.get(key) ?? {
        date: key,
        activeSeconds: 0,
        sessionCount: 0,
      },
    );
  }

  const cols: DailyActivityItem[][] = [];
  for (let c = 0; c < cells.length; c += 7) {
    cols.push(cells.slice(c, c + 7));
  }
  return cols;
}

function heatmapOpacity(seconds: number): number {
  if (seconds <= 0) return 0;
  if (seconds < 600) return 0.28;
  if (seconds < 1800) return 0.5;
  if (seconds < 3600) return 0.75;
  return 1;
}

export function AnalyticsView({ isActive = true }: { isActive?: boolean }) {
  const dashboard = useAnalyticsStore((s) => s.dashboard);
  const loading = useAnalyticsStore((s) => s.loading);
  const sectionTimingsByDoc = useAnalyticsStore((s) => s.sectionTimingsByDoc);
  const loadDashboard = useAnalyticsStore((s) => s.loadDashboard);
  const loadSectionTimings = useAnalyticsStore((s) => s.loadSectionTimings);
  const documents = useLibraryStore((s) => s.documents);
  const openTab = useWorkspaceStore((s) => s.openTab);

  const [kindFilter, setKindFilter] = useState<"all" | "book" | "paper">("all");
  const [sortBy, setSortBy] = useState<"time" | "progress" | "pace">("time");
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  useEffect(() => {
    if (isActive) {
      void loadDashboard();
    }
  }, [isActive, loadDashboard]);

  const heatmapCols = useMemo(
    () => buildHeatmapColumns(dashboard?.dailyHeatmap ?? []),
    [dashboard?.dailyHeatmap],
  );

  const filteredRows = useMemo<DocumentAnalyticsRow[]>(() => {
    const rows = dashboard?.documents ?? [];
    const subset =
      kindFilter === "all" ? rows : rows.filter((r) => r.kind === kindFilter);
    return [...subset].sort((a, b) => {
      if (sortBy === "progress") return b.progressPct - a.progressPct;
      if (sortBy === "pace") return (b.pagesPerHour ?? 0) - (a.pagesPerHour ?? 0);
      return b.totalActiveSeconds - a.totalActiveSeconds;
    });
  }, [dashboard?.documents, kindFilter, sortBy]);

  const openDoc = (docId: string) => {
    const found = documents.find((d) => d.id === docId);
    if (!found) return;
    openTab({
      id: `doc-${found.id}`,
      type: "document",
      title: found.title,
      closable: true,
      documentId: found.id,
      format: found.format,
    });
  };

  const toggleExpand = (docId: string) => {
    if (expandedDocId === docId) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(docId);
    void loadSectionTimings(docId);
  };

  const totalSecs = dashboard?.totalActiveSeconds ?? 0;
  const last7Secs = dashboard?.activeSecondsLast7Days ?? 0;
  const streak = dashboard?.currentStreakDays ?? 0;
  const longestStreak = dashboard?.longestStreakDays ?? 0;
  const overallPace = dashboard?.overallPagesPerHour;
  const books = dashboard?.books;
  const papers = dashboard?.papers;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] px-8 py-7">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-serif-reader">
              Reading Analytics
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Compare how much of each book or paper you read against active time spent.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDashboard()}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Top 4 Metric Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Active Reading Time</span>
              <Clock className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
            </div>
            <div className="text-xl font-semibold text-[var(--text-primary)] font-mono-metrics">
              {formatDuration(totalSecs)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {formatDuration(last7Secs)} in the last 7 days
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Reading Pace</span>
              <Gauge className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
            </div>
            <div className="text-xl font-semibold text-[var(--text-primary)] font-mono-metrics">
              {overallPace ? `${overallPace.toFixed(1)} pages/hr` : "— pages/hr"}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Average across active documents
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Current Streak</span>
              <Flame className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
            </div>
            <div className="text-xl font-semibold text-[var(--text-primary)] font-mono-metrics">
              {streak} {streak === 1 ? "day" : "days"}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Longest streak: {longestStreak} {longestStreak === 1 ? "day" : "days"}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Books vs. Papers</span>
              <BarChart3 className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
            </div>
            <div className="text-xl font-semibold text-[var(--text-primary)] font-mono-metrics">
              {formatDuration(books?.totalActiveSeconds ?? 0)} /{" "}
              {formatDuration(papers?.totalActiveSeconds ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {books?.documentCount ?? 0} books · {papers?.documentCount ?? 0} papers
            </div>
          </div>
        </div>

        {/* Daily Activity Heatmap + Books vs Papers Comparison */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-2">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
                Daily Reading Activity (Last 20 Weeks)
              </h2>
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                <span>Less</span>
                {[0, 0.28, 0.5, 0.75, 1].map((op, i) => (
                  <span
                    key={i}
                    style={{
                      backgroundColor:
                        op === 0 ? "var(--bg-elevated)" : "var(--accent)",
                      opacity: op === 0 ? 1 : op,
                    }}
                    className="h-2.5 w-2.5 rounded-[2px]"
                  />
                ))}
                <span>More</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="inline-flex gap-1">
                {heatmapCols.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1">
                    {week.map((day) => {
                      const op = heatmapOpacity(day.activeSeconds);
                      return (
                        <div
                          key={day.date}
                          title={`${day.date}: ${formatDuration(day.activeSeconds)} (${day.sessionCount} sessions)`}
                          style={{
                            backgroundColor:
                              op === 0 ? "var(--bg-elevated)" : "var(--accent)",
                            opacity: op === 0 ? 1 : op,
                          }}
                          className="h-3 w-3 rounded-[2px] transition-transform hover:scale-125"
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              Books vs. Papers
            </h2>
            {(
              [
                { label: "Books", icon: BookOpen, data: books },
                { label: "Papers", icon: FileText, data: papers },
              ] as const
            ).map(({ label, icon: Icon, data }) => (
              <div
                key={label}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3"
              >
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {label}
                  </span>
                  <span className="font-mono-metrics text-[11px] text-[var(--text-secondary)]">
                    {formatDuration(data?.totalActiveSeconds ?? 0)}
                  </span>
                </div>
                <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{
                      width: `${Math.min(100, Math.round(data?.avgProgressPct ?? 0))}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono-metrics text-[var(--text-muted)]">
                  <span>
                    {data?.finishedCount ?? 0}/{data?.documentCount ?? 0} finished
                  </span>
                  <span>
                    avg {Math.round(data?.avgProgressPct ?? 0)}% ·{" "}
                    {data?.avgPagesPerHour
                      ? `${data.avgPagesPerHour.toFixed(1)} p/hr`
                      : "— p/hr"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Per-File Progress vs Time Comparison */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              Progress vs. Time by File
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                {(["all", "book", "paper"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`rounded px-2.5 py-1 capitalize ${
                      kindFilter === k
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {k === "all" ? "Together" : `${k}s`}
                  </button>
                ))}
              </div>
              <SelectDropdown<"time" | "progress" | "pace">
                value={sortBy}
                onChange={setSortBy}
                ariaLabel="Sort documents"
                options={[
                  { value: "time", label: "Sort: Time Spent" },
                  { value: "progress", label: "Sort: % Read" },
                  { value: "pace", label: "Sort: Pace" },
                ]}
              />
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Import and read a book or paper to compare progress against time spent.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                    <th className="pb-2 font-medium">Document</th>
                    <th className="pb-2 font-medium">Progress</th>
                    <th className="pb-2 font-medium">Time Spent</th>
                    <th className="pb-2 font-medium">Pace</th>
                    <th className="pb-2 font-medium">Est. Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/60">
                  {filteredRows.map((row) => {
                    const expanded = expandedDocId === row.documentId;
                    const sections = sectionTimingsByDoc[row.documentId] ?? [];
                    const maxSec = Math.max(
                      1,
                      ...sections.map((s) => s.activeSeconds),
                    );
                    return (
                      <Fragment key={row.documentId}>
                        <tr className="hover:bg-[var(--bg-hover)]/40">
                          <td className="py-2.5 pr-4">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                title="Per-page / chapter breakdown"
                                onClick={() => toggleExpand(row.documentId)}
                                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                              >
                                {expanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openDoc(row.documentId)}
                                className="max-w-xs truncate text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline font-serif-reader"
                              >
                                {row.title}
                              </button>
                              <span className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono-metrics text-[10px] uppercase text-[var(--text-muted)]">
                                {row.kind}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-4">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                <div
                                  className="h-full rounded-full bg-[var(--accent)]"
                                  style={{
                                    width: `${Math.min(100, Math.round(row.progressPct))}%`,
                                  }}
                                />
                              </div>
                              <span className="font-mono-metrics text-[11px] text-[var(--text-secondary)]">
                                {Math.round(row.progressPct)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 font-mono-metrics text-[var(--text-primary)]">
                            {formatDuration(row.totalActiveSeconds)}
                          </td>
                          <td className="py-2.5 pr-4 font-mono-metrics text-[var(--text-secondary)]">
                            {row.pagesPerHour ? `${row.pagesPerHour.toFixed(1)} p/hr` : "—"}
                          </td>
                          <td className="py-2.5 font-mono-metrics text-[var(--text-muted)]">
                            {row.progressPct >= 99.5
                              ? "Done"
                              : row.estimatedRemainingSeconds
                                ? formatDuration(row.estimatedRemainingSeconds)
                                : "—"}
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={5} className="bg-[var(--bg-canvas)]/50 px-8 py-3">
                              {sections.length === 0 ? (
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  No per-page or per-chapter timings recorded yet.
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {sections.slice(0, 9).map((sec) => (
                                    <div
                                      key={sec.sectionKey}
                                      className="flex items-center gap-2 text-[11px]"
                                    >
                                      <span className="w-20 shrink-0 truncate font-mono-metrics text-[var(--text-secondary)]">
                                        {sec.sectionLabel}
                                      </span>
                                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                        <div
                                          className="h-full rounded-full bg-[var(--accent)]"
                                          style={{
                                            width: `${Math.round(
                                              (sec.activeSeconds / maxSec) * 100,
                                            )}%`,
                                          }}
                                        />
                                      </div>
                                      <span className="w-10 text-right font-mono-metrics text-[var(--text-muted)]">
                                        {formatDuration(sec.activeSeconds)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent Sessions */}
        {(dashboard?.recentSessions.length ?? 0) > 0 && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="mb-3 text-sm font-medium text-[var(--text-primary)] font-serif-reader">
              Recent Reading Sessions
            </h2>
            <div className="space-y-1.5">
              {dashboard?.recentSessions.slice(0, 12).map((sess) => (
                <div
                  key={sess.id}
                  className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono-metrics text-[10px] uppercase text-[var(--text-muted)]">
                      {sess.documentKind}
                    </span>
                    <button
                      type="button"
                      onClick={() => openDoc(sess.documentId)}
                      className="truncate font-medium text-[var(--text-primary)] hover:text-[var(--accent)] font-serif-reader"
                    >
                      {sess.documentTitle}
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 font-mono-metrics text-[11px] text-[var(--text-secondary)]">
                    <span>{formatDuration(sess.activeSeconds)}</span>
                    <span>
                      {Math.round(sess.startProgressPct)}% →{" "}
                      {Math.round(sess.endProgressPct)}%
                    </span>
                    <span className="hidden text-[var(--text-muted)] sm:inline">
                      {formatDateTimeShort(sess.endedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
