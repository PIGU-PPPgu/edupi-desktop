// M144: Pure logic for the Companion-First Home Screen:
//   - Time-aware warm colleague greeting (zero anxiety)
//   - Natural 45-second spoken briefing script for Qwen TTS
//   - "Today's Teaching Micro-Glow" (positive reinforcement & quiet student wins)
//   - 7-day per-category reminder mute helper
// Zero React Native imports — directly testable under `node --test`.

export type CompanionPhase = 'commute' | 'preclass' | 'inclass' | 'recess' | 'afternoon' | 'evening';

export interface CompanionTimetableSlot {
  period?: number | null;
  subject?: string | null;
  class_name?: string | null;
  notes?: string | null;
}

export interface CompanionTaskLike {
  task_id: string;
  title: string;
  stage: string;
  due_date?: string | null;
}

export interface CompanionStudentHighlight {
  name: string;
  delta_pct?: number;
  reason?: string;
}

export interface HomeCompanionDigestInput {
  nowMinutes: number;
  todayIso: string;
  todayTimetable: readonly CompanionTimetableSlot[];
  nextSlot?: CompanionTimetableSlot | null;
  isClassInProgress?: boolean;
  tasks: readonly CompanionTaskLike[];
  risingStars?: readonly CompanionStudentHighlight[];
  silentSlippers?: readonly CompanionStudentHighlight[];
  l5ReadyFilesCount?: number;
  l5PendingSignalsCount?: number;
  absentToday?: number;
  completedClassesCount?: number;
}

export interface MicroGlowItem {
  id: string;
  icon: string;
  text: string;
}

export interface HomeCompanionDigest {
  phase: CompanionPhase;
  phaseLabel: string;
  greetingLine: string;
  subline: string;
  audioBriefingScript: string;
  stageMode: 'podium' | 'glow';
  praiseCandidate: { name: string; reason: string } | null;
  microGlowHeadline: string;
  microGlowItems: MicroGlowItem[];
  adminSummaryLabel: string;
  adminBadgeCount: number;
}

export interface MutedPulseRule {
  key: string;
  label: string;
  mutedAtIso: string;
  expiresAtIso: string;
}

function formatSlotBrief(slot: CompanionTimetableSlot | null | undefined): string {
  if (!slot) return '';
  const cls = (slot.class_name || '').trim();
  const subj = (slot.subject || '课程').trim();
  const periodStr = typeof slot.period === 'number' && Number.isFinite(slot.period) ? `第 ${slot.period} 节` : '本节';
  return `${periodStr}${cls ? ` ${cls}` : ''} ${subj}`;
}

export function resolveCompanionPhase(
  nowMinutes: number,
  isClassInProgress?: boolean,
): CompanionPhase {
  if (isClassInProgress) return 'inclass';
  if (nowMinutes < 8 * 60) return 'commute';
  if (nowMinutes < 12 * 60) return 'preclass';
  if (nowMinutes < 14 * 60) return 'recess';
  if (nowMinutes < 17 * 60 + 30) return 'afternoon';
  return 'evening';
}

