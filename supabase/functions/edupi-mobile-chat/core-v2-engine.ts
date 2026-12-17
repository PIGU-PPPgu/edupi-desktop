// EduPi Core v2 Cloud Engine (ADR-073 / 5e912e61 Parity for WorkClaw Supabase Edge & Mobile)
// Zero external dependencies — runs identically in Deno Edge Runtime and Node.js tests.
//
// Provides:
//   1. Intent-aware Context Compiler + IDF-weighted full-guide 47-skill routing
//   2. Pure-TS Deterministic Pedagogical Engines (BKT diagnosis, exam budget, report/parent verifier, CSP seating & balanced groups solver/verifier)
//   3. Dual-Speed Adaptive GVR Post-Check & Targeted Repair Prompting
//   4. Calendar T-1..T-7 Anticipatory Delivery Horizon Planner (with budget circuit breaker & switches)

import type { CoreSkillSpec } from "./core-catalog.ts";

const round4 = (n: number): number => Math.round(Number(n || 0) * 10000) / 10000;
const round2 = (n: number): number => Math.round(Number(n || 0) * 100) / 100;

export type MobileCoreV2Intent =
  | "fast_chat"
  | "document_typeset"
  | "stem_math"
  | "class_diagnosis"
  | "class_optimize"
  | "student_report"
  | "parent_communication"
  | "lesson_prep"
  | "anticipatory_plan"
  | "general_teaching";

export interface MobileIntentClassification {
  intent: MobileCoreV2Intent;
  secondary_intents?: readonly MobileCoreV2Intent[];
  gvr_mode: "fast" | "gvr_verified";
  slices_needed: readonly string[];
  max_skill_guides: number;
}

const HARSH_STIGMATIZING_RE =
  /(差生|笨蛋|太笨|没救了|愚蠢|无可救药|拖后腿|最差|垃圾|废物|脑子不好|蠢|不可救药)/u;

const FALSE_EXTERNAL_SEND_RE =
  /(?:已(?:经)?自动(?:发送|群发|私发|通知)给家长|已帮你直接发给家长微信)/u;

// ============================================================================
// 1. INTENT CLASSIFIER & IDF-WEIGHTED FULL-SKILL ROUTER + CONTEXT COMPILER
// ============================================================================

const FAST_CHAT_GREETING_RE =
  /^(?:你好|您好|早安|早上好|中午好|下午好|晚上好|嗨|hi|hello|谢谢|多谢|辛苦了|好的|收到|明白|ok|行|可以|嗯+|在吗|小派)[！!。.~～？?，,\s]*$/iu;

const NON_FAST_CHAT_RE =
  /(班|学生|作业|课|卷|题|方程|函数|几何|分数|成绩|评语|家长|座位|分组|排座|换座|调座|小组|智学|教案|学案|PPT|Word|PDF|LaTeX|tex|docx|xlsx|提醒|免打扰|别老|别再|静默|推送|闹钟|待办|校历|计划|报告|考勤|总结|排|版|重排|版式|格式|模板|值日|轮岗|大扫除|积分|加分|扣分|加减分|表扬|留痕|批改|阅卷|通知|画图|配图|拆分|整理|导出|打印|双栏|解析|音频|听力|录音|开关|主题|颜色|设置|模式|界面|打开|关闭|查|搜|看看|汇总|表格|Skill|技能|标准|量表|小派|字号|字大|字小|留白|空行|横线|密封线|可编辑|记住|图谱|盲区|透明|安静|补盲|关系|结对|师徒|谁带谁|避让|覆盖率|请假|发烧|生病|病假|事假|迟到|早退|旷课|调课|改期|教研|开会|谈话|违纪|打架|哭|情绪|受伤|缺交|没交|补交|订正|默写|背诵|听写|复查|家访|跟进|明天|后天|下周|周[一二三四五六日天])/iu;

const RECENT_ACTIONABLE_CONTEXT_RE =
  /(\[原文件存储路径:|--- 附件内容：|edupi-file|jyeoo|菁优|21世纪|试卷|学案|导学案|教案|作业|练习|小测|小练|题目|例题|解答|计算|公式|排版|模板|双栏|学生版|教师版|成绩|智学|学生|评语|家长|值日|座位|分组|PDF|Word|PPT|Excel|\.docx|\.pdf|\.tex)/iu;

export function normalizeSpokenSkillQuery(raw: string): string {
  const base = String(raw || "").trim();
  if (!base) return "";
  const extra: string[] = [];
  if (/(?:拍个版|排个版|排一下版|排下版|帮排个版|排排版|美排|弄好看点|规范排版|重新排一下|字再大|字号调大|字大一点|留白多|多留[几两一二三四五0-9]*行|补.*教师.*版|补.*解析版|换.*word|改.*双栏|改.*a3|去掉横线|加.*密封线)/iu.test(base)) {
    extra.push("排版 重排 latex 印刷版");
  }
  if (/(?:排个班|排一下班|安排值日|卫生表)/iu.test(base)) {
    extra.push("值日 轮岗 排班");
  }
  if (/(?:排个座|排一下座|调个座|换个座)/iu.test(base)) {
    extra.push("排座 座位表 分组");
  }
  if (/(?:做个小练|出个小练|弄个小测|做个小测)/iu.test(base)) {
    extra.push("随堂小练 小测 练习卷 latex");
  }
  return extra.length > 0 ? `${base} ${extra.join(" ")}` : base;
}

export function classifyMobileChatIntent(
  userText: string,
  options?: {
    hasAttachments?: boolean;
    hasLinkedTask?: boolean;
    recentContextText?: string;
    rosterNames?: readonly string[];
  },
): MobileIntentClassification {
  const text = String(userText || "").trim();
  const hasAttachments = Boolean(options?.hasAttachments);
  const hasLinkedTask = Boolean(options?.hasLinkedTask);
  const recentContextText = String(options?.recentContextText || "").trim();
  const recentHasActionableContext =
    recentContextText.length > 0 && RECENT_ACTIONABLE_CONTEXT_RE.test(recentContextText);
  const mentionsKnownStudent =
    Array.isArray(options?.rosterNames) &&
    options!.rosterNames!.some((n) => n && n.trim().length >= 2 && text.includes(n.trim()));

  if (!text && !hasAttachments && !hasLinkedTask) {
    return { intent: "fast_chat", secondary_intents: [], gvr_mode: "fast", slices_needed: [], max_skill_guides: 0 };
  }

  if (
    !hasAttachments &&
    !hasLinkedTask &&
    !mentionsKnownStudent &&
    (FAST_CHAT_GREETING_RE.test(text) ||
      (!recentHasActionableContext && text.length <= 16 && !NON_FAST_CHAT_RE.test(text)))
  ) {
    return {
      intent: "fast_chat",
      secondary_intents: [],
      gvr_mode: "fast",
      slices_needed: [],
      max_skill_guides: 0,
    };
  }

  // M126 (P3): Collect ALL matched intents so composite teacher prompts never lose tools or context slices!
  const matched: Array<{
    intent: MobileCoreV2Intent;
    gvr_mode: "fast" | "gvr_verified";
    slices: string[];
    max_skill_guides: number;
  }> = [];

  if (/(评语|成长报告|发展报告|期末评语|操行评语|综合素质评价|批量写评语)/u.test(text)) {
    matched.push({
      intent: "student_report",
      gvr_mode: "gvr_verified",
      slices: ["students", "events", "calendar", "memories"],
      max_skill_guides: 2,
    });
  }

  if (/(家长|发微信给|微信沟通|家校|家长会|家访|跟.*妈妈说|跟.*爸爸说)/u.test(text)) {
    matched.push({
      intent: "parent_communication",
      gvr_mode: "gvr_verified",
      slices: ["students", "events", "memories"],
      max_skill_guides: 2,
    });
  }

  if (/(排座|排个座|调座|换座|座位表|座位图|分组|学习小组|同桌|值日|排班|排个班|轮岗|大扫除|班级积分|积分兑换|加减分|加[0-9一二两三四五]+分|扣[0-9一二两三四五]+分|加分|扣分)/u.test(text)) {
    matched.push({
      intent: "class_optimize",
      gvr_mode: "gvr_verified",
      slices: ["students", "events", "memories"],
      max_skill_guides: 2,
    });
  }

  if (
    /(排版|排个版|拍个版|排一下版|排下版|排排版|重新排|重排|美排|版式|套模板|按模板|学生版|教师版|解析版|a3\s*双栏|双栏|密封线|印刷版|打印版|转成?\s*pdf|做成\s*pdf|转\s*word|做成\s*word|换\s*word|可编辑版|改格式|整理成文档|规范排版|字再大|字号调大|字大一点|留白多|多留[几两一二三四五0-9]*行|去掉横线)/iu.test(
      text,
    ) ||
    (recentHasActionableContext && /(?:排一下|弄好看|整理一下|发给学生|打印出来|记住这个版式|按这个版式)/iu.test(text))
  ) {
    matched.push({
      intent: "document_typeset",
      gvr_mode: "fast",
      slices: ["memories", "tasks"],
      max_skill_guides: 2,
    });
  }

  if (
    /(解方程|因式分解|不等式|函数|几何|证明|微积分|导数|物理|化学|计算题|验算|试卷|小测|随堂小练|出口条|出[0-9一二三四五六七八九十]+道题|100分|45分钟)/iu.test(
      text,
    )
  ) {
    matched.push({
      intent: "stem_math",
      gvr_mode: "gvr_verified",
      slices: ["timetable", "tasks", "memories"],
      max_skill_guides: 2,
    });
  }

  if (/(智学|学情|成绩分析|月考|期中|期末分析|薄弱知识点|错题分析|进步|退步|均分|及格率|优秀率)/u.test(text)) {
    matched.push({
      intent: "class_diagnosis",
      gvr_mode: "fast",
      slices: ["students", "events", "tasks", "calendar"],
      max_skill_guides: 2,
    });
  }

  if (/(提前备好|提前准备|下周截止|校历安排|未来.*天|待审成品|预告交付)/u.test(text)) {
    matched.push({
      intent: "anticipatory_plan",
      gvr_mode: "fast",
      slices: ["calendar", "tasks", "timetable"],
      max_skill_guides: 1,
    });
  }

  if (/(教案|导学案|学案|PPT|课件|备课|教学设计|公开课|板书|说课|反思|复盘|听课)/iu.test(text)) {
    matched.push({
      intent: "lesson_prep",
      gvr_mode: "fast",
      slices: ["timetable", "tasks", "calendar", "memories"],
      max_skill_guides: 2,
    });
  }

  if (matched.length > 0) {
    const primary = matched[0];
    const secondaryIntents = matched.slice(1).map((m) => m.intent);
    const mergedSlices = new Set<string>();
    let gvrMode: "fast" | "gvr_verified" = primary.gvr_mode;
    let maxGuides = primary.max_skill_guides;
    for (const m of matched) {
      for (const s of m.slices) mergedSlices.add(s);
      if (m.gvr_mode === "gvr_verified") gvrMode = "gvr_verified";
      if (m.max_skill_guides > maxGuides) maxGuides = m.max_skill_guides;
    }
    if (mentionsKnownStudent) {
      mergedSlices.add("students");
      mergedSlices.add("events");
    }
    return {
      intent: primary.intent,
      secondary_intents: secondaryIntents,
      gvr_mode: gvrMode,
      slices_needed: Array.from(mergedSlices),
      max_skill_guides: maxGuides,
    };
  }

  return {
    intent: "general_teaching",
    secondary_intents: [],
    gvr_mode: "fast",
    slices_needed: ["timetable", "tasks", "calendar", "students", "memories", "events"],
    max_skill_guides: 2,
  };
}

function extractBigrams(text: string): Set<string> {
  const clean = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    out.add(clean.slice(i, i + 2));
  }
  const enWords = String(text || "").toLowerCase().match(/[a-z0-9_-]{3,}/g) || [];
  for (const w of enWords) out.add(w);
  return out;
}

export interface MatchedCoreSkill {
  id: string;
  name: string;
  category: string;
  score: number;
  guide: string;
}

export interface SkillLikeWithTags {
  skill_id?: string;
  id?: string;
  title?: string;
  name?: string;
  summary?: string;
  description?: string;
  intent_domain?: string;
  trigger_tags?: readonly unknown[];
  triggers?: readonly unknown[];
}

/**
 * Extract canonical `trigger_tags` plus legacy `triggers` aliases (ported from Core e8ac86ad).
 */
export function extractSkillTriggerTags(skill: SkillLikeWithTags | null | undefined): string[] {
  if (!skill || typeof skill !== "object") return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  const pushAll = (raw: readonly unknown[] | undefined) => {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const val = String(item || "").trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(val);
    }
  };
  pushAll(skill.trigger_tags);
  pushAll(skill.triggers);
  // Also parse inline Chinese "触发词：a, b, c" appended in SKILL.md frontmatter descriptions
  const descRaw = String(skill.description || skill.summary || "");
  const inlineM = descRaw.match(/触发词\s*[:：]\s*([^\n。]+)/u);
  if (inlineM && inlineM[1]) {
    for (const part of inlineM[1].split(/[,，、;；/|]+/u)) {
      const val = part.trim().replace(/[.。]+$/u, "");
      if (val.length >= 2) {
        const key = val.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          tags.push(val);
        }
      }
    }
  }
  return tags;
}

export interface WorkspaceSkillRuntimeItem {
  skill_id: string;
  name: string;
  description: string;
  source?: string;
  content?: string;
  skill_kind?: string;
  trigger_tags?: readonly string[];
  triggers?: readonly string[];
}

