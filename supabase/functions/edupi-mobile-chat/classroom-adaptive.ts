// Adaptive Classroom Live Engine (M50 — Direction C)
// Core Philosophy: AI adapts to the teacher progressively as recording count grows;
// NEVER force rigid upfront templates or 7-section rubrics on Day 1!

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type ClassroomAdaptationStage = "observing" | "adapting" | "tailored";

export interface ClassroomAdaptiveDimension {
  key: string;
  label: string;
  reason: string;
  addedAt?: string;
}

export interface ClassroomSignalCard {
  kind: "highlight" | "pacing" | "questioning" | "student_evidence" | "next_step";
  title: string;
  body: string;
  evidence?: string;
}

export interface ClassroomTeacherProfile {
  recorded_sessions_count: number;
  stage: ClassroomAdaptationStage;
  stage_label: string;
  stage_hint: string;
  adopted_dimensions: ClassroomAdaptiveDimension[];
  dismissed_keys: string[];
  proposed_dimensions: ClassroomAdaptiveDimension[];
  recent_reviews: Array<{
    artifact_id: string;
    title: string;
    updated_at: string;
    duration_sec: number | null;
    summary: string;
  }>;
}

const PROFILE_CONNECTOR_ID = "classroom_adaptive_profile";

export function computeClassroomAdaptationStage(recordedCount: number): {
  stage: ClassroomAdaptationStage;
  stage_label: string;
  stage_hint: string;
} {
  if (recordedCount <= 1) {
    return {
      stage: "observing",
      stage_label: "初识观察期",
      stage_hint:
        recordedCount === 0
          ? "不用提前填表，先自然录一节课；我先听懂你的上课风格，再决定哪些维度值得呈现。"
          : "已听过你 1 节课，继续自然录制即可；录满 2–3 节后我会提炼出专属于你的关注点。",
    };
  }
  if (recordedCount <= 4) {
    return {
      stage: "adapting",
      stage_label: "磨合适配期",
      stage_hint: `已听过你 ${recordedCount} 节课，AI 正按你的教学习惯浮现少量建议维度，你可一键保留或忽略。`,
    };
  }
  return {
    stage: "tailored",
    stage_label: "默契专属期",
    stage_hint: `已沉淀 ${recordedCount} 节课堂实录，复盘仅围绕你认可的维度与本节真实信号展开。`,
  };
}

function sanitizeDimensionList(raw: unknown): ClassroomAdaptiveDimension[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ClassroomAdaptiveDimension[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const key = String(obj.key || "").trim().slice(0, 48);
    const label = String(obj.label || "").trim().slice(0, 36);
    const reason = String(obj.reason || "").trim().slice(0, 120);
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label,
      reason,
      addedAt: typeof obj.addedAt === "string" ? obj.addedAt : undefined,
    });
  }
  return out.slice(0, 8);
}

export async function loadClassroomTeacherProfile(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<ClassroomTeacherProfile> {
  const [{ data: row }, { data: artRows }] = await Promise.all([
    adminDb
      .from("workspace_connectors")
      .select("meta_json")
      .eq("workspace_id", workspaceId)
      .eq("connector_id", PROFILE_CONNECTOR_ID)
      .maybeSingle(),
    adminDb
      .from("artifacts")
      .select("artifact_id,title,artifact,updated_at")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(40),
  ]);

  const reviewArts = (Array.isArray(artRows) ? artRows : []).filter((a: Record<string, unknown>) => {
    const obj = a.artifact && typeof a.artifact === "object" ? (a.artifact as Record<string, unknown>) : {};
    return obj.source === "classroom_review";
  });

  const recordedCount = reviewArts.length;
  const stageMeta = computeClassroomAdaptationStage(recordedCount);
  const meta = row?.meta_json && typeof row.meta_json === "object"
    ? (row.meta_json as Record<string, unknown>)
    : {};

  const adopted = sanitizeDimensionList(meta.adopted_dimensions);
  const dismissedKeys = Array.isArray(meta.dismissed_keys)
    ? [...new Set((meta.dismissed_keys as unknown[]).map((k) => String(k || "").trim()).filter(Boolean))].slice(0, 24)
    : [];
  const adoptedKeys = new Set(adopted.map((d) => d.key));
  const dismissedSet = new Set(dismissedKeys);
  const proposed = sanitizeDimensionList(meta.proposed_dimensions).filter(
    (d) => !adoptedKeys.has(d.key) && !dismissedSet.has(d.key),
  );

  const recentReviews = reviewArts.slice(0, 6).map((a: Record<string, unknown>) => {
    const obj = a.artifact && typeof a.artifact === "object" ? (a.artifact as Record<string, unknown>) : {};
    const narrative = typeof obj.narrative_summary === "string" && obj.narrative_summary.trim()
      ? obj.narrative_summary.trim()
      : typeof obj.markdown === "string"
        ? obj.markdown.replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 90)
        : "";
    return {
      artifact_id: String(a.artifact_id || ""),
      title: String(a.title || "课堂实录"),
      updated_at: String(a.updated_at || ""),
      duration_sec: typeof obj.duration_sec === "number" ? obj.duration_sec : null,
      summary: narrative.slice(0, 120),
    };
  });

  return {
    recorded_sessions_count: recordedCount,
    ...stageMeta,
    adopted_dimensions: adopted,
    dismissed_keys: dismissedKeys,
    proposed_dimensions: proposed,
    recent_reviews: recentReviews,
  };
}