export function buildHomeCompanionDigest(
  input: HomeCompanionDigestInput,
): HomeCompanionDigest {
  const phase = resolveCompanionPhase(input.nowMinutes, input.isClassInProgress);
  const classCount = input.todayTimetable.length;
  const completedClasses = Math.max(0, input.completedClassesCount ?? 0);
  const doneTasks = input.tasks.filter((t) => t.stage === 'done');
  const openTasks = input.tasks.filter((t) => t.stage !== 'done');
  const dueTodayTasks = openTasks.filter((t) => (t.due_date || '').slice(0, 10) === input.todayIso);
  const overdueTasks = openTasks.filter(
    (t) => Boolean(t.due_date) && /^\d{4}-\d{2}-\d{2}/.test(t.due_date!) && t.due_date!.slice(0, 10) < input.todayIso,
  );
  const readyFiles = Math.max(0, input.l5ReadyFilesCount ?? 0);
  const pendingSignals = Math.max(0, input.l5PendingSignalsCount ?? 0);

  const topStar = input.risingStars?.[0] ?? null;
  const praiseCandidate = topStar?.name
    ? {
        name: topStar.name.trim(),
        reason:
          topStar.reason?.trim() ||
          (typeof topStar.delta_pct === 'number' && topStar.delta_pct > 0
            ? `近期稳步提升 +${Math.round(topStar.delta_pct)}%`
            : '近期课堂与作业表现有明显进步'),
      }
    : null;

  const nextSlotText = formatSlotBrief(input.nextSlot);

  let phaseLabel = '随身搭档';
  let greetingLine = '随时待命，有什么随手丢给我就行。';
  let subline = '不用找菜单，说话或拍一张就能记。';

  if (phase === 'commute') {
    phaseLabel = '早安通勤';
    greetingLine =
      classCount > 0
        ? `早安！今天共 ${classCount} 节课，${nextSlotText ? `首节是${nextSlotText}` : '节奏很清晰'}。`
        : '早安！今天没有排课，正好从容备课和歇口气。';
    subline = praiseCandidate
      ? `小发现：${praiseCandidate.name}${praiseCandidate.reason}，今天遇见顺口夸一句吧。`
      : readyFiles > 0
        ? `今天有 ${readyFiles} 份文件已经替你先备好了，不用一早赶工。`
        : '点右侧即可戴耳机听 45 秒今日简报。';
  } else if (phase === 'inclass') {
    phaseLabel = '正在上课';
    greetingLine = nextSlotText ? `正在上${nextSlotText}，专注课堂就好。` : '正在上课，手机随时当你的讲台助手。';
    subline = praiseCandidate
      ? `这节课可以顺口表扬 ${praiseCandidate.name}（${praiseCandidate.reason}）。`
      : '课上遇到好题或典型错解，随手一拍就能留档。';
  } else if (phase === 'preclass') {
    phaseLabel = '上午课间';
    greetingLine = nextSlotText
      ? `下节是${nextSlotText}，先喝口水放松一下。`
      : classCount > 0
        ? `上午课程推进顺利，已完成 ${Math.min(completedClasses, classCount)}/${classCount} 节。`
        : '上午节奏很宽裕，适合打磨下一节的好点子。';
    subline = praiseCandidate
      ? `值得顺口夸：${praiseCandidate.name}（${praiseCandidate.reason}）。`
      : dueTodayTasks.length > 0
        ? `今天只需留心「${dueTodayTasks[0].title}」这一件正事。`
        : '课间想到什么，点下方「1 秒闪记」说一句就行。';
  } else if (phase === 'recess') {
    phaseLabel = '午间小憩';
    greetingLine = '中午先好好吃饭歇一会儿，下午的事不急。';
    subline = nextSlotText
      ? `下午接下来是${nextSlotText}，需要热身题随时一键出。`
      : '如果有家长微信要回，点「3 秒回家长」省心搞定。';
  } else if (phase === 'afternoon') {
    phaseLabel = '下午课堂';
    greetingLine = nextSlotText
      ? `下午还有${nextSlotText}，撑过这节今天基本就稳了。`
      : '今天的课快收尾啦，辛苦了一整天！';
    subline =
      doneTasks.length > 0
        ? `今天已经推进完 ${doneTasks.length} 项安排，收尾很利落。`
        : '放学前想发家长微信或记个观察，点下面一键搞定。';
  } else {
    phaseLabel = '今日微光';
    greetingLine = '今天辛苦啦，把杂事留给小派，晚上好好休息。';
    subline = praiseCandidate
      ? `今天的小确幸：${praiseCandidate.name}${praiseCandidate.reason}，明天上课夸夸他吧。`
      : readyFiles > 0
        ? `已有 ${readyFiles} 份材料静静备好，明早不用慌。`
        : '有家长突然发微信？直接用「3 秒回家长」不内耗。';
  }

  // Build concise 35-45s spoken Chinese script (natural, warm, non-robotic)
  const spokenParts: string[] = [];
  if (phase === 'commute' || phase === 'preclass') {
    spokenParts.push('老师好，小派来报个简短进度。');
  } else if (phase === 'evening') {
    spokenParts.push('辛苦一天啦，帮你快速理一下今天的亮点。');
  } else {
    spokenParts.push('老师好，跟你同步一下此刻最值得留意的两三件事。');
  }

  if (classCount > 0) {
    spokenParts.push(
      nextSlotText
        ? `今天一共 ${classCount} 节课，接下来是${nextSlotText}。`
        : `今天安排的 ${classCount} 节课节奏都很清晰。`,
    );
  } else {
    spokenParts.push('今天课表没有排课，时间比较宽裕。');
  }

  if (praiseCandidate) {
    spokenParts.push(
      `有个让人开心的发现，${praiseCandidate.name}${praiseCandidate.reason}，遇到的时候可以顺口表扬一句，孩子会特别受鼓舞。`,
    );
  }

  if (readyFiles > 0) {
    spokenParts.push(`另外，今天有 ${readyFiles} 份待交文件草稿已经备好了，空的时候瞄一眼就行。`);
  } else if (dueTodayTasks.length > 0) {
    spokenParts.push(`今天主要留意一件事：${dueTodayTasks[0].title}。`);
  } else if (overdueTasks.length === 0) {
    spokenParts.push('今天没有紧绷的催办任务，放轻松就好。');
  }

  if ((input.silentSlippers?.length ?? 0) > 0) {
    const firstSlip = input.silentSlippers![0];
    spokenParts.push(
      `顺带轻声提醒一句，${firstSlip.name}最近小测有点小波动，方便时抽空温和问候一下。`,
    );
  }

  spokenParts.push(phase === 'evening' ? '剩下的交给我就好，今晚早点歇着。' : '随时喊我，祝今天上课顺顺利利！');
  const audioBriefingScript = spokenParts.join('');

  // Positive Micro-Glow items (always reassuring, never anxiety-heavy)
  const microGlowItems: MicroGlowItem[] = [];
  if (praiseCandidate) {
    microGlowItems.push({
      id: 'praise',
      icon: 'sun.max.fill',
      text: `进步微光：${praiseCandidate.name}（${praiseCandidate.reason}），适合顺口夸奖或发一条小表扬`,
    });
  }
  if (classCount > 0) {
    microGlowItems.push({
      id: 'classes',
      icon: 'checkmark.circle.fill',
      text:
        completedClasses >= classCount
          ? `今日 ${classCount} 节课已全部圆满上完`
          : `今日共 ${classCount} 节课，已完成 ${completedClasses} 节`,
    });
  }
  if (readyFiles > 0) {
    microGlowItems.push({
      id: 'ready_files',
      icon: 'doc.text.fill',
      text: `小派已悄悄备好 ${readyFiles} 份文档草稿，点开即可直接复用`,
    });
  }
  if (doneTasks.length > 0) {
    microGlowItems.push({
      id: 'done_tasks',
      icon: 'sparkles',
      text: `近期已推进完成 ${doneTasks.length} 项教学与班务安排`,
    });
  }
  if (microGlowItems.length === 0) {
    microGlowItems.push({
      id: 'calm_day',
      icon: 'leaf.fill',
      text: '今天没有紧急红灯事务，适合安心备课或随手记下课堂灵感',
    });
  }

  const microGlowHeadline = praiseCandidate
    ? `今天最值得夸：${praiseCandidate.name}`
    : phase === 'evening'
      ? '今天干得漂亮，明早稳稳的'
      : '此刻教学节奏刚刚好';

  const adminBadgeCount =
    readyFiles +
    pendingSignals +
    overdueTasks.length +
    ((input.absentToday ?? 0) > 0 ? 1 : 0);

  const adminParts: string[] = [];
  if (readyFiles > 0) adminParts.push(`${readyFiles} 份待交文件`);
  if (pendingSignals > 0) adminParts.push(`${pendingSignals} 条新通知`);
  if (overdueTasks.length > 0) adminParts.push(`${overdueTasks.length} 项待顺延`);
  if ((input.absentToday ?? 0) > 0) adminParts.push(`${input.absentToday} 人缺勤`);
  const adminSummaryLabel =
    adminParts.length > 0 ? adminParts.join(' · ') : '暂无急事 · 点击可展开晨桌与待办';

  const stageMode: 'podium' | 'glow' =
    phase === 'inclass' || (phase === 'preclass' && Boolean(input.nextSlot)) ? 'podium' : 'glow';

  return {
    phase,
    phaseLabel,
    greetingLine,
    subline,
    audioBriefingScript,
    stageMode,
    praiseCandidate,
    microGlowHeadline,
    microGlowItems: microGlowItems.slice(0, 3),
    adminSummaryLabel,
    adminBadgeCount,
  };
}

export function buildMutedPulseRule(
  key: string,
  label: string,
  nowMs: number,
  days = 7,
): MutedPulseRule {
  const safeDays = Math.max(1, Math.min(30, Math.round(days)));
  return {
    key,
    label,
    mutedAtIso: new Date(nowMs).toISOString(),
    expiresAtIso: new Date(nowMs + safeDays * 86_400_000).toISOString(),
  };
}

export function pruneActiveMutedPulseRules(
  rules: readonly MutedPulseRule[],
  nowMs: number,
): MutedPulseRule[] {
  return rules.filter((r) => {
    const exp = Date.parse(r.expiresAtIso);
    return Number.isFinite(exp) && exp > nowMs;
  });
}

export function isPulseKeyMuted(
  rules: readonly MutedPulseRule[],
  key: string,
  nowMs: number,
): boolean {
  return rules.some((r) => r.key === key && Date.parse(r.expiresAtIso) > nowMs);
}
