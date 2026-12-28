// M151: Ink-saving white-background A4 landscape Printable Weekly Timetable HTML Builder
// Includes active this-week temporary override badges ([调课]/[代课]/[停课]) and XSS escaping.
// Zero React Native dependencies — directly testable under `node --test`.

export interface PrintableTimetableSlot {
  day_of_week: number | string | null;
  period: number | null;
  subject?: string | null;
  class_name?: string | null;
  notes?: string | null;
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeDay(day: number | string | null | undefined): number {
  if (typeof day === 'number' && day >= 1 && day <= 7) return day;
  const s = String(day ?? '').trim().toLowerCase();
  if (/^[1-7]$/.test(s)) return Number.parseInt(s, 10);
  if (s.includes('一') || s.startsWith('mon')) return 1;
  if (s.includes('二') || s.startsWith('tue')) return 2;
  if (s.includes('三') || s.startsWith('wed')) return 3;
  if (s.includes('四') || s.startsWith('thu')) return 4;
  if (s.includes('五') || s.startsWith('fri')) return 5;
  if (s.includes('六') || s.startsWith('sat')) return 6;
  if (s.includes('日') || s.includes('天') || s.startsWith('sun')) return 7;
  return 1;
}

const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
};

export function buildWeeklyTimetablePrintHtml(params: {
  title?: string;
  slots: readonly PrintableTimetableSlot[];
  activeOverridesCount?: number;
  printDate?: string;
}): string {
  const title = (params.title || '本周教学周课表').trim();
  const dateLabel = (params.printDate || '').slice(0, 10) || '打印版';
  const overridesCount = Math.max(0, params.activeOverridesCount ?? 0);

  const cellMap = new Map<string, PrintableTimetableSlot[]>();
  let maxPeriod = 8;
  let hasSaturday = false;
  let hasSunday = false;

  for (const slot of params.slots) {
    const day = normalizeDay(slot.day_of_week);
    const period = typeof slot.period === 'number' && slot.period > 0 ? Math.trunc(slot.period) : 1;
    if (period > maxPeriod) maxPeriod = Math.min(12, period);
    if (day === 6) hasSaturday = true;
    if (day === 7) hasSunday = true;
    const key = `${day}:${period}`;
    const arr = cellMap.get(key) ?? [];
    arr.push(slot);
    cellMap.set(key, arr);
  }

  const days = [1, 2, 3, 4, 5];
  if (hasSaturday) days.push(6);
  if (hasSunday) days.push(7);

  const headerCells = days.map((d) => `<th>${DAY_LABELS[d]}</th>`).join('');
  const bodyRows: string[] = [];

  for (let p = 1; p <= maxPeriod; p += 1) {
    const tds = days
      .map((d) => {
        const list = cellMap.get(`${d}:${p}`) ?? [];
        if (list.length === 0) {
          return `<td class="empty-cell">—</td>`;
        }
        const inner = list
          .map((item) => {
            const subj = escapeHtml(item.subject || '课程');
            const cls = item.class_name ? `<div class="cls">${escapeHtml(item.class_name)}</div>` : '';
            const notes = item.notes ? `<div class="note">${escapeHtml(item.notes)}</div>` : '';
            return `<div class="slot"><div class="subj">${subj}</div>${cls}${notes}</div>`;
          })
          .join('');
        return `<td>${inner}</td>`;
      })
      .join('');
    bodyRows.push(`<tr><td class="period-col">第 ${p} 节</td>${tds}</tr>`);
  }

  const metaParts = [`共 ${params.slots.length} 节`];
  if (overridesCount > 0) metaParts.push(`含本周临时调代课 ${overridesCount} 处`);
  metaParts.push(dateLabel);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      font-size: 12px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-bottom: 2px solid #111827;
      padding-bottom: 6px;
      margin-bottom: 10px;
    }
    .title { font-size: 18px; font-weight: 700; }
    .meta { font-size: 11px; color: #4b5563; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td {
      border: 1px solid #374151;
      padding: 6px 7px;
      vertical-align: top;
      text-align: center;
    }
    th { background: #f3f4f6; font-weight: 700; font-size: 12px; }
    .period-col { width: 68px; font-weight: 700; background: #f9fafb; vertical-align: middle; }
    .empty-cell { color: #d1d5db; vertical-align: middle; }
    .slot { text-align: left; }
    .slot + .slot { border-top: 1px dashed #d1d5db; margin-top: 4px; padding-top: 4px; }
    .subj { font-weight: 700; font-size: 12.5px; color: #111827; }
    .cls { font-size: 11px; color: #374151; margin-top: 2px; }
    .note { font-size: 10px; color: #4b5563; margin-top: 2px; }
    .footnote { margin-top: 8px; font-size: 10.5px; color: #4b5563; }
  </style>
</head>
<body>
  <div class="header">
    <div class="title">${escapeHtml(title)}</div>
    <div class="meta">${escapeHtml(metaParts.join(' · '))}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="period-col">节次</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      ${bodyRows.join('\n')}
    </tbody>
  </table>
  <div class="footnote">白底省墨打印版 · 贴于讲台或办公桌随手核对，临时调课下周一自动恢复常态课表</div>
</body>
</html>`;
}
