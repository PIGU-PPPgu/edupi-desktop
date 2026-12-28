// M152–M154: School Bell Schedule, Exact Class-Start Reminders, Bell-Ring Prompt Window
// & Lock Screen Classroom Deep-Link Helpers (zero React Native imports — 100% Node unit-testable)

export interface BellPeriodConfig {
  startMin: number; // minutes since 00:00 local school time (e.g. 10*60+50 = 650 for 10:50)
  durationMin: number; // lesson length in minutes (e.g. 40 or 45)
}

export type ClassBellPresetId =
  | 'middle_45'
  | 'middle_45_1050'
  | 'primary_40'
  | 'high_45_evening'
  | 'custom';

export interface ClassBellSettings {
  bellReminderEnabled: boolean;
  preClassLeadMinutes: 0 | 3 | 5 | 10;
  bellRecordPromptEnabled: boolean;
  lockScreenBellCardEnabled: boolean;
  presetId: ClassBellPresetId;
  periods: Record<number, BellPeriodConfig>;
}

export interface ClassBellPresetMeta {
  id: Exclude<ClassBellPresetId, 'custom'>;
  label: string;
  subtitle: string;
  periods: Record<number, BellPeriodConfig>;
}

export interface BellTimetableSlotInput {
  id?: string | null;
  day_of_week?: number | string | null;
  period?: number | string | null;
  subject?: string | null;
  class_name?: string | null;
  start_time?: string | null;
  notes?: string | null;
  is_cancelled?: boolean | null;
}

export interface ResolvedSlotTiming {
  period: number;
  startMin: number;
  endMin: number;
  durationMin: number;
  startLabel: string;
  endLabel: string;
}

export interface ActiveBellPromptMatch {
  slotKey: string;
  isoDate: string;
  period: number;
  startMin: number;
  endMin: number;
  durationMin: number;
  startLabel: string;
  endLabel: string;
  className: string;
  subject: string;
  lessonTitle: string;
  minutesFromBell: number;
  phase: 'about_to_ring' | 'bell_rung';
}

export interface PlannedClassBellNotification {
  identifier: string;
  kind: 'class_bell_pre' | 'class_bell_start';
  title: string;
  body: string;
  fireAtMs: number;
  interruptionLevel: 'active' | 'timeSensitive';
  categoryIdentifier: string;
  data: Record<string, string | undefined>;
}

export const CLASS_BELL_CATEGORY_ID = 'EDUPI_CLASS_BELL';

export const DEFAULT_BELL_PERIODS: Record<number, BellPeriodConfig> = {
  1: { startMin: 8 * 60, durationMin: 45 },
  2: { startMin: 8 * 60 + 55, durationMin: 45 },
  3: { startMin: 10 * 60, durationMin: 45 },
  4: { startMin: 10 * 60 + 55, durationMin: 45 },
  5: { startMin: 14 * 60, durationMin: 45 },
  6: { startMin: 14 * 60 + 55, durationMin: 45 },
  7: { startMin: 15 * 60 + 50, durationMin: 45 },
  8: { startMin: 16 * 60 + 45, durationMin: 45 },
  9: { startMin: 19 * 60, durationMin: 45 },
  10: { startMin: 19 * 60 + 55, durationMin: 45 },
};

