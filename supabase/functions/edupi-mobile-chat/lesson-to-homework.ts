// EduPi M98 (#3): Classroom Recording Sticking-Points -> Fused Graph + Tonight 3-Tier Homework Plan
// Zero DB migrations: extracts high-friction concepts & misconceptions from a classroom recording,
// syncs idempotently into `student_events`, and builds a ready-to-generate 3-tier homework proposal.

import {
  matchRosterStudentsInText,
  sanitizeSensitiveLabeling,
  type AdminDb,
} from "./l4-perception.ts";
import {
  classesRoughlyMatch,
  persistPassiveGraphExtractions,
  stableGraphHash,
  type FusedStudentGraphPayload,
  type FusionRecordingInput,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";

export interface RecordingStickingPoint {
  topic: string;
  misconception: string;
  weak_count_in_graph: number;
  evidence_snippet: string;
}

export interface TonightHomeworkTier {
  tier_id: "foundation" | "consolidate" | "extension";
  label: string;
  student_count: number;
  sample_students: string[];
  goal: string;
  question_plan: string;
}

export interface RecordingHomeworkSyncPlan {
  recording_id: string;
  lesson_title: string;
  subject: string;
  class_name: string;
  recorded_on: string;
  sticking_points: RecordingStickingPoint[];
  mentioned_students: Array<{ student_id: string; name: string }>;
  tiers: TonightHomeworkTier[];
  homework_prompt: string;
  sync_records: PassiveExtractedGraphRecord[];
}

const STICKING_CUE_RE = /(易错|卡壳|混淆|漏写|漏掉|忘记|符号错|去分母|变号|辅助线|难点|反复讲|再讲|没听懂|答错|薄弱|出错|步骤缺|审题错|注意)/u;

function extractKnowledgePointLabels(raw: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (typeof item === "string" && item.trim().length >= 2) {
      out.push(item.trim().slice(0, 36));
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const label = String(obj.topic ?? obj.name ?? obj.title ?? obj.point ?? "").trim();
      if (label.length >= 2) out.push(label.slice(0, 36));
    }
  }
  return Array.from(new Set(out)).slice(0, 8);
}

/**
 * Pure extractor: pulls high-friction sticking points & misconceptions from a classroom recording
 * and merges with fused student graph to generate tonight's 3-tier homework proposal.
 */
