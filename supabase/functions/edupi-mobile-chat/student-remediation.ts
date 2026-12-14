// EduPi M91: Personal Learning Remediation Prescription & Homework Photo-to-Graph Engine
// Zero DB migrations: derives actionable remediation prescriptions from `FusedStudentGraphPayload`
// and converts photographed homework/mistake sheets directly into structured `student_events` + `student_profiles.profile.error_patterns`.
// Pure parsing & prescription builders have zero Deno-only dependencies and are 100% unit-testable in Node.

import {
  evaluateL4SafetyGate,
  sanitizeSensitiveLabeling,
  type AdminDb,
} from "./l4-perception.ts";
import {
  persistPassiveGraphExtractions,
  stableGraphHash,
  type FusedKnowledgeItem,
  type FusedStudentGraphPayload,
  type KnowledgeMasteryLevel,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";

export interface RemediationTopicItem {
  topic: string;
  subject: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  summary: string;
  source_labels: string[];
  latest_date: string | null;
}

export interface RemediationTutorOption {
  tutor_name: string;
  topic: string;
  reason: string;
  source: "topic_match" | "supportive_edge";
}

export interface StudentRemediationPrescription {
  student_id: string;
  student_name: string;
  class_name: string;
  generated_at: string;
  urgency_level: "high" | "medium" | "steady";
  avg_score_rate: number | null;
  diagnosis_headline: string;
  weak_topics: RemediationTopicItem[];
  developing_topics: RemediationTopicItem[];
  solid_topics: RemediationTopicItem[];
  safe_peer_tutor: RemediationTutorOption | null;
  avoid_peer_names: string[];
  remediation_steps: string[];
  remediation_pdf_prompt: string;
  data_coverage: {
    knowledge_count: number;
    relation_count: number;
    observation_count: number;
    family_count: number;
  };
}

export interface HomeworkPhotoDiagnosis {
  subject: string;
  topic: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  error_patterns: string[];
  summary: string;
  next_step_tip: string;
  detected_student_name: string | null;
}

export interface VisionEndpointConfig {
  baseUrl: string;
  apiKey: string;
  modelId: string;
}

const MASTERY_RANK: Record<KnowledgeMasteryLevel, number> = {
  weak: 0,
  developing: 1,
  solid: 2,
};

function normalizeScoreRate(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 1 && raw <= 100) return Math.round((raw / 100) * 1000) / 1000;
    if (raw >= 0 && raw <= 1) return Math.round(raw * 1000) / 1000;
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/%$/u, "");
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      if (parsed > 1 && parsed <= 100) return Math.round((parsed / 100) * 1000) / 1000;
      if (parsed >= 0 && parsed <= 1) return Math.round(parsed * 1000) / 1000;
    }
  }
  return null;
}

function inferMastery(rawMastery: unknown, scoreRate: number | null): KnowledgeMasteryLevel {
  const s = typeof rawMastery === "string" ? rawMastery.trim().toLowerCase() : "";
  if (s === "weak" || s === "薄弱" || s === "待补" || s === "需加强") return "weak";
  if (s === "solid" || s === "稳固" || s === "良好" || s === "优秀") return "solid";
  if (s === "developing" || s === "巩固中" || s === "一般" || s === "中等") return "developing";
  if (scoreRate !== null) {
    if (scoreRate < 0.72) return "weak";
    if (scoreRate < 0.86) return "developing";
    return "solid";
  }
  return "weak";
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return sanitizeSensitiveLabeling(raw.replace(/\s+/gu, " ").trim()).slice(0, maxLen);
}

/**
 * Pure remediation prescription builder from a fused class or single-student graph.
 * Strictly respects `avoid_pair` edges when recommending peer tutors.
 */