export async function saveClassroomTeacherProfileMeta(
  adminDb: AdminDb,
  workspaceId: string,
  userId: string,
  metaPatch: {
    adopted_dimensions: ClassroomAdaptiveDimension[];
    dismissed_keys: string[];
    proposed_dimensions: ClassroomAdaptiveDimension[];
  },
): Promise<void> {
  const nowIso = new Date().toISOString();
  await adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: workspaceId,
      connector_id: PROFILE_CONNECTOR_ID,
      display_name: "课堂实录教师适配画像",
      category: "internal",
      enabled: true,
      credentials_json: {},
      meta_json: {
        adopted_dimensions: sanitizeDimensionList(metaPatch.adopted_dimensions),
        dismissed_keys: [...new Set(metaPatch.dismissed_keys.map((k) => k.trim()).filter(Boolean))].slice(0, 24),
        proposed_dimensions: sanitizeDimensionList(metaPatch.proposed_dimensions),
        updated_at: nowIso,
      },
      last_status: "ok",
      last_error: null,
      last_tested_at: nowIso,
      updated_by: userId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );
}

export async function applyClassroomProfileFeedback(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  op: "adopt" | "dismiss" | "remove";
  dimensionKey: string;
  label?: string;
  reason?: string;
}): Promise<ClassroomTeacherProfile> {
  const profile = await loadClassroomTeacherProfile(params.adminDb, params.workspaceId);
  const key = params.dimensionKey.trim().slice(0, 48);
  if (!key) return profile;

  let adopted = [...profile.adopted_dimensions];
  let dismissed = [...profile.dismissed_keys];
  let proposed = [...profile.proposed_dimensions];

  if (params.op === "adopt") {
    const fromProposed = proposed.find((d) => d.key === key);
    const label = (params.label || fromProposed?.label || key).trim().slice(0, 36);
    const reason = (params.reason || fromProposed?.reason || "老师认可的课后关注维度").trim().slice(0, 120);
    adopted = [
      ...adopted.filter((d) => d.key !== key),
      { key, label, reason, addedAt: new Date().toISOString() },
    ];
    dismissed = dismissed.filter((k) => k !== key);
    proposed = proposed.filter((d) => d.key !== key);
  } else if (params.op === "dismiss") {
    adopted = adopted.filter((d) => d.key !== key);
    proposed = proposed.filter((d) => d.key !== key);
    if (!dismissed.includes(key)) dismissed.push(key);
  } else if (params.op === "remove") {
    adopted = adopted.filter((d) => d.key !== key);
  }

  await saveClassroomTeacherProfileMeta(params.adminDb, params.workspaceId, params.userId, {
    adopted_dimensions: adopted,
    dismissed_keys: dismissed,
    proposed_dimensions: proposed,
  });

  return await loadClassroomTeacherProfile(params.adminDb, params.workspaceId);
}

