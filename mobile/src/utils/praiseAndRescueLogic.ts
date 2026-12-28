// M149: Pure logic for:
//   1. 3-Second "Classroom Micro-Glow Praise Award Card" HTML builder (editorial/hand-drawn/starlight)
//      STRICT privacy invariant: NEVER prints numeric scores or class rankings!
//   2. "10-Second Emergency Rescue Kit" (sub-class 10-min quiz game, 3-min impromptu homeroom speech
//      teleprompter, and Friday zero-ranking warm class WeChat weekly summary).
// Zero React Native imports — directly testable under `node --test`.

export type PraiseCardThemeId = 'warm_paper' | 'fresh_leaf' | 'starlight';

export interface PraiseCardInput {
  studentName: string;
  className?: string | null;
  highlightText: string;
  teacherSign?: string | null;
  dateIso?: string | null;
  theme?: PraiseCardThemeId;
}

export const PRAISE_PRESET_REASONS = [
  '课堂上思路清晰、敢于举手分享，给全班带来很大启发！',
  '最近错题订正非常踏实，攻克薄弱知识点的劲头特别棒！',
  '小组合作中热心帮助同桌理清思路，温暖又有担当！',
  '书写工整规范、听课眼神专注，今天的状态让人眼前一亮！',
] as const;

export const PRAISE_THEMES: readonly {
  id: PraiseCardThemeId;
  label: string;
  bg: string;
  accent: string;
  border: string;
  badgeText: string;
}[] = [
  {
    id: 'warm_paper',
    label: '暖纸手绘风',
    bg: '#FBF7EE',
    accent: '#B45309',
    border: '#D97706',
    badgeText: '课堂微光表扬卡',
  },
  {
    id: 'fresh_leaf',
    label: '清新绿叶风',
    bg: '#F2FBF6',
    accent: '#047857',
    border: '#10B981',
    badgeText: '成长进步小奖状',
  },
  {
    id: 'starlight',
    label: '星光荣誉风',
    bg: '#F5F7FF',
    accent: '#3730A3',
    border: '#6366F1',
    badgeText: '闪光之星纪念卡',
  },
];

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Privacy guard: strips any numeric exam scores or class ranking strings so praise cards
 * remain pure positive encouragement safe to share on WeChat or print.
 */