export const CLASS_BELL_PRESETS: readonly ClassBellPresetMeta[] = [
  {
    id: 'middle_45',
    label: '标准中学（45分）',
    subtitle: '08:00 / 08:55 / 10:00 / 10:55 · 下午 14:00',
    periods: DEFAULT_BELL_PERIODS,
  },
  {
    id: 'middle_45_1050',
    label: '常见大课间版（第4节 10:50）',
    subtitle: '08:00 / 08:55 / 09:55 / 10:50 · 下午 14:00',
    periods: {
      1: { startMin: 8 * 60, durationMin: 45 },
      2: { startMin: 8 * 60 + 55, durationMin: 45 },
      3: { startMin: 9 * 60 + 55, durationMin: 45 },
      4: { startMin: 10 * 60 + 50, durationMin: 45 },
      5: { startMin: 14 * 60, durationMin: 45 },
      6: { startMin: 14 * 60 + 55, durationMin: 45 },
      7: { startMin: 15 * 60 + 50, durationMin: 45 },
      8: { startMin: 16 * 60 + 45, durationMin: 45 },
      9: { startMin: 19 * 60, durationMin: 45 },
      10: { startMin: 19 * 60 + 55, durationMin: 45 },
    },
  },
  {
    id: 'primary_40',
    label: '标准小学（40分）',
    subtitle: '08:15 / 09:05 / 10:05 / 10:55 · 下午 13:50',
    periods: {
      1: { startMin: 8 * 60 + 15, durationMin: 40 },
      2: { startMin: 9 * 60 + 5, durationMin: 40 },
      3: { startMin: 10 * 60 + 5, durationMin: 40 },
      4: { startMin: 10 * 60 + 55, durationMin: 40 },
      5: { startMin: 13 * 60 + 50, durationMin: 40 },
      6: { startMin: 14 * 60 + 40, durationMin: 40 },
      7: { startMin: 15 * 60 + 30, durationMin: 40 },
      8: { startMin: 16 * 60 + 20, durationMin: 40 },
    },
  },
  {
    id: 'high_45_evening',
    label: '高中全天含晚自习',
    subtitle: '07:45 开讲 · 含第 9–10 节晚自习',
    periods: {
      1: { startMin: 7 * 60 + 45, durationMin: 45 },
      2: { startMin: 8 * 60 + 40, durationMin: 45 },
      3: { startMin: 9 * 60 + 50, durationMin: 45 },
      4: { startMin: 10 * 60 + 45, durationMin: 45 },
      5: { startMin: 14 * 60, durationMin: 45 },
      6: { startMin: 14 * 60 + 55, durationMin: 45 },
      7: { startMin: 15 * 60 + 55, durationMin: 45 },
      8: { startMin: 16 * 60 + 50, durationMin: 45 },
      9: { startMin: 19 * 60, durationMin: 45 },
      10: { startMin: 19 * 60 + 55, durationMin: 45 },
    },
  },
];

export function cloneBellPeriods(
  periods: Record<number, BellPeriodConfig>,
): Record<number, BellPeriodConfig> {
  const copy: Record<number, BellPeriodConfig> = {};
  for (const [k, v] of Object.entries(periods)) {
    const p = Number(k);
    if (!Number.isInteger(p) || p < 1 || p > 12) continue;
    copy[p] = {
      startMin: Math.max(0, Math.min(23 * 60 + 55, Math.round(v.startMin))),
      durationMin: Math.max(15, Math.min(120, Math.round(v.durationMin))),
    };
  }
  return copy;
}

export function createDefaultClassBellSettings(): ClassBellSettings {
  return {
    bellReminderEnabled: true,
    preClassLeadMinutes: 5,
    bellRecordPromptEnabled: true,
    lockScreenBellCardEnabled: true,
    presetId: 'middle_45',
    periods: cloneBellPeriods(DEFAULT_BELL_PERIODS),
  };
}

export function normalizeClassBellSettings(
  raw: Partial<ClassBellSettings> | null | undefined,
): ClassBellSettings {
  const base = createDefaultClassBellSettings();
  if (!raw || typeof raw !== 'object') return base;
  const lead = raw.preClassLeadMinutes;
  const validLead: 0 | 3 | 5 | 10 =
    lead === 0 || lead === 3 || lead === 5 || lead === 10 ? lead : base.preClassLeadMinutes;
  const presetId: ClassBellPresetId =
    raw.presetId === 'middle_45' ||
    raw.presetId === 'middle_45_1050' ||
    raw.presetId === 'primary_40' ||
    raw.presetId === 'high_45_evening' ||
    raw.presetId === 'custom'
      ? raw.presetId
      : base.presetId;

  const mergedPeriods = cloneBellPeriods(base.periods);
  if (raw.periods && typeof raw.periods === 'object') {
    for (const [k, v] of Object.entries(raw.periods)) {
      const p = Number(k);
      if (!Number.isInteger(p) || p < 1 || p > 12) continue;
      if (v && typeof v.startMin === 'number' && Number.isFinite(v.startMin)) {
        mergedPeriods[p] = {
          startMin: Math.max(0, Math.min(23 * 60 + 55, Math.round(v.startMin))),
          durationMin:
            typeof v.durationMin === 'number' && Number.isFinite(v.durationMin)
              ? Math.max(15, Math.min(120, Math.round(v.durationMin)))
              : mergedPeriods[p]?.durationMin ?? 45,
        };
      }
    }
  }

  return {
    bellReminderEnabled:
      typeof raw.bellReminderEnabled === 'boolean'
        ? raw.bellReminderEnabled
        : base.bellReminderEnabled,
    preClassLeadMinutes: validLead,
    bellRecordPromptEnabled:
      typeof raw.bellRecordPromptEnabled === 'boolean'
        ? raw.bellRecordPromptEnabled
        : base.bellRecordPromptEnabled,
    lockScreenBellCardEnabled:
      typeof raw.lockScreenBellCardEnabled === 'boolean'
        ? raw.lockScreenBellCardEnabled
        : base.lockScreenBellCardEnabled,
    presetId,
    periods: mergedPeriods,
  };
}

