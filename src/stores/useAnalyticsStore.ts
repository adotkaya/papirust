import { create } from "zustand";
import { getAnalyticsDashboard, getDocumentSectionTimings } from "../lib/tauri";
import type { AnalyticsDashboard, SectionTimingItem } from "../types/analytics";

export type TimerStatus = "idle" | "active" | "paused";

interface AnalyticsState {
  dashboard: AnalyticsDashboard | null;
  loading: boolean;
  sectionTimingsByDoc: Record<string, SectionTimingItem[]>;
  activeDocId: string | null;
  sessionSeconds: number;
  timerStatus: TimerStatus;

  loadDashboard: () => Promise<void>;
  loadSectionTimings: (docId: string) => Promise<void>;
  setTimerState: (partial: {
    activeDocId?: string | null;
    sessionSeconds?: number;
    timerStatus?: TimerStatus;
  }) => void;
}

export const useAnalyticsStore = create<AnalyticsState>((set) => ({
  dashboard: null,
  loading: false,
  sectionTimingsByDoc: {},
  activeDocId: null,
  sessionSeconds: 0,
  timerStatus: "idle",

  loadDashboard: async () => {
    set({ loading: true });
    try {
      const dashboard = await getAnalyticsDashboard();
      set({ dashboard, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  loadSectionTimings: async (docId) => {
    const timings = await getDocumentSectionTimings(docId);
    set((state) => ({
      sectionTimingsByDoc: {
        ...state.sectionTimingsByDoc,
        [docId]: timings,
      },
    }));
  },

  setTimerState: (partial) => set(partial),
}));