export function extractRecordingStickingPointsAndHomeworkPlan(params: {
  recording: FusionRecordingInput;
  fusedGraph: FusedStudentGraphPayload;
  observedOn: string;
}): RecordingHomeworkSyncPlan {
  const { recording, fusedGraph, observedOn } = params;
  const lessonTitle = String(recording.lesson_title || "本节课堂实录").trim().slice(0, 60);
  const subject = String(recording.subject || fusedGraph.topic_summaries[0]?.subject || "学科").trim();
  const recordedOn = String(recording.recorded_at || observedOn).slice(0, 10) || observedOn;

  const classStudents = fusedGraph.student_summaries.filter((s) =>
    recording.class_name ? classesRoughlyMatch(s.class_name, recording.class_name) : true,
  );
  const activeStudents = classStudents.length > 0 ? classStudents : fusedGraph.student_summaries;
  const canonicalClass =
    (activeStudents[0]?.class_name || "").trim() || String(recording.class_name || "本班").trim();

  const kpLabels = extractKnowledgePointLabels(recording.knowledge_points);
  const reviewBody = [
    String(recording.narrative_summary || ""),
    String(recording.review_markdown || ""),
  ]
    .filter(Boolean)
    .join("\n");
  const transcriptText = String(recording.transcript || "").slice(0, 6000);
  const combinedText = `${reviewBody}\n${transcriptText}`;

  const sentences = combinedText
    .split(/[。！？；;\n]+/u)
    .map((s) => s.replace(/^[#*\-\d.\s]+/u, "").trim())
    .filter((s) => s.length >= 6 && s.length <= 160);

  const cueSentences = sentences.filter((s) => STICKING_CUE_RE.test(s));

  const stickingPoints: RecordingStickingPoint[] = [];
  const seenTopics = new Set<string>();

  const graphWeakByTopic = new Map<string, number>();
  for (const ts of fusedGraph.topic_summaries || []) {
    graphWeakByTopic.set(ts.topic, ts.weak_students.length);
  }

  const lookupWeakCount = (topic: string): number => {
    for (const [k, cnt] of graphWeakByTopic.entries()) {
      if (k === topic || k.includes(topic) || topic.includes(k)) return cnt;
    }
    return 0;
  };

  // 1. Pair explicit knowledge points with cue sentences
  for (const kp of kpLabels) {
    if (stickingPoints.length >= 4) break;
    const hit = cueSentences.find((s) => s.includes(kp)) || sentences.find((s) => s.includes(kp));
    if (!hit && kpLabels.length > 3 && lookupWeakCount(kp) === 0) continue;
    seenTopics.add(kp);
    stickingPoints.push({
      topic: kp,
      misconception: sanitizeSensitiveLabeling(hit || `课堂重点「${kp}」需结合例题步骤再巩固`).slice(0, 110),
      weak_count_in_graph: lookupWeakCount(kp),
      evidence_snippet: sanitizeSensitiveLabeling(hit || lessonTitle).slice(0, 90),
    });
  }

  // 2. Pull additional sticking cues from review/transcript sentences
  for (const sent of cueSentences) {
    if (stickingPoints.length >= 4) break;
    const matchedTopic =
      (fusedGraph.topic_summaries || []).find((ts) => sent.includes(ts.topic))?.topic ||
      sent.match(/(?:在|对|关于|讲到)([\u4e00-\u9fffA-Za-z0-9]{2,14})(?:时|上|易错|卡壳|容易|漏|混淆)/u)?.[1] ||
      lessonTitle.replace(/第?\d+[课时节讲]/gu, "").trim().slice(0, 20);
    if (!matchedTopic || seenTopics.has(matchedTopic)) continue;
    seenTopics.add(matchedTopic);
    stickingPoints.push({
      topic: matchedTopic,
      misconception: sanitizeSensitiveLabeling(sent).slice(0, 110),
      weak_count_in_graph: lookupWeakCount(matchedTopic),
      evidence_snippet: sanitizeSensitiveLabeling(sent).slice(0, 90),
    });
  }

  // 3. Fallback: if no explicit cues found, anchor on lesson title + top fused weak topic
  if (stickingPoints.length === 0) {
    const topWeak = fusedGraph.topic_summaries?.[0];
    stickingPoints.push({
      topic: topWeak?.topic || lessonTitle.slice(0, 24),
      misconception: topWeak
        ? `结合本节《${lessonTitle}》，全班在「${topWeak.topic}」仍有 ${topWeak.weak_students.length} 人待巩固`
        : `巩固本节《${lessonTitle}》核心概念与规范书写步骤`,
      weak_count_in_graph: topWeak?.weak_students.length ?? 0,
      evidence_snippet: lessonTitle,
    });
  }

  // Match roster students ONLY when mentioned near an actual learning/difficulty cue (NEVER neutral mentions like "擦黑板")
  const rosterNames = activeStudents.map((s) => s.name).filter((n) => n.length >= 2);
  const LEARNING_CUE_RE = /卡壳|错|不会|漏|忘|混淆|答错|订正|没理解|待巩固|薄弱|板演|提问|回答|步骤|计算|解题|方程|函数|几何/u;
  const studentMentionSentences = combinedText.slice(0, 4000).split(/[。！？；\n]+/u).filter(Boolean);
  const matchedNameSet = new Set<string>();
  for (const sent of studentMentionSentences) {
    if (!LEARNING_CUE_RE.test(sent)) continue;
    for (const nm of matchRosterStudentsInText(sent, rosterNames)) {
      matchedNameSet.add(nm);
    }
  }
  const mentionedStudents = Array.from(matchedNameSet)
    .slice(0, 8)
    .map((nm) => activeStudents.find((s) => s.name === nm))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .map((s) => ({ student_id: s.student_id, name: s.name }));

  // Build 3-tier tonight homework cohorts from fused graph scores
  const foundation: string[] = [];
  const consolidate: string[] = [];
  const extension: string[] = [];
  for (const s of activeStudents) {
    const rate =
      typeof s.avg_score_rate === "number" && Number.isFinite(s.avg_score_rate)
        ? s.avg_score_rate <= 1
          ? Math.round(s.avg_score_rate * 100)
          : Math.round(s.avg_score_rate)
        : 76;
    if (rate < 70) foundation.push(s.name);
    else if (rate < 86) consolidate.push(s.name);
    else extension.push(s.name);
  }

  const focusListText = stickingPoints.map((p) => p.topic).join("、");
  const tiers: TonightHomeworkTier[] = [
    {
      tier_id: "foundation",
      label: "A 组 · 基础保底",
      student_count: foundation.length,
      sample_students: foundation.slice(0, 6),
      goal: `围绕「${stickingPoints[0].topic}」把例题原步骤拆解练熟，确保不丢基础分`,
      question_plan: "4 道概念辨析/仿例基础题（附步骤脚手架提示）",
    },
    {
      tier_id: "consolidate",
      label: "B 组 · 巩固提升",
      student_count: consolidate.length,
      sample_students: consolidate.slice(0, 6),
      goal: `针对「${focusListText}」做易错陷阱对比变式，训练规范书写`,
      question_plan: "3 道中档变式题 + 1 道典型错因改错题",
    },
    {
      tier_id: "extension",
      label: "C 组 · 拔高拓展",
      student_count: extension.length,
      sample_students: extension.slice(0, 6),
      goal: `用「${stickingPoints[0].topic}」做综合迁移与一题多解训练`,
      question_plan: "2 道综合变式 + 1 道开放探究压轴题",
    },
  ];

  // Build idempotent graph sync records: ONLY attach personal student_ids when explicitly evidenced in learning cues;
  // otherwise keep class-level (empty student_ids) so innocent students are NEVER falsely marked weak.
  const syncRecords: PassiveExtractedGraphRecord[] = [];
  const targetForSync = mentionedStudents.slice(0, 6);

  for (const sp of stickingPoints.slice(0, 3)) {
    const stuIds = targetForSync.map((s) => s.student_id);
    const stuLabels = targetForSync.map((s) => s.name);
    syncRecords.push({
      event_id: `ev-rec-${stableGraphHash(`${recording.recording_id}|${sp.topic}`).slice(0, 12)}`,
      kind: "learning",
      student_ids: stuIds,
      student_labels: stuLabels,
      class_name: canonicalClass,
      topic: sp.topic.slice(0, 48),
      summary: `[课堂实录回流·${lessonTitle}] ${sp.misconception}`.slice(0, 220),
      observed_on: recordedOn,
      source_kind: "recording",
      source_ref: `recording:${recording.recording_id}`,
      is_weakness: stuIds.length > 0,
    });
  }

  const homeworkPrompt = [
    `请按我的默认文档格式直接调用 edupi_produce_teaching_doc 为${canonicalClass}【${subject}】生成今晚《${lessonTitle} · 课后三层分层作业》，不要反问确认，直接生成文件。`,
    `本节课堂实录抓到的高频卡壳点与错因：${stickingPoints.map((p) => `「${p.topic}」(${p.misconception.slice(0, 48)})`).join("；")}`,
    `分层结构：`,
    `- A 组（基础保底，${foundation.length} 人）：${tiers[0].question_plan}`,
    `- B 组（巩固提升，${consolidate.length} 人）：${tiers[1].question_plan}`,
    `- C 组（拔高拓展，${extension.length} 人）：${tiers[2].question_plan}`,
    `要求：卷面禁止出现任何学生姓名，解答/计算题不画横线留纯净空行。`,
  ].join("\n");

  return {
    recording_id: recording.recording_id,
    lesson_title: lessonTitle,
    subject,
    class_name: canonicalClass,
    recorded_on: recordedOn,
    sticking_points: stickingPoints,
    mentioned_students: mentionedStudents,
    tiers,
    homework_prompt: homeworkPrompt,
    sync_records: syncRecords,
  };
}

export async function commitRecordingStickingPointsToGraph(params: {
  adminDb: AdminDb;
  workspaceId: string;
  recording: FusionRecordingInput;
  fusedGraph: FusedStudentGraphPayload;
  observedOn: string;
}): Promise<{
  ok: true;
  plan: RecordingHomeworkSyncPlan;
  inserted_events: number;
  external_send: false;
}> {
  const plan = extractRecordingStickingPointsAndHomeworkPlan(params);
  let insertedEvents = 0;
  if (plan.sync_records.length > 0) {
    const persisted = await persistPassiveGraphExtractions({
      adminDb: params.adminDb,
      workspaceId: params.workspaceId,
      records: plan.sync_records,
    });
    insertedEvents = persisted.inserted_events;
  }
  return {
    ok: true,
    plan,
    inserted_events: insertedEvents,
    external_send: false,
  };
}