export function applyBellPreset(
  current: ClassBellSettings,
  presetId: Exclude<ClassBellPresetId, 'custom'>,
): ClassBellSettings {
  const found = CLASS_BELL_PRESETS.find((p) => p.id === presetId) ?? CLASS_BELL_PRESETS[0];
  return {
    ...current,
    presetId: found.id,
    periods: cloneBellPeriods(found.periods),
  };
}

export function updateBellPeriodTime(
  current: ClassBellSettings,
  period: number,
  patch: Partial<BellPeriodConfig>,
): ClassBellSettings {
  const existing = current.periods[period] ?? DEFAULT_BELL_PERIODS[period] ?? {
    startMin: 8 * 60,
    durationMin: 45,
  };
  const nextStart =
    typeof patch.startMin === 'number' && Number.isFinite(patch.startMin)
      ? Math.max(5 * 60, Math.min(22 * 60 + 30, Math.round(patch.startMin)))
      : existing.startMin;
  const nextDur =
    typeof patch.durationMin === 'number' && Number.isFinite(patch.durationMin)
      ? Math.max(15, Math.min(120, Math.round(patch.durationMin)))
      : existing.durationMin;

  return {
    ...current,
    presetId: 'custom',
    periods: {
      ...cloneBellPeriods(current.periods),
      [period]: { startMin: nextStart, durationMin: nextDur },
    },
  };
}

