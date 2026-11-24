import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean) return false;
  try {
    await Clipboard.setStringAsync(clean);
    return true;
  } catch {
    try {
      await Share.share({ message: clean });
      return true;
    } catch {
      return false;
    }
  }
}

export async function shareTextNative(text: string, title?: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  await Share.share({ message: clean, ...(title ? { title } : {}) });
}

export function formatAttendanceGroupNotice(params: {
  className?: string;
  date: string;
  slot: 'am' | 'pm';
  lateNames: string[];
  leaveNames: string[];
  absentNames: string[];
}): string {
  const slotLabel = params.slot === 'am' ? '上午' : '下午';
  const cls = params.className ? `${params.className} ` : '';
  const totalAbnormal =
    params.lateNames.length + params.leaveNames.length + params.absentNames.length;
  if (totalAbnormal === 0) {
    return `【考勤播报】${cls}${params.date} ${slotLabel}全员到齐，感谢各位家长的配合！`;
  }
  const lines = [`【考勤汇总】${cls}${params.date} ${slotLabel}考勤情况：`];
  if (params.absentNames.length > 0) {
    lines.push(`• 暂未到校（${params.absentNames.length}人）：${params.absentNames.join('、')}`);
  }
  if (params.lateNames.length > 0) {
    lines.push(`• 迟到（${params.lateNames.length}人）：${params.lateNames.join('、')}`);
  }
  if (params.leaveNames.length > 0) {
    lines.push(`• 请假（${params.leaveNames.length}人）：${params.leaveNames.join('、')}`);
  }
  lines.push('请未到校学生家长及时私信告知孩子在途或请假情况，谢谢配合。');
  return lines.join('\n');
}

export function formatHomeworkMissingGroupNotice(params: {
  className?: string;
  title: string;
  subject?: string;
  date?: string;
  missingNames: string[];
}): string {
  const cls = params.className ? `${params.className} ` : '';
  const subj = params.subject ? `（${params.subject}）` : '';
  const datePart = params.date ? `${params.date} ` : '';
  if (params.missingNames.length === 0) {
    return `【作业反馈】${cls}${datePart}「${params.title}」${subj}全班已全部提交，为同学们点赞！`;
  }
  return [
    `【作业提醒】${cls}${datePart}「${params.title}」${subj}`,
    `目前尚未提交（${params.missingNames.length}人）：${params.missingNames.join('、')}`,
    '请相关家长督促孩子尽快完成并补交，辛苦配合！',
  ].join('\n');
}

export function formatTaskPendingGroupNotice(params: {
  className?: string;
  title: string;
  type: 'notice' | 'collection';
  pendingNames: string[];
  completedCount: number;
  totalCount: number;
}): string {
  const cls = params.className ? `${params.className} ` : '';
  const verb = params.type === 'notice' ? '确认' : '提交';
  if (params.pendingNames.length === 0) {
    return `【${params.type === 'notice' ? '通知反馈' : '收集完成'}】${cls}「${params.title}」全班 ${params.totalCount} 人已全部${verb}，谢谢各位家长！`;
  }
  return [
    `【温馨提醒】${cls}「${params.title}」`,
    `当前进度：${params.completedCount}/${params.totalCount} 已${verb}`,
    `尚未${verb}（${params.pendingNames.length}人）：${params.pendingNames.join('、')}`,
    `请以上家长抽出 1 分钟在小程序完成${verb}，谢谢配合！`,
  ].join('\n');
}

export function formatDutyTodayGroupNotice(params: {
  className?: string;
  date?: string;
  groupName?: string;
  leaderName?: string;
  members: string[];
  result?: string;
}): string {
  const cls = params.className ? `${params.className} ` : '';
  const statusText =
    params.result === 'qualified'
      ? '今日卫生已验收合格，辛苦值日同学！'
      : params.result === 'rework'
        ? '今日值日需细节返工，请值日小组完善后再离校。'
        : '请值日同学放学后认真完成教室与走廊保洁，验收合格后离校。';
  return [
    `【今日值日】${cls}${params.date || ''}${params.groupName ? ` · ${params.groupName}` : ''}`,
    params.leaderName ? `值日组长：${params.leaderName}` : null,
    params.members.length > 0 ? `值日成员：${params.members.join('、')}` : null,
    statusText,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Privacy-safe class-level grade summary for WeChat parent group (strictly excludes individual ranks/scores).
 */
export function formatGradeSummaryGroupNotice(params: {
  className?: string;
  examTitle: string;
  date?: string;
  studentCount: number;
  averageTotal?: number;
  maxTotal?: number;
  passRate?: number;
  excellentRate?: number;
}): string {
  const cls = params.className ? `${params.className} ` : '';
  const metrics: string[] = [];
  if (typeof params.averageTotal === 'number') {
    metrics.push(`班级均分 ${params.averageTotal.toFixed(1)}`);
  }
  if (typeof params.maxTotal === 'number') {
    metrics.push(`最高分 ${params.maxTotal}`);
  }
  if (typeof params.passRate === 'number') {
    const pct = params.passRate <= 1 ? Math.round(params.passRate * 100) : Math.round(params.passRate);
    metrics.push(`及格率 ${pct}%`);
  }
  if (typeof params.excellentRate === 'number') {
    const pct =
      params.excellentRate <= 1
        ? Math.round(params.excellentRate * 100)
        : Math.round(params.excellentRate);
    metrics.push(`优秀率 ${pct}%`);
  }
  return [
    `【阶段学情概况】${cls}${params.examTitle}${params.date ? `（${params.date}）` : ''}`,
    `参考人数：${params.studentCount} 人`,
    metrics.length > 0 ? `整体表现：${metrics.join(' · ')}` : null,
    '（注：为保护学生隐私，个人明细请私信沟通，感谢家长们的信任与支持！）',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildParentDraftPrompt(params: {
  studentName: string;
  className?: string;
  scenario: string;
  facts?: string;
}): string {
  const cls = params.className ? `（${params.className}）` : '';
  return [
    `请结合「${params.studentName}」${cls}在 EduPi 与万事留痕中的近期档案与观察记录，帮我起草一条发给家长微信的一对一沟通话术。`,
    `沟通主题：${params.scenario}`,
    params.facts ? `已知事实：${params.facts}` : null,
    '要求：先肯定孩子闪光点再客观说明问题与家校配合建议，语气真诚克制、不超过 180 字、可直接复制粘贴发微信；并在文末提醒我发送前核对收件人姓名。',
  ]
    .filter(Boolean)
    .join('\n');
}