export function buildAdaptiveClassroomReviewPrompts(params: {
  profile: ClassroomTeacherProfile;
  lessonTitle: string;
  subject: string;
  className: string;
  durationSec: number;
  asrSource: string;
  acoustics: Record<string, unknown>;
  stages: Array<Record<string, unknown>>;
  checklist: Array<Record<string, unknown>>;
  boardSnaps: Array<Record<string, unknown>>;
  transcript: string;
}): { systemPrompt: string; userPrompt: string } {
  const nextLessonNumber = params.profile.recorded_sessions_count + 1;
  const hasTeacherStages = params.stages.length > 0;
  const hasTeacherChecklist = params.checklist.length > 0;
  const adoptedList = params.profile.adopted_dimensions;
  const dismissedKeys = params.profile.dismissed_keys;

  const stageRules =
    nextLessonNumber <= 2
      ? [
          `【当前阶段：初识观察期（第 ${nextLessonNumber} 节）】`,
          "- 绝不给老师丢一堆僵硬的 7 大板块大表格！像一位刚听完课、懂教学、说话简洁真诚的资深教研同事，用 350–550 字以内讲清核心观察即可。",
          "- 先由你评估：这节课里哪些现象真的有清晰证据？有证据才写进 signal_cards（最多 2 张），没有明显信号或时长太短就诚实少写，绝不硬凑维度。",
          nextLessonNumber === 1
            ? "- 第 1 节课先专注倾听，proposed_adaptations 输出空数组 []（不急着让老师配规则）。"
            : "- 这是第 2 节课，如果发现一个很清晰的跨课/课堂习惯值得以后持续帮他留意，可在 proposed_adaptations 轻提 1 个可选维度；没有把握就输出 []。",
        ]
      : nextLessonNumber <= 5
        ? [
            `【当前阶段：磨合适配期（第 ${nextLessonNumber} 节）】`,
            "- 复盘控制在 450–700 字，先给一句直抵本质的总体感受，再只围绕「本节有真实证据的信号」和「老师已采纳维度」展开（signal_cards 最多 3 张）。",
            "- 结合前面几节课的积累，若发现 1–2 个对这位老师特别有价值、且不在已采纳/已忽略列表中的结构化维度（如：候答留白、后半段练习时间、概念反例追问、板书与口述同步等），放入 proposed_adaptations 供老师一键决定是否以后长期追踪。",
          ]
        : [
            `【当前阶段：默契专属期（第 ${nextLessonNumber} 节）】`,
            "- 严格围绕老师已采纳的专属维度与本节最突出的 1–2 个真实证据展开，控制在 500–750 字，高度贴合这位老师的风格，绝不展示他没选或已忽略的僵硬栏目。",
            "- 仅当出现明显新趋势时才在 proposed_adaptations 提 1 个新维度，否则输出 []。",
          ];

  const systemPrompt = [
    "你是 EduPi 的课堂自适应教研伙伴。核心原则：AI 去适配老师，而不是用固定模板逼老师适配 AI。",
    "严格遵守证据边界：只能基于录音转写、声学指标、板书和老师主动设置的条目下结论；听不到或时长过短时诚实说明，绝不编造课堂情节或把齐答当成全班掌握。",
    ...stageRules,
    hasTeacherStages ? "- 老师本节主动设置了环节计划，可简要点评计划与实际节奏偏差。" : "- 老师未预设环节表，不要凭空捏造环节对照表。",
    hasTeacherChecklist ? "- 老师本节主动列了关注要点，请核对覆盖情况。" : "- 老师未预设要点清单，不要输出空的清单核对栏目。",
    adoptedList.length > 0
      ? `- 老师已采纳的专属关注维度（优先围绕这些展开）：${adoptedList.map((d) => `${d.label}(${d.key})`).join("、")}`
      : "- 老师目前尚未固定任何专属维度，请完全基于本节真实信号自然呈现。",
    dismissedKeys.length > 0
      ? `- 老师已明确表示不需要的维度（禁止再次推荐或输出）：${dismissedKeys.join("、")}`
      : "",
    "",
    "你必须只输出合法 JSON（禁止包裹 Markdown 代码块或任何额外解释文字），结构如下：",
    "{",
    '  "narrative_summary": "2–3 句真诚、具体、说人话的总体听课感受（不超过 120 字）",',
    '  "signal_cards": [',
    '    { "kind": "highlight|pacing|questioning|student_evidence|next_step", "title": "不超过14字的标题", "body": "具体发现与可直接照搬的微调建议（不超过90字）", "evidence": "可选：来自转写或声学的简短证据（不超过40字）" }',
    "  ],",
    '  "proposed_adaptations": [',
    '    { "key": "简短英文snake_case键如wait_time或late_practice_pacing", "label": "不超过10字的维度名", "reason": "为什么建议以后帮这位老师留意这一项（不超过45字）" }',
    "  ],",
    '  "review_markdown": "面向老师阅读的精炼中文 Markdown 正文（不含固定八股表头，只放真实有价值的段落）"',
    "}",
  ]
    .filter(Boolean)
    .join("\n");

  const stageLines = params.stages
    .map((s, idx) => {
      const actualMin = (Number(s.actualSeconds || 0) / 60).toFixed(1);
      return `${idx + 1}. ${String(s.title || "环节")}：计划 ${Number(s.plannedMinutes || 0)} 分钟 / 实际 ${actualMin} 分钟`;
    })
    .join("\n");
  const checkLines = params.checklist
    .map((c) => `- [${c.covered ? "x" : " "}] ${String(c.text || "")}`)
    .join("\n");
  const boardLines = params.boardSnaps
    .map((b, idx) => {
      const sec = Number(b.timestampSec || 0);
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      return `- [${mm}:${ss}] 板书 #${idx + 1}${b.note ? `：${String(b.note)}` : ""}`;
    })
    .join("\n");

  const historyLines = params.profile.recent_reviews
    .slice(0, 3)
    .map((r, i) => `${i + 1}. ${r.title}：${r.summary}`)
    .join("\n");

  const userPrompt = [
    `课程：${params.className} · ${params.subject} · 《${params.lessonTitle}》`,
    `这是这位老师的第 ${nextLessonNumber} 节课堂实录；录音时长 ${Math.floor(params.durationSec / 60)}分${params.durationSec % 60}秒（转写来源：${params.asrSource}）`,
    historyLines ? `\n### 此前课堂实录摘要（用于观察跨课习惯）\n${historyLines}` : "",
    `\n### 课堂声学实测指标\n${JSON.stringify({
      teacherSpeakPct: params.acoustics.teacherSpeakPct ?? null,
      studentTurnPct: params.acoustics.studentTurnPct ?? null,
      choralOrDiscussPct: params.acoustics.choralOrDiscussPct ?? null,
      silenceThinkPct: params.acoustics.silenceThinkPct ?? null,
      waitTimeCount: params.acoustics.waitTimeCount ?? 0,
      longestTeacherMonologueSec: params.acoustics.longestTeacherMonologueSec ?? 0,
      fakeQuestionCount: params.acoustics.fakeQuestionCount ?? 0,
      realQuestionCount: params.acoustics.realQuestionCount ?? 0,
    }, null, 2)}`,
    stageLines ? `\n### 老师主动设置的环节\n${stageLines}` : "",
    checkLines ? `\n### 老师主动列出的关注要点\n${checkLines}` : "",
    boardLines ? `\n### 课中板书\n${boardLines}` : "",
    `\n### 课堂转写内容\n${params.transcript ? params.transcript.slice(0, 12000) : "（本节未捕获到足够清晰文字，请诚实仅结合时长与声学互动给出简短观察，绝不虚构内容。）"}`,
  ]
    .filter(Boolean)
    .join("\n");

  return { systemPrompt, userPrompt };
}

