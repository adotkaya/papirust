export interface RecordHeartbeatInput {
  documentId: string;
  activeSeconds: number;
  progressPct: number;
  pagesCovered: number;
  sectionKey?: string;
  sectionLabel?: string;
}

export interface ReadingSessionItem {
  id: string;
  documentId: string;
  documentTitle: string;
  documentKind: string;
  startedAt: string;
  endedAt: string;
  activeSeconds: number;
  startProgressPct: number;
  endProgressPct: number;
  pagesCovered: number;
}

export interface SectionTimingItem {
  sectionKey: string;
  sectionLabel: string;
  activeSeconds: number;
}

export interface DailyActivityItem {
  date: string;
  activeSeconds: number;
  sessionCount: number;
}

export interface KindComparisonStats {
  documentCount: number;
  finishedCount: number;
  totalActiveSeconds: number;
  avgProgressPct: number;
  avgPagesPerHour: number;
}

export interface DocumentAnalyticsRow {
  documentId: string;
  title: string;
  kind: string;
  format: string;
  status: string;
  pageCount: number;
  progressPct: number;
  totalActiveSeconds: number;
  pagesPerHour: number | null;
  estimatedRemainingSeconds: number | null;
  lastOpenedAt: string | null;
}

export interface AnalyticsDashboard {
  totalActiveSeconds: number;
  activeSecondsLast7Days: number;
  currentStreakDays: number;
  longestStreakDays: number;
  overallPagesPerHour: number | null;
  books: KindComparisonStats;
  papers: KindComparisonStats;
  dailyHeatmap: DailyActivityItem[];
  documents: DocumentAnalyticsRow[];
  recentSessions: ReadingSessionItem[];
}