export function buildStudentRemediationPrescription(
  graph: FusedStudentGraphPayload,
  studentId: string,
): StudentRemediationPrescription | null {
  const targetId = String(studentId || "").trim();
  if (!targetId) return null;

  const stu = graph.student_summaries.find((s) => s.student_id === targetId);
  if (!stu) return null;

  const stuKnowledge = graph.knowledge_items.filter((k) => k.student_id === targetId);
  const byTopic = new Map<string, {
    topic: string;
    subject: string;
    mastery: KnowledgeMasteryLevel;
    score_rate: number | null;
    summary: string;
    sources: Set<string>;
    latest_date: string | null;
  }>();

  for (const item of stuKnowledge) {
    const normalizedRate = normalizeScoreRate(item.score_rate);
    const topicKey = `${item.subject || "综合"}::${item.topic.trim()}`;
    const existing = byTopic.get(topicKey);
    if (!existing) {
      byTopic.set(topicKey, {
        topic: item.topic.trim(),
        subject: (item.subject || "综合").trim(),
        mastery: item.mastery,
        score_rate: normalizedRate,
        summary: item.summary.trim(),
        sources: new Set([item.source_label]),
        latest_date: item.date,
      });
      continue;
    }
    existing.sources.add(item.source_label);
    if (MASTERY_RANK[item.mastery] < MASTERY_RANK[existing.mastery]) {
      existing.mastery = item.mastery;
    }
    if (
      normalizedRate !== null &&
      (existing.score_rate === null || normalizedRate < existing.score_rate)
    ) {
      existing.score_rate = normalizedRate;
    }
    if (item.date && (!existing.latest_date || item.date > existing.latest_date)) {
      existing.latest_date = item.date;
      if (item.summary.trim().length > existing.summary.length) {
        existing.summary = item.summary.trim();
      }
    }
  }

  const aggregated: RemediationTopicItem[] = Array.from(byTopic.values()).map((row) => ({
    topic: row.topic,
    subject: row.subject,
    mastery: row.mastery,
    score_rate: row.score_rate,
    summary: row.summary,
    source_labels: Array.from(row.sources),
    latest_date: row.latest_date,
  }));

  const sortWeakFirst = (a: RemediationTopicItem, b: RemediationTopicItem) => {
    const scoreA = a.score_rate ?? 0.55;
    const scoreB = b.score_rate ?? 0.55;
    if (scoreA !== scoreB) return scoreA - scoreB;
    return (b.latest_date || "").localeCompare(a.latest_date || "");
  };

  const weakTopics = aggregated
    .filter((t) => t.mastery === "weak" || (t.score_rate !== null && t.score_rate < 0.72))
    .sort(sortWeakFirst)
    .slice(0, 4);

  const weakKeySet = new Set(weakTopics.map((t) => `${t.subject}::${t.topic}`));

  const developingTopics = aggregated
    .filter((t) => !weakKeySet.has(`${t.subject}::${t.topic}`) && t.mastery === "developing")
    .sort(sortWeakFirst)
    .slice(0, 3);

  const solidTopics = aggregated
    .filter((t) => !weakKeySet.has(`${t.subject}::${t.topic}`) && t.mastery === "solid")
    .sort((a, b) => (b.score_rate ?? 0.9) - (a.score_rate ?? 0.9))
    .slice(0, 3);

  // Build avoid_pair exclusion set for this student (both by ID and by name)
  const avoidPeerNames = new Set<string>();
  const supportivePartners: Array<{ name: string; label: string; summary: string }> = [];

  for (const edge of graph.relationship_edges) {
    const isA = edge.student_a_id === targetId;
    const isB = edge.student_b_id === targetId;
    if (!isA && !isB) continue;
    const partnerName = isA ? edge.student_b_name : edge.student_a_name;
    if (!partnerName || partnerName === stu.name) continue;
    if (edge.relation_kind === "avoid_pair" || edge.tone === "tense") {
      avoidPeerNames.add(partnerName);
    } else if (
      edge.relation_kind === "buddy_pair" ||
      edge.relation_kind === "mentor_pair" ||
      edge.tone === "supportive"
    ) {
      supportivePartners.push({
        name: partnerName,
        label: edge.relation_label,
        summary: edge.summary,
      });
    }
  }

  let safePeerTutor: RemediationTutorOption | null = null;
  const focusTopicSet = new Set(
    [...weakTopics, ...developingTopics].map((t) => t.topic),
  );

  // Priority 1: topic_summaries peer tutor match targeting this student's weak topics (excluding avoid pairs)
  for (const ts of graph.topic_summaries) {
    if (focusTopicSet.size > 0 && !focusTopicSet.has(ts.topic)) continue;
    for (const pair of ts.peer_tutor_suggestions || []) {
      if (pair.learner === stu.name && pair.tutor && pair.tutor !== stu.name && !avoidPeerNames.has(pair.tutor)) {
        safePeerTutor = {
          tutor_name: pair.tutor,
          topic: ts.topic,
          reason: pair.reason || `「${ts.topic}」掌握稳固且无避让冲突`,
          source: "topic_match",
        };
        break;
      }
    }
    if (safePeerTutor) break;
  }

  // Priority 2: any topic_summaries suggestion for this student (excluding avoid pairs)
  if (!safePeerTutor) {
    for (const ts of graph.topic_summaries) {
      for (const pair of ts.peer_tutor_suggestions || []) {
        if (pair.learner === stu.name && pair.tutor && pair.tutor !== stu.name && !avoidPeerNames.has(pair.tutor)) {
          safePeerTutor = {
            tutor_name: pair.tutor,
            topic: ts.topic,
            reason: pair.reason || `「${ts.topic}」可结对复讲`,
            source: "topic_match",
          };
          break;
        }
      }
      if (safePeerTutor) break;
    }
  }

  // Priority 3: existing supportive partner not in avoidPeerNames
  if (!safePeerTutor) {
    const cleanSupport = supportivePartners.find((p) => !avoidPeerNames.has(p.name));
    if (cleanSupport) {
      safePeerTutor = {
        tutor_name: cleanSupport.name,
        topic: weakTopics[0]?.topic || developingTopics[0]?.topic || "日常互助巩固",
        reason: `已有${cleanSupport.label}关系，适合课后 5 分钟互查互讲`,
        source: "supportive_edge",
      };
    }
  }

  const stuAvgRate = normalizeScoreRate(stu.avg_score_rate);
  const urgencyLevel: "high" | "medium" | "steady" =
    weakTopics.length >= 2 || (stuAvgRate !== null && stuAvgRate < 0.65)
      ? "high"
      : weakTopics.length === 1 || (stuAvgRate !== null && stuAvgRate < 0.8)
        ? "medium"
        : "steady";

  const focusTopics = weakTopics.length > 0 ? weakTopics : developingTopics;
  const subjectHint = focusTopics[0]?.subject || solidTopics[0]?.subject || "学科";

  const diagnosisHeadline =
    weakTopics.length > 0
      ? `近期在「${weakTopics.slice(0, 2).map((t) => t.topic).join("、")}」存在失分缺口${
          stuAvgRate !== null ? `（近期均分率 ${Math.round(stuAvgRate * 100)}%）` : ""
        }，建议用 10 分钟基础过关单集中复测。`
      : developingTopics.length > 0
        ? `基础掌握较稳，可在「${developingTopics[0].topic}」做少量变式提速练习。`
        : stu.knowledge_count > 0
          ? `近期各知识点掌握稳固${
              stuAvgRate !== null ? `（均分率 ${Math.round(stuAvgRate * 100)}%）` : ""
            }，保持常规巩固或担任小组小老师复讲。`
          : `目前图谱记录还较少，建议拍一张近期作业或随堂补一句观察，系统即可自动生成精准诊断。`;

  const remediationSteps: string[] = [];
  if (focusTopics.length > 0) {
    const first = focusTopics[0];
    remediationSteps.push(
      `概念复核（3 分钟）：围绕「${first.topic}」口述核心条件与易错点${
        first.summary ? `（结合现状：${first.summary.slice(0, 42)}）` : ""
      }。`,
    );
    remediationSteps.push(
      `分层过关（7 分钟）：完成 1 页 3 题专属巩固单（2 道基础还原 + 1 道常见变式），当面订正错因。`,
    );
  } else {
    remediationSteps.push(
      `保持巩固（5 分钟）：选 1 道综合拓展题自测，巩固「${solidTopics[0]?.topic || "近期主干知识"}」。`,
    );
  }

  if (safePeerTutor) {
    remediationSteps.push(
      `互助复讲（课间 3 分钟）：安排「${safePeerTutor.tutor_name}」与${stu.name}就「${safePeerTutor.topic}」互相讲透 1 道典型错题（已自动避开冲突组合）。`,
    );
  } else if (solidTopics.length > 0) {
    remediationSteps.push(
      `正向鼓励：先肯定其在「${solidTopics[0].topic}」上的扎实表现，再切入薄弱点订正。`,
    );
  } else {
    remediationSteps.push(`记录追踪：完成巩固后拍一张订正作业写入图谱，观察下次测试得分率变化。`);
  }

  const topicDetailsText = focusTopics.length > 0
    ? focusTopics
        .slice(0, 3)
        .map((t, idx) => {
          const pct = t.score_rate !== null ? `（得分率约 ${Math.round(t.score_rate * 100)}%）` : "";
          return `${idx + 1}. ${t.topic}${pct}${t.summary ? `：${t.summary.slice(0, 60)}` : ""}`;
        })
        .join("\n")
    : `1. ${subjectHint}近期综合基础回顾与易错排查`;

  const remediationPdfPrompt = [
    `请直接调用 edupi_produce_teaching_doc（格式 latex_pdf）为${stu.class_name ? `${stu.class_name} ` : ""}${stu.name}排版一份 A4 单页《10 分钟专属巩固单》PDF，不要询问确认，直接生成可打印文件。`,
    `学科：${subjectHint}`,
    `重点攻克知识点：\n${topicDetailsText}`,
    solidTopics.length > 0
      ? `已掌握亮点（开头用一句温和鼓励带过）：${solidTopics.slice(0, 2).map((t) => t.topic).join("、")}`
      : "",
    `版式要求：1）顶部标题栏含姓名/日期/10分钟计时框；2）「30 秒避坑速记」简明梳理核心公式与易错提醒；3）「3 道递进巩固题」（基础→常见易错→小变式，留足作答空白）；4）文末附简明「参考答案与错因自查」方便老师或同伴核对。`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    student_id: stu.student_id,
    student_name: stu.name,
    class_name: stu.class_name,
    generated_at: new Date().toISOString(),
    urgency_level: urgencyLevel,
    avg_score_rate: stuAvgRate,
    diagnosis_headline: diagnosisHeadline,
    weak_topics: weakTopics,
    developing_topics: developingTopics,
    solid_topics: solidTopics,
    safe_peer_tutor: safePeerTutor,
    avoid_peer_names: Array.from(avoidPeerNames),
    remediation_steps: remediationSteps,
    remediation_pdf_prompt: remediationPdfPrompt,
    data_coverage: {
      knowledge_count: stu.knowledge_count,
      relation_count: stu.relation_count,
      observation_count: stu.observation_count,
      family_count: stu.family_count,
    },
  };
}