export function parseHHMMToMinutes(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace('：', ':');
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number.parseInt(m[1], 10);
  const min = Number.parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function formatMinutesHHMM(mins: number): string {
  const clamped = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function extractPeriodNumber(period: number | string | null | undefined): number | null {
  if (typeof period === 'number' && Number.isFinite(period)) {
    const p = Math.round(period);
    return p >= 1 && p <= 12 ? p : null;
  }
  const m = String(period ?? '').match(/\d+/);
  if (!m) return null;
  const p = Number.parseInt(m[0], 10);
  return p >= 1 && p <= 12 ? p : null;
}

export function normalizeSlotWeekday(day: number | string | null | undefined): number | null {
  if (typeof day === 'number' && Number.isFinite(day)) {
    const d = Math.round(day);
    return d >= 1 && d <= 7 ? d : null;
  }
  const raw = String(day ?? '').trim().toLowerCase();
  if (/^[1-7]$/.test(raw)) return Number.parseInt(raw, 10);
  if (raw.includes('一') || raw.startsWith('mon')) return 1;
  if (raw.includes('二') || raw.startsWith('tue')) return 2;
  if (raw.includes('三') || raw.startsWith('wed')) return 3;
  if (raw.includes('四') || raw.startsWith('thu')) return 4;
  if (raw.includes('五') || raw.startsWith('fri')) return 5;
  if (raw.includes('六') || raw.startsWith('sat')) return 6;
  if (raw.includes('日') || raw.includes('天') || raw.startsWith('sun')) return 7;
  return null;
}

export function isCancelledTimetableSlot(slot: BellTimetableSlotInput): boolean {
  if (slot.is_cancelled) return true;
  const combined = `${slot.subject || ''} ${slot.notes || ''}`;
  return /\[?(?:停课|取消上课|放假|免上)\]?/u.test(combined);
}

export function resolveSlotTiming(
  slot: Pick<BellTimetableSlotInput, 'period' | 'start_time'>,
  settings?: ClassBellSettings | null,
): ResolvedSlotTiming | null {
  const periodNum = extractPeriodNumber(slot.period);
  const periodCfg =
    periodNum !== null
      ? settings?.periods?.[periodNum] ?? DEFAULT_BELL_PERIODS[periodNum] ?? null
      : null;

  const explicitStart = parseHHMMToMinutes(slot.start_time);
  const startMin = explicitStart ?? periodCfg?.startMin ?? null;
  if (startMin === null) return null;

  const durationMin = periodCfg?.durationMin ?? 45;
  const endMin = startMin + durationMin;

  return {
    period: periodNum ?? 1,
    startMin,
    endMin,
    durationMin,
    startLabel: formatMinutesHHMM(startMin),
    endLabel: formatMinutesHHMM(endMin),
  };
}

export function buildClassroomDeepLink(params: {
  autoStart?: boolean;
  className?: string | null;
  subject?: string | null;
  lessonTitle?: string | null;
  action?: 'mark' | 'stop';
}): string {
  const qs = new URLSearchParams();
  if (params.autoStart) qs.set('autoStart', '1');
  if (params.className?.trim()) qs.set('className', params.className.trim());
  if (params.subject?.trim()) qs.set('subject', params.subject.trim());
  if (params.lessonTitle?.trim()) qs.set('lessonTitle', params.lessonTitle.trim());
  if (params.action) qs.set('action', params.action);
  const query = qs.toString();
  return query ? `edupi://classroom-live?${query}` : 'edupi://classroom-live';
}

export function buildPodiumDeepLink(params: {
  className?: string | null;
  subject?: string | null;
}): string {
  const qs = new URLSearchParams();
  if (params.className?.trim()) qs.set('className', params.className.trim());
  if (params.subject?.trim()) qs.set('subject', params.subject.trim());
  const query = qs.toString();
  return query ? `edupi://podium-remote?${query}` : 'edupi://podium-remote';
}

function getBeijingDateParts(ms: number): {
  year: number;
  month: number;
  day: number;
  weekday: number; // 1=Mon .. 7=Sun
  hour: number;
  minute: number;
  second: number;
  isoDate: string;
  minutesOfDay: number;
} {
  const bj = new Date(ms + 8 * 3_600_000);
  const year = bj.getUTCFullYear();
  const month = bj.getUTCMonth() + 1;
  const day = bj.getUTCDate();
  const dow = bj.getUTCDay();
  const weekday = dow === 0 ? 7 : dow;
  const hour = bj.getUTCHours();
  const minute = bj.getUTCMinutes();
  const second = bj.getUTCSeconds();
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    second,
    isoDate,
    minutesOfDay: hour * 60 + minute,
  };
}

function beijingDateTimeToEpochMs(
  year: number,
  month: number,
  day: number,
  minutesOfDay: number,
): number {
  const h = Math.floor(minutesOfDay / 60);
  const m = minutesOfDay % 60;
  return Date.UTC(year, month - 1, day, h - 8, m, 0, 0);
}

export function makeBellSlotDayKey(isoDate: string, period: number, startLabel: string): string {
  return `${isoDate}:p${period}:${startLabel}`;
}

export function formatSlotLessonTitle(subject: string, className: string, period: number): string {
  const cleanSubj = subject.trim() || '课堂';
  const cleanCls = className.trim();
  if (cleanCls) return `${cleanCls} ${cleanSubj}（第${period}节）`;
  return `${cleanSubj}常态课（第${period}节）`;
}

/**
 * Checks whether `nowMs` falls right inside a scheduled class bell window
 * (default: 1 minute before bell to 6 minutes after bell, e.g. 10:49–10:56 for a 10:50 class).
 */
export function findActiveBellPromptSlot(params: {
  nowMs: number;
  timetable: readonly BellTimetableSlotInput[];
  settings: ClassBellSettings;
  dismissedSlotKeys?: ReadonlySet<string>;
  isRecording?: boolean;
  windowBeforeMin?: number;
  windowAfterMin?: number;
}): ActiveBellPromptMatch | null {
  if (!params.settings.bellRecordPromptEnabled || params.isRecording) {
    return null;
  }

  const beforeMin = params.windowBeforeMin ?? 1;
  const afterMin = params.windowAfterMin ?? 6;
  const bj = getBeijingDateParts(params.nowMs);
  const nowMinFloat = bj.minutesOfDay + bj.second / 60;

  let best: ActiveBellPromptMatch | null = null;
  let bestAbsDiff = Infinity;

  for (const slot of params.timetable) {
    if (isCancelledTimetableSlot(slot)) continue;
    const slotDay = normalizeSlotWeekday(slot.day_of_week);
    if (slotDay !== null && slotDay !== bj.weekday) continue;

    const timing = resolveSlotTiming(slot, params.settings);
    if (!timing) continue;

    const diff = nowMinFloat - timing.startMin; // negative = before bell, positive = after bell
    if (diff < -beforeMin || diff > afterMin) continue;

    const slotKey = makeBellSlotDayKey(bj.isoDate, timing.period, timing.startLabel);
    if (params.dismissedSlotKeys?.has(slotKey)) continue;

    const absDiff = Math.abs(diff);
    if (absDiff < bestAbsDiff) {
      bestAbsDiff = absDiff;
      const subject = String(slot.subject || '课程').trim();
      const className = String(slot.class_name || '').trim();
      best = {
        slotKey,
        isoDate: bj.isoDate,
        period: timing.period,
        startMin: timing.startMin,
        endMin: timing.endMin,
        durationMin: timing.durationMin,
        startLabel: timing.startLabel,
        endLabel: timing.endLabel,
        className,
        subject,
        lessonTitle: formatSlotLessonTitle(subject, className, timing.period),
        minutesFromBell: Math.round(diff),
        phase: diff < 0 ? 'about_to_ring' : 'bell_rung',
      };
    }
  }

  return best;
}

/**
 * Generates exact local OS notifications for upcoming real timetable classes:
 *   1) Pre-class reminder (e.g. 5 min before 10:50 -> 10:45)
 *   2) Exact bell-ring classroom recording prompt (e.g. 10:50:00)
 * Zero hardcoded fake slots, skips cancelled classes, respects horizon & iOS notification cap.
 */
export function buildUpcomingClassBellNotifications(params: {
  nowMs: number;
  timetable: readonly BellTimetableSlotInput[];
  settings: ClassBellSettings;
  horizonHours?: number;
  maxItems?: number;
}): PlannedClassBellNotification[] {
  if (!params.settings.bellReminderEnabled) return [];
  if (!Array.isArray(params.timetable) || params.timetable.length === 0) return [];

  const horizonHours = params.horizonHours ?? 48;
  const maxItems = params.maxItems ?? 16;
  const minFireMs = params.nowMs + 20_000;
  const maxFireMs = params.nowMs + horizonHours * 3_600_000;

  const out: PlannedClassBellNotification[] = [];
  const seen = new Set<string>();

  // Scan across horizonDays in Beijing time (handles weekend -> Monday cleanly)
  const maxDayOffset = Math.max(2, Math.min(7, Math.ceil(horizonHours / 24) + 1));
  for (let dayOffset = 0; dayOffset <= maxDayOffset; dayOffset += 1) {
    const sampleMs = params.nowMs + dayOffset * 86_400_000;
    const bj = getBeijingDateParts(sampleMs);

    for (const slot of params.timetable) {
      if (isCancelledTimetableSlot(slot)) continue;
      const slotDay = normalizeSlotWeekday(slot.day_of_week);
      if (slotDay !== bj.weekday) continue;

      const timing = resolveSlotTiming(slot, params.settings);
      if (!timing) continue;

      const startMs = beijingDateTimeToEpochMs(bj.year, bj.month, bj.day, timing.startMin);
      const subject = String(slot.subject || '课程').trim();
      const className = String(slot.class_name || '').trim();
      const classPrefix = className ? `${className} ` : '';
      const lessonTitle = formatSlotLessonTitle(subject, className, timing.period);
      const slotKey = makeBellSlotDayKey(bj.isoDate, timing.period, timing.startLabel);

      // 1) Pre-class reminder (N minutes before bell)
      if (params.settings.preClassLeadMinutes > 0) {
        const preMs = startMs - params.settings.preClassLeadMinutes * 60_000;
        const preId = `edupi-bell-pre-${bj.isoDate}-p${timing.period}`;
        if (preMs >= minFireMs && preMs <= maxFireMs && !seen.has(preId)) {
          seen.add(preId);
          out.push({
            identifier: preId,
            kind: 'class_bell_pre',
            title: `${params.settings.preClassLeadMinutes} 分钟后上课 · ${classPrefix}${subject}`,
            body: `第 ${timing.period} 节（${timing.startLabel}–${timing.endLabel}）即将开始，准备好去教室啦。`,
            fireAtMs: preMs,
            interruptionLevel: 'timeSensitive',
            categoryIdentifier: CLASS_BELL_CATEGORY_ID,
            data: {
              kind: 'class_bell_pre',
              slotKey,
              className: className || undefined,
              subject,
              lessonTitle,
              period: String(timing.period),
              startLabel: timing.startLabel,
              endLabel: timing.endLabel,
              route: '/podium-remote',
            },
          });
        }
      }

      // 2) Exact bell-ring classroom recording prompt
      if (params.settings.bellRecordPromptEnabled) {
        const bellId = `edupi-bell-start-${bj.isoDate}-p${timing.period}`;
        if (startMs >= minFireMs && startMs <= maxFireMs && !seen.has(bellId)) {
          seen.add(bellId);
          out.push({
            identifier: bellId,
            kind: 'class_bell_start',
            title: `${timing.startLabel} 上课铃响 · ${classPrefix}${subject}`,
            body: '是否要帮我记录这节课？长按通知或点开即可一键开始息屏课堂记录。',
            fireAtMs: startMs,
            interruptionLevel: 'timeSensitive',
            categoryIdentifier: CLASS_BELL_CATEGORY_ID,
            data: {
              kind: 'class_bell_start',
              slotKey,
              className: className || undefined,
              subject,
              lessonTitle,
              period: String(timing.period),
              startLabel: timing.startLabel,
              endLabel: timing.endLabel,
              autoPrompt: '1',
              route: '/classroom-live',
            },
          });
        }
      }
    }
  }

  return out.sort((a, b) => a.fireAtMs - b.fireAtMs).slice(0, maxItems);
}

/**
 * Finds the next upcoming (or currently active) class today using real custom bell times
 * for the Lock Screen Classroom & Podium Widgets.
 */
export function resolveNextClassForWidgets(params: {
  nowMs: number;
  todayTimetable: readonly BellTimetableSlotInput[];
  settings: ClassBellSettings;
  fallbackClassName?: string;
}): {
  nextClassTime: string;
  nextClassSubject: string;
  nextClassRoomOrClass: string;
  nextClassTitle: string;
  nextClassSub: string;
  classroomRecordUrl: string;
  podiumRemoteUrl: string;
} {
  const bj = getBeijingDateParts(params.nowMs);
  const activeSlots = params.todayTimetable
    .filter((s) => !isCancelledTimetableSlot(s))
    .map((slot) => ({ slot, timing: resolveSlotTiming(slot, params.settings) }))
    .filter((x): x is { slot: BellTimetableSlotInput; timing: ResolvedSlotTiming } => x.timing !== null)
    .sort((a, b) => a.timing.startMin - b.timing.startMin);

  const chosen =
    activeSlots.find((x) => x.timing.endMin >= bj.minutesOfDay) ?? activeSlots[0] ?? null;

  if (!chosen) {
    const cls = params.fallbackClassName?.trim() || '当前班级';
    return {
      nextClassTime: '',
      nextClassSubject: '常态课',
      nextClassRoomOrClass: cls,
      nextClassTitle: '今日暂无排课',
      nextClassSub: '轻点仍可随时记录课堂或打开讲台演示',
      classroomRecordUrl: buildClassroomDeepLink({
        autoStart: true,
        className: cls,
      }),
      podiumRemoteUrl: buildPodiumDeepLink({ className: cls }),
    };
  }

  const subject = String(chosen.slot.subject || '课程').trim();
  const className =
    String(chosen.slot.class_name || '').trim() || params.fallbackClassName?.trim() || '';
  const lessonTitle = formatSlotLessonTitle(subject, className, chosen.timing.period);
  const diffMin = chosen.timing.startMin - bj.minutesOfDay;
  const statusHint =
    diffMin <= 0 && bj.minutesOfDay <= chosen.timing.endMin
      ? '正在上课'
      : diffMin > 0 && diffMin <= 60
        ? `${diffMin} 分钟后上课`
        : `${chosen.timing.startLabel}–${chosen.timing.endLabel}`;

  return {
    nextClassTime: chosen.timing.startLabel,
    nextClassSubject: subject,
    nextClassRoomOrClass: className || `第${chosen.timing.period}节`,
    nextClassTitle: className ? `${className} · ${subject}` : subject,
    nextClassSub: `第 ${chosen.timing.period} 节 · ${statusHint}`,
    classroomRecordUrl: buildClassroomDeepLink({
      autoStart: true,
      className,
      subject,
      lessonTitle,
    }),
    podiumRemoteUrl: buildPodiumDeepLink({ className, subject }),
  };
}