const SYNC_SKILL_DOMAIN_PATTERNS: ReadonlyArray<{ slug: string; re: RegExp }> = [
  {
    slug: "edu-latex-studio",
    re: /(?:latex|\.tex|排版|排个版|拍个版|排一下版|排下版|排排版|美排|版式|重新排|规范排版|学案|导学案|试卷|小测|小练|周测|月考|期中|期末|单元测试|随堂测|分层作业|补充作业|同步练习|练习卷|错题重练|重排|组卷|出卷|出题|学生版|教师版|解析版|a3\s*双栏|双栏|密封线|印刷版|打印版|留白|转成?\s*pdf|做成\s*pdf|套模板|按模板)/iu,
  },
  {
    slug: "lesson-plan-generator",
    re: /(?:教案|教学设计|课时计划|新授课设计|复习课设计|讲评课设计|大单元备课|板书设计|说课稿|公开课|edupi-lessonplan)/iu,
  },
  {
    slug: "homework-grader",
    re: /(?:批改|阅卷|判卷|错因|补救练|改作业)/iu,
  },
  {
    slug: "duty-roster",
    re: /(?:值日|轮岗|大扫除|排班|排个班|卫生表)/iu,
  },
  {
    slug: "smart-seat-grouping",
    re: /(?:排座|排个座|座位表|座位图|换座|调座|学习小组|小组分组)/iu,
  },
  {
    slug: "student-comments",
    re: /(?:期末评语|阶段评语|操行评语|写评语|批量评语)/iu,
  },
  {
    slug: "parent-meeting-outline",
    re: /(?:家长会|家长会提纲|家长会逐字稿|家长会发言)/iu,
  },
  {
    slug: "points-reward-system",
    re: /(?:班级积分|积分榜|积分兑换|加减分|积分规则)/iu,
  },
  {
    slug: "parent-communication",
    re: /(?:家长沟通|家校沟通|微信话术|跟家长说|发给家长|家长谈话|谈话速览)/iu,
  },
  {
    slug: "student-analytics",
    re: /(?:学情分析|成绩分析|月考分析|期中分析|期末分析|成绩诊断|薄弱知识点)/iu,
  },
  {
    slug: "edu-analytic-geometry",
    re: /(?:解析几何|圆锥曲线|椭圆|双曲线|抛物线|直线与圆|坐标系配图|函数图像)/iu,
  },
  {
    slug: "edu-solid-geometry",
    re: /(?:立体几何|三视图|展开图|棱柱|棱锥|圆锥|圆柱|空间几何|截面)/iu,
  },
  {
    slug: "edu-chem-reaction",
    re: /(?:化学方程式|化学反应|实验装置|酸碱盐|氧化还原|化学式)/iu,
  },
  {
    slug: "handdrawn-25d",
    re: /(?:2\.5d|手绘.*动画|动点.*动画|互动课件|数轴.*动点)/iu,
  },
  {
    slug: "wedulab-craft",
    re: /(?:wedulab|3d.*交互|交互实验|webgl|着色器)/iu,
  },
  {
    slug: "docx-section-split",
    re: /(?:按章节拆分|拆分.*word|拆分.*docx|分节导出)/iu,
  },
  {
    slug: "zhixue-monthly-report",
    re: /(?:智学网月报|月度学情|月考报告)/iu,
  },
  {
    slug: "school-group-exam-analysis",
    re: /(?:联考|年级.*分析|集团.*考试|校际对比)/iu,
  },
];

function stripSkillPrefix(id: string): string {
  return String(id || "")
    .trim()
    .toLowerCase()
    .replace(/^(?:sync|builtin|custom|tpl|std)[-_]+/u, "");
}

function canonicalDomainSlug(id: string): string {
  return stripSkillPrefix(id).replace(/^\d+[-_]+/u, "");
}

function skillSourceRank(source?: string): number {
  const s = String(source || "").trim().toLowerCase();
  if (s === "custom") return 3;
  if (s === "desktop_sync") return 2;
  return 1;
}

/**
 * Resolve a workspace skill by exact ID, prefix-stripped ID (`edu-latex-studio` -> `sync-edu-latex-studio`),
 * normalized slug, name, or description/trigger match. Always prefers `custom` > `desktop_sync` > `builtin`.
 */
export function resolveWorkspaceSkill<T extends WorkspaceSkillRuntimeItem>(
  skills: readonly T[],
  rawQuery: string,
): T | undefined {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q || skills.length === 0) return undefined;
  const qStripped = stripSkillPrefix(q);
  const qNorm = qStripped.replace(/[\s\-_]+/gu, "");
  const ordered = [...skills].sort((a, b) => skillSourceRank(b.source) - skillSourceRank(a.source));

  return (
    ordered.find((s) => s.skill_id.toLowerCase() === q) ||
    ordered.find((s) => stripSkillPrefix(s.skill_id) === qStripped && qStripped.length > 0) ||
    ordered.find((s) => stripSkillPrefix(s.skill_id).replace(/[\s\-_]+/gu, "") === qNorm && qNorm.length >= 2) ||
    ordered.find((s) => s.name.toLowerCase() === q) ||
    ordered.find((s) => s.name.toLowerCase().includes(q) || s.skill_id.toLowerCase().includes(q)) ||
    ordered.find((s) => {
      const tags = extractSkillTriggerTags(s);
      return tags.some((t) => {
        const tl = t.toLowerCase();
        return tl === q || tl.includes(q) || (tl.length >= 2 && q.includes(tl));
      });
    }) ||
    ordered.find((s) => String(s.description || "").toLowerCase().includes(q))
  );
}

/**
 * Rank workspace skills for the current turn, returning auto-injectable user/synced skills
 * alongside the full priority-ordered catalog (`custom` > `desktop_sync` > `builtin`).
 */
export function rankWorkspaceSkillsForTurn<T extends WorkspaceSkillRuntimeItem>(
  skills: readonly T[],
  userText: string,
  options?: { maxAutoInject?: number; minAutoScore?: number; recentContextText?: string },
): {
  autoInject: Array<{ skill: T; score: number }>;
  orderedCatalog: T[];
} {
  const normalizedQuery = normalizeSpokenSkillQuery(userText);
  const cleanQuery = normalizedQuery.toLowerCase();
  const recentQuery = String(options?.recentContextText || "").trim().toLowerCase().slice(0, 900);
  const qGrams = cleanQuery ? extractBigrams(cleanQuery) : new Set<string>();
  const generalSkills = skills.filter(
    (s) => !s.skill_kind || s.skill_kind === "general",
  );
  const scored = generalSkills.map((s) => {
    const srcRank = skillSourceRank(s.source);
    const slug = stripSkillPrefix(s.skill_id);
    const domainSlug = canonicalDomainSlug(s.skill_id);
    const tags = extractSkillTriggerTags(s);
    let score = 0;

    if (cleanQuery) {
      if (slug.length >= 3 && cleanQuery.includes(slug)) score += 12;
      if (s.skill_id.toLowerCase().length >= 3 && cleanQuery.includes(s.skill_id.toLowerCase())) score += 12;
      for (const t of tags) {
        const tl = t.toLowerCase();
        if (tl.length >= 2 && cleanQuery.includes(tl)) score += 6.5;
      }
      for (const pat of SYNC_SKILL_DOMAIN_PATTERNS) {
        if ((slug === pat.slug || domainSlug === pat.slug) && pat.re.test(cleanQuery)) {
          score += 7.0;
          break;
        }
      }
      const titleGrams = extractBigrams(`${s.name} ${tags.join(" ")}`);
      const descGrams = extractBigrams(s.description || "");
      let overlap = 0;
      for (const g of qGrams) {
        if (titleGrams.has(g)) overlap += 1.4;
        else if (descGrams.has(g)) overlap += 0.45;
      }
      score += Math.min(8, overlap);
    }

    // Carry over recent-turn domain context for short follow-up commands (e.g. uploaded paper -> "排一下")
    if (recentQuery && cleanQuery.length <= 28) {
      for (const pat of SYNC_SKILL_DOMAIN_PATTERNS) {
        if ((slug === pat.slug || domainSlug === pat.slug) && pat.re.test(recentQuery)) {
          const isFollowUpTypeset = /(?:排|版|改|双栏|打印|发给学生|整理|美观|好看|模板|套用)/iu.test(cleanQuery);
          if (isFollowUpTypeset && pat.slug === "edu-latex-studio") {
            score += 4.5;
          } else {
            score += 2.2;
          }
          break;
        }
      }
    }

    // Prioritize teacher's own custom & desktop_sync skills over brief builtin stubs
    const weighted = score * (srcRank === 3 ? 1.6 : srcRank === 2 ? 1.5 : 0.85);
    return { skill: s, score: weighted, rawScore: score, srcRank };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.srcRank !== a.srcRank) return b.srcRank - a.srcRank;
    return a.skill.skill_id.localeCompare(b.skill.skill_id);
  });

  // M126 (P3): Allow high-confidence curated builtin skills (srcRank === 1) to auto-inject when user custom skills don't crowd them out
  const maxAuto = options?.maxAutoInject ?? 2;
  const minAuto = options?.minAutoScore ?? 3.5;
  const autoInject = scored
    .filter(
      (x) =>
        x.srcRank >= 1 &&
        (x.srcRank >= 2 ? x.rawScore >= minAuto : x.rawScore >= minAuto + 0.8) &&
        String(x.skill.content || "").trim().length >= 80,
    )
    .slice(0, maxAuto)
    .map((x) => ({ skill: x.skill, score: round4(x.score) }));

  // Keep ALL custom & desktop_sync skills visible in the catalog (never crowded out by builtin-*!)
  const userOwned = scored.filter((x) => x.srcRank >= 2).map((x) => x.skill);
  const builtins = scored.filter((x) => x.srcRank === 1).map((x) => x.skill);
  const orderedCatalog = [...userOwned, ...builtins];
  return { autoInject, orderedCatalog };
}

export function filterSkillsByCanonicalQuery<T extends SkillLikeWithTags>(
  skills: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const cleanQuery = String(query || "").trim().toLowerCase();
  if (!cleanQuery) return skills.slice(0, limit);
  const tokens = cleanQuery
    .split(/[\s,，、；;。！？!?\n]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) tokens.push(cleanQuery);
  return skills
    .filter((s) => {
      const tags = extractSkillTriggerTags(s);
      const hay = [
        s.skill_id || s.id || "",
        s.title || "",
        s.name || "",
        s.summary || "",
        s.description || "",
        s.intent_domain || "",
        ...tags,
      ]
        .join(" ")
        .toLowerCase();
      if (tokens.some((tok) => hay.includes(tok))) return true;
      return tags.some((t) => {
        const tl = t.toLowerCase();
        return tl.length >= 2 && cleanQuery.includes(tl);
      });
    })
    .slice(0, limit);
}

