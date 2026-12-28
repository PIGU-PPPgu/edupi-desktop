import type { ClassBellSettings } from './classBellSchedule';

export type DayRhythmPhase = 'morning' | 'recess' | 'evening';

export interface TimetableLikeSlot {
  subject?: string | null;
  class_name?: string | null;
  period?: string | number | null;
  start_time?: string | null;
  notes?: string | null;
}

export interface TaskLikeItem {
  task_id: string;
  title: string;
  stage: string;
  due_date?: string | null;
}

export interface ArtifactLikeItem {
  artifact_id: string;
  title: string;
  task_id?: string | null;
}

export interface DayRhythmSummary {
  phase: DayRhythmPhase;
  phaseBadge: string;
  headline: string;
  subline: string;
  countdownBadge: string | null;
  isClassInProgress: boolean;
  classRemainingMinutes: number | null;
  matchedArtifactId: string | null;
  matchedArtifactTitle: string | null;
  primaryCtaLabel: string;
  primaryCtaAction: 'open_prep' | 'open_artifact' | 'open_closeout' | 'open_schedule' | 'open_tasks';
  primaryCtaPrompt?: string;
  nextClassTitle: string;
  nextClassSub: string;
}

// Standard Chinese school period start times (minutes since 00:00 Beijing time)
const PERIOD_START_MINUTES: Record<number, number> = {
  1: 8 * 60,
  2: 8 * 60 + 55,
  3: 10 * 60,
  4: 10 * 60 + 55,
  5: 14 * 60,
  6: 14 * 60 + 55,
  7: 15 * 60 + 50,
  8: 16 * 60 + 45,
};