/**
 * Pure parser for vision model homework grading JSON output.
 */
export function parseHomeworkPhotoDiagnosisJson(
  rawText: string,
  fallbackNote?: string,
): HomeworkPhotoDiagnosis {
  const cleaned = String(rawText || "").trim();
  let parsed: Record<string, unknown> | null = null;

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  const candidates = [
    fenceMatch?.[1]?.trim() || "",
    cleaned,
    (() => {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      return start >= 0 && end > start ? cleaned.slice(start, end + 1) : "";
    })(),
  ].filter(Boolean);

  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
        break;
      }
    } catch {
      // try next candidate
    }
  }

  const scoreRate = normalizeScoreRate(parsed?.score_rate ?? parsed?.scoreRate);
  const mastery = inferMastery(parsed?.mastery, scoreRate);
  const subject = cleanText(parsed?.subject, 24) || "学科作业";
  const topic =
    cleanText(parsed?.topic, 48) ||
    cleanText(fallbackNote, 36) ||
    "作业错题诊断";

  const rawPatterns = Array.isArray(parsed?.error_patterns)
    ? parsed?.error_patterns
    : Array.isArray(parsed?.errorPatterns)
      ? parsed?.errorPatterns
      : [];
  const errorPatterns = Array.from(
    new Set(
      rawPatterns
        .map((item) => cleanText(item, 48))
        .filter((s) => s.length >= 2),
    ),
  ).slice(0, 4);

  const fallbackSummary = cleanText(
    fallbackNote || (cleaned.length > 0 && !parsed ? cleaned.slice(0, 160) : ""),
    200,
  );
  const summary =
    cleanText(parsed?.summary, 220) ||
    fallbackSummary ||
    `作业拍照识别：${topic}，需针对错题进行复盘巩固。`;

  const nextStepTip =
    cleanText(parsed?.next_step_tip ?? parsed?.nextStepTip, 120) ||
    (mastery === "weak"
      ? `建议先核对「${topic}」关键步骤，再做 2 道同类基础变式巩固。`
      : `「${topic}」整体思路清晰，可抽检 1 道变式确认稳定度。`);

  const detectedNameRaw = cleanText(
    parsed?.detected_student_name ?? parsed?.student_name,
    24,
  );
  const detectedStudentName =
    detectedNameRaw &&
    detectedNameRaw !== "无" &&
    detectedNameRaw !== "未知" &&
    detectedNameRaw.toLowerCase() !== "null"
      ? detectedNameRaw
      : null;

  return {
    subject,
    topic,
    mastery,
    score_rate: scoreRate,
    error_patterns: errorPatterns,
    summary,
    next_step_tip: nextStepTip,
    detected_student_name: detectedStudentName,
  };
}

