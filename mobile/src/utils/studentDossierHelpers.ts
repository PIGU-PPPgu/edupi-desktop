// M109: Pure helpers for Student 30-Second Brief, Numeric Score Sparkline & Targeted Variant PDF Prompts
// (zero React Native imports so Node unit tests can run directly)

export interface ScoreSparklinePoint {
  date: string;
  label: string;
  value: number;
}

export interface StudentTrajectoryLike {
  date?: string | null;
  subject?: string | null;
  title?: string | null;
  milestone?: string | null;
  note?: string | null;
  summary?: string | null;
  score?: number | string | null;
  score_rate?: number | null;
}

export function extractNumericScorePoints(
  trajectory: readonly StudentTrajectoryLike[],
): ScoreSparklinePoint[] {
  const out: ScoreSparklinePoint[] = [];
  for (const item of trajectory || []) {
    if (!item || typeof item !== 'object') continue;
    let val: number | null = null;
    if (typeof item.score === 'number' && Number.isFinite(item.score) && item.score >= 0 && item.score <= 150) {
      val = item.score;
    } else if (typeof item.score === 'string') {
      const parsed = Number.parseFloat(item.score.replace(/[^\d.]/g, ''));
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 150) val = parsed;
    }
    if (val === null && typeof item.score_rate === 'number' && Number.isFinite(item.score_rate)) {
      val = item.score_rate <= 1 ? Math.round(item.score_rate * 100) : Math.round(item.score_rate);
    }
    if (val === null) {
      const text = [item.milestone, item.note, item.summary, item.title].filter(Boolean).join(' ');
      const m = text.match(/(\d{1,3}(?:\.\d)?)\s*(?:分|%)/u);
      if (m) {
        const parsed = Number.parseFloat(m[1]);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 150) val = parsed;
      }
    }
    if (val === null) continue;
    const dateStr = String(item.date || '').slice(0, 10);
    const label = String(item.title || item.subject || dateStr || '测验').slice(0, 12);
    out.push({ date: dateStr, label, value: Math.round(val * 10) / 10 });
  }
  // Chronological order (oldest -> newest), keep latest 8 points
  return out
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-8);
}

export interface StudentQuickBriefSummary {
  strengthLine: string;
  focusLine: string;
  askAiPrompt: string;
}

const POSITIVE_EVENT_RE = /(?:进步|表扬|优秀|满分|积极|工整|突破|提升|认真|主动|全对|加分)/u;
const CONCERN_EVENT_RE = /(?:薄弱|错题|粗心|缺交|下滑|退步|走神|波动|风险|扣分|待巩固|未完成|迟到)/u;

export function buildStudentQuickBrief(params: {
  name: string;
  className?: string;
  traits: readonly string[];
  events: readonly {
    observed_on?: string | null;
    summary?: string | null;
    topic?: string | null;
    kind?: string | null;
  }[];
  scorePoints: readonly ScoreSparklinePoint[];
  zhixueWeakHint?: string | null;
}): StudentQuickBriefSummary {
  const safeName = params.name.trim() || '该生';
  const clsLabel = params.className?.trim() ? `（${params.className.trim()}）` : '';

  const posEv = params.events.find((e) => POSITIVE_EVENT_RE.test(`${e.topic || ''} ${e.summary || ''}`));
  const conEv = params.events.find((e) => CONCERN_EVENT_RE.test(`${e.topic || ''} ${e.summary || ''}`));

  let strengthLine = '近期暂无专项亮点记录，课后可随手记一笔闪光点';
  if (posEv?.summary) {
    strengthLine = posEv.summary.trim().slice(0, 46);
  } else if (params.scorePoints.length >= 2) {
    const last = params.scorePoints[params.scorePoints.length - 1];
    const prev = params.scorePoints[params.scorePoints.length - 2];
    const diff = Math.round((last.value - prev.value) * 10) / 10;
    if (diff > 0) {
      strengthLine = `最近一次测验提升 +${diff}（当前 ${last.value}）`;
    } else {
      strengthLine = `最近一次测验成绩 ${last.value}，保持跟进`;
    }
  } else if (params.traits.length > 0) {
    strengthLine = `标签特征：${params.traits.slice(0, 3).join('、')}`;
  }

  let focusLine = '近 14 天整体平稳，暂无突出薄弱预警';
  if (params.zhixueWeakHint) {
    focusLine = params.zhixueWeakHint.slice(0, 46);
  } else if (conEv?.summary) {
    focusLine = conEv.summary.trim().slice(0, 46);
  } else if (params.scorePoints.length >= 2) {
    const last = params.scorePoints[params.scorePoints.length - 1];
    const prev = params.scorePoints[params.scorePoints.length - 2];
    const diff = Math.round((last.value - prev.value) * 10) / 10;
    if (diff < -2) {
      focusLine = `最近测验回落 ${diff}，建议复盘错题定位原因`;
    }
  }

  const recentSummaryLines = params.events
    .slice(0, 4)
    .map((e) => `- ${e.observed_on || '近期'} ${e.topic ? `[${e.topic}] ` : ''}${e.summary || ''}`.trim());
  const scoreLine =
    params.scorePoints.length > 0
      ? `历次分数：${params.scorePoints.map((p) => `${p.date || p.label}:${p.value}`).join(' → ')}`
      : '';

  const askAiPrompt = [
    `请结合学生 ${safeName}${clsLabel} 的个人档案（仅分析该生本人，严禁提及或对比其他同学）：`,
    params.traits.length > 0 ? `- 特征标签：${params.traits.slice(0, 6).join('、')}` : '',
    scoreLine ? `- ${scoreLine}` : '',
    `- 近期亮点：${strengthLine}`,
    `- 当前关注：${focusLine}`,
    recentSummaryLines.length > 0 ? `- 最近记录：\n${recentSummaryLines.join('\n')}` : '',
    '请给我：1) 30 秒看懂的学情研判；2) 下周最值得抓的 1 个具体提分/习惯动作；3) 如需针对薄弱点出巩固小练请直接问我或帮我找公开变式题。',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    strengthLine,
    focusLine,
    askAiPrompt,
  };
}

export function buildHomeworkVariantPdfPrompt(params: {
  subject?: string;
  topic: string;
  errorPatterns?: readonly string[];
  studentName?: string | null;
  className?: string | null;
  count?: number;
}): string {
  const count = Math.max(2, Math.min(8, params.count ?? 3));
  const subj = (params.subject || '').trim();
  const topic = (params.topic || '重点错题').trim();
  const errs = (params.errorPatterns || []).filter(Boolean).slice(0, 4);
  const target = params.studentName
    ? `面向学生 ${params.studentName}${params.className ? `（${params.className}）` : ''} 的个性化巩固`
    : '面向本班共性薄弱点的随堂巩固';
  return [
    `请针对「${[subj, topic].filter(Boolean).join(' · ')}」${errs.length > 0 ? `（典型错因：${errs.join('、')}）` : ''}，做一份${target}变式小练：`,
    `1) 先免登录全网公开检索 ${count} 道梯度递进（1 基础 + ${Math.max(1, count - 2)} 中档 + 1 拔高）的同型公开真题/变式题；`,
    '2) 用 Python 精确验算全部答案与中间步骤；',
    '3) 直接排版生成一份适合 A4 打印的印刷版 PDF (.pdf) 成品卡片（含学生作答留白与独立分页解析），聊天气泡只保留 2 句简洁摘要。',
  ].join('\n');
}
