// M113: Pure helpers for Home Today Completion Ring & Class Timeline Dots (zero RN imports)

export interface RhythmTaskLike {
  stage: string;
}

export interface RhythmSlotLike {
  period?: string | number | null;
  start_time?: string | null;
  subject?: string | null;
}

export interface TodayRhythmMetrics {
  completedTasks: number;
  totalTasks: number;
  completedClasses: number;
  totalClasses: number;
  activeClassIdx: number;
  ringRatio: number;
  ringPercent: number;
  summaryText: string;
}

const PERIOD_START_MIN: Record<number, number> = {
  1: 8 * 60,
  2: 8 * 60 + 55,
  3: 10 * 60,
  4: 10 * 60 + 55,
  5: 14 * 60,
  6: 14 * 60 + 55,
  7: 15 * 60 + 50,
  8: 16 * 60 + 45,
};

function slotStartMinutes(slot: RhythmSlotLike): number | null {
  if (typeof slot.start_time === 'string') {
    const m = slot.start_time.trim().match(/^(\d{1,2}):(\d{2})/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
  }
  const m = String(slot.period ?? '').match(/\d+/);
  if (m) {
    const p = Number(m[0]);
    if (p in PERIOD_START_MIN) return PERIOD_START_MIN[p];
  }
  return null;
}

export function computeTodayRhythmMetrics(params: {
  tasks: readonly RhythmTaskLike[];
  todayTimetable: readonly RhythmSlotLike[];
  nowMinutes: number;
}): TodayRhythmMetrics {
  const totalTasks = params.tasks.length;
  const completedTasks = params.tasks.filter((t) => t.stage === 'done').length;

  const sortedSlots = [...params.todayTimetable]
    .map((slot) => ({ slot, start: slotStartMinutes(slot) }))
    .sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999));

  const totalClasses = sortedSlots.length;
  let completedClasses = 0;
  let activeClassIdx = -1;

  sortedSlots.forEach((entry, idx) => {
    if (entry.start !== null) {
      if (entry.start + 40 <= params.nowMinutes) {
        completedClasses += 1;
      } else if (activeClassIdx === -1) {
        activeClassIdx = idx;
      }
    } else if (activeClassIdx === -1) {
      activeClassIdx = idx;
    }
  });

  const denom = totalTasks + totalClasses;
  const numer = completedTasks + completedClasses;
  const ringRatio = denom > 0 ? Math.max(0, Math.min(1, numer / denom)) : 1;
  const ringPercent = Math.round(ringRatio * 100);

  const parts: string[] = [];
  if (totalClasses > 0) parts.push(`课节 ${completedClasses}/${totalClasses}`);
  if (totalTasks > 0) parts.push(`任务 ${completedTasks}/${totalTasks}`);
  const summaryText = parts.length > 0 ? parts.join(' · ') : '今日安排已清空';

  return {
    completedTasks,
    totalTasks,
    completedClasses,
    totalClasses,
    activeClassIdx,
    ringRatio,
    ringPercent,
    summaryText,
  };
}