function escapeBareControlCharsInJsonStrings(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === "\"") {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === "\"") inString = true;
      out += ch;
    }
  }
  return out;
}

function tryParseJsonRobust(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/iu, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/u);
  const candidate = match ? match[0] : cleaned;
  for (const attempt of [candidate, escapeBareControlCharsInJsonStrings(candidate)]) {
    try {
      const obj = JSON.parse(attempt);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        return obj as Record<string, unknown>;
      }
    } catch {
      // try next strategy
    }
  }
  return null;
}

export function parseAdaptiveReviewLlmOutput(
  rawContent: string,
  profile: ClassroomTeacherProfile,
): {
  narrative_summary: string;
  signal_cards: ClassroomSignalCard[];
  proposed_adaptations: ClassroomAdaptiveDimension[];
  review_markdown: string;
} {
  const trimmed = (rawContent || "").trim();
  const parsed = tryParseJsonRobust(trimmed);

  if (!parsed) {
    // Graceful extraction if JSON was truncated mid-stream: NEVER leak raw `{ "narrative_summary": ...` to UI!
    const narMatch = trimmed.match(/"narrative_summary"\s*:\s*"((?:\\.|[^"\\])*)"/u);
    if (narMatch?.[1]) {
      const extractedNarrative = narMatch[1].replace(/\\n/g, " ").replace(/\\"/g, "\"").trim();
      const cardsMatch = trimmed.match(/"signal_cards"\s*:\s*(\[[\s\S]*?\])/u);
      let rescuedCards: ClassroomSignalCard[] = [];
      if (cardsMatch?.[1]) {
        try {
          const arr = JSON.parse(escapeBareControlCharsInJsonStrings(cardsMatch[1]));
          if (Array.isArray(arr)) rescuedCards = arr as ClassroomSignalCard[];
        } catch {
          rescuedCards = [];
        }
      }
      return {
        narrative_summary: extractedNarrative.slice(0, 220),
        signal_cards: rescuedCards.slice(0, 4),
        proposed_adaptations: [],
        review_markdown: `## 听课感受\n\n${extractedNarrative}`,
      };
    }
    const fallbackMd = trimmed.startsWith("{")
      ? "本节课堂观察已整理完成，点击展开查看完整内容。"
      : (trimmed || "本节课堂实录已记录，建议后续补充清晰语音后查看更细致观察。");
    return {
      narrative_summary: fallbackMd.replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 120),
      signal_cards: [],
      proposed_adaptations: [],
      review_markdown: fallbackMd,
    };
  }

  const narrative = typeof parsed.narrative_summary === "string"
    ? parsed.narrative_summary.trim().slice(0, 220)
    : "";

  const allowedKinds = new Set(["highlight", "pacing", "questioning", "student_evidence", "next_step"]);
  const rawCards = Array.isArray(parsed.signal_cards) ? parsed.signal_cards : [];
  const signalCards: ClassroomSignalCard[] = [];
  for (const c of rawCards.slice(0, 4)) {
    if (!c || typeof c !== "object") continue;
    const obj = c as Record<string, unknown>;
    const title = String(obj.title || "").trim().slice(0, 28);
    const body = String(obj.body || "").trim().slice(0, 180);
    if (!title || !body) continue;
    const rawKind = String(obj.kind || "highlight");
    const kind = (allowedKinds.has(rawKind) ? rawKind : "highlight") as ClassroomSignalCard["kind"];
    const evidence = typeof obj.evidence === "string" && obj.evidence.trim()
      ? obj.evidence.trim().slice(0, 80)
      : undefined;
    signalCards.push({ kind, title, body, ...(evidence ? { evidence } : {}) });
  }

  const adoptedSet = new Set(profile.adopted_dimensions.map((d) => d.key));
  const dismissedSet = new Set(profile.dismissed_keys);
  // First lesson stays zero-pressure observing unless teacher already has history
  const allowPropose = profile.recorded_sessions_count >= 1;
  const proposedAdaptations = allowPropose
    ? sanitizeDimensionList(parsed.proposed_adaptations)
        .filter((d) => !adoptedSet.has(d.key) && !dismissedSet.has(d.key))
        .slice(0, 2)
    : [];

  let reviewMd = typeof parsed.review_markdown === "string" ? parsed.review_markdown.trim() : "";
  if (!reviewMd) {
    const parts: string[] = [];
    if (narrative) parts.push(`## 听课感受\n\n${narrative}`);
    for (const card of signalCards) {
      parts.push(`### ${card.title}\n\n${card.body}${card.evidence ? `\n\n> 依据：${card.evidence}` : ""}`);
    }
    reviewMd = parts.join("\n\n") || "本节课堂实录已完成整理。";
  }

  return {
    narrative_summary: narrative || reviewMd.replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 120),
    signal_cards: signalCards,
    proposed_adaptations: proposedAdaptations,
    review_markdown: reviewMd,
  };
}
