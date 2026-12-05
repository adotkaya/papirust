import { BarChart3, Clock, Flame, Gauge } from "lucide-react";

const METRIC_CARDS = [
  {
    label: "Active Reading Time",
    value: "0h 00m",
    detail: "Auto-pauses when idle or unfocused",
    icon: Clock,
  },
  {
    label: "Reading Pace",
    value: "— pages/hr",
    detail: "Calculated across active sessions",
    icon: Gauge,
  },
  {
    label: "Current Streak",
    value: "0 days",
    detail: "Daily reading consistency",
    icon: Flame,
  },
  {
    label: "Books vs. Papers",
    value: "0 / 0",
    detail: "Progress vs. time comparison",
    icon: BarChart3,
  },
];

export function AnalyticsView() {
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] px-8 py-7">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <div className="border-b border-[var(--border-subtle)] pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-serif-reader">
            Reading Analytics
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Compare how much of each book or paper you read against active time spent.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {METRIC_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>{card.label}</span>
                  <Icon className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
                </div>
                <div className="text-xl font-semibold text-[var(--text-primary)] font-mono-metrics">
                  {card.value}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {card.detail}
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/45 p-8 text-center text-xs text-[var(--text-muted)]">
          Session logs, daily activity heatmap, and per-document pace comparisons
          will populate here in Stage 5.
        </div>
      </div>
    </div>
  );
}