export function stripPrivateScoreAndRank(raw: string): string {
  return String(raw || '')
    .replace(/(?:全班第\s*\d+\s*名?|班级第\s*\d+\s*名?|排名第?\s*\d+|倒数第?\s*\d+|考了\s*\d+(?:\.\d+)?\s*分|\d+(?:\.\d+)?\s*分)/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildPraiseAwardCardHtml(input: PraiseCardInput): string {
  const theme = PRAISE_THEMES.find((t) => t.id === input.theme) ?? PRAISE_THEMES[0];
  const studentName = (input.studentName || '同学').trim();
  const className = (input.className || '').trim();
  const safeHighlight =
    stripPrivateScoreAndRank(input.highlightText) || PRAISE_PRESET_REASONS[0];
  const teacherSign = (input.teacherSign || '你的任课老师').trim();
  const dateLabel = (input.dateIso || '').slice(0, 10) || '今日留念';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(studentName)} · ${escapeHtml(theme.badgeText)}</title>
  <style>
    @page { size: A5 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px;
      background: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Songti SC", serif;
      color: #1f2937;
    }
    .card {
      background: ${theme.bg};
      border: 2.5px solid ${theme.border};
      border-radius: 18px;
      padding: 28px 34px;
      position: relative;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.05);
    }
    .inner-frame {
      border: 1px dashed ${theme.border};
      border-radius: 12px;
      padding: 24px 28px;
    }
    .badge {
      display: inline-block;
      padding: 4px 14px;
      border-radius: 999px;
      background: ${theme.accent};
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 2px;
      margin-bottom: 14px;
    }
    .recipient {
      font-size: 30px;
      font-weight: 800;
      color: #111827;
      margin: 4px 0 6px;
      letter-spacing: 1px;
    }
    .class-meta {
      font-size: 13px;
      color: #6b7280;
      margin-bottom: 18px;
    }
    .body-copy {
      font-size: 18px;
      line-height: 1.7;
      color: #1f2937;
      padding: 14px 16px;
      background: rgba(255, 255, 255, 0.72);
      border-left: 4px solid ${theme.accent};
      border-radius: 8px;
      margin-bottom: 22px;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 13px;
      color: #4b5563;
    }
    .sign {
      text-align: right;
    }
    .sign-name {
      font-size: 16px;
      font-weight: 700;
      color: ${theme.accent};
      margin-bottom: 2px;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="inner-frame">
      <div class="badge">✦ ${escapeHtml(theme.badgeText)} ✦</div>
      <div class="recipient">${escapeHtml(studentName)} 同学</div>
      <div class="class-meta">${escapeHtml(className ? `${className} · 课堂闪光记录` : '课堂闪光记录')}</div>
      <div class="body-copy">${escapeHtml(safeHighlight)}</div>
      <div class="footer">
        <div>愿每一次微小的进步，都被温柔看见。</div>
        <div class="sign">
          <div class="sign-name">${escapeHtml(teacherSign)}</div>
          <div>${escapeHtml(dateLabel)}</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildPraiseWeChatCompanionText(input: PraiseCardInput): string {
  const name = (input.studentName || '孩子').trim();
  const safeHighlight =
    stripPrivateScoreAndRank(input.highlightText) || PRAISE_PRESET_REASONS[0];
  return `${name}家长您好！今天想特地跟您分享一个小喜讯：${name}${safeHighlight} 随手给孩子做了一张电子小奖状发您留念，晚上在家记得好好夸夸他呀～`;
}

// ---- Emergency 10-Second Rescue Kit ----

export interface SubClassQuizRound {
  round: number;
  durationLabel: string;
  question: string;
  punchlineAnswer: string;
  classroomTip: string;
}

export const SUB_CLASS_QUIZ_ROUNDS: readonly SubClassQuizRound[] = [
  {
    round: 1,
    durationLabel: '第 1 轮 · 2 分钟热场',
    question: '一张厚度 0.1 毫米的普通纸，如果真能对折 42 次，它的高度大约有多高？A. 教学楼高  B. 珠穆朗玛峰高  C. 超过地球到月球的距离',
    punchlineAnswer: '答案：C！2⁴² × 0.1 毫米 ≈ 44 万公里，地月距离约 38.4 万公里。指数增长就是这么夸张！',
    classroomTip: '先让全班举手站队 A/B/C，答对整组 +1 分，瞬间全场安静盯黑板。',
  },
  {
    round: 2,
    durationLabel: '第 2 轮 · 3 分钟同桌协作',
    question: '房间里有 3 盏灯，门外有 3 个开关，你只能进房间看一次，怎么准确判断哪个开关对应哪盏灯？',
    punchlineAnswer: '先开 1 号开关等 2 分钟关掉，再开 2 号开关进门：亮着的是 2 号，关着但灯泡温热的是 1 号，冰凉的是 3 号！',
    classroomTip: '给同桌 90 秒小声商量，请最快想通的同桌用 3 句话讲清楚。',
  },
  {
    round: 3,
    durationLabel: '第 3 轮 · 4 分钟快问快答',
    question: '用 3 个 5 和 1 个 1，加减乘除和括号随便用，怎么算出 24？（提示：可以出现分数哦！）',
    punchlineAnswer: '答案：5 × (5 − 1 ÷ 5) = 5 × 4.8 = 24！',
    classroomTip: '有人卡壳时 1 分钟后公布「可以用分数」提示，破案瞬间全班会鼓掌。',
  },
];

export interface HomeroomSpeechPreset {
  id: string;
  title: string;
  duration: string;
  bullets: readonly string[];
}

export const HOMEROOM_SPEECH_PRESETS: readonly HomeroomSpeechPreset[] = [
  {
    id: 'pre_exam',
    title: '考前 3 分钟稳心态动员',
    duration: '约 3 分钟',
    bullets: [
      '1. 先定心：阶段检测不是给谁贴标签，只是帮咱们做一次「精准体检」，查出漏洞比考满分更值钱。',
      '2. 给抓手：进了考场记住 6 个字——「稳前段、舍难卡」。把会的题一分不丢拿到手，你就赢过一大半人。',
      '3. 暖收尾：今晚早点睡觉别熬夜刷题，老师明天在教室门口等大家稳稳进场！',
    ],
  },
  {
    id: 'safety_discipline',
    title: '课间安全与走廊文明提醒',
    duration: '约 2 分钟',
    bullets: [
      '1. 讲画面：课间 10 分钟是给大家放松充电的，但楼梯口追跑撞一下，受伤的是自己和好朋友。',
      '2. 立规矩：出教室「慢步走、靠右行」，预备铃一响 30 秒内静心回到座位准备好课本。',
      '3. 树榜样：这周咱们重点表扬走廊最稳重、预备铃最快安静的小组！',
    ],
  },
  {
    id: 'midterm_boost',
    title: '阶段复盘与重新出发鼓劲',
    duration: '约 3 分钟',
    bullets: [
      '1. 见微光：这两周我看到很多同学订正比以前认真了、作业字迹变整齐了，这些安静的进步老师都记在心里。',
      '2. 找方法：别跟别人盲目比进度，只跟上周的自己比——这周只要彻底搞懂 2 道反复错的题，就是实打实的成长。',
      '3. 约陪伴：卡壳了别一个人闷着，下课直接拿着本子来找我，咱们一道题一道题啃下来。',
    ],
  },
];

export function buildZeroRankingWeeklyGroupRecap(params: {
  className?: string | null;
  highlightNames?: readonly string[];
  classesCount?: number;
  nextWeekTip?: string | null;
}): string {
  const cls = (params.className || '咱们班').trim();
  const stars = (params.highlightNames ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 4);
  const nextTip = (params.nextWeekTip || '提醒孩子整理好本周错题本，周末劳逸结合早睡早起').trim();
  const lines = [
    `各位${cls}家长晚上好，辛苦一周啦！跟大家分享一下本周班级的小亮点：`,
    params.classesCount && params.classesCount > 0
      ? `1. 本周教学节奏推进得很稳，孩子们在课堂互动和作业订正上的专注度越来越好。`
      : `1. 本周孩子们整体学习状态稳步向上，课堂举手与小组互助氛围很暖。`,
    stars.length > 0
      ? `2. 本周课堂微光表扬：${stars.join('、')}等同学在课堂发言、错题攻克或热心助人方面进步特别亮眼，也感谢每位在家默默配合的家长！`
      : `2. 本周不少孩子在作业工整度、订正习惯与互助合作上都有悄悄进步，值得在家好好肯定一句！`,
    `3. 下周温馨小提示：${nextTip}。`,
    `祝各位家长和孩子们周末愉快，好好放松充电～`,
  ];
  return lines.join('\n');
}
