// EduPi Core v2 Cloud Engine (ADR-072 Parity for WorkClaw Supabase Edge & Mobile)
// Zero external dependencies — runs identically in Deno Edge Runtime and Node.js tests.
//
// Provides:
//   1. Intent-aware Context Compiler + IDF-weighted full-guide 47-skill routing
//   2. Pure-TS Deterministic Pedagogical Engines (BKT diagnosis, exam budget, report/parent verifier)
//   3. Dual-Speed Adaptive GVR Post-Check & Targeted Repair Prompting
//   4. Calendar T-1..T-7 Anticipatory Delivery Horizon Planner (with budget circuit breaker & switches)

import type { CoreSkillSpec } from "./core-catalog.ts";

const round4 = (n: number): number => Math.round(Number(n || 0) * 10000) / 10000;
const round2 = (n: number): number => Math.round(Number(n || 0) * 100) / 100;

export type MobileCoreV2Intent =
  | "fast_chat"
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

export function classifyMobileChatIntent(
  userText: string,
  options?: { hasAttachments?: boolean; hasLinkedTask?: boolean },
): MobileIntentClassification {
  const text = String(userText || "").trim();
  const hasAttachments = Boolean(options?.hasAttachments);
  const hasLinkedTask = Boolean(options?.hasLinkedTask);

  if (!text && !hasAttachments && !hasLinkedTask) {
    return { intent: "fast_chat", gvr_mode: "fast", slices_needed: [], max_skill_guides: 0 };
  }

  if (
    !hasAttachments &&
    !hasLinkedTask &&
    (FAST_CHAT_GREETING_RE.test(text) ||
      (text.length <= 18 &&
        !/(班|学生|作业|课|卷|题|方程|函数|几何|分数|成绩|评语|家长|座位|分组|排座|智学|教案|学案|PPT|Word|PDF|提醒|待办|校历|计划|报告|考勤|总结)/iu.test(
          text,
        )))
  ) {
    return {
      intent: "fast_chat",
      gvr_mode: "fast",
      slices_needed: [],
      max_skill_guides: 0,
    };
  }

  if (/(评语|成长报告|发展报告|期末评语|操行评语|综合素质评价|批量写评语)/u.test(text)) {
    return {
      intent: "student_report",
      gvr_mode: "gvr_verified",
      slices_needed: ["students", "events", "calendar", "memories"],
      max_skill_guides: 2,
    };
  }

  if (/(家长|发微信给|微信沟通|家校|家长会发言|家访|跟.*妈妈说|跟.*爸爸说)/u.test(text)) {
    return {
      intent: "parent_communication",
      gvr_mode: "gvr_verified",
      slices_needed: ["students", "events", "memories"],
      max_skill_guides: 2,
    };
  }

  if (/(排座|座位表|座位图|分组|学习小组|同桌|值日排班)/u.test(text)) {
    return {
      intent: "class_optimize",
      gvr_mode: "gvr_verified",
      slices_needed: ["students", "events", "memories"],
      max_skill_guides: 2,
    };
  }

  if (
    /(解方程|因式分解|不等式|函数|几何|证明|微积分|导数|物理|化学|计算题|验算|试卷|小测|随堂小练|出口条|出[0-9一二三四五六七八九十]+道题|100分|45分钟)/iu.test(
      text,
    )
  ) {
    return {
      intent: "stem_math",
      gvr_mode: "gvr_verified",
      slices_needed: ["timetable", "tasks", "memories"],
      max_skill_guides: 2,
    };
  }

  if (/(智学|学情|成绩分析|月考|期中|期末分析|薄弱知识点|错题分析|进步|退步|均分|及格率|优秀率)/u.test(text)) {
    return {
      intent: "class_diagnosis",
      gvr_mode: "fast",
      slices_needed: ["students", "events", "tasks", "calendar"],
      max_skill_guides: 2,
    };
  }

  if (/(提前备好|提前准备|下周截止|校历安排|未来.*天|待审成品|预告交付)/u.test(text)) {
    return {
      intent: "anticipatory_plan",
      gvr_mode: "fast",
      slices_needed: ["calendar", "tasks", "timetable"],
      max_skill_guides: 1,
    };
  }

  if (/(教案|导学案|学案|PPT|课件|备课|教学设计|公开课|板书|说课|反思|复盘|听课)/iu.test(text)) {
    return {
      intent: "lesson_prep",
      gvr_mode: "fast",
      slices_needed: ["timetable", "tasks", "calendar", "memories"],
      max_skill_guides: 2,
    };
  }

  return {
    intent: "general_teaching",
    gvr_mode: "fast",
    slices_needed: ["timetable", "tasks", "calendar", "students", "memories", "events"],
    max_skill_guides: 1,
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

export function matchCoreSkillsIdf(
  query: string,
  skills: readonly CoreSkillSpec[],
  topK = 2,
): MatchedCoreSkill[] {
  if (!query.trim() || skills.length === 0 || topK <= 0) return [];
  const qGrams = extractBigrams(query);
  if (qGrams.size === 0) return [];

  const docFreq = new Map<string, number>();
  const skillIndex = skills.map((sk) => {
    const titleGrams = extractBigrams(`${sk.name} ${sk.category} ${sk.slug}`);
    const bodyDesc = sk.description && sk.description.trim() !== ">-" ? sk.description : "";
    const bodyGrams = extractBigrams(`${bodyDesc} ${String(sk.guide || "").slice(0, 360)}`);
    const allGrams = new Set<string>([...titleGrams, ...bodyGrams]);
    for (const g of allGrams) {
      docFreq.set(g, (docFreq.get(g) || 0) + 1);
    }
    return { titleGrams, bodyGrams };
  });

  const N = skills.length;
  const scored: MatchedCoreSkill[] = [];
  for (let i = 0; i < skills.length; i += 1) {
    const sk = skills[i];
    const { titleGrams, bodyGrams } = skillIndex[i];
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
      if (query.toLowerCase().includes(seg)) {
        score += 5.0;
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
  hasAttachments?: boolean;
  linkedTaskLine: string | null;
  studentCount: number;
  classSummaryText: string;
  timetableLines: string[];
  taskLines: string[];
  calendarLines: string[];
  memoryLines: string[];
  eventLines: string[];
  attentionStudents: string[];
  workspaceSkills: Array<{ skill_id: string; name: string; description: string }>;
  activeHttpMcps: Array<{ name: string; toolCount: number }>;
  coreSkills: readonly CoreSkillSpec[];
  toolPreset: "full" | "teaching_only" | "none";
}

export interface CompiledWorkspaceContextResult {
  classification: MobileIntentClassification;
  lines: string[];
  matched_core_skills: Array<{ id: string; name: string; score: number }>;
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
      ...input.workspaceSkills.slice(0, 16).map((s) => `- \`${s.skill_id}\` **${s.name}**: ${s.description}`),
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
  const matched =
    input.toolPreset !== "none"
      ? matchCoreSkillsIdf(input.userText, input.coreSkills, classification.max_skill_guides)
      : [];

  if (matched.length > 0) {
    lines.push("", "## 精准匹配的教学专业规范（全文注入，直接照做）");
    for (const sk of matched) {
      lines.push(`### ${sk.name}（${sk.category}）`, sk.guide.trim());
    }
  } else if (input.toolPreset !== "none" && input.workspaceSkills.length > 0) {
    lines.push(
      "",
      "## 可用教学技能（匹配任务时可先调用 read_skill 读取完整规范）",
      ...input.workspaceSkills.slice(0, 10).map((s) => `- \`${s.skill_id}\` **${s.name}**: ${s.description}`),
    );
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
    baseline_chars: baselineChars,
    compiled_chars: compiledChars,
    noise_reduction_ratio: baselineChars > 0 ? round4(Math.max(0, 1 - compiledChars / baselineChars)) : 0,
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