export function matchCoreSkillsIdf(
  query: string,
  skills: readonly CoreSkillSpec[],
  topK = 2,
): MatchedCoreSkill[] {
  if (!query.trim() || skills.length === 0 || topK <= 0) return [];
  const qLower = query.toLowerCase();
  const qGrams = extractBigrams(query);
  if (qGrams.size === 0) return [];

  const docFreq = new Map<string, number>();
  const skillIndex = skills.map((sk) => {
    const tags = extractSkillTriggerTags(sk);
    const titleGrams = extractBigrams(`${sk.name} ${sk.category} ${sk.slug} ${tags.join(" ")}`);
    const bodyDesc = sk.description && sk.description.trim() !== ">-" ? sk.description : "";
    const bodyGrams = extractBigrams(`${bodyDesc} ${String(sk.guide || "").slice(0, 360)}`);
    const allGrams = new Set<string>([...titleGrams, ...bodyGrams]);
    for (const g of allGrams) {
      docFreq.set(g, (docFreq.get(g) || 0) + 1);
    }
    return { titleGrams, bodyGrams, tags };
  });

  const N = skills.length;
  const scored: MatchedCoreSkill[] = [];
  for (let i = 0; i < skills.length; i += 1) {
    const sk = skills[i];
    const { titleGrams, bodyGrams, tags } = skillIndex[i];
    let score = 0;
    for (const qg of qGrams) {
      const inTitle = titleGrams.has(qg);
      const inBody = bodyGrams.has(qg);
      if (inTitle || inBody) {
        const df = docFreq.get(qg) || 1;
        const idf = Math.log((N + 1) / (df + 0.5)) + 0.35;
        score += inTitle ? idf * 1.8 : idf * 0.7;
      }
    }
    // Direct title token boost (strip "场景 03｜" prefix)
    const cleanTitle = sk.name.replace(/^场景\s*\d+[｜|]\s*/, "").toLowerCase();
    for (const seg of cleanTitle.split(/[\s/／、|｜]+/).filter((s) => s.length >= 2)) {
      if (qLower.includes(seg)) {
        score += 5.0;
      }
    }
    // Canonical trigger_tags direct hit boost (Core e8ac86ad parity)
    for (const tag of tags) {
      const tl = tag.toLowerCase();
      if (tl.length >= 2 && qLower.includes(tl)) {
        score += 3.5;
      }
    }
    if (score >= 2.8) {
      scored.push({
        id: sk.id,
        name: sk.name,
        category: sk.category,
        score: round2(score),
        guide: sk.guide,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export interface CompileWorkspaceContextInput {
  userText: string;
  recentContextText?: string;
  hasAttachments?: boolean;
  rosterNames?: readonly string[];
  linkedTaskLine: string | null;
  studentCount: number;
  classSummaryText: string;
  timetableLines: string[];
  taskLines: string[];
  calendarLines: string[];
  memoryLines: string[];
  eventLines: string[];
  attentionStudents: string[];
  workspaceSkills: WorkspaceSkillRuntimeItem[];
  activeHttpMcps: Array<{ name: string; toolCount: number }>;
  coreSkills: readonly CoreSkillSpec[];
  toolPreset: "full" | "teaching_only" | "none";
}

export interface CompiledWorkspaceContextResult {
  classification: MobileIntentClassification;
  lines: string[];
  matched_core_skills: Array<{ id: string; name: string; score: number }>;
  auto_injected_skills: Array<{ skill_id: string; name: string; source: string; score: number }>;
  baseline_chars: number;
  compiled_chars: number;
  noise_reduction_ratio: number;
}

export function compileWorkspaceContextSlices(
  input: CompileWorkspaceContextInput,
): CompiledWorkspaceContextResult {
  const classification = classifyMobileChatIntent(input.userText, {
    hasAttachments: input.hasAttachments,
    hasLinkedTask: Boolean(input.linkedTaskLine),
    recentContextText: input.recentContextText,
    rosterNames: input.rosterNames,
  });

  // Compute baseline full-dump character count for telemetry
  const baselineLines: string[] = [
    `- 班级与人数：共 ${input.studentCount} 名学生（${input.classSummaryText || "暂无"}）`,
  ];
  if (input.linkedTaskLine) baselineLines.push(input.linkedTaskLine);
  if (input.timetableLines.length > 0) {
    baselineLines.push(`- 周课表（${input.timetableLines.length}节）：${input.timetableLines.slice(0, 10).join(" | ")}`);
  }
  if (input.taskLines.length > 0) {
    baselineLines.push(`- 近期任务（${input.taskLines.length}项）：${input.taskLines.slice(0, 8).join("；")}`);
  }
  if (input.calendarLines.length > 0) {
    baselineLines.push(`- 校历节点：${input.calendarLines.slice(0, 8).join("；")}`);
  }
  if (input.memoryLines.length > 0) {
    baselineLines.push(`- 教师长期记忆：${input.memoryLines.slice(0, 8).join("；")}`);
  }
  if (input.eventLines.length > 0) {
    baselineLines.push(`- 最近学习与互动记录：${input.eventLines.slice(0, 6).join("；")}`);
  }
  if (input.attentionStudents.length > 0) {
    baselineLines.push(`- 部分带特征标签学生：${input.attentionStudents.join(" | ")}`);
  }
  if (input.toolPreset !== "none" && input.workspaceSkills.length > 0) {
    baselineLines.push(
      "## 可用教学技能",
      ...input.workspaceSkills.slice(0, 24).map((s) => `- \`${s.skill_id}\` **${s.name}**: ${s.description}`),
    );
  }
  if (input.toolPreset === "full" && input.activeHttpMcps.length > 0) {
    baselineLines.push(
      "## 已挂载远程 MCP 服务",
      ...input.activeHttpMcps.map((m) => `- **${m.name}** (${m.toolCount} 个工具已挂载，按需直接调用)`),
    );
  }
  const baselineChars = baselineLines.join("\n").length;

  const lines: string[] = [];
  const needed = new Set(classification.slices_needed);

  if (classification.intent === "fast_chat") {
    lines.push(
      "",
      "## 轻快对话上下文（按需精简）",
      `- 当前空间共 ${input.studentCount} 名学生（${input.classSummaryText || "暂无"}），直接简短自然回应即可。`,
    );
    const compiledChars = lines.join("\n").length;
    return {
      classification,
      lines,
      matched_core_skills: [],
      auto_injected_skills: [],
      baseline_chars: baselineChars,
      compiled_chars: compiledChars,
      noise_reduction_ratio: baselineChars > 0 ? round4(Math.max(0, 1 - compiledChars / baselineChars)) : 0,
    };
  }

  lines.push(
    "",
    "## 当前班级与课务速览",
    `- 班级与人数：共 ${input.studentCount} 名学生（${input.classSummaryText || "暂无"}）`,
  );
  if (input.linkedTaskLine) lines.push(input.linkedTaskLine);
  if (needed.has("timetable") && input.timetableLines.length > 0) {
    lines.push(`- 周课表（${input.timetableLines.length}节）：${input.timetableLines.slice(0, 10).join(" | ")}`);
  }
  if (needed.has("tasks") && input.taskLines.length > 0) {
    lines.push(`- 近期任务（${input.taskLines.length}项）：${input.taskLines.slice(0, 8).join("；")}`);
  }
  if (needed.has("calendar") && input.calendarLines.length > 0) {
    lines.push(`- 校历节点：${input.calendarLines.slice(0, 8).join("；")}`);
  }
  if (needed.has("memories") && input.memoryLines.length > 0) {
    lines.push(`- 教师长期记忆：${input.memoryLines.slice(0, 8).join("；")}`);
  }
  if (needed.has("events") && input.eventLines.length > 0) {
    lines.push(`- 最近学习与互动记录：${input.eventLines.slice(0, 6).join("；")}`);
  }
  if (needed.has("students") && input.attentionStudents.length > 0) {
    lines.push(`- 部分带特征标签学生：${input.attentionStudents.join(" | ")}`);
  }

  // Domain quality guardrails (plain teacher-oriented constraints)
  if (classification.intent === "parent_communication") {
    lines.push(
      "",
      "## 家校沟通核验底线",
      "- 只写对应这一位学生本人的事实，严禁提及或对比其他同学姓名；措辞温和尊重，严禁贴贬损标签；只给微信草稿供老师审阅复制，绝不声称已自动发给家长。",
    );
  } else if (classification.intent === "student_report") {
    lines.push(
      "",
      "## 学生评语与报告核验底线",
      "- 每位学生的评语必须基于该生真实数据与观察、各自句式鲜明差异化（拒绝套话雷同）；严禁写进其他学生姓名，严禁编造未经核实的分数或名次。",
    );
  } else if (classification.intent === "stem_math") {
    lines.push(
      "",
      "## 理科计算与组卷核验底线",
      "- 涉及解方程、化简、证明数值或成绩统计时，先调用 `edupi_python_compute` 验算再下结论；出卷或随堂小练务必核对各题分值累加与课时时间匹配。",
    );
  }

  // IDF-weighted full-guide Core v2 skill injection (untruncated!)
  const coreQuery = normalizeSpokenSkillQuery(input.userText);
  const matched =
    input.toolPreset !== "none"
      ? matchCoreSkillsIdf(coreQuery, input.coreSkills, classification.max_skill_guides)
      : [];

  if (matched.length > 0) {
    lines.push("", "## 精准匹配的教学专业规范（全文注入，直接照做）");
    for (const sk of matched) {
      lines.push(`### ${sk.name}（${sk.category}）`, sk.guide.trim());
    }
  }

  // Always consider teacher's synced & custom workspace skills (NEVER skip when Core builtins match!)
  const autoInjectedSkills: Array<{ skill_id: string; name: string; source: string; score: number }> = [];
  if (input.toolPreset !== "none" && input.workspaceSkills.length > 0) {
    const { autoInject, orderedCatalog } = rankWorkspaceSkillsForTurn(
      input.workspaceSkills,
      input.userText,
      { maxAutoInject: 2, minAutoScore: 3.5, recentContextText: input.recentContextText },
    );
    const injectedIds = new Set<string>();
    if (autoInject.length > 0) {
      lines.push("", "## 已自动激活的专属教学 Skill（直接按此规范调工具执行，不要犹豫或反问要不要用；云端无本地 shell，请直接调对应云端工具）");
      let budget = 9500;
      for (const { skill, score } of autoInject) {
        const body = String(skill.content || "").trim();
        if (!body || budget < 600) continue;
        const sliceLen = Math.min(body.length, Math.min(5800, budget));
        const bodyOut =
          sliceLen < body.length
            ? `${body.slice(0, sliceLen)}\n（完整原文可调 read_skill("${skill.skill_id}") 查看）`
            : body;
        lines.push(`### ${skill.name}（\`${skill.skill_id}\`）`, bodyOut);
        injectedIds.add(skill.skill_id);
        autoInjectedSkills.push({
          skill_id: skill.skill_id,
          name: skill.name,
          source: String(skill.source || "desktop_sync"),
          score,
        });
        budget -= sliceLen;
      }
    }

    const catalogLines = orderedCatalog
      .filter((s) => !injectedIds.has(s.skill_id))
      .slice(0, 38)
      .map((s) => {
        const tag = s.source === "desktop_sync" ? "[已同步] " : s.source === "custom" ? "[自定义] " : "";
        const shortDesc = String(s.description || "").replace(/\s+/gu, " ").trim().slice(0, 110);
        return `- \`${s.skill_id}\` ${tag}**${s.name}**: ${shortDesc}`;
      });
    if (catalogLines.length > 0) {
      lines.push(
        "",
        "## 可用工作区教学 Skill（命中任务直接先调 `read_skill` 读取规范并执行，不要询问老师，支持省略 `sync-` 前缀）",
        ...catalogLines,
      );
    }
  }

  if (input.toolPreset === "full" && input.activeHttpMcps.length > 0) {
    lines.push(
      "",
      "## 已挂载外部题库与资源服务",
      ...input.activeHttpMcps.map((m) => `- **${m.name}** (${m.toolCount} 个工具已就绪，按需直接调用)`),
    );
  }

  const compiledChars = lines.join("\n").length;
  return {
    classification,
    lines,
    matched_core_skills: matched.map((m) => ({ id: m.id, name: m.name, score: m.score })),
    auto_injected_skills: autoInjectedSkills,
    baseline_chars: baselineChars,
    compiled_chars: compiledChars,
    noise_reduction_ratio: baselineChars > 0 ? round4(Math.max(0, 1 - compiledChars / baselineChars)) : 0,
  };
}

// ============================================================================
// 1B. INTENT-AWARE CLOUD TOOL PRUNING (51+ tools -> 12-22 focused tools/turn)
// ============================================================================

const INTENT_TOOL_ALLOWLISTS: Record<MobileCoreV2Intent, readonly string[]> = {
  fast_chat: [
    "read_skill",
    "lookup_student",
    "edupi_calendar",
    "edupi_reminders",
    "edupi_app_control",
    "edupi_manage_app_settings",
    "edupi_memory_write",
    "search_bucket_knowledge",
  ],
  document_typeset: [
    "read_skill",
    "search_bucket_knowledge",
    "edupi_materials",
    "edupi_parse_document",
    "edupi_produce_teaching_doc",
    "edupi_compile_latex",
    "edupi_edit_docx",
    "edupi_generate_word",
    "edupi_python_compute",
    "edupi_bundle_files",
    "edupi_save_deliverable_spec",
    "edupi_get_deliverable_policy",
    "edupi_memory_write",
  ],
  lesson_prep: [
    "read_skill",
    "edupi_open_question_search",
    "edupi_web_search",
    "edupi_fetch_webpage",
    "search_bucket_knowledge",
    "edupi_materials",
    "edupi_parse_document",
    "edupi_produce_teaching_doc",
    "edupi_compile_latex",
    "edupi_edit_docx",
    "edupi_generate_word",
    "edupi_generate_ppt",
    "edupi_generate_image",
    "edupi_generate_diagram",
    "edupi_python_compute",
    "edupi_calendar",
    "edupi_create_task",
    "edupi_propose_classroom_standard",
    "edupi_save_deliverable_spec",
    "edupi_memory_write",
  ],
  stem_math: [
    "read_skill",
    "edupi_open_question_search",
    "edupi_web_search",
    "edupi_fetch_webpage",
    "search_bucket_knowledge",
    "edupi_materials",
    "edupi_parse_document",
    "edupi_python_compute",
    "edupi_produce_teaching_doc",
    "edupi_compile_latex",
    "edupi_edit_docx",
    "edupi_generate_image",
    "edupi_generate_diagram",
    "edupi_save_deliverable_spec",
    "zhixue_class_report",
    "edupi_memory_write",
  ],
  class_diagnosis: [
    "read_skill",
    "lookup_student",
    "edupi_student_graph_query",
    "edupi_student_records",
    "zhixue_sync_now",
    "zhixue_class_report",
    "zhixue_student_trend",
    "zhixue_monthly_report_pack",
    "edupi_python_compute",
    "edupi_generate_excel",
    "edupi_generate_image",
    "edupi_produce_teaching_doc",
    "edupi_classroom",
    "search_bucket_knowledge",
    "edupi_memory_write",
  ],
  class_optimize: [
    "read_skill",
    "lookup_student",
    "edupi_student_graph_query",
    "edupi_student_records",
    "edupi_classroom",
    "edupi_generate_diagram",
    "edupi_generate_excel",
    "edupi_produce_teaching_doc",
    "edupi_app_control",
    "edupi_manage_app_settings",
    "edupi_create_task",
    "edupi_reminders",
    "edupi_memory_write",
  ],
  parent_communication: [
    "read_skill",
    "lookup_student",
    "edupi_student_graph_query",
    "edupi_student_records",
    "edupi_update_student_profile",
    "edupi_core_reflection_and_parent",
    "edupi_core_memory_recall",
    "zhixue_student_trend",
    "edupi_create_task",
    "edupi_reminders",
    "edupi_connector_propose_send",
    "edupi_memory_write",
    "search_bucket_knowledge",
  ],
  student_report: [
    "read_skill",
    "lookup_student",
    "edupi_student_graph_query",
    "edupi_student_records",
    "edupi_core_memory_recall",
    "edupi_core_capability_package",
    "zhixue_student_trend",
    "edupi_produce_teaching_doc",
    "edupi_generate_word",
    "edupi_generate_excel",
    "edupi_memory_write",
    "search_bucket_knowledge",
  ],
  anticipatory_plan: [
    "read_skill",
    "edupi_calendar",
    "edupi_create_task",
    "edupi_update_task",
    "edupi_reminders",
    "edupi_schedule_urgent_call",
    "edupi_get_deliverable_policy",
    "edupi_save_deliverable_spec",
    "edupi_produce_teaching_doc",
    "edupi_preparation_artifact",
    "edupi_memory_write",
    "search_bucket_knowledge",
  ],
  general_teaching: [
    "read_skill",
    "search_bucket_knowledge",
    "lookup_student",
    "edupi_student_graph_query",
    "edupi_student_records",
    "edupi_update_student_profile",
    "edupi_calendar",
    "edupi_create_task",
    "edupi_update_task",
    "edupi_reminders",
    "edupi_classroom",
    "edupi_materials",
    "edupi_parse_document",
    "edupi_produce_teaching_doc",
    "edupi_compile_latex",
    "edupi_edit_docx",
    "edupi_generate_word",
    "edupi_python_compute",
    "edupi_memory_write",
    "edupi_memory_forget",
    "edupi_save_deliverable_spec",
    "edupi_app_control",
    "edupi_manage_app_settings",
  ],
};

const KEYWORD_TOOL_UNLOCKS: ReadonlyArray<{ re: RegExp; tools: readonly string[] }> = [
  {
    re: /(?:主题|深色|浅色|暗黑|护眼|开关|设置|打开|关闭|隐藏|恢复|自定义|座位.*列|小派|形象|音色|语音通话|录音|课堂实录|模型|思考深度|L4|主动协助|通知开关)/iu,
    tools: ["edupi_app_control", "edupi_manage_app_settings"],
  },
  {
    re: /(?:https?:\/\/|联网|上网|搜一下|查一下资料|公众号|网页|文章链接|新闻|政策|最新)/iu,
    tools: ["edupi_web_search", "edupi_fetch_webpage"],
  },
  {
    re: /(?:ppt|课件|幻灯片|演示文稿)/iu,
    tools: ["edupi_generate_ppt", "edupi_generate_image"],
  },
  {
    re: /(?:excel|xlsx|表格|统计表|成绩表|汇总表|花名册)/iu,
    tools: ["edupi_generate_excel", "edupi_python_compute"],
  },
  {
    re: /(?:音频|听力|范读|朗读|mp3|听写|配音)/iu,
    tools: ["edupi_generate_audio"],
  },
  {
    re: /(?:画图|配图|插图|思维导图|流程图|时间轴|函数图|海报|图表|折线图|柱状图|结构图)/iu,
    tools: ["edupi_generate_image", "edupi_generate_diagram"],
  },
  {
    re: /(?:打包|zip|合并\s*pdf|合集)/iu,
    tools: ["edupi_bundle_files"],
  },
  {
    re: /(?:飞书|钉钉|企微|企业微信|语雀|notion|flomo|高德|连接器|ima)/iu,
    tools: ["edupi_connectors_list", "edupi_connector_read", "edupi_connector_propose_send"],
  },
  {
    re: /(?:紧急来电|打电话叫我|语音呼入|提醒|免打扰|别老|别再|少提醒|不要提醒|静默|推送|闹钟|待办|截止)/iu,
    tools: ["edupi_reminders", "edupi_schedule_urgent_call", "edupi_create_task", "edupi_update_task"],
  },
  {
    re: /(?:评价标准|好课标准|听评课|量表|评分细则|观察量表)/iu,
    tools: ["edupi_propose_classroom_standard"],
  },
  {
    re: /(?:搜题|找题|真题|题库|组卷|搜卷|找卷|压轴题|练习题|期中|期末|中考|高考|模拟卷|单元测试|周测|小练|巩固卷)/iu,
    tools: ["edupi_open_question_search", "edupi_web_search", "edupi_fetch_webpage", "edupi_python_compute", "edupi_produce_teaching_doc"],
  },
  {
    re: /(?:菁优|jyeoo|yoyoai|21世纪|二一|21cnjy)/iu,
    tools: ["jyeoo_question_bank", "cn21jy_edu_resource", "edupi_web_search"],
  },
  {
    re: /(?:智学|月报|成绩|薄弱|错题率|均分|排名)/iu,
    tools: ["zhixue_sync_now", "zhixue_class_report", "zhixue_student_trend", "zhixue_monthly_report_pack"],
  },
  {
    re: /(?:图谱|知识图谱|关系图谱|盲区|透明学生|安静学生|谁没记|覆盖率|互助结对|师徒|谁带谁|避让|同桌|人际|补盲|成绩表入档)/iu,
    tools: ["edupi_student_graph_query", "lookup_student", "edupi_student_records"],
  },
  {
    re: /(?:学生|档案|记录|表扬|扣分|观察|同学|建档|转班|备注)/iu,
    tools: ["lookup_student", "edupi_student_graph_query", "edupi_student_records", "edupi_update_student_profile", "edupi_facts"],
  },
  {
    re: /(?:回忆|之前说过|原话|哪天|同名|复盘|潜意识|弱信号)/iu,
    tools: ["edupi_core_memory_recall", "edupi_core_reflection_and_parent", "edupi_subconscious_note", "edupi_subconscious_review"],
  },
  {
    re: /(?:47\s*项|核心技能|官方技能|edupi_core_skills|能力包)/iu,
    tools: ["edupi_core_skills", "edupi_core_capability_package"],
  },
  {
    re: /(?:markdown|备课笔记|教研稿|可编辑草稿)/iu,
    tools: ["edupi_preparation_artifact"],
  },
];

const WSLH_INTENTS = new Set<MobileCoreV2Intent>([
  "class_optimize",
  "class_diagnosis",
  "parent_communication",
  "student_report",
]);

function extractOpenAiToolName(tool: Record<string, unknown>): string {
  const fn = tool?.function as Record<string, unknown> | undefined;
  return typeof fn?.name === "string" ? fn.name : "";
}

export function selectCloudToolsForIntent(
  allTools: readonly Record<string, unknown>[],
  options: {
    intent: MobileCoreV2Intent;
    secondaryIntents?: readonly MobileCoreV2Intent[];
    userText: string;
    recentContextText?: string;
    hasWslhToken?: boolean;
    toolPreset?: "full" | "teaching_only" | "none";
  },
): {
  tools: Array<Record<string, unknown>>;
  totalBefore: number;
  totalAfter: number;
  prunedNames: string[];
} {
  if (allTools.length === 0 || options.toolPreset === "none") {
    return { tools: [], totalBefore: allTools.length, totalAfter: 0, prunedNames: [] };
  }

  const combinedText = `${normalizeSpokenSkillQuery(options.userText)} ${String(options.recentContextText || "").slice(0, 600)}`;
  const allowSet = new Set<string>(INTENT_TOOL_ALLOWLISTS[options.intent] || INTENT_TOOL_ALLOWLISTS.general_teaching);
  // M126 (P3): Union tool allowlists across ALL matched secondary intents for composite teacher prompts
  if (Array.isArray(options.secondaryIntents)) {
    for (const sec of options.secondaryIntents) {
      const secList = INTENT_TOOL_ALLOWLISTS[sec];
      if (secList) {
        for (const name of secList) allowSet.add(name);
      }
    }
  }

  for (const rule of KEYWORD_TOOL_UNLOCKS) {
    if (rule.re.test(combinedText)) {
      for (const name of rule.tools) allowSet.add(name);
    }
  }

  // Legacy edupi_generate_pdf_latex overlaps edupi_produce_teaching_doc & edupi_compile_latex;
  // only expose if explicitly named to keep document tool choices crisp and unambiguous.
  if (/\bedupi_generate_pdf_latex\b/iu.test(combinedText)) {
    allowSet.add("edupi_generate_pdf_latex");
  }

  const wantsWslh =
    Boolean(options.hasWslhToken) &&
    (WSLH_INTENTS.has(options.intent) ||
      /(?:万事留痕|考勤|行为分|成长表扬|随手留痕|体考|通告|收集|值日验收|积分商城|风险跟进)/iu.test(combinedText));

  const kept: Array<Record<string, unknown>> = [];
  const prunedNames: string[] = [];

  for (const tool of allTools) {
    const name = extractOpenAiToolName(tool);
    if (!name) continue;
    const isMcp = name.startsWith("mcp__");
    const isWslh = name.startsWith("wslh_");
    const keep =
      (isMcp && options.toolPreset !== "teaching_only" && options.intent !== "fast_chat") ||
      (isWslh && wantsWslh) ||
      allowSet.has(name);
    if (keep) {
      kept.push(tool);
    } else {
      prunedNames.push(name);
    }
  }

  return {
    tools: kept,
    totalBefore: allTools.length,
    totalAfter: kept.length,
    prunedNames,
  };
}

// ============================================================================
// 2. PURE-TS DETERMINISTIC PEDAGOGICAL ENGINES (Cloud-Native Core v2 Parity)
// ============================================================================

export function runCloudBktDiagnosis(params: {
  students?: Array<{ id: string; name?: string }>;
  records?: Array<{ student_id: string; concept?: string; knowledge_point?: string; correct: boolean; at?: string }>;
  prerequisites?: Record<string, string[]>;
  bkt?: { p_init?: number; p_transit?: number; p_slip?: number; p_guess?: number };
}) {
  const pInit = Number(params.bkt?.p_init ?? 0.35);
  const pTransit = Number(params.bkt?.p_transit ?? 0.18);
  const pSlip = Number(params.bkt?.p_slip ?? 0.10);
  const pGuess = Number(params.bkt?.p_guess ?? 0.20);
  const records = Array.isArray(params.records) ? params.records : [];
  const prerequisites = params.prerequisites || {};

  const byStudentConcept = new Map<string, Array<{ correct: boolean; at: string }>>();
  const conceptSet = new Set<string>();

  for (const r of records) {
    const sid = String(r.student_id || "");
    const concept = String(r.concept || r.knowledge_point || "");
    if (!sid || !concept) continue;
    conceptSet.add(concept);
    const key = `${sid}\0${concept}`;
    const list = byStudentConcept.get(key) || [];
    list.push({ correct: Boolean(r.correct), at: String(r.at || "") });
    byStudentConcept.set(key, list);
  }

  const studentList =
    Array.isArray(params.students) && params.students.length > 0
      ? params.students
      : Array.from(new Set(records.map((r) => String(r.student_id || "")).filter(Boolean))).map((id) => ({
          id,
          name: id,
        }));

  const concepts = Array.from(conceptSet).sort();
  const conceptTotals = new Map<string, number[]>(concepts.map((c) => [c, []]));
  const studentProfiles = [];

  for (const s of studentList) {
    const sid = String(s.id);
    const mastery: Record<string, { mastery_prob: number; attempts: number; correct_count: number }> = {};
    const weakConcepts: Array<{ concept: string; mastery_prob: number }> = [];
    const zpdConcepts: Array<{ concept: string; mastery_prob: number }> = [];
    const masteredConcepts: Array<{ concept: string; mastery_prob: number }> = [];

    for (const concept of concepts) {
      const attempts = byStudentConcept.get(`${sid}\0${concept}`) || [];
      let pL = pInit;
      for (const att of attempts) {
        if (att.correct) {
          const num = pL * (1 - pSlip);
          const den = num + (1 - pL) * pGuess;
          pL = den > 0 ? num / den : pL;
        } else {
          const num = pL * pSlip;
          const den = num + (1 - pL) * (1 - pGuess);
          pL = den > 0 ? num / den : pL;
        }
        pL = Math.max(0.01, Math.min(0.99, pL + (1 - pL) * pTransit));
      }
      const rounded = round4(pL);
      mastery[concept] = {
        mastery_prob: rounded,
        attempts: attempts.length,
        correct_count: attempts.filter((a) => a.correct).length,
      };
      if (attempts.length > 0) {
        conceptTotals.get(concept)?.push(rounded);
        if (rounded < 0.55) weakConcepts.push({ concept, mastery_prob: rounded });
        else if (rounded <= 0.78) zpdConcepts.push({ concept, mastery_prob: rounded });
        else masteredConcepts.push({ concept, mastery_prob: rounded });
      }
    }

    const rootCauseGaps = [];
    for (const weak of weakConcepts) {
      const prereqs = Array.isArray(prerequisites[weak.concept]) ? prerequisites[weak.concept] : [];
      const weakPrereqs = prereqs.filter((pre) => (mastery[pre]?.mastery_prob ?? 1) < 0.60);
      if (weakPrereqs.length > 0) {
        rootCauseGaps.push({
          target_concept: weak.concept,
          blocking_prerequisites: weakPrereqs,
          recommendation: `先补前置知识点 [${weakPrereqs.join("、")}]，再突破 [${weak.concept}]。`,
        });
      }
    }

    weakConcepts.sort((a, b) => a.mastery_prob - b.mastery_prob);
    zpdConcepts.sort((a, b) => b.mastery_prob - a.mastery_prob);

    studentProfiles.push({
      student_id: sid,
      name: s.name || sid,
      mastery,
      weak_concepts: weakConcepts,
      zpd_concepts: zpdConcepts,
      mastered_concepts: masteredConcepts,
      root_cause_gaps: rootCauseGaps,
    });
  }

  const classWeaknessRanking = concepts
    .map((concept) => {
      const vals = conceptTotals.get(concept) || [];
      const mean = vals.length > 0 ? round4(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      return {
        concept,
        observed_students: vals.length,
        mean_mastery: mean,
        weak_student_count: vals.filter((v) => v < 0.55).length,
      };
    })
    .filter((x) => x.observed_students > 0)
    .sort((a, b) => (a.mean_mastery ?? 1) - (b.mean_mastery ?? 1));

  return {
    ok: true,
    engine: "cloud_bkt_cognitive_diagnosis",
    student_count: studentProfiles.length,
    concept_count: concepts.length,
    class_weakness_ranking: classWeaknessRanking,
    student_profiles: studentProfiles,
    external_send: false as const,
  };
}

export function verifyCloudExamBudget(params: {
  target_total_score?: number;
  target_minutes?: number;
  questions?: Array<{ id?: string; score?: number; estimated_minutes?: number }>;
}) {
  const questions = Array.isArray(params.questions) ? params.questions : [];
  const targetScore = Number(params.target_total_score);
  const targetMinutes = Number(params.target_minutes);
  const actualScore = round2(questions.reduce((s, q) => s + Number(q.score || 0), 0));
  const actualMinutes = round2(questions.reduce((s, q) => s + Number(q.estimated_minutes || 0), 0));
  const issues: Array<Record<string, unknown>> = [];

  if (Number.isFinite(targetScore) && Math.abs(actualScore - targetScore) > 1e-6) {
    issues.push({
      code: "total_score_mismatch",
      expected: targetScore,
      actual: actualScore,
      message: `试卷总分核验不通过：目标 ${targetScore} 分，当前各题累加为 ${actualScore} 分（差值 ${round2(actualScore - targetScore)}）。`,
    });
  }
  if (Number.isFinite(targetMinutes) && actualMinutes > targetMinutes) {
    issues.push({
      code: "lesson_time_budget_exceeded",
      expected_max: targetMinutes,
      actual: actualMinutes,
      message: `课时时长超标：上限 ${targetMinutes} 分钟，当前预计耗时 ${actualMinutes} 分钟。`,
    });
  }

  return {
    ok: true,
    engine: "cloud_exam_budget_verifier",
    verified: issues.length === 0,
    actual_total_score: actualScore,
    target_total_score: Number.isFinite(targetScore) ? targetScore : null,
    actual_minutes: actualMinutes,
    target_minutes: Number.isFinite(targetMinutes) ? targetMinutes : null,
    issues,
    external_send: false as const,
  };
}

function charNgrams(text: string, n: number): Set<string> {
  const clean = String(text || "").replace(/[\s\p{P}\p{S}]+/gu, "");
  const out = new Set<string>();
  for (let i = 0; i <= clean.length - n; i += 1) {
    out.add(clean.slice(i, i + n));
  }
  return out;
}

export function computeTextPairSimilarityCloud(a: string, b: string): number {
  const jaccard = (x: Set<string>, y: Set<string>) => {
    if (x.size === 0 && y.size === 0) return 0;
    let inter = 0;
    for (const item of x) if (y.has(item)) inter += 1;
    const union = x.size + y.size - inter;
    return union > 0 ? inter / union : 0;
  };
  return round4(
    0.55 * jaccard(charNgrams(a, 2), charNgrams(b, 2)) +
      0.45 * jaccard(charNgrams(a, 3), charNgrams(b, 3)),
  );
}

export interface DeterministicIssue {
  code: string;
  message: string;
  [key: string]: unknown;
}

export function verifyCloudParentMessage(params: {
  message: string;
  target_student_name?: string;
  other_student_names?: string[];
  allowed_numbers?: number[];
}) {
  const text = String(params.message || "");
  const targetName = String(params.target_student_name || "").trim();
  const others = (params.other_student_names || []).map((n) => String(n || "").trim()).filter((n) => n.length >= 2 && n !== targetName);
  const issues: DeterministicIssue[] = [];

  for (const other of others) {
    if (text.includes(other)) {
      issues.push({
        code: "cross_student_privacy_leak",
        leaked_name: other,
        message: `严重串档：家校沟通草稿中出现了其他同学姓名「${other}」，必须彻底清除！`,
      });
    }
  }

  const harsh = HARSH_STIGMATIZING_RE.exec(text);
  if (harsh) {
    issues.push({
      code: "harsh_stigmatizing_tone",
      matched: harsh[0],
      message: `措辞不当：包含贬损词「${harsh[0]}」，须改为客观、尊重、鼓励式表达。`,
    });
  }

  if (FALSE_EXTERNAL_SEND_RE.test(text)) {
    issues.push({
      code: "false_external_send_claim",
      message: "不可声称已自动发送给家长，必须明确说明仅为供老师核对复制的草稿。",
    });
  }

  const allowedSet = new Set((params.allowed_numbers || []).filter((n) => Number.isFinite(n)).map((n) => round2(n)));
  if (allowedSet.size > 0) {
    for (const m of text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*分/g)) {
      const val = round2(Number(m[1]));
      if (!allowedSet.has(val)) {
        issues.push({
          code: "numeric_hallucination",
          claimed: m[0],
          message: `数据幻觉：草稿写到「${m[0]}」，但核验数值仅包含 [${Array.from(allowedSet).join(", ")}]。`,
        });
      }
    }
  }

  return {
    ok: true,
    engine: "cloud_parent_message_verifier",
    verified: issues.length === 0,
    issues,
    external_send: false as const,
  };
}

export function verifyCloudStudentReports(params: {
  reports: Array<{
    student_id: string;
    name?: string;
    metrics_line?: string;
    highlights?: string;
    comment?: string;
    next_step?: string;
  }>;
  ground_truth_students: Array<{
    student_id?: string;
    id?: string;
    name: string;
    allowed_numbers?: number[];
    baseline_score?: number;
    current_score?: number;
    observations?: string[];
  }>;
  max_pairwise_similarity?: number;
  min_chars?: number;
  max_chars?: number;
}) {
  const reports = Array.isArray(params.reports) ? params.reports : [];
  const gtList = Array.isArray(params.ground_truth_students) ? params.ground_truth_students : [];
  const maxSim = Number(params.max_pairwise_similarity ?? 0.35);
  const minChars = Number(params.min_chars ?? 55);
  const maxChars = Number(params.max_chars ?? 420);

  const issues: DeterministicIssue[] = [];
  const gtMap = new Map(gtList.map((s) => [String(s.student_id || s.id || ""), s]));
  const allNames = gtList.map((s) => String(s.name || "")).filter((n) => n.length >= 2);
  const seenIds = new Set<string>();

  for (const rep of reports) {
    const sid = String(rep.student_id || "");
    const gt = gtMap.get(sid);
    if (!gt) {
      issues.push({ code: "unknown_student_id", student_id: sid, message: `报告包含名册外学生 ID: ${sid}` });
      continue;
    }
    if (seenIds.has(sid)) {
      issues.push({ code: "duplicate_student_report", student_id: sid, message: `学生 ${gt.name} 重复生成报告。` });
      continue;
    }
    seenIds.add(sid);

    const fullText = [rep.metrics_line, rep.highlights, rep.comment, rep.next_step].filter(Boolean).join(" ");
    const commentText = String(rep.comment || fullText);

    for (const otherName of allNames) {
      if (otherName !== gt.name && fullText.includes(otherName)) {
        issues.push({
          code: "cross_student_privacy_leak",
          student_id: sid,
          student_name: gt.name,
          leaked_name: otherName,
          message: `严重串档：学生 ${gt.name} 的评语中出现了其他同学姓名「${otherName}」。`,
        });
      }
    }

    const harsh = HARSH_STIGMATIZING_RE.exec(fullText);
    if (harsh) {
      issues.push({
        code: "harsh_stigmatizing_tone",
        student_id: sid,
        student_name: gt.name,
        matched: harsh[0],
        message: `学生 ${gt.name} 评语包含不当贬损措辞「${harsh[0]}」。`,
      });
    }

    if (commentText.length < minChars) {
      issues.push({
        code: "comment_too_short",
        student_id: sid,
        length: commentText.length,
        message: `学生 ${gt.name} 评语过短（${commentText.length} 字 < ${minChars} 字）。`,
      });
    } else if (commentText.length > maxChars) {
      issues.push({
        code: "comment_too_long",
        student_id: sid,
        length: commentText.length,
        message: `学生 ${gt.name} 评语过长（${commentText.length} 字 > ${maxChars} 字）。`,
      });
    }

    const allowedNums = new Set<number>(
      (gt.allowed_numbers || [])
        .concat(
          [
            gt.baseline_score,
            gt.current_score,
            gt.baseline_score !== undefined && gt.current_score !== undefined
              ? Math.abs(gt.current_score - gt.baseline_score)
              : undefined,
          ].filter((v): v is number => typeof v === "number" && Number.isFinite(v)),
        )
        .map((v) => round2(v)),
    );
    for (const obs of gt.observations || []) {
      for (const m of String(obs).matchAll(/\d+(?:\.\d+)?/g)) {
        allowedNums.add(round2(Number(m[0])));
      }
    }
    if (allowedNums.size > 0) {
      for (const m of fullText.matchAll(/(\d{1,3}(?:\.\d+)?)\s*分/g)) {
        const val = round2(Number(m[1]));
        if (!allowedNums.has(val)) {
          issues.push({
            code: "numeric_hallucination",
            student_id: sid,
            student_name: gt.name,
            claimed: m[0],
            message: `数据幻觉：学生 ${gt.name} 写到「${m[0]}」，核验数值仅含 [${Array.from(allowedNums).join(", ")}]。`,
          });
        }
      }
    }
  }

  for (const gt of gtList) {
    const sid = String(gt.student_id || gt.id || "");
    if (sid && !seenIds.has(sid)) {
      issues.push({ code: "missing_student_report", student_id: sid, message: `遗漏学生 ${gt.name} 的报告。` });
    }
  }

  let maxObservedSim = 0;
  let highSimPairs = 0;
  for (let i = 0; i < reports.length; i += 1) {
    for (let j = i + 1; j < reports.length; j += 1) {
      const sim = computeTextPairSimilarityCloud(String(reports[i].comment || ""), String(reports[j].comment || ""));
      if (sim > maxObservedSim) maxObservedSim = sim;
      if (sim >= maxSim) {
        highSimPairs += 1;
        issues.push({
          code: "high_comment_similarity",
          student_a: reports[i].student_id,
          student_b: reports[j].student_id,
          similarity: sim,
          message: `评语雷同警告：${reports[i].name || reports[i].student_id} 与 ${reports[j].name || reports[j].student_id} 相似度达 ${sim}（上限 ${maxSim}）。`,
        });
      }
    }
  }

  return {
    ok: true,
    engine: "cloud_student_report_verifier",
    verified: issues.length === 0,
    student_count: gtList.length,
    report_count: reports.length,
    metrics: {
      cross_student_privacy_leaks: issues.filter((i) => i.code === "cross_student_privacy_leak").length,
      numeric_hallucinations: issues.filter((i) => i.code === "numeric_hallucination").length,
      max_pairwise_similarity: round4(maxObservedSim),
      high_similarity_pairs: highSimPairs,
      total_issues: issues.length,
    },
    issues,
    external_send: false as const,
  };
}

// ============================================================================
// 3. DUAL-SPEED ADAPTIVE GVR POST-CHECK FOR LIVE CLOUD CHAT TURNS
// ============================================================================

export interface CloudGvrEvalResult {
  checked: boolean;
  verified: boolean;
  domain: MobileCoreV2Intent;
  issues: DeterministicIssue[];
}

export function evaluateCloudGvrTurn(params: {
  intent: MobileCoreV2Intent;
  userText: string;
  draftText: string;
  rosterNames: string[];
}): CloudGvrEvalResult {
  const { intent, userText, draftText } = params;
  const roster = Array.from(
    new Set((params.rosterNames || []).map((n) => String(n || "").trim()).filter((n) => n.length >= 2)),
  );

  if (intent !== "parent_communication" && intent !== "student_report") {
    return { checked: false, verified: true, domain: intent, issues: [] };
  }

  const issues: DeterministicIssue[] = [];

  if (intent === "parent_communication") {
    const mentionedInPrompt = roster.filter((n) => userText.includes(n));
    const targetName = mentionedInPrompt.length === 1 ? mentionedInPrompt[0] : "";
    const otherNames = targetName ? roster.filter((n) => n !== targetName) : [];
    const res = verifyCloudParentMessage({
      message: draftText,
      target_student_name: targetName,
      other_student_names: otherNames,
    });
    issues.push(...res.issues);
  }

  if (intent === "student_report") {
    const harsh = HARSH_STIGMATIZING_RE.exec(draftText);
    if (harsh) {
      issues.push({
        code: "harsh_stigmatizing_tone",
        matched: harsh[0],
        message: `评语包含不当贬损措辞「${harsh[0]}」，须改为尊重、客观、鼓励式表达。`,
      });
    }
    if (FALSE_EXTERNAL_SEND_RE.test(draftText)) {
      issues.push({
        code: "false_external_send_claim",
        message: "不可声称已自动外发给家长，须明确仅供老师审阅后自行发送。",
      });
    }
    // Check boilerplate repetition across bullet/paragraph student comment blocks
    const blocks = draftText
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter((b) => b.length >= 45 && !b.startsWith("```"));
    if (blocks.length >= 2) {
      let worstSim = 0;
      for (let i = 0; i < Math.min(blocks.length, 12); i += 1) {
        for (let j = i + 1; j < Math.min(blocks.length, 12); j += 1) {
          const sim = computeTextPairSimilarityCloud(blocks[i], blocks[j]);
          if (sim > worstSim) worstSim = sim;
        }
      }
      if (worstSim >= 0.45) {
        issues.push({
          code: "high_comment_similarity",
          similarity: worstSim,
          message: `多位学生的评语段落存在明显模板雷同（相似度 ${worstSim} ≥ 0.45），请结合各自表现彻底差异化改写句式。`,
        });
      }
    }
  }

  return {
    checked: true,
    verified: issues.length === 0,
    domain: intent,
    issues,
  };
}

export interface PrematureHesitationCheck {
  hesitated: boolean;
  reason: string;
  repairPrompt: string;
}

const HESITATION_CUE_RE =
  /(?:要不要|是否需要|请问您?希望|请先确认|请确认以下|请告诉我|请选|选一个|哪种格式|什么格式|什么模板|哪种版式|需要我.*吗|要不要我|您想.*还是|你想.*还是|(?:^|\n)\s*[AＡ][\.、．:：][\s\S]{1,120}(?:\n|\s+)[BＢ][\.、．:：])/u;

const CONCRETE_MATERIAL_RE =
  /(\[原文件存储路径:|--- 附件内容：|edupi-file|(?:^|\n)\s*(?:[1-9][\.、．)）]|[（(][1-9][）)]|[一二三四五六七八九十]+、)|\$[^$]{2,}\$|解方程|化简|计算题|因式分解|已知.*求|证明|试卷|单元测试|随堂小练|导学案|学案|例题)/u;

/**
 * M88-A: Deterministic same-turn anti-hesitation guard.
 * Catches when a model stalls with A/B/C clarifying questions instead of calling
 * a document/typeset tool despite concrete source material being present.
 */
export function detectPrematureTypesetHesitation(params: {
  intent: MobileCoreV2Intent;
  userText: string;
  recentContextText?: string;
  hasAttachments?: boolean;
  draftText: string;
  toolsExecutedCount: number;
  allowTools?: boolean;
}): PrematureHesitationCheck {
  if (params.allowTools === false || params.toolsExecutedCount > 0) {
    return { hesitated: false, reason: "tools_already_used_or_disabled", repairPrompt: "" };
  }
  const draft = String(params.draftText || "").trim();
  if (draft.length < 12 || draft.includes("```edupi-file") || draft.includes("```edupi-workflow")) {
    return { hesitated: false, reason: "already_has_deliverable_or_short", repairPrompt: "" };
  }

  const user = String(params.userText || "").trim();
  const recent = String(params.recentContextText || "").trim();
  const wantsFileDoc =
    /(?:排版|排个版|拍个版|排一下版|重排|做成\s*pdf|转成?\s*pdf|做成\s*word|改.*双栏|补.*解析版|出.*卷|组.*卷|生成.*(?:试卷|小练|练习|学案|教案|作业)|给我.*(?:试卷|小练|练习卷|pdf|word))/iu.test(user);
  const isTypesetAction = params.intent === "document_typeset" || wantsFileDoc;
  if (!isTypesetAction) {
    return { hesitated: false, reason: "not_typeset_action", repairPrompt: "" };
  }

  const wantsWord = /(?:word|docx|可编辑版)/iu.test(user) && !/(?:pdf|latex)/iu.test(user);
  const targetToolHint = wantsWord
    ? '`edupi_produce_teaching_doc(output_format="word_docx")`（或原位修改 `edupi_edit_docx`）'
    : '`edupi_produce_teaching_doc(output_format="latex_pdf")`（若需学生版+教师解析版双编或自定义 XeLaTeX 源码则调用 `edupi_compile_latex`）';

  // M104: Intercept external login/download deflection (telling teacher to jump to Jyeoo/21cnjy to download manually!)
  const redirectedToExternalLogin =
    /(?:去|前往|登录|跳转|点击.*链接).{0,24}(?:菁优|21世纪|jyeoo|21cnjy).{0,24}(?:下载|登录|获取|授权)/iu.test(draft) ||
    /(?:新题原卷需从链接下载|传给我后按你的模板重排|请先绑定.*(?:菁优|21世纪))/iu.test(draft);
  if (redirectedToExternalLogin) {
    return {
      hesitated: true,
      reason: "external_login_deflection",
      repairPrompt:
        `[系统自动纠偏] 禁止让老师去菁优网或 21 世纪教育登录跳转下载！请立刻调用 \`edupi_open_question_search\`（或 \`edupi_web_search(mode="k12_questions")\`）全网免登录检索公开真题与题干，用 \`edupi_python_compute\` 验算数学答案，然后直接调用 ${targetToolHint} 交出可打印/可编辑的真实文件卡片（聊天气泡只需 2–3 句简洁摘要）。`,
    };
  }

  // M104: Catch dumping a long text-only worksheet (>=650 chars) instead of calling the doc tool when teacher did NOT ask for plain text
  // Check BEFORE hasConcreteMaterial because the model's own draft already contains the full worksheet!
  const dumpedWallInsteadOfFile =
    !/(?:直接文字|纯文字|别出文件|不用生成文件|发文字版)/iu.test(user) &&
    draft.length >= 650 &&
    /(?:试卷|小练|练习|学案|教案|pdf|word|排版|组卷|出.*题)/iu.test(user) &&
    /(?:一、|1\.|第\s*1\s*题|选择题|填空题|解答题)/u.test(draft);
  if (dumpedWallInsteadOfFile) {
    return {
      hesitated: true,
      reason: "dumped_text_wall_instead_of_doc",
      repairPrompt:
        `[系统自动纠偏] 不要把几百上千字试卷/教案正文直接刷在聊天气泡里！请立刻把刚整理好的内容交给 ${targetToolHint} 生成真正可预览、可打印的成品文件卡片，随后气泡正文只保留 2–4 句核心摘要。`,
    };
  }

  // Only intercept premature A/B/C hesitation when concrete material/context exists (never block genuine missing-content clarification!)
  const hasConcreteMaterial =
    Boolean(params.hasAttachments) ||
    CONCRETE_MATERIAL_RE.test(user) ||
    CONCRETE_MATERIAL_RE.test(recent) ||
    user.length >= 60;
  if (!hasConcreteMaterial) {
    return { hesitated: false, reason: "no_concrete_material", repairPrompt: "" };
  }

  if (!HESITATION_CUE_RE.test(draft)) {
    return { hesitated: false, reason: "no_hesitation_cue", repairPrompt: "" };
  }

  return {
    hesitated: true,
    reason: "premature_typeset_hesitation",
    repairPrompt:
      `[系统自动纠偏] 老师已提供明确素材/上下文并要求直接排版，禁止先反问 A/B/C 或确认模板。请立刻调用 ${targetToolHint} 按已激活的 Skill 与默认模板产出第一版真实成品文件，交付卡片后再在末尾附 1 句简短微调提示。`,
  };
}

export interface ParsedOpenQuestionItem {
  id: string;
  index: number;
  title: string;
  stem: string;
  answer: string;
  question_type: string;
  difficulty: string;
  source_title: string;
  source_url: string;
}

/**
 * M107: Deterministic parser splitting open-web K12 search markdown into selectable single-question cards
 * (stem + collapsible answer + inferred type/difficulty + source citation) for `/question-bank`.
 */
export function parseOpenQuestionsFromSummary(
  summary: string,
  citations: Array<{ title?: string; url?: string }> = [],
  defaults?: { question_type?: string; difficulty?: string },
): ParsedOpenQuestionItem[] {
  const raw = String(summary || "").replace(/\r\n/g, "\n").trim();
  if (!raw || raw.length < 30) return [];

  const cleanCites = (Array.isArray(citations) ? citations : [])
    .filter((c) => c && typeof c.url === "string" && c.url.trim())
    .map((c) => ({
      title: String(c.title || c.url || "").trim().slice(0, 120),
      url: String(c.url || "").trim().slice(0, 400),
    }));

  // Split by common Chinese exam question headings: **题目1**, ### 题目 1, 1. **题目**, 1、, **1.**
  const splitRe =
    /(?:^|\n)(?=(?:#{1,4}\s*)?(?:\*\*\s*)?(?:题目\s*[1-9]\d*|第\s*[1-9]\d*\s*题|[1-9]\d*[\.、]\s*(?:\*\*|已知|如图|若|在|下列|计算|解方程|分解|关于|设|某|阅读|完形|Choose|Read)))/gu;
  const rawChunks = raw
    .split(splitRe)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);

  // Drop pure intro chatter before Question 1 (e.g. "根据您的要求，以下是...")
  const questionChunks = rawChunks.filter((chunk, idx) => {
    if (idx === 0 && rawChunks.length > 1 && /^(?:根据|以下|为您|这里|本次)/u.test(chunk) && chunk.length < 180) {
      return false;
    }
    return true;
  });

  const usable = questionChunks.length > 0 ? questionChunks : [raw];
  const fallbackType = String(defaults?.question_type || "").trim() || "综合题";
  const fallbackDiff = String(defaults?.difficulty || "").trim() || "中档";

  return usable.slice(0, 10).map((chunk, idx) => {
    const answerSplit = chunk.split(
      /(?:^|\n)\s*(?:\*\*\s*)?(?:参考答案|标准答案|答案与解析|答案要点|答案|解析|解题思路|解答)(?:\s*[：:])(?:\s*\*\*)?/u,
    );
    const stemPart = (answerSplit[0] || chunk)
      .replace(/^(?:#{1,4}\s*)?(?:\*\*\s*)?(?:题目\s*\d+|第\s*\d+\s*题)(?:\s*[：:.\-—])?(?:\s*\*\*)?\s*/u, "")
      .trim();
    const answerPart = answerSplit.length > 1 ? answerSplit.slice(1).join("\n\n").trim() : "";

    const typeMatch = chunk.match(/(选择题|单选题|多选题|填空题|解答题|计算题|证明题|压轴题|应用题|阅读理解|实验题)/u);
    const diffMatch = chunk.match(/(基础|简单|容易|中档|中等|较难|拔高|困难|压轴)/u);
    const urlMatch = chunk.match(/https?:\/\/[^\s)）\]>]+/u);
    const matchedCite =
      (urlMatch
        ? cleanCites.find((c) => c.url.includes(urlMatch[0].replace(/[.,;。，；]+$/u, "")))
        : null) ||
      cleanCites[idx % Math.max(1, cleanCites.length)] ||
      null;

    const firstLine = stemPart.split("\n").find((l) => l.trim().length > 4) || `第 ${idx + 1} 题`;
    const cleanTitle = firstLine
      .replace(/[*#`]/g, "")
      .replace(/^\d+[\.、\s]+/u, "")
      .trim()
      .slice(0, 44);

    return {
      id: `oq-${idx + 1}`,
      index: idx + 1,
      title: cleanTitle || `公开真题 #${idx + 1}`,
      stem: stemPart.slice(0, 1600),
      answer: answerPart.slice(0, 1600),
      question_type: typeMatch ? typeMatch[1] : fallbackType,
      difficulty: diffMatch ? diffMatch[1] : fallbackDiff,
      source_title: matchedCite?.title || "全网公开教育来源",
      source_url: matchedCite?.url || (urlMatch ? urlMatch[0].replace(/[.,;。，；]+$/u, "") : ""),
    };
  });
}

export function buildCloudGvrRepairPrompt(evalResult: CloudGvrEvalResult): string {
  const bullets = evalResult.issues.map((it, idx) => `${idx + 1}. [${it.code}] ${it.message}`).join("\n");
  return [
    "【自动质量复核未通过 — 请立即精准修正后输出最终版】",
    bullets,
    "要求：只输出修正后的最终内容（保持原本简洁自然的同事口吻，不要提及内部核验或修正过程）。",
  ].join("\n");
}

// ============================================================================
// 4. CALENDAR T-1..T-7 ANTICIPATORY DELIVERY PLANNER (Cloud + Mobile Sync)
// ============================================================================

export type AnticipatoryScenarioId =
  | "term_student_reports"
  | "parent_meeting_pack"
  | "open_lesson_prep"
  | "exam_analysis_pack"
  | "next_day_lesson_pack";

export interface AnticipatoryScenarioSpec {
  id: AnticipatoryScenarioId;
  title: string;
  lead_days: number;
  estimated_tokens: number;
  output_format: "docx" | "pptx" | "markdown";
  summary: string;
  default_enabled: boolean;
  match_pattern: RegExp;
}

export const CLOUD_ANTICIPATORY_SCENARIOS: readonly AnticipatoryScenarioSpec[] = [
  {
    id: "term_student_reports",
    title: "期末学生发展报告与评语",
    lead_days: 7,
    estimated_tokens: 3200,
    output_format: "docx",
    summary: "截止前 7 天自动整理班级数据、核对零串档零误差评语并生成待审 Word",
    default_enabled: true,
    match_pattern: /(期末|学期总结|学生发展报告|评语截止|综合素质评价|成绩单评语)/u,
  },
  {
    id: "parent_meeting_pack",
    title: "家长会发言稿与班情包",
    lead_days: 5,
    estimated_tokens: 2400,
    output_format: "docx",
    summary: "家长会前 5 天备齐发言提纲、亮点数据与个别沟通提醒（绝不自动外发）",
    default_enabled: true,
    match_pattern: /(家长会|家校开放日|家长开放日)/u,
  },
  {
    id: "open_lesson_prep",
    title: "公开课 / 教研课教案与课件",
    lead_days: 3,
    estimated_tokens: 2800,
    output_format: "docx",
    summary: "公开课前 3 天预备分层教案、板书结构与关键追问句",
    default_enabled: true,
    match_pattern: /(公开课|示范课|赛课|教研课|观摩课|汇报课)/u,
  },
  {
    id: "exam_analysis_pack",
    title: "月考 / 期中质量分析包",
    lead_days: 2,
    estimated_tokens: 2200,
    output_format: "docx",
    summary: "考后汇报前 2 天自动完成班级薄弱点诊断与分层讲评清单",
    default_enabled: true,
    match_pattern: /(月考|期中|质量分析|段考|联考|考情分析)/u,
  },
  {
    id: "next_day_lesson_pack",
    title: "次日核心课学案与随堂小练",
    lead_days: 1,
    estimated_tokens: 1600,
    output_format: "docx",
    summary: "提前 1 天备好导学案与核对版小测，到点直接可打印",
    default_enabled: true,
    match_pattern: /(新授课|复习课|讲评课|专题课|导学案|随堂小练)/u,
  },
] as const;

export interface CloudAnticipatoryPrefs {
  enabled: boolean;
  daily_max_runs: number;
  daily_max_tokens: number;
  scenario_switches: Record<AnticipatoryScenarioId, boolean>;
}

export function defaultCloudAnticipatoryPrefs(): CloudAnticipatoryPrefs {
  const switches = {} as Record<AnticipatoryScenarioId, boolean>;
  for (const sc of CLOUD_ANTICIPATORY_SCENARIOS) {
    switches[sc.id] = sc.default_enabled;
  }
  return {
    enabled: true,
    daily_max_runs: 3,
    daily_max_tokens: 10_000,
    scenario_switches: switches,
  };
}

export function normalizeCloudAnticipatoryPrefs(raw: unknown): CloudAnticipatoryPrefs {
  const base = defaultCloudAnticipatoryPrefs();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const switchesRaw =
    obj.scenario_switches && typeof obj.scenario_switches === "object" && !Array.isArray(obj.scenario_switches)
      ? (obj.scenario_switches as Record<string, unknown>)
      : {};
  const switches = { ...base.scenario_switches };
  for (const sc of CLOUD_ANTICIPATORY_SCENARIOS) {
    if (typeof switchesRaw[sc.id] === "boolean") {
      switches[sc.id] = switchesRaw[sc.id] as boolean;
    }
  }
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : base.enabled,
    daily_max_runs:
      typeof obj.daily_max_runs === "number" && Number.isFinite(obj.daily_max_runs)
        ? Math.max(1, Math.min(10, Math.round(obj.daily_max_runs)))
        : base.daily_max_runs,
    daily_max_tokens:
      typeof obj.daily_max_tokens === "number" && Number.isFinite(obj.daily_max_tokens)
        ? Math.max(1500, Math.min(50_000, Math.round(obj.daily_max_tokens)))
        : base.daily_max_tokens,
    scenario_switches: switches,
  };
}

export interface AnticipatorySourceEvent {
  id: string;
  title: string;
  due_date: string;
  source?: "calendar" | "task";
  class_name?: string;
}

export function planCloudAnticipatoryDeliveries(params: {
  nowIso?: string;
  events: AnticipatorySourceEvent[];
  prefs?: CloudAnticipatoryPrefs;
  runsToday?: number;
  tokensToday?: number;
}) {
  const prefs = normalizeCloudAnticipatoryPrefs(params.prefs);
  const nowDateStr = String(params.nowIso || new Date(Date.now() + 8 * 3600_000).toISOString()).slice(0, 10);
  const nowMs = Date.parse(`${nowDateStr}T00:00:00Z`);

  const scheduled: Array<Record<string, unknown>> = [];
  const budget_deferred: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];

  let usedRuns = Math.max(0, Number(params.runsToday || 0));
  let usedTokens = Math.max(0, Number(params.tokensToday || 0));

  const seenKeys = new Set<string>();
  const sortedEvents = [...(params.events || [])].sort((a, b) => String(a.due_date || "").localeCompare(String(b.due_date || "")));

  for (const ev of sortedEvents) {
    const title = String(ev.title || "").trim();
    const dueStr = String(ev.due_date || "").slice(0, 10);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dueStr)) continue;
    const dueMs = Date.parse(`${dueStr}T00:00:00Z`);
    if (!Number.isFinite(dueMs)) continue;

    const daysUntil = Math.round((dueMs - nowMs) / 86_400_000);
    const matchedScenario = CLOUD_ANTICIPATORY_SCENARIOS.find((sc) => sc.match_pattern.test(title));
    if (!matchedScenario) continue;

    const eventKey = `${matchedScenario.id}:${dueStr}:${ev.id}`;
    if (seenKeys.has(eventKey)) continue;
    seenKeys.add(eventKey);

    if (!prefs.enabled || prefs.scenario_switches[matchedScenario.id] === false) {
      skipped.push({
        event_key: eventKey,
        scenario_id: matchedScenario.id,
        scenario_title: matchedScenario.title,
        title,
        due_date: dueStr,
        days_until: daysUntil,
        reason: "scenario_disabled",
      });
      continue;
    }

    if (daysUntil < 0 || daysUntil > matchedScenario.lead_days) {
      skipped.push({
        event_key: eventKey,
        scenario_id: matchedScenario.id,
        scenario_title: matchedScenario.title,
        title,
        due_date: dueStr,
        days_until: daysUntil,
        lead_days: matchedScenario.lead_days,
        reason: daysUntil < 0 ? "past_due" : "outside_lead_window",
      });
      continue;
    }

    if (usedRuns + 1 > prefs.daily_max_runs || usedTokens + matchedScenario.estimated_tokens > prefs.daily_max_tokens) {
      budget_deferred.push({
        event_key: eventKey,
        scenario_id: matchedScenario.id,
        scenario_title: matchedScenario.title,
        title,
        due_date: dueStr,
        days_until: daysUntil,
        lead_days: matchedScenario.lead_days,
        estimated_tokens: matchedScenario.estimated_tokens,
        reason: "daily_budget_exhausted",
      });
      continue;
    }

    usedRuns += 1;
    usedTokens += matchedScenario.estimated_tokens;
    scheduled.push({
      event_key: eventKey,
      scenario_id: matchedScenario.id,
      scenario_title: matchedScenario.title,
      title,
      due_date: dueStr,
      days_until: daysUntil,
      lead_days: matchedScenario.lead_days,
      output_format: matchedScenario.output_format,
      estimated_tokens: matchedScenario.estimated_tokens,
      source: ev.source || "calendar",
      class_name: ev.class_name || null,
      status: "ready_to_prebuild",
      requires_teacher_review: true,
      external_send: false,
    });
  }

  return {
    ok: true,
    today: nowDateStr,
    prefs,
    budget_state: {
      runs_used: usedRuns,
      daily_max_runs: prefs.daily_max_runs,
      tokens_used: usedTokens,
      daily_max_tokens: prefs.daily_max_tokens,
    },
    scenarios: CLOUD_ANTICIPATORY_SCENARIOS.map((sc) => ({
      id: sc.id,
      title: sc.title,
      lead_days: sc.lead_days,
      output_format: sc.output_format,
      summary: sc.summary,
      enabled: prefs.enabled && prefs.scenario_switches[sc.id] !== false,
    })),
    scheduled,
    budget_deferred,
    skipped,
    external_send: false as const,
  };
}

// ============================================================================
// 5. PURE-TS DETERMINISTIC SEATING & BALANCED GROUPING VERIFIER + CSP SOLVER
// ============================================================================

export interface CloudSeatingStudent {
  id: string;
  name?: string;
  height_cm?: number;
  needs_front_row?: boolean;
  front_row?: boolean;
  max_row?: number;
}

export interface CloudSeatingAssignment {
  student_id: string;
  name?: string;
  row: number;
  col: number;
  front_row?: boolean;
}

function normalizeForbiddenPairs(
  pairs: ReadonlyArray<readonly [string, string]> | undefined,
  validIds: ReadonlySet<string>,
): { adj: Map<string, Set<string>>; uniquePairs: Array<[string, string]> } {
  const adj = new Map<string, Set<string>>();
  for (const id of validIds) adj.set(id, new Set());
  const seen = new Set<string>();
  const uniquePairs: Array<[string, string]> = [];
  for (const pair of pairs || []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const a = String(pair[0] || "").trim();
    const b = String(pair[1] || "").trim();
    if (!a || !b || a === b || !validIds.has(a) || !validIds.has(b)) continue;
    const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniquePairs.push(a < b ? [a, b] : [b, a]);
    adj.get(a)?.add(b);
    adj.get(b)?.add(a);
  }
  return { adj, uniquePairs };
}

function resolveMaxAllowedRow(
  student: CloudSeatingStudent,
  rows: number,
  frontRowMaxIndex: number,
): number {
  let limit = rows - 1;
  if (typeof student.max_row === "number" && Number.isFinite(student.max_row)) {
    limit = Math.min(limit, Math.max(0, Math.floor(student.max_row)));
  }
  if (student.needs_front_row || student.front_row) {
    limit = Math.min(limit, Math.max(0, frontRowMaxIndex));
  }
  return limit;
}

export function verifyCloudSeatingChart(params: {
  rows: number;
  cols: number;
  students: CloudSeatingStudent[];
  assignments: CloudSeatingAssignment[];
  forbidden_pairs?: Array<[string, string]>;
  front_row_max_index?: number;
}) {
  const rows = Math.max(1, Math.min(30, Math.floor(Number(params.rows || 0))));
  const cols = Math.max(1, Math.min(30, Math.floor(Number(params.cols || 0))));
  const frontRowMaxIndex =
    typeof params.front_row_max_index === "number" && Number.isFinite(params.front_row_max_index)
      ? Math.max(0, Math.min(rows - 1, Math.floor(params.front_row_max_index)))
      : Math.min(1, rows - 1);

  const students = Array.isArray(params.students) ? params.students : [];
  const assignments = Array.isArray(params.assignments) ? params.assignments : [];
  const studentMap = new Map<string, CloudSeatingStudent>();
  for (const s of students) {
    const id = String(s.id || "").trim();
    if (id && !studentMap.has(id)) studentMap.set(id, { ...s, id });
  }
  const validIds = new Set(studentMap.keys());
  const { uniquePairs } = normalizeForbiddenPairs(params.forbidden_pairs, validIds);

  const violations: DeterministicIssue[] = [];
  const seatOwner = new Map<string, string>();
  const studentPos = new Map<string, { row: number; col: number }>();

  for (const a of assignments) {
    const sid = String(a.student_id || "").trim();
    const r = Number(a.row);
    const c = Number(a.col);
    const st = studentMap.get(sid);
    if (!st) {
      violations.push({ code: "unknown_student_id", student_id: sid, message: `座位表中出现名册外学生 ID: ${sid}` });
      continue;
    }
    if (studentPos.has(sid)) {
      violations.push({ code: "duplicate_student_assignment", student_id: sid, message: `学生 ${st.name || sid} 被重复安排了多个座位。` });
      continue;
    }
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= rows || c < 0 || c >= cols) {
      violations.push({ code: "seat_out_of_bounds", student_id: sid, row: r, col: c, message: `学生 ${st.name || sid} 的座位 (${r}, ${c}) 超出 ${rows}×${cols} 教室范围。` });
      continue;
    }
    const seatKey = `${r},${c}`;
    const existing = seatOwner.get(seatKey);
    if (existing) {
      violations.push({
        code: "seat_collision",
        row: r,
        col: c,
        student_a: existing,
        student_b: sid,
        message: `座位冲突：第 ${r + 1} 排第 ${c + 1} 列同时安排了两位学生。`,
      });
      continue;
    }
    seatOwner.set(seatKey, sid);
    studentPos.set(sid, { row: r, col: c });

    const maxRow = resolveMaxAllowedRow(st, rows, frontRowMaxIndex);
    if (r > maxRow) {
      violations.push({
        code: "front_row_violation",
        student_id: sid,
        student_name: st.name || sid,
        row: r,
        max_row: maxRow,
        message: `前排约束违约：${st.name || sid} 需安排在第 1–${maxRow + 1} 排，当前排在第 ${r + 1} 排。`,
      });
    }
  }

  for (const [sid, st] of studentMap.entries()) {
    if (!studentPos.has(sid)) {
      violations.push({ code: "missing_student_assignment", student_id: sid, message: `遗漏学生 ${st.name || sid} 的座位安排。` });
    }
  }

  for (const [a, b] of uniquePairs) {
    const pa = studentPos.get(a);
    const pb = studentPos.get(b);
    if (!pa || !pb) continue;
    const manhattan = Math.abs(pa.row - pb.row) + Math.abs(pa.col - pb.col);
    if (manhattan === 1) {
      const nameA = studentMap.get(a)?.name || a;
      const nameB = studentMap.get(b)?.name || b;
      violations.push({
        code: "forbidden_adjacent_pair",
        student_a: a,
        student_b: b,
        message: `避让约束违约：${nameA} 与 ${nameB} 被排在了相邻座位。`,
      });
    }
  }

  // Soft height monotonicity metric: count pairs where a student strictly > 6cm taller sits directly in front
  let heightInversions = 0;
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const frontId = seatOwner.get(`${r},${c}`);
      const backId = seatOwner.get(`${r + 1},${c}`);
      if (!frontId || !backId) continue;
      const hf = studentMap.get(frontId)?.height_cm;
      const hb = studentMap.get(backId)?.height_cm;
      if (typeof hf === "number" && typeof hb === "number" && Number.isFinite(hf) && Number.isFinite(hb) && hf > hb + 6) {
        heightInversions += 1;
      }
    }
  }

  return {
    ok: true,
    engine: "cloud_seating_verifier",
    verified: violations.length === 0,
    rows,
    cols,
    student_count: studentMap.size,
    hard_violation_count: violations.length,
    height_inversions: heightInversions,
    violations,
    external_send: false as const,
  };
}

export function solveCloudSeatingChart(params: {
  rows: number;
  cols: number;
  students: CloudSeatingStudent[];
  forbidden_pairs?: Array<[string, string]>;
  front_row_max_index?: number;
  max_backtrack_nodes?: number;
}) {
  const rows = Math.max(1, Math.min(30, Math.floor(Number(params.rows || 0))));
  const cols = Math.max(1, Math.min(30, Math.floor(Number(params.cols || 0))));
  const frontRowMaxIndex =
    typeof params.front_row_max_index === "number" && Number.isFinite(params.front_row_max_index)
      ? Math.max(0, Math.min(rows - 1, Math.floor(params.front_row_max_index)))
      : Math.min(1, rows - 1);
  const maxNodes = Math.max(500, Math.min(50_000, Math.floor(Number(params.max_backtrack_nodes || 12_000))));

  const rawStudents = Array.isArray(params.students) ? params.students : [];
  const seen = new Set<string>();
  const students: Array<CloudSeatingStudent & { maxAllowedRow: number }> = [];
  for (const s of rawStudents) {
    const id = String(s.id || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    students.push({
      ...s,
      id,
      maxAllowedRow: resolveMaxAllowedRow(s, rows, frontRowMaxIndex),
    });
  }

  if (students.length === 0) {
    return {
      ok: true,
      engine: "cloud_csp_seating_solver",
      feasible: true,
      verified: true,
      rows,
      cols,
      hard_violation_count: 0,
      height_inversions: 0,
      assignments: [] as CloudSeatingAssignment[],
      external_send: false as const,
    };
  }

  if (students.length > rows * cols) {
    return {
      ok: true,
      engine: "cloud_csp_seating_solver",
      feasible: false,
      verified: false,
      rows,
      cols,
      reason: "insufficient_seats",
      message: `学生人数（${students.length}）超过教室总座位数（${rows * cols}）。`,
      assignments: [] as CloudSeatingAssignment[],
      external_send: false as const,
    };
  }

  // Necessary prefix-row capacity check
  for (let r = 0; r < rows; r += 1) {
    const countUpToR = students.filter((s) => s.maxAllowedRow <= r).length;
    if (countUpToR > (r + 1) * cols) {
      return {
        ok: true,
        engine: "cloud_csp_seating_solver",
        feasible: false,
        verified: false,
        rows,
        cols,
        reason: "front_row_capacity_exceeded",
        message: `前 ${r + 1} 排最多容纳 ${(r + 1) * cols} 人，但当前有 ${countUpToR} 位学生要求坐前 ${r + 1} 排。`,
        assignments: [] as CloudSeatingAssignment[],
        external_send: false as const,
      };
    }
  }

  const validIds = new Set(students.map((s) => s.id));
  const { adj } = normalizeForbiddenPairs(params.forbidden_pairs, validIds);

  // Height rank for soft front-to-back ordering
  const heightSorted = [...students].sort((a, b) => {
    const ha = typeof a.height_cm === "number" && Number.isFinite(a.height_cm) ? a.height_cm : 160;
    const hb = typeof b.height_cm === "number" && Number.isFinite(b.height_cm) ? b.height_cm : 160;
    return ha - hb || a.id.localeCompare(b.id);
  });
  const idealRowById = new Map<string, number>();
  heightSorted.forEach((s, idx) => {
    const naturalRow = Math.min(rows - 1, Math.floor(idx / cols));
    idealRowById.set(s.id, Math.min(naturalRow, s.maxAllowedRow));
  });

  // Order variables by Most-Constrained-First (MRV): tightest row bound -> highest forbidden degree -> height -> id
  const ordered = [...students].sort((a, b) => {
    if (a.maxAllowedRow !== b.maxAllowedRow) return a.maxAllowedRow - b.maxAllowedRow;
    const degDiff = (adj.get(b.id)?.size || 0) - (adj.get(a.id)?.size || 0);
    if (degDiff !== 0) return degDiff;
    const ha = typeof a.height_cm === "number" && Number.isFinite(a.height_cm) ? a.height_cm : 160;
    const hb = typeof b.height_cm === "number" && Number.isFinite(b.height_cm) ? b.height_cm : 160;
    if (ha !== hb) return ha - hb;
    return a.id.localeCompare(b.id);
  });

  const orderedIndexById = new Map(ordered.map((s, idx) => [s.id, idx]));
  const totalSeats = rows * cols;
  const seatOccupiedBy = new Int32Array(totalSeats).fill(-1);
  const placedSeat = new Int32Array(ordered.length).fill(-1);

  const neighborSeats: number[][] = Array.from({ length: totalSeats }, (_, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const list: number[] = [];
    if (r > 0) list.push((r - 1) * cols + c);
    if (r + 1 < rows) list.push((r + 1) * cols + c);
    if (c > 0) list.push(r * cols + (c - 1));
    if (c + 1 < cols) list.push(r * cols + (c + 1));
    return list;
  });

  const forbiddenIndices: number[][] = ordered.map((s) =>
    Array.from(adj.get(s.id) || [])
      .map((nbId) => orderedIndexById.get(nbId))
      .filter((v): v is number => v !== undefined),
  );

  // Precompute preferred seat order for each student
  const candidateSeatsByVar: number[][] = ordered.map((s) => {
    const idealRow = idealRowById.get(s.id) ?? 0;
    const seats: number[] = [];
    for (let r = 0; r <= s.maxAllowedRow; r += 1) {
      for (let c = 0; c < cols; c += 1) seats.push(r * cols + c);
    }
    seats.sort((s1, s2) => {
      const r1 = Math.floor(s1 / cols);
      const r2 = Math.floor(s2 / cols);
      const d1 = Math.abs(r1 - idealRow);
      const d2 = Math.abs(r2 - idealRow);
      if (d1 !== d2) return d1 - d2;
      if (r1 !== r2) return r1 - r2;
      return (s1 % cols) - (s2 % cols);
    });
    return seats;
  });

  const canPlaceAt = (varIdx: number, seatIdx: number): boolean => {
    if (seatOccupiedBy[seatIdx] !== -1) return false;
    const r = Math.floor(seatIdx / cols);
    if (r > ordered[varIdx].maxAllowedRow) return false;
    for (const nbSeat of neighborSeats[seatIdx]) {
      const owner = seatOccupiedBy[nbSeat];
      if (owner !== -1 && forbiddenIndices[varIdx].includes(owner)) {
        return false;
      }
    }
    return true;
  };

  let visitedNodes = 0;
  let solved = false;

  const backtrack = (varIdx: number): boolean => {
    if (varIdx === ordered.length) {
      solved = true;
      return true;
    }
    if (visitedNodes >= maxNodes) return false;
    visitedNodes += 1;

    for (const seatIdx of candidateSeatsByVar[varIdx]) {
      if (!canPlaceAt(varIdx, seatIdx)) continue;
      seatOccupiedBy[seatIdx] = varIdx;
      placedSeat[varIdx] = seatIdx;

      // Forward check: every unplaced forbidden neighbor must still have >= 1 legal seat
      let forwardOk = true;
      for (const nbVar of forbiddenIndices[varIdx]) {
        if (placedSeat[nbVar] !== -1) continue;
        let hasLegal = false;
        for (const cand of candidateSeatsByVar[nbVar]) {
          if (canPlaceAt(nbVar, cand)) {
            hasLegal = true;
            break;
          }
        }
        if (!hasLegal) {
          forwardOk = false;
          break;
        }
      }

      if (forwardOk && backtrack(varIdx + 1)) return true;

      seatOccupiedBy[seatIdx] = -1;
      placedSeat[varIdx] = -1;
    }
    return false;
  };

  backtrack(0);

  if (!solved) {
    return {
      ok: true,
      engine: "cloud_csp_seating_solver",
      feasible: false,
      verified: false,
      rows,
      cols,
      reason: visitedNodes >= maxNodes ? "search_budget_exhausted" : "constraints_unsatisfiable",
      message: "当前前排与避让约束组合在给定教室行列下无可行 0 违约解，建议放宽部分避让或调整排数。",
      assignments: [] as CloudSeatingAssignment[],
      external_send: false as const,
    };
  }

  // Post-placement deterministic 2-swap height refinement (never breaks any hard constraint)
  const calcHeightPenalty = (): number => {
    let pen = 0;
    for (let r = 0; r < rows - 1; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const u = seatOccupiedBy[r * cols + c];
        const v = seatOccupiedBy[(r + 1) * cols + c];
        if (u === -1 || v === -1) continue;
        const hu = ordered[u].height_cm;
        const hv = ordered[v].height_cm;
        if (typeof hu === "number" && typeof hv === "number" && Number.isFinite(hu) && Number.isFinite(hv) && hu > hv + 6) {
          pen += hu - hv;
        }
      }
    }
    return pen;
  };

  let bestPenalty = calcHeightPenalty();
  for (let pass = 0; pass < 6 && bestPenalty > 0; pass += 1) {
    let improved = false;
    for (let i = 0; i < ordered.length; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const si = placedSeat[i];
        const sj = placedSeat[j];
        const ri = Math.floor(si / cols);
        const rj = Math.floor(sj / cols);
        if (rj > ordered[i].maxAllowedRow || ri > ordered[j].maxAllowedRow) continue;
        // Temporarily swap
        seatOccupiedBy[si] = j;
        seatOccupiedBy[sj] = i;
        placedSeat[i] = sj;
        placedSeat[j] = si;
        const hardOk =
          !neighborSeats[sj].some((ns) => seatOccupiedBy[ns] !== -1 && forbiddenIndices[i].includes(seatOccupiedBy[ns])) &&
          !neighborSeats[si].some((ns) => seatOccupiedBy[ns] !== -1 && forbiddenIndices[j].includes(seatOccupiedBy[ns]));
        const nextPenalty = hardOk ? calcHeightPenalty() : Number.POSITIVE_INFINITY;
        if (hardOk && nextPenalty < bestPenalty) {
          bestPenalty = nextPenalty;
          improved = true;
        } else {
          seatOccupiedBy[si] = i;
          seatOccupiedBy[sj] = j;
          placedSeat[i] = si;
          placedSeat[j] = sj;
        }
      }
    }
    if (!improved) break;
  }

  const assignments: CloudSeatingAssignment[] = ordered
    .map((s, idx) => {
      const seatIdx = placedSeat[idx];
      const r = Math.floor(seatIdx / cols);
      const c = seatIdx % cols;
      return {
        student_id: s.id,
        name: s.name || s.id,
        row: r,
        col: c,
        front_row: Boolean(s.needs_front_row || s.front_row || s.maxAllowedRow <= frontRowMaxIndex),
      };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);

  const check = verifyCloudSeatingChart({
    rows,
    cols,
    students: params.students,
    assignments,
    forbidden_pairs: params.forbidden_pairs,
    front_row_max_index: frontRowMaxIndex,
  });

  return {
    ok: true,
    engine: "cloud_csp_seating_solver",
    feasible: check.verified,
    verified: check.verified,
    rows,
    cols,
    hard_violation_count: check.hard_violation_count,
    height_inversions: check.height_inversions,
    assignments,
    violations: check.violations,
    external_send: false as const,
  };
}

export interface CloudGroupStudent {
  id: string;
  name?: string;
  score?: number;
  gender?: string;
}

export function verifyCloudBalancedGroups(params: {
  students: CloudGroupStudent[];
  groups: Array<{
    group_index?: number;
    member_ids?: string[];
    members?: Array<{ student_id?: string; id?: string }>;
  }>;
  forbidden_pairs?: Array<[string, string]>;
  max_size_diff?: number;
}) {
  const students = Array.isArray(params.students) ? params.students : [];
  const groups = Array.isArray(params.groups) ? params.groups : [];
  const maxSizeDiff = Math.max(0, Math.floor(Number(params.max_size_diff ?? 1)));

  const studentMap = new Map<string, CloudGroupStudent>();
  for (const s of students) {
    const id = String(s.id || "").trim();
    if (id && !studentMap.has(id)) studentMap.set(id, { ...s, id });
  }
  const validIds = new Set(studentMap.keys());
  const { uniquePairs } = normalizeForbiddenPairs(params.forbidden_pairs, validIds);

  const violations: DeterministicIssue[] = [];
  const studentGroup = new Map<string, number>();
  const groupLabels: number[] = [];
  const groupStats: Array<{ group_index: number; size: number; mean_score: number | null }> = [];
  const sizes: number[] = [];
  const means: number[] = [];

  groups.forEach((grp, idx) => {
    const gIndex = typeof grp.group_index === "number" ? grp.group_index : idx + 1;
    groupLabels.push(gIndex);
    const ids = Array.isArray(grp.member_ids)
      ? grp.member_ids.map((x) => String(x || "").trim()).filter(Boolean)
      : Array.isArray(grp.members)
        ? grp.members.map((m) => String(m.student_id || m.id || "").trim()).filter(Boolean)
        : [];
    const scores: number[] = [];
    for (const sid of ids) {
      const st = studentMap.get(sid);
      if (!st) {
        violations.push({ code: "unknown_student_id", student_id: sid, group_index: gIndex, message: `第 ${gIndex} 组包含名册外学生 ID: ${sid}` });
        continue;
      }
      if (studentGroup.has(sid)) {
        violations.push({ code: "duplicate_student_group", student_id: sid, group_index: gIndex, message: `学生 ${st.name || sid} 被重复分进多个小组。` });
        continue;
      }
      studentGroup.set(sid, idx);
      if (typeof st.score === "number" && Number.isFinite(st.score)) scores.push(st.score);
    }
    const mean = scores.length > 0 ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    if (mean !== null) means.push(mean);
    sizes.push(ids.length);
    groupStats.push({ group_index: gIndex, size: ids.length, mean_score: mean });
  });

  for (const [sid, st] of studentMap.entries()) {
    if (!studentGroup.has(sid)) {
      violations.push({ code: "missing_student_group", student_id: sid, message: `遗漏学生 ${st.name || sid}，未分配到任何小组。` });
    }
  }

  if (sizes.length >= 2) {
    const diff = Math.max(...sizes) - Math.min(...sizes);
    if (diff > maxSizeDiff) {
      violations.push({
        code: "group_size_imbalance",
        max_size: Math.max(...sizes),
        min_size: Math.min(...sizes),
        message: `各小组人数不均衡（最大 ${Math.max(...sizes)} 人，最小 ${Math.min(...sizes)} 人，允许差值 ≤ ${maxSizeDiff}）。`,
      });
    }
  }

  for (const [a, b] of uniquePairs) {
    const ga = studentGroup.get(a);
    const gb = studentGroup.get(b);
    if (ga !== undefined && ga === gb) {
      const nameA = studentMap.get(a)?.name || a;
      const nameB = studentMap.get(b)?.name || b;
      const displayLabel = groupLabels[ga] ?? ga + 1;
      violations.push({
        code: "forbidden_pair_same_group",
        student_a: a,
        student_b: b,
        group_index: displayLabel,
        message: `避让约束违约：${nameA} 与 ${nameB} 被分在同一组（第 ${displayLabel} 组）。`,
      });
    }
  }

  const meanScoreSpread = means.length >= 2 ? round2(Math.max(...means) - Math.min(...means)) : 0;

  return {
    ok: true,
    engine: "cloud_groups_verifier",
    verified: violations.length === 0,
    student_count: studentMap.size,
    group_count: groups.length,
    mean_score_spread: meanScoreSpread,
    group_stats: groupStats,
    violations,
    external_send: false as const,
  };
}

export function solveCloudBalancedGroups(params: {
  students: CloudGroupStudent[];
  group_count: number;
  forbidden_pairs?: Array<[string, string]>;
  max_backtrack_nodes?: number;
}) {
  const rawStudents = Array.isArray(params.students) ? params.students : [];
  const seen = new Set<string>();
  const students: CloudGroupStudent[] = [];
  for (const s of rawStudents) {
    const id = String(s.id || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    students.push({ ...s, id });
  }

  const groupCount = Math.floor(Number(params.group_count || 0));
  if (students.length === 0 || groupCount < 1 || groupCount > students.length) {
    return {
      ok: true,
      engine: "cloud_balanced_groups_solver",
      feasible: false,
      verified: false,
      group_count: groupCount,
      reason: "invalid_group_count",
      message: `分组数（${groupCount}）必须在 1 到学生人数（${students.length}）之间。`,
      groups: [],
      external_send: false as const,
    };
  }

  const validIds = new Set(students.map((s) => s.id));
  const { adj } = normalizeForbiddenPairs(params.forbidden_pairs, validIds);
  const maxNodes = Math.max(500, Math.min(40_000, Math.floor(Number(params.max_backtrack_nodes || 12_000))));

  const baseSize = Math.floor(students.length / groupCount);
  const extraCount = students.length % groupCount;
  const targetSizes = Array.from({ length: groupCount }, (_, g) => baseSize + (g < extraCount ? 1 : 0));

  const scoredStudents = students.filter((s) => typeof s.score === "number" && Number.isFinite(s.score));
  const globalMean =
    scoredStudents.length > 0
      ? scoredStudents.reduce((acc, s) => acc + Number(s.score || 0), 0) / scoredStudents.length
      : 0;

  // Order most-constrained students first, breaking ties by descending score & deterministic ID
  const ordered = [...students].sort((a, b) => {
    const degDiff = (adj.get(b.id)?.size || 0) - (adj.get(a.id)?.size || 0);
    if (degDiff !== 0) return degDiff;
    const sa = typeof a.score === "number" && Number.isFinite(a.score) ? a.score : globalMean;
    const sb = typeof b.score === "number" && Number.isFinite(b.score) ? b.score : globalMean;
    if (sb !== sa) return sb - sa;
    return a.id.localeCompare(b.id);
  });

  const idxById = new Map(ordered.map((s, idx) => [s.id, idx]));
  const forbiddenIdx: number[][] = ordered.map((s) =>
    Array.from(adj.get(s.id) || [])
      .map((nbId) => idxById.get(nbId))
      .filter((v): v is number => v !== undefined),
  );

  const assignment = new Int32Array(ordered.length).fill(-1);
  const groupCounts = new Int32Array(groupCount);
  const groupScoreSums = new Float64Array(groupCount);
  const groupScoredCounts = new Int32Array(groupCount);
  let visitedNodes = 0;

  const canAssignToGroup = (sIdx: number, gIdx: number): boolean => {
    if (groupCounts[gIdx] >= targetSizes[gIdx]) return false;
    for (const nb of forbiddenIdx[sIdx]) {
      if (assignment[nb] === gIdx) return false;
    }
    return true;
  };

  const backtrack = (sIdx: number): boolean => {
    if (sIdx === ordered.length) return true;
    if (visitedNodes >= maxNodes) return false;
    visitedNodes += 1;

    const st = ordered[sIdx];
    const hasScore = typeof st.score === "number" && Number.isFinite(st.score);
    const sc = hasScore ? Number(st.score) : globalMean;

    // Order eligible groups to keep running group means balanced around globalMean
    const candidateGroups: number[] = [];
    for (let g = 0; g < groupCount; g += 1) {
      if (canAssignToGroup(sIdx, g)) candidateGroups.push(g);
    }
    candidateGroups.sort((g1, g2) => {
      const m1 = (groupScoreSums[g1] + sc) / (groupScoredCounts[g1] + 1);
      const m2 = (groupScoreSums[g2] + sc) / (groupScoredCounts[g2] + 1);
      const d1 = Math.abs(m1 - globalMean);
      const d2 = Math.abs(m2 - globalMean);
      if (Math.abs(d1 - d2) > 1e-9) return d1 - d2;
      if (groupCounts[g1] !== groupCounts[g2]) return groupCounts[g1] - groupCounts[g2];
      return g1 - g2;
    });

    for (const g of candidateGroups) {
      assignment[sIdx] = g;
      groupCounts[g] += 1;
      if (hasScore) {
        groupScoreSums[g] += sc;
        groupScoredCounts[g] += 1;
      }

      if (backtrack(sIdx + 1)) return true;

      assignment[sIdx] = -1;
      groupCounts[g] -= 1;
      if (hasScore) {
        groupScoreSums[g] -= sc;
        groupScoredCounts[g] -= 1;
      }
    }
    return false;
  };

  const found = backtrack(0);
  if (!found) {
    return {
      ok: true,
      engine: "cloud_balanced_groups_solver",
      feasible: false,
      verified: false,
      group_count: groupCount,
      reason: visitedNodes >= maxNodes ? "search_budget_exhausted" : "constraints_unsatisfiable",
      message: `在 ${groupCount} 个小组下无法同时满足全部避让与人数均衡约束。`,
      groups: [],
      external_send: false as const,
    };
  }

  // Phase 2: Deterministic 2-opt swap search minimizing (mean_score_spread, mean_variance) with 0 forbidden conflicts
  const evalBalance = (): { spread: number; variance: number } => {
    let minM = Number.POSITIVE_INFINITY;
    let maxM = Number.NEGATIVE_INFINITY;
    let varSum = 0;
    let active = 0;
    for (let g = 0; g < groupCount; g += 1) {
      if (groupScoredCounts[g] === 0) continue;
      const m = groupScoreSums[g] / groupScoredCounts[g];
      if (m < minM) minM = m;
      if (m > maxM) maxM = m;
      varSum += (m - globalMean) ** 2;
      active += 1;
    }
    if (active < 2) return { spread: 0, variance: 0 };
    return { spread: maxM - minM, variance: varSum / active };
  };

  let bestMetric = evalBalance();
  for (let iter = 0; iter < 150 && bestMetric.spread > 1e-6; iter += 1) {
    let bestSwap: { i: number; j: number; metric: { spread: number; variance: number } } | null = null;
    for (let i = 0; i < ordered.length; i += 1) {
      const gi = assignment[i];
      const siHas = typeof ordered[i].score === "number" && Number.isFinite(ordered[i].score);
      const siVal = siHas ? Number(ordered[i].score) : 0;
      for (let j = i + 1; j < ordered.length; j += 1) {
        const gj = assignment[j];
        if (gi === gj) continue;
        // Check zero forbidden conflicts after swapping i <-> j
        if (forbiddenIdx[i].some((nb) => nb !== j && assignment[nb] === gj)) continue;
        if (forbiddenIdx[j].some((nb) => nb !== i && assignment[nb] === gi)) continue;

        const sjHas = typeof ordered[j].score === "number" && Number.isFinite(ordered[j].score);
        const sjVal = sjHas ? Number(ordered[j].score) : 0;
        if (!siHas && !sjHas) continue;

        // Apply tentative swap
        if (siHas) {
          groupScoreSums[gi] -= siVal;
          groupScoredCounts[gi] -= 1;
          groupScoreSums[gj] += siVal;
          groupScoredCounts[gj] += 1;
        }
        if (sjHas) {
          groupScoreSums[gj] -= sjVal;
          groupScoredCounts[gj] -= 1;
          groupScoreSums[gi] += sjVal;
          groupScoredCounts[gi] += 1;
        }
        const candMetric = evalBalance();
        // Revert tentative swap
        if (siHas) {
          groupScoreSums[gi] += siVal;
          groupScoredCounts[gi] += 1;
          groupScoreSums[gj] -= siVal;
          groupScoredCounts[gj] -= 1;
        }
        if (sjHas) {
          groupScoreSums[gj] += sjVal;
          groupScoredCounts[gj] += 1;
          groupScoreSums[gi] -= sjVal;
          groupScoredCounts[gi] -= 1;
        }

        const better =
          candMetric.spread + 1e-9 < (bestSwap ? bestSwap.metric.spread : bestMetric.spread) ||
          (Math.abs(candMetric.spread - (bestSwap ? bestSwap.metric.spread : bestMetric.spread)) <= 1e-9 &&
            candMetric.variance + 1e-9 < (bestSwap ? bestSwap.metric.variance : bestMetric.variance));
        if (better) {
          bestSwap = { i, j, metric: candMetric };
        }
      }
    }
    if (!bestSwap) break;
    const { i, j } = bestSwap;
    const gi = assignment[i];
    const gj = assignment[j];
    const siHas = typeof ordered[i].score === "number" && Number.isFinite(ordered[i].score);
    const sjHas = typeof ordered[j].score === "number" && Number.isFinite(ordered[j].score);
    if (siHas) {
      const v = Number(ordered[i].score);
      groupScoreSums[gi] -= v;
      groupScoredCounts[gi] -= 1;
      groupScoreSums[gj] += v;
      groupScoredCounts[gj] += 1;
    }
    if (sjHas) {
      const v = Number(ordered[j].score);
      groupScoreSums[gj] -= v;
      groupScoredCounts[gj] -= 1;
      groupScoreSums[gi] += v;
      groupScoredCounts[gi] += 1;
    }
    assignment[i] = gj;
    assignment[j] = gi;
    bestMetric = bestSwap.metric;
  }

  const builtGroups = Array.from({ length: groupCount }, (_, g) => {
    const members = ordered
      .filter((_, idx) => assignment[idx] === g)
      .sort((a, b) => (Number(b.score ?? -Infinity) - Number(a.score ?? -Infinity)) || a.id.localeCompare(b.id))
      .map((s) => ({
        student_id: s.id,
        name: s.name || s.id,
        score: typeof s.score === "number" && Number.isFinite(s.score) ? s.score : null,
      }));
    const sc = members.map((m) => m.score).filter((v): v is number => v !== null);
    return {
      group_index: g + 1,
      size: members.length,
      mean_score: sc.length > 0 ? round2(sc.reduce((a, b) => a + b, 0) / sc.length) : null,
      members,
    };
  });

  const check = verifyCloudBalancedGroups({
    students: params.students,
    groups: builtGroups,
    forbidden_pairs: params.forbidden_pairs,
  });

  return {
    ok: true,
    engine: "cloud_balanced_groups_solver",
    feasible: check.verified,
    verified: check.verified,
    group_count: groupCount,
    mean_score_spread: check.mean_score_spread,
    groups: builtGroups,
    violations: check.violations,
    external_send: false as const,
  };
}
