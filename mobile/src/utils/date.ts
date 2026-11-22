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
