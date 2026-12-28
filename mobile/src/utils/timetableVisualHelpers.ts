// M117: Pure visual helpers for Weekly Timetable Editorial Subject Tones & Today Quick Strip (zero RN imports)

import type { ClassBellSettings } from './classBellSchedule';

export interface SubjectEditorialTone {
  bg: string;
  border: string;
  fg: string;
  key: 'math' | 'chinese' | 'english' | 'science' | 'humanities' | 'general';
}

const LIGHT_TONES: Record<SubjectEditorialTone['key'], SubjectEditorialTone> = {
  math: { key: 'math', bg: '#EBF0F6', border: '#D1DCE9', fg: '#233852' },
  chinese: { key: 'chinese', bg: '#F4EDE1', border: '#E3D5BF', fg: '#46331F' },
  english: { key: 'english', bg: '#E9F1EA', border: '#CFE0D2', fg: '#23402D' },
  science: { key: 'science', bg: '#F6EFE3', border: '#E7D7BC', fg: '#533B17' },
  humanities: { key: 'humanities', bg: '#F0ECF5', border: '#DCD4E8', fg: '#3D2E54' },
  general: { key: 'general', bg: '#EFECE6', border: '#DDD7CC', fg: '#35312B' },
};

const DARK_TONES: Record<SubjectEditorialTone['key'], SubjectEditorialTone> = {
  math: { key: 'math', bg: '#1F2630', border: '#324154', fg: '#C7D8EE' },
  chinese: { key: 'chinese', bg: '#2B251E', border: '#463B2D', fg: '#E6D6BC' },
  english: { key: 'english', bg: '#1E2A23', border: '#31473A', fg: '#C6E0CE' },
  science: { key: 'science', bg: '#2C261C', border: '#4A3E29', fg: '#EAD8B3' },
  humanities: { key: 'humanities', bg: '#27222F', border: '#3F364E', fg: '#D7CBEB' },
  general: { key: 'general', bg: '#252421', border: '#3A3833', fg: '#DFD9CE' },
};

export const PERIOD_START_MIN_MAP: Record<number, number> = {
  1: 8 * 60,
  2: 8 * 60 + 55,
  3: 10 * 60,
  4: 10 * 60 + 55,
  5: 14 * 60,
  6: 14 * 60 + 55,
  7: 15 * 60 + 50,
  8: 16 * 60 + 45,
};

export function formatPeriodStartTime(
  period: number,
  bellSettings?: ClassBellSettings | null,
): string {
  const custom = bellSettings?.periods?.[period];
  const mins = custom?.startMin ?? PERIOD_START_MIN_MAP[period];
  if (typeof mins !== 'number') return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function resolveSubjectEditorialTone(
  subject: string | null | undefined,
  isDark: boolean,
): SubjectEditorialTone {
  const text = String(subject || '').trim();
  const table = isDark ? DARK_TONES : LIGHT_TONES;
  if (/数学|几何|代数|奥数|计算/u.test(text)) return table.math;
  if (/语文|作文|阅读|古诗|书法/u.test(text)) return table.chinese;
  if (/英语|英文|口语|听力/u.test(text)) return table.english;
  if (/物理|化学|生物|科学|信息|实验/u.test(text)) return table.science;
  if (/历史|地理|道法|政治|道德/u.test(text)) return table.humanities;
  return table.general;
}

export interface GridSlotLike {
  id: string;
  day_of_week?: number | null;
  period?: number | null;
  subject?: string | null;
  class_name?: string | null;
  notes?: string | null;
}

export function computeTodaySlotHighlights<T extends GridSlotLike>(
  slots: readonly T[],
  todayWeekday: number,
  nowMins: number,
  bellSettings?: ClassBellSettings | null,
): { liveSlotId: string | null; nextSlotId: string | null; todaySlots: T[] } {
  const todaySlots = slots
    .filter((s) => Number(s.day_of_week ?? 0) === todayWeekday)
    .sort((a, b) => Number(a.period ?? 99) - Number(b.period ?? 99));

  let liveSlotId: string | null = null;
  let nextSlotId: string | null = null;

  for (const s of todaySlots) {
    const p = Number(s.period ?? 0);
    const custom = bellSettings?.periods?.[p];
    const start = custom?.startMin ?? PERIOD_START_MIN_MAP[p];
    const dur = custom?.durationMin ?? 45;
    if (typeof start !== 'number') continue;
    if (nowMins >= start && nowMins < start + dur) {
      liveSlotId = s.id;
    } else if (nowMins < start && !nextSlotId) {
      nextSlotId = s.id;
    }
  }

  return { liveSlotId, nextSlotId, todaySlots };
}