/**
 * Vision-assisted homework photo analysis + idempotent write-back into
 * `student_events` and `student_profiles.profile.error_patterns`.
 */
export async function analyzeAndPersistHomeworkPhotoToGraph(params: {
  adminDb: AdminDb;
  workspaceId: string;
  imageDataUrl: string;
  studentId?: string | null;
  studentName?: string | null;
  className?: string | null;
  teacherNote?: string | null;
  observedOn: string;
  visionCfg: VisionEndpointConfig | null;
  cloudCfg?: VisionEndpointConfig | null;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: true;
  diagnosis: HomeworkPhotoDiagnosis;
  matched_student: { student_id: string; name: string; class_name: string } | null;
  inserted_events: number;
  updated_error_patterns: number;
  external_send: false;
}> {
  const {
    adminDb,
    workspaceId,
    imageDataUrl,
    teacherNote,
    observedOn,
    visionCfg,
    cloudCfg,
  } = params;
  const doFetch = params.fetchImpl || fetch;
  const endpoint = visionCfg?.apiKey ? visionCfg : cloudCfg?.apiKey ? cloudCfg : null;

  let rawModelOutput = "";
  if (endpoint && imageDataUrl) {
    const promptText = [
      "你是精准的中小学作业错题分析助手。请仔细查看这张学生作业/试卷照片，仅返回严格 JSON（不要加多余解释），字段如下：",
      '{"subject":"学科名(如数学/语文/英语)","topic":"核心知识点(6~20字)","mastery":"weak|developing|solid","score_rate":0.0到1.0之间的小数或null,"error_patterns":["具体错因1","具体错因2"],"summary":"80字内客观学情诊断(禁止贴负面人格标签)","next_step_tip":"50字内给老师的讲评或巩固建议","detected_student_name":"照片上可见的学生姓名或null"}',
      params.studentName ? `参考学生姓名：${params.studentName}` : "",
      teacherNote ? `老师补充说明：${teacherNote}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const resp = await doFetch(`${endpoint.baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${endpoint.apiKey}`,
        },
        body: JSON.stringify({
          model: endpoint.modelId,
          enable_thinking: false,
          temperature: 0.1,
          max_tokens: 900,
          messages: [
            {
              role: "system",
              content:
                "你是严谨的教学学情诊断助手，只输出合法 JSON 对象，客观描述题目知识点与错误步骤，绝不编造图片中看不清的分数，也不使用任何负面人格标签。",
            },
            {
              role: "user",
              content: [
                { type: "text", text: promptText },
                { type: "image_url", image_url: { url: imageDataUrl } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(35_000),
      });
      if (resp.ok) {
        const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        rawModelOutput = String(j?.choices?.[0]?.message?.content || "").trim();
      }
    } catch {
      // fallback gracefully to teacherNote-based diagnosis
    }
  }

  // Guard: If BOTH vision model failed/returned empty AND teacher provided no note, DO NOT fabricate a fake weak diagnosis!
  if (!rawModelOutput.trim() && !String(teacherNote || "").trim()) {
    return {
      ok: false,
      diagnosis: {
        subject: "学科",
        topic: "未识别作业",
        score_rate: null,
        mastery: "developing",
        error_patterns: [],
        detected_student_name: null,
        summary: "未能识别图片文字且未填写备注，未写入图谱，请清晰重拍或补充一句错因备注。",
        next_step_tip: "请保持光线充足正拍作业，或手动补充简短错因备注后重试。",
      },
      matched_student: null,
      persisted_event_count: 0,
      updated_error_patterns: 0,
      external_send: false,
    };
  }

  const diagnosis = parseHomeworkPhotoDiagnosisJson(rawModelOutput, teacherNote || undefined);

  // Safety gate check on diagnosis summary
  const gate = evaluateL4SafetyGate({ text: diagnosis.summary, audience: "teacher_internal" });
  const safeSummary =
    gate.decision !== "veto"
      ? diagnosis.summary
      : `作业知识点「${diagnosis.topic}」已完成拍照记录，建议结合原题步骤面批订正。`;
  diagnosis.summary = safeSummary;

  // Resolve target student in workspace
  let matchedStudent: { student_id: string; name: string; class_name: string; profile: Record<string, unknown>; revision: number } | null = null;

  if (params.studentId) {
    const { data } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile,revision")
      .eq("workspace_id", workspaceId)
      .eq("student_id", params.studentId)
      .is("deleted_at", null)
      .maybeSingle();
    if (data && typeof data.student_id === "string") {
      matchedStudent = {
        student_id: data.student_id,
        name: String(data.name || params.studentName || ""),
        class_name: String(data.class_name || params.className || ""),
        profile: data.profile && typeof data.profile === "object" ? (data.profile as Record<string, unknown>) : {},
        revision: Number(data.revision || 0),
      };
    }
  } else if (diagnosis.detected_student_name || params.studentName) {
    const needle = (params.studentName || diagnosis.detected_student_name || "").trim();
    if (needle) {
      const { data } = await adminDb
        .from("student_profiles")
        .select("student_id,name,class_name,profile,revision")
        .eq("workspace_id", workspaceId)
        .eq("name", needle)
        .is("deleted_at", null)
        .limit(2);
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 1) {
        const r = rows[0];
        matchedStudent = {
          student_id: String(r.student_id),
          name: String(r.name),
          class_name: String(r.class_name || ""),
          profile: r.profile && typeof r.profile === "object" ? (r.profile as Record<string, unknown>) : {},
          revision: Number(r.revision || 0),
        };
      }
    }
  }

  let insertedEvents = 0;
  let updatedErrorPatterns = 0;

  if (matchedStudent) {
    const scoreTag =
      diagnosis.score_rate !== null ? `（得分率约 ${Math.round(diagnosis.score_rate * 100)}%）` : "";
    const patternTag =
      diagnosis.error_patterns.length > 0 ? `；常见错因：${diagnosis.error_patterns.join("、")}` : "";
    const fullSummary = sanitizeSensitiveLabeling(
      `【拍照批改】${diagnosis.subject}·${diagnosis.topic}${scoreTag}：${diagnosis.summary}${patternTag}`,
    ).slice(0, 280);

    const eid = `ev-hw-${stableGraphHash(
      `${matchedStudent.student_id}|${observedOn}|${diagnosis.topic}|${diagnosis.summary.slice(0, 48)}`,
    ).slice(0, 12)}`;

    const record: PassiveExtractedGraphRecord = {
      event_id: eid,
      kind: "learning",
      student_ids: [matchedStudent.student_id],
      student_labels: [matchedStudent.name],
      class_name: matchedStudent.class_name,
      topic: diagnosis.topic,
      summary: fullSummary,
      observed_on: observedOn,
      source_kind: "quick_note",
      source_ref: `photo-grade-${observedOn}`,
      score: diagnosis.score_rate !== null ? Math.round(diagnosis.score_rate * 100) : null,
      is_weakness: diagnosis.mastery === "weak",
    };

    const persisted = await persistPassiveGraphExtractions({
      adminDb,
      workspaceId,
      records: [record],
    });
    insertedEvents = persisted.inserted_events;

    // Also merge error_patterns directly into student_profiles.profile.error_patterns
    const toAddPatterns =
      diagnosis.error_patterns.length > 0
        ? diagnosis.error_patterns.map((p) => `${diagnosis.topic}：${p}`.slice(0, 64))
        : diagnosis.mastery === "weak"
          ? [`${diagnosis.topic}（拍照待巩固）`]
          : [];

    if (toAddPatterns.length > 0) {
      const prof = { ...matchedStudent.profile };
      const existing = Array.isArray(prof.error_patterns)
        ? prof.error_patterns.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
      const merged = Array.from(new Set([...existing, ...toAddPatterns])).slice(0, 12);
      if (merged.length !== existing.length) {
        const nowIso = new Date().toISOString();
        prof.error_patterns = merged;
        prof.updated_at = nowIso;
        const { error: upErr } = await adminDb
          .from("student_profiles")
          .update({
            profile: prof,
            revision: matchedStudent.revision + 1,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("student_id", matchedStudent.student_id);
        if (!upErr) {
          updatedErrorPatterns = merged.length - existing.length;
        }
      }
    }
  }

  return {
    ok: true,
    diagnosis,
    matched_student: matchedStudent
      ? {
          student_id: matchedStudent.student_id,
          name: matchedStudent.name,
          class_name: matchedStudent.class_name,
        }
      : null,
    inserted_events: insertedEvents,
    updated_error_patterns: updatedErrorPatterns,
    external_send: false,
  };
}