function parseStartMinutes(
  slot: TimetableLikeSlot,
  bellSettings?: ClassBellSettings | null,
): number | null {
  if (typeof slot.start_time === 'string') {
    const m = slot.start_time.trim().match(/^(\d{1,2}):(\d{2})/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
  }
  const rawPeriod = String(slot.period ?? '').trim();
  const numMatch = rawPeriod.match(/\d+/);
  if (numMatch) {
    const p = Number(numMatch[0]);
    const custom = bellSettings?.periods?.[p];
    if (custom && typeof custom.startMin === 'number') return custom.startMin;
    if (p in PERIOD_START_MINUTES) return PERIOD_START_MINUTES[p];
  }
  return null;
}

function formatHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatCountdown(diffMin: number): string {
  if (diffMin <= 0) {
    const remaining = 40 + diffMin;
    return remaining > 0 && remaining < 40 ? `正在上课 · 剩 ${remaining} 分` : '正在上课';
  }
  if (diffMin < 60) return `还有 ${diffMin} 分钟`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m > 0 ? `还有 ${h} 小时 ${m} 分` : `还有 ${h} 小时`;
}

export function getBeijingMinutesNow(now: Date = new Date()): number {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const bj = new Date(utcMs + 8 * 3600_000);
  return bj.getHours() * 60 + bj.getMinutes();
}

export function computeDayRhythm(params: {
  nowMinutes?: number;
  todayTimetable: TimetableLikeSlot[];
  pendingTasks: TaskLikeItem[];
  reviewTasks: TaskLikeItem[];
  artifacts: ArtifactLikeItem[];
  absentToday?: number;
  openFollowups?: number;
  urgentRisksCount?: number;
  className?: string;
  bellSettings?: ClassBellSettings | null;
}): DayRhythmSummary {
  const nowMin = params.nowMinutes ?? getBeijingMinutesNow();
  const phase: DayRhythmPhase =
    nowMin >= 5 * 60 + 30 && nowMin < 10 * 60 + 30
      ? 'morning'
      : nowMin >= 10 * 60 + 30 && nowMin < 16 * 60 + 30
        ? 'recess'
        : 'evening';

  // Find upcoming or currently active class today
  const timedSlots = params.todayTimetable
    .map((slot) => ({ slot, startMin: parseStartMinutes(slot, params.bellSettings) }))
    .sort((a, b) => (a.startMin ?? 9999) - (b.startMin ?? 9999));

  const nextEntry =
    timedSlots.find((x) => x.startMin !== null && x.startMin + 40 >= nowMin) ??
    timedSlots[0] ??
    null;

  const nextSlot = nextEntry?.slot ?? null;
  const nextTitle = nextSlot
    ? `${nextSlot.subject || '课程'}${nextSlot.class_name ? `（${nextSlot.class_name}）` : ''}`
    : '今日无排课';

  // Match a relevant prep artifact for next class (by subject or class_name)
  const matchedArtifact = nextSlot
    ? params.artifacts.find((art) => {
        const t = art.title.toLowerCase();
        const subj = (nextSlot.subject || '').trim().toLowerCase();
        const cls = (nextSlot.class_name || '').trim().toLowerCase();
        return (subj && t.includes(subj)) || (cls && t.includes(cls));
      }) ?? null
    : null;

  const diffMin =
    nextEntry && nextEntry.startMin !== null ? nextEntry.startMin - nowMin : null;
  const isClassInProgress = diffMin !== null && diffMin <= 0 && diffMin >= -40;
  const classRemainingMinutes = isClassInProgress ? Math.max(0, 40 + diffMin) : null;
  const countdownBadge =
    diffMin !== null && diffMin >= -40 && diffMin <= 240 ? formatCountdown(diffMin) : null;
  const nextSub = nextEntry?.startMin != null
    ? `第 ${nextSlot?.period ?? '?'} 节 · ${formatHHMM(nextEntry.startMin)}`
    : nextSlot?.period
      ? `第 ${nextSlot.period} 节`
      : params.pendingTasks[0]?.title || '查看本周课表与日程';

  const absent = params.absentToday ?? 0;
  const followups = params.openFollowups ?? 0;
  const risks = params.urgentRisksCount ?? 0;
  const pendingCount = params.pendingTasks.length;

  if (phase === 'morning') {
    const parts = [
      params.todayTimetable.length > 0 ? `今日 ${params.todayTimetable.length} 节课` : '今日暂无排课',
      pendingCount > 0 ? `待办 ${pendingCount} 项` : '任务清空',
    ];
    if (absent > 0) parts.push(`缺勤 ${absent} 人`);
    if (risks > 0) parts.push(`重点关注 ${risks} 项`);

    return {
      phase,
      phaseBadge: '早间晨报',
      headline: isClassInProgress
        ? `正在上课：${nextTitle}`
        : nextSlot
          ? `下一节：${nextTitle}`
          : '早安，今日节奏已就绪',
      subline: parts.join(' · '),
      countdownBadge,
      isClassInProgress,
      classRemainingMinutes,
      matchedArtifactId: matchedArtifact?.artifact_id ?? null,
      matchedArtifactTitle: matchedArtifact?.title ?? null,
      primaryCtaLabel: matchedArtifact ? '打开备课产物' : nextSlot ? '一键课前准备' : '查看任务板',
      primaryCtaAction: matchedArtifact ? 'open_artifact' : nextSlot ? 'open_prep' : 'open_tasks',
      primaryCtaPrompt: nextSlot
        ? `请结合班级学情，帮我快速整理今天「${nextTitle}」的 40 分钟课堂重点、互动提问与 3 道随堂检测题（含答案）。`
        : undefined,
      nextClassTitle: nextTitle,
      nextClassSub: countdownBadge ? `${nextSub} · ${countdownBadge}` : nextSub,
    };
  }

  if (phase === 'recess') {
    const headline = isClassInProgress
      ? `正在上课：${nextTitle}`
      : nextSlot && countdownBadge
        ? `距${nextTitle}${countdownBadge}`
        : nextSlot
          ? `下一节：${nextTitle}`
          : pendingCount > 0
            ? `还有 ${pendingCount} 项待办推进`
            : '课间节奏平稳';

    const subline = matchedArtifact
      ? `已匹配教案：${matchedArtifact.title}`
      : absent > 0 || risks > 0
        ? `今日缺勤 ${absent} 人 · 待跟进/风险 ${followups + risks} 项`
        : params.reviewTasks.length > 0
          ? `${params.reviewTasks.length} 项教学产物待你确认`
          : '长按右下角小派可随时语音记事，松手秒办';

    return {
      phase,
      phaseBadge: '课间推进',
      headline,
      subline,
      countdownBadge,
      isClassInProgress,
      classRemainingMinutes,
      matchedArtifactId: matchedArtifact?.artifact_id ?? null,
      matchedArtifactTitle: matchedArtifact?.title ?? null,
      primaryCtaLabel: matchedArtifact ? '打开教案/讲义' : nextSlot ? '速备下节课' : '推进任务',
      primaryCtaAction: matchedArtifact ? 'open_artifact' : nextSlot ? 'open_prep' : 'open_tasks',
      primaryCtaPrompt: nextSlot
        ? `马上下一节是「${nextTitle}」，请给我一页纸课间速览：3 个核心板书点、2 个易错提醒和 1 个课堂收尾小测。`
        : undefined,
      nextClassTitle: nextTitle,
      nextClassSub: countdownBadge ? `${nextSub} · ${countdownBadge}` : nextSub,
    };
  }

  // Evening closeout rhythm (16:30 - 05:30)
  const closeoutPieces = [];
  if (pendingCount > 0) closeoutPieces.push(`未完任务 ${pendingCount} 项`);
  if (absent > 0) closeoutPieces.push(`今日缺勤 ${absent} 人`);
  if (followups + risks > 0) closeoutPieces.push(`待跟进/风险 ${followups + risks} 项`);

  return {
    phase,
    phaseBadge: '放学整理',
    headline: closeoutPieces.length > 0 ? '今天还有事没收尾' : '今天的事情都办完了',
    subline:
      closeoutPieces.length > 0
        ? `${closeoutPieces.join(' · ')} · 一键梳理明日提醒`
        : '辛苦了！可一键生成明日晨检与备课清单',
    countdownBadge: null,
    isClassInProgress: false,
    classRemainingMinutes: null,
    matchedArtifactId: null,
    matchedArtifactTitle: null,
    primaryCtaLabel: '整理今天',
    primaryCtaAction: 'open_closeout',
    primaryCtaPrompt: `帮我整理一下今天的教学和班务${params.className ? `（${params.className}）` : ''}：1) 总结还没办完的事并排一下先后；2) 列出需要联系家长或明天继续跟进的学生；3) 给出明早 3 条重点提醒。`,
    nextClassTitle: params.pendingTasks[0]?.title || '今天都整理好了',
    nextClassSub: closeoutPieces.join(' · ') || '今天辛苦了',
  };
}
