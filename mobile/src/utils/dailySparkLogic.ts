// M148: Pure logic for "Daily 1-Minute Personalized Teaching Sparks"
// Grounds 3 crisp 30-second swipeable cards in the teacher's REAL upcoming timetable,
// class stubborn mistake topics, and daily date seed (so opening the app feels fresh every day!).
// Zero React Native imports — directly testable under `node --test`.

export type SparkCardKind = 'icebreaker' | 'pitfall' | 'twist';

export interface DailySparkInput {
  todayIso: string;
  subject?: string | null;
  className?: string | null;
  lessonNotes?: string | null;
  stubbornTopics?: readonly { topic: string; subject?: string | null; teaching_tip?: string | null }[];
  rotationOffset?: number;
}

export interface DailySparkCardItem {
  id: string;
  kind: SparkCardKind;
  kindLabel: string;
  readTimeLabel: string;
  title: string;
  body: string;
  classroomLine: string;
  topicTag: string;
  warmupJobTitle: string;
  warmupJobPrompt: string;
}

function dateHash(iso: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < iso.length; i += 1) {
    h ^= iso.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

const MATH_ICEBREAKERS = [
  {
    title: '快递分段计费：1 分钟点燃方程与函数',
    body: '先别翻课本！问全班：「同城闪送 3 公里内 12 元，超出每公里 2.5 元，今天花了 27 元到底寄了多远？」让同桌 30 秒口算再顺势引出未知数与等量关系。',
    classroomLine: '“咱们今天不用背公式，先帮外卖小哥算清一笔跑腿账！”',
    topicTag: '生活建模引入',
  },
  {
    title: 'A4 纸对折实验：肉眼秒懂几何对称与辅助线',
    body: '发一张草稿纸让学生沿对角线一折，亲眼看到对应角与边重合——比在黑板上干画 5 分钟辅助线管用十倍。',
    classroomLine: '“别急着拿尺子，把手里的草稿纸折一下，辅助线自己就跳出来了！”',
    topicTag: '动手实验引入',
  },
  {
    title: '奶茶「第二杯半价」还是「全场八折」划算？',
    body: '开课 1 分钟抛个投票题，全班瞬间分两派争论；等大家争得热火朝天，再列式对比原价、折扣与利润率。',
    classroomLine: '“买两杯选第二杯半价，和全场八折差在哪？30 秒站队投票！”',
    topicTag: '辩论投票引入',
  },
] as const;

const GENERAL_ICEBREAKERS = [
  {
    title: '1 分钟「反常识小投票」开场',
    body: '开课前在黑板写下两个看似都对的判断，让学生举手站队 20 秒，再带着悬念进入本节核心概念，前 5 分钟抬头率直接拉满。',
    classroomLine: '“先别翻书，凭直觉选 A 还是选 B，待会儿谁猜错请大家掌声鼓励！”',
    topicTag: '悬念破冰引入',
  },
  {
    title: '30 秒「请同桌当小老师」热身',
    body: '让同桌互相用 1 句大白话复述上节课最容易错的 1 个点，老师走动抽听两对，瞬间把课堂注意力从课间拉回黑板。',
    classroomLine: '“给同桌 30 秒：用最土的大白话提醒他，上节课哪个坑千万别踩！”',
    topicTag: '同伴激活引入',
  },
] as const;

const TWIST_POOL = [
  {
    title: '3 分钟「找茬大师」课堂加餐',
    body: '故意把一道标准解法的第 2 步改错一个符号/关键词投在黑板上，让全班当「阅卷老师」找茬——平时走神的孩子抢得最起劲。',
    classroomLine: '“老师这道板书故意埋了 1 个坑，10 秒内揪出来的直接加 2 分！”',
    topicTag: '反向找茬互动',
  },
  {
    title: '2 分钟「一题多解」打擂台',
    body: '核心例题讲完后留白 90 秒，只问一句：「除了黑板这种写法，谁能省掉一步更快算出来？」让学有余力的孩子瞬间进入状态。',
    classroomLine: '“黑板上是稳妥版，有没有同学能写出更省步骤的『偷懒神解法』？”',
    topicTag: '思维拔高挑战',
  },
  {
    title: '下课前 60 秒「出题考同桌」',
    body: '别急着多讲半道题！让每人把刚学的例题改 1 个数字考同桌，自己顺便当判卷老师——出题的瞬间知识点就真正刻进脑子了。',
    classroomLine: '“最后 1 分钟，把例题里的一个数改掉考考同桌，看谁把同桌难住！”',
    topicTag: '输出倒逼掌握',
  },
] as const;

export function buildDailySparkCards(input: DailySparkInput): DailySparkCardItem[] {
  const iso = input.todayIso || '2026-12-28';
  const offset = Math.max(0, Math.floor(input.rotationOffset ?? 0));
  const subject = (input.subject || '学科').trim();
  const className = (input.className || '').trim();
  const lessonHint = (input.lessonNotes || '').trim();
  const isMath = /数|几何|代数|方程|函数/u.test(`${subject} ${lessonHint}`);

  // 1. Icebreaker Card
  const icePool = isMath ? MATH_ICEBREAKERS : GENERAL_ICEBREAKERS;
  const ice = icePool[(dateHash(iso, 11) + offset) % icePool.length];
  const iceTopic = lessonHint || `${subject}新课导入`;

  // 2. Real Stubborn-Mistake Pitfall Card
  const stubbornList = input.stubbornTopics ?? [];
  const pickedStubborn =
    stubbornList.length > 0
      ? stubbornList[(dateHash(iso, 23) + offset) % stubbornList.length]
      : null;
  const pitfallTopic = pickedStubborn?.topic?.trim() || lessonHint || `${subject}高频易错点`;
  const pitfallTip =
    pickedStubborn?.teaching_tip?.trim() ||
    `做「${pitfallTopic}」前先圈已知条件与符号陷阱，写完停 3 秒反代验算。`;

  // 3. Clever Classroom Twist Card
  const twist = TWIST_POOL[(dateHash(iso, 37) + offset) % TWIST_POOL.length];

  const cards: DailySparkCardItem[] = [
    {
      id: `spark-ice-${iso}-${offset}`,
      kind: 'icebreaker',
      kindLabel: '1 分钟破冰引入',
      readTimeLabel: '30 秒读完',
      title: ice.title,
      body: lessonHint ? `结合本节「${lessonHint}」：${ice.body}` : ice.body,
      classroomLine: ice.classroomLine,
      topicTag: ice.topicTag,
      warmupJobTitle: `${iceTopic} · 课前 1 分钟破冰热身`,
      warmupJobPrompt: `请结合「${ice.title}」的课堂引入思路，为${className || '本班'}${subject}（${iceTopic}）生成 1 页极精简的课前 3 分钟导入热身单（1 道生活情境导入题 + 2 道阶梯小热身，黑白省墨、解答题留空行不画横线）。`,
    },
    {
      id: `spark-pitfall-${iso}-${offset}`,
      kind: 'pitfall',
      kindLabel: pickedStubborn ? '本班顽固错题口诀' : '10 秒防踩坑口诀',
      readTimeLabel: '20 秒读完',
      title: `专治「${pitfallTopic}」反复踩坑`,
      body: pitfallTip,
      classroomLine: `“今天先立个 Flag：遇到「${pitfallTopic}」，先把陷阱圈出来再动笔！”`,
      topicTag: pitfallTopic,
      warmupJobTitle: `${pitfallTopic} · 防踩坑 3 题热身`,
      warmupJobPrompt: `请围绕${className || '本班'}${subject}顽固易错点「${pitfallTopic}」，按口诀「${pitfallTip}」生成 1 页防踩坑热身小练（1 道故意埋坑改错题 + 2 道同型巩固题，黑白省墨、解答题留空行不画横线、严禁出现学生姓名）。`,
    },
    {
      id: `spark-twist-${iso}-${offset}`,
      kind: 'twist',
      kindLabel: '课堂互动加餐',
      readTimeLabel: '30 秒读完',
      title: twist.title,
      body: twist.body,
      classroomLine: twist.classroomLine,
      topicTag: twist.topicTag,
      warmupJobTitle: `${subject} · ${twist.topicTag}互动题卡`,
      warmupJobPrompt: `请结合「${twist.title}」的互动玩法，为${className || '本班'}${subject}（${pitfallTopic}）生成 2 道课堂互动挑战题（含 1 道故意埋错步骤的找茬题 + 1 道一题多解思考题），附简明答案与课堂互动话术，黑白省墨排版。`,
    },
  ];

  return cards;
}
