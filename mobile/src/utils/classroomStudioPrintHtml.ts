// M140: Ink-saving white-background printable A4 HTML builders for Classroom Studios
// (Seating Chart, Duty Roster, and Mentor-Apprentice Pairing Table).
// Zero React Native dependencies — directly testable under Node.js `node --test`.
// Privacy invariant: NEVER prints private academic scores, avoidPairs, or sensitive student notes.

import type {
  DutyFairness,
  DutyStudioState,
  MentorPairStudioState,
  SeatingStudioState,
} from './classroomStudioLogic';

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrintDate(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const PRINT_BASE_CSS = `
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    font-size: 12px;
    line-height: 1.45;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    border-bottom: 2px solid #111827;
    padding-bottom: 6px;
    margin-bottom: 12px;
  }
  .title { font-size: 18px; font-weight: 700; letter-spacing: 0.4px; }
  .meta { font-size: 11px; color: #4b5563; }
  .podium {
    text-align: center;
    border: 1.5px solid #111827;
    border-radius: 6px;
    padding: 7px 12px;
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 2px;
    margin: 10px auto;
    width: 56%;
    background: #f9fafb;
  }
  .seat-grid {
    display: grid;
    gap: 8px;
    margin: 10px 0;
  }
  .group-box {
    border: 1px solid #374151;
    border-radius: 6px;
    padding: 6px 7px;
    break-inside: avoid;
  }
  .group-title {
    font-size: 10px;
    font-weight: 700;
    color: #374151;
    border-bottom: 1px dashed #d1d5db;
    padding-bottom: 3px;
    margin-bottom: 5px;
    text-align: center;
  }
  .seat-cells {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 4px;
  }
  .seat-cell {
    border: 1px solid #9ca3af;
    border-radius: 4px;
    padding: 5px 4px;
    text-align: center;
    font-size: 12px;
    font-weight: 600;
    min-height: 26px;
  }
  .seat-empty {
    color: #9ca3af;
    font-weight: 400;
    border-style: dashed;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
  }
  th, td {
    border: 1px solid #374151;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #f3f4f6;
    font-weight: 700;
    font-size: 11px;
  }
  .tag-heavy {
    display: inline-block;
    border: 1px solid #111827;
    border-radius: 3px;
    padding: 0 4px;
    font-size: 10px;
    font-weight: 700;
    margin-left: 4px;
  }
  .week-row td {
    background: #f9fafb;
    font-weight: 700;
    font-size: 11px;
    color: #111827;
  }
  .footnote {
    margin-top: 10px;
    font-size: 10.5px;
    color: #4b5563;
  }
`;

export function buildSeatingStudioPrintHtml(params: {
  className: string;
  state: SeatingStudioState;
  printDate?: string;
}): string {
  const { className, state } = params;
  const students = Array.isArray(state.students) ? state.students : [];
  const groups = Array.isArray(state.groups) ? state.groups : [];
  const cols = Math.max(1, Math.min(6, Number(state.colsPerRow) || 4));
  const layoutMode = state.layoutMode === 'desk' ? 'desk' : 'group';
  const unitLabel = layoutMode === 'desk' ? '桌' : '组';
  const podiumPos = state.podiumPos === 'bottom' ? 'bottom' : 'top';
  const dateLabel = formatPrintDate(params.printDate || state.confirmedAt || state.generatedAt);

  const seatedIndices = new Set<number>();
  for (const grp of groups) {
    for (const si of grp) {
      if (typeof si === 'number' && si >= 0 && si < students.length) {
        seatedIndices.add(si);
      }
    }
  }
  const unseatedNames = students
    .filter((_, idx) => !seatedIndices.has(idx))
    .map((s) => s.name)
    .filter(Boolean);

  const orderedGroups =
    podiumPos === 'bottom'
      ? groups
          .map((grp, gi) => ({ grp, gi }))
          .reverse()
      : groups.map((grp, gi) => ({ grp, gi }));

  const cardsHtml = orderedGroups
    .map(({ grp, gi }) => {
      const cells = grp
        .map((si) => {
          const st = typeof si === 'number' && si >= 0 ? students[si] : null;
          if (!st || !st.name) {
            return `<div class="seat-cell seat-empty">空位</div>`;
          }
          return `<div class="seat-cell">${escapeHtml(st.name)}</div>`;
        })
        .join('');
      return `
        <div class="group-box">
          <div class="group-title">第 ${gi + 1} ${unitLabel}</div>
          <div class="seat-cells">${cells}</div>
        </div>
      `;
    })
    .join('');

  const podiumHtml = `<div class="podium">讲 台 · 黑 板 方 向</div>`;
  const unseatedHtml =
    unseatedNames.length > 0
      ? `<div class="footnote">待入座（${unseatedNames.length} 人）：${escapeHtml(unseatedNames.join('、'))}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(className)} 座位表</title>
  <style>${PRINT_BASE_CSS}</style>
</head>
<body>
  <div class="header">
    <div class="title">${escapeHtml(className)} 教室座位表</div>
    <div class="meta">已排 ${seatedIndices.size}/${students.length} 人 · ${layoutMode === 'desk' ? '排桌模式' : '小组围坐'} · ${escapeHtml(dateLabel)}</div>
  </div>
  ${podiumPos === 'top' ? podiumHtml : ''}
  <div class="seat-grid" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr));">
    ${cardsHtml}
  </div>
  ${podiumPos === 'bottom' ? podiumHtml : ''}
  ${unseatedHtml}
  <div class="footnote">白底省墨打印版 · 仅含公开座位排布，不含个人成绩或隐私备注</div>
</body>
</html>`;
}

export function buildDutyStudioPrintHtml(params: {
  className: string;
  state: DutyStudioState;
  fairness?: DutyFairness | null;
  printDate?: string;
}): string {
  const { className, state, fairness } = params;
  const slots = Array.isArray(state.slots) ? state.slots : [];
  const dateLabel = formatPrintDate(params.printDate || state.generatedAt);
  const doneCount = slots.filter((s) => s.done).length;

  const byWeek = new Map<number, typeof slots>();
  for (const s of slots) {
    const wk = Number(s.week) || 1;
    const arr = byWeek.get(wk) ?? [];
    arr.push(s);
    byWeek.set(wk, arr);
  }

  const rowsHtml = Array.from(byWeek.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([wk, weekSlots]) => {
      const weekBanner = `<tr class="week-row"><td colspan="4">第 ${wk} 周</td></tr>`;
      const dayRows = weekSlots
        .map((slot) => {
          const assignText =
            Array.isArray(slot.assignments) && slot.assignments.length > 0
              ? slot.assignments
                  .map((a) => `${a.role ? `${a.role}：` : ''}${a.name}`)
                  .join('；')
              : '全组协同负责教室清洁';
          const statusParts: string[] = [];
          if (slot.done) statusParts.push('✓ 已完成');
          if (slot.note) statusParts.push(slot.note);
          const heavyBadge = slot.isHeavy ? '<span class="tag-heavy">大扫除</span>' : '';
          return `<tr>
            <td style="white-space:nowrap;">${escapeHtml(slot.date)} ${escapeHtml(slot.weekday)}${heavyBadge}</td>
            <td style="font-weight:700;white-space:nowrap;">${escapeHtml(slot.unit)}</td>
            <td>${escapeHtml(assignText)}</td>
            <td>${escapeHtml(statusParts.join(' · ') || '□ 待验收')}</td>
          </tr>`;
        })
        .join('');
      return weekBanner + dayRows;
    })
    .join('');

  const fairnessLine = fairness
    ? `总次数最大差 ${fairness.maxSpread} 次 · 周五大扫除最大差 ${fairness.fridaySpread} 次`
    : `共排 ${slots.length} 个值日班次`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(className)} 值日轮换表</title>
  <style>${PRINT_BASE_CSS}</style>
</head>
<body>
  <div class="header">
    <div class="title">${escapeHtml(className)} 班级值日轮换表</div>
    <div class="meta">已验收 ${doneCount}/${slots.length} · ${escapeHtml(fairnessLine)} · ${escapeHtml(dateLabel)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:22%;">日期 / 星期</th>
        <th style="width:16%;">值日担当</th>
        <th style="width:42%;">岗位分工</th>
        <th style="width:20%;">验收与备注</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="4" style="text-align:center;color:#6b7280;">暂无值日排班记录</td></tr>'}
    </tbody>
  </table>
  <div class="footnote">白底省墨打印版 · 如需调班可在手机端互换后重新导出</div>
</body>
</html>`;
}

export function buildMentorPairPrintHtml(params: {
  className: string;
  state: MentorPairStudioState;
  printDate?: string;
}): string {
  const { className, state } = params;
  const pairs = Array.isArray(state.pairs) ? state.pairs : [];
  const logs = Array.isArray(state.logs) ? state.logs : [];
  const dateLabel = formatPrintDate(params.printDate || state.generatedAt);

  const countByGroup = new Map<number, number>();
  for (const lg of logs) {
    countByGroup.set(lg.groupIndex, (countByGroup.get(lg.groupIndex) ?? 0) + 1);
  }

  const rowsHtml = pairs
    .map((grp) => {
      const mentors = grp.mentors.length > 0 ? grp.mentors.join('、') : '—';
      const apprentices =
        grp.apprentices.length > 0
          ? grp.apprentices.join('、')
          : grp.mentors.length === 0
            ? grp.members.join('、')
            : '—';
      const logCount = countByGroup.get(grp.groupIndex) ?? 0;
      return `<tr>
        <td style="font-weight:700;white-space:nowrap;">${escapeHtml(grp.groupLabel || `第 ${grp.groupIndex + 1} 组`)}</td>
        <td style="font-weight:600;">${escapeHtml(mentors)}</td>
        <td>${escapeHtml(apprentices)}</td>
        <td style="white-space:nowrap;">${logCount > 0 ? `已打卡 ${logCount} 次` : '□ 待打卡'}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(className)} 师徒结对表</title>
  <style>${PRINT_BASE_CSS}</style>
</head>
<body>
  <div class="header">
    <div class="title">${escapeHtml(className)} 师徒互助结对表</div>
    <div class="meta">共 ${pairs.length} 组 · 累计互助记录 ${logs.length} 条 · ${escapeHtml(dateLabel)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:16%;">小组</th>
        <th style="width:28%;">小导师（师）</th>
        <th style="width:36%;">互助伙伴（徒）</th>
        <th style="width:20%;">互助打卡</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="4" style="text-align:center;color:#6b7280;">暂无师徒结对分组</td></tr>'}
    </tbody>
  </table>
  <div class="footnote">白底省墨打印版 · 仅含公开结对名单与互助进度，不含个人成绩数据</div>
</body>
</html>`;
}
