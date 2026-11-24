const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function getTodayIso(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIsoWeekday(date = new Date()): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

export function formatWeekdayLabel(dayOfWeek: number | null | undefined): string | null {
  if (!dayOfWeek || dayOfWeek < 1 || dayOfWeek > 7) return null;
  return WEEKDAYS[dayOfWeek - 1] ?? null;
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${Number.parseInt(match[2], 10)}月${Number.parseInt(match[3], 10)}日`;
}

export function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
  if (!start) return '日期待确认';
  const startLabel = formatShortDate(start);
  if (!end || end === start) return startLabel;
  return `${startLabel} – ${formatShortDate(end)}`;
}

export function formatTodayHeader(date = new Date()): { greeting: string; dateLabel: string } {
  const hour = date.getHours();
  const greeting =
    hour < 6
      ? '夜深了'
      : hour < 12
        ? '早上好'
        : hour < 14
          ? '中午好'
          : hour < 18
            ? '下午好'
            : '晚上好';
  const weekday = formatWeekdayLabel(getIsoWeekday(date)) || '';
  const dateLabel = `${date.getMonth() + 1}月${date.getDate()}日 · ${weekday}`;
  return { greeting, dateLabel };
}

export function formatPeriodLabel(period: number | null | undefined): string {
  if (!period || period < 1) return '课程';
  return `第 ${period} 节`;
}

export function extractIsoDatePrefix(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const dash = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(trimmed);
  if (dash) {
    return `${dash[1]}-${dash[2].padStart(2, '0')}-${dash[3].padStart(2, '0')}`;
  }
  const slash = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(trimmed);
  if (slash) {
    return `${slash[1]}-${slash[2].padStart(2, '0')}-${slash[3].padStart(2, '0')}`;
  }
  return null;
}

function isoToUtcDayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return Math.floor(
    Date.UTC(Number.parseInt(m[1], 10), Number.parseInt(m[2], 10) - 1, Number.parseInt(m[3], 10)) /
      86_400_000,
  );
}

/**
 * Signed integer day delta: targetIso - todayIso.
 * 0 = today, >0 = upcoming days, <0 = days in the past.
 */
export function diffCalendarDays(
  targetRaw: string | null | undefined,
  todayIso = getTodayIso(),
): number | null {
  const targetIso = extractIsoDatePrefix(targetRaw);
  if (!targetIso) return null;
  const targetDay = isoToUtcDayNumber(targetIso);
  const todayDay = isoToUtcDayNumber(todayIso);
  if (targetDay === null || todayDay === null) return null;
  return targetDay - todayDay;
}

export function formatRelativeDayBadge(
  targetRaw: string | null | undefined,
  todayIso = getTodayIso(),
  endRaw?: string | null,
): string | null {
  const startDiff = diffCalendarDays(targetRaw, todayIso);
  const endDiff = endRaw ? diffCalendarDays(endRaw, todayIso) : startDiff;
  if (startDiff === null && endDiff === null) return null;
  if (startDiff !== null && endDiff !== null && startDiff <= 0 && endDiff >= 0) {
    return startDiff === 0 ? '今天' : '进行中';
  }
  const effective = startDiff ?? endDiff;
  if (effective === null) return null;
  if (effective === 0) return '今天';
  if (effective === 1) return '明天';
  if (effective === 2) return '后天';
  if (effective > 2 && effective <= 14) return `${effective}天后`;
  if (effective > 14) return null;
  if (effective === -1) return '昨天';
  if (effective >= -7) return `已过${Math.abs(effective)}天`;
  return '已过期';
}

export interface TaskSortableLike {
  stage?: string | null;
  due_date?: string | null;
  updated_at?: string | null;
  title?: string | null;
}

/**
 * Canonical proximity-to-today ordering for tasks:
 *   0. Active due today
 *   1. Active upcoming (nearest future date first)
 *   2. Active recently overdue (1–7 days ago, most recent first)
 *   3. Active without due date (most recently updated first)
 *   4. Active long overdue (>7 days ago, sunk below active near-term items, most recent first)
 *   5. Completed tasks (most recently updated first)
 */
export function sortTasksByProximity<T extends TaskSortableLike>(
  tasks: readonly T[],
  todayIso = getTodayIso(),
): T[] {
  const rank = (task: T): [number, number, string, string] => {
    const isDone = task.stage === 'done';
    const updatedDesc = task.updated_at || '';
    const title = task.title || '';
    if (isDone) {
      const doneDue = extractIsoDatePrefix(task.due_date) || '';
      return [5, 0, updatedDesc || doneDue, title];
    }
    const diff = diffCalendarDays(task.due_date, todayIso);
    if (diff === 0) return [0, 0, updatedDesc, title];
    if (diff !== null && diff > 0) return [1, diff, updatedDesc, title];
    if (diff !== null && diff >= -7) return [2, Math.abs(diff), updatedDesc, title];
    if (diff === null) return [3, 0, updatedDesc, title];
    return [4, Math.abs(diff), updatedDesc, title];
  };

  return [...tasks].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra[0] !== rb[0]) return ra[0] - rb[0];
    if (ra[1] !== rb[1]) return ra[1] - rb[1];
    if (ra[2] !== rb[2]) return rb[2].localeCompare(ra[2]); // more recently updated first
    return ra[3].localeCompare(rb[3], 'zh-CN');
  });
}

/**
 * Canonical proximity-to-today ordering for dated schedule/calendar/homework items:
 *   0. Ongoing today or upcoming (nearest date first, ASC)
 *   1. Undated items
 *   2. Past / expired items (sunk after upcoming, most recent first, DESC)
 */
export function sortDatedItemsByProximity<T>(
  items: readonly T[],
  getStart: (item: T) => string | null | undefined,
  options?: {
    getEnd?: (item: T) => string | null | undefined;
    getTitle?: (item: T) => string | null | undefined;
    todayIso?: string;
  },
): T[] {
  const todayIso = options?.todayIso ?? getTodayIso();
  const getEnd = options?.getEnd;
  const getTitle = options?.getTitle;

  const rank = (item: T): [number, number, string] => {
    const startIso = extractIsoDatePrefix(getStart(item));
    const endIso = extractIsoDatePrefix(getEnd?.(item)) || startIso;
    const title = getTitle?.(item) || '';

    if (!startIso && !endIso) {
      return [1, 0, title];
    }
    const startDiff = startIso ? diffCalendarDays(startIso, todayIso) : null;
    const endDiff = endIso ? diffCalendarDays(endIso, todayIso) : startDiff;

    if (endDiff !== null && endDiff >= 0) {
      // Ongoing or upcoming — nearest start date first
      const effective = startDiff !== null && startDiff > 0 ? startDiff : 0;
      return [0, effective, title];
    }
    // Past item — sink below upcoming, most recently passed first
    const passedDays = Math.abs(endDiff ?? startDiff ?? 99999);
    return [2, passedDays, title];
  };

  return [...items].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra[0] !== rb[0]) return ra[0] - rb[0];
    if (ra[1] !== rb[1]) return ra[1] - rb[1];
    return ra[2].localeCompare(rb[2], 'zh-CN');
  });
}

export function splitDatedItemsUpcomingAndPast<T>(
  items: readonly T[],
  getStart: (item: T) => string | null | undefined,
  options?: {
    getEnd?: (item: T) => string | null | undefined;
    getTitle?: (item: T) => string | null | undefined;
    todayIso?: string;
  },
): { upcoming: T[]; past: T[] } {
  const todayIso = options?.todayIso ?? getTodayIso();
  const sorted = sortDatedItemsByProximity(items, getStart, { ...options, todayIso });
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const item of sorted) {
    const startIso = extractIsoDatePrefix(getStart(item));
    const endIso = extractIsoDatePrefix(options?.getEnd?.(item)) || startIso;
    const endDiff = endIso ? diffCalendarDays(endIso, todayIso) : null;
    if (endDiff !== null && endDiff < 0) {
      past.push(item);
    } else {
      upcoming.push(item);
    }
  }
  return { upcoming, past };
}
