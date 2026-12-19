// EduPi M90: Unified Student Knowledge Graph, Relationship Graph, Coverage Radar & Passive Capture Engine
// Zero DB migrations: fuses live `zhixue_snapshots`, `classroom_studios` (seating/buddy/avoid/duty/points/mentor),
// `student_profiles` (error_patterns/traits/trajectory/parent_notes), `student_events`, and `classroom_recordings`.
// Pure fusion & extraction helpers have zero Deno-only dependencies and are 100% unit-testable in Node.

import {
  evaluateL4SafetyGate,
  matchRosterStudentsInText,
  sanitizeSensitiveLabeling,
  type AdminDb,
} from "./l4-perception.ts";
import { checkZeroNameLeak } from "./classroom-studios.ts";

export type FusedGraphSource =
  | "zhixue"
  | "seating"
  | "mentor"
  | "duty"
  | "points"
  | "event"
  | "profile"
  | "recording"
  | "grade_import";

export type KnowledgeMasteryLevel = "weak" | "developing" | "solid";

export type RelationshipKind =
  | "buddy_pair"
  | "mentor_pair"
  | "avoid_pair"
  | "same_desk"
  | "study_group"
  | "duty_team"
  | "peer_interaction";

export interface FusedKnowledgeItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string;
  subject: string;
  topic: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  summary: string;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface FusedRelationshipEdge {
  id: string;
  student_a_id: string;
  student_a_name: string;
  student_b_id: string;
  student_b_name: string;
  class_name: string;
  relation_kind: RelationshipKind;
  relation_label: string;
  tone: "supportive" | "tense" | "neutral";
  summary: string;
  group_label?: string | null;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface FusedFamilyItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string;
  contact_label: string;
  summary: string;
  date: string | null;
  source: "parent_note" | "event";
}

export interface StudentCoverageEntry {
  student_id: string;
  name: string;
  class_name: string;
  knowledge_count: number;
  relation_count: number;
  observation_count: number;
  family_count: number;
  avg_score_rate: number | null;
  traits: string[];
  last_observed_at: string | null;
  days_since_last_observation: number | null;
  is_quiet_blindspot: boolean;
}

export interface KnowledgeTopicSummary {
  topic: string;
  subject: string;
  weak_students: string[];
  developing_students: string[];
  solid_students: string[];
  avg_score_rate: number | null;
  source_count: number;
  peer_tutor_suggestions: Array<{ tutor: string; learner: string; reason: string }>;
}

export interface ClassCoverageRadar {
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  observation_covered: number;
  family_covered: number;
  blindspot_count: number;
  source_breakdown: Record<string, number>;
  blindspot_students: StudentCoverageEntry[];
}

export interface FusedStudentGraphPayload {
  generated_at: string;
  class_filter: string;
  single_student_id: string | null;
  knowledge_items: FusedKnowledgeItem[];
  relationship_edges: FusedRelationshipEdge[];
  family_items: FusedFamilyItem[];
  topic_summaries: KnowledgeTopicSummary[];
  coverage_radar: ClassCoverageRadar;
  student_summaries: StudentCoverageEntry[];
}

export interface FusionStudentInput {
  student_id: string;
  name: string;
  class_name?: string | null;
  profile?: {
    traits?: unknown;
    error_patterns?: unknown;
    trajectory?: unknown;
    parent_notes?: unknown;
  } | null;
}

export interface FusionEventInput {
  event_id: string;
  kind?: string | null;
  class_name?: string | null;
  student_ids?: string[] | null;
  student_labels?: string[] | null;
  topic?: string | null;
  canonical_topic?: string | null;
  summary?: string | null;
  observed_on?: string | null;
  recorded_at?: string | null;
  updated_at?: string | null;
}

export interface FusionZhixueSnapshotInput {
  snapshot_key?: string;
  class_name?: string | null;
  subject_name?: string | null;
  month?: string | null;
  synced_at?: string | null;
  students_json?: Array<{
    studentId?: string;
    name?: string | null;
    averageScoreRate?: number | null;
    records?: Array<{
      homeworkId?: string;
      title?: string | null;
      deployedAt?: string | null;
      score?: number | null;
      scoreRate?: number | null;
      classRank?: number | null;
    }>;
  }> | null;
  weak_points_json?: Array<{
    title?: string | null;
    topic?: string | null;
    avgScoreRate?: number | null;
    errorRate?: number | null;
    lowCount?: number;
    sampleStudents?: string[];
  }> | null;
}

export interface FusionStudioInput {
  kind: string;
  class_name?: string | null;
  updated_at?: string | null;
  state_json?: Record<string, unknown> | null;
}

export interface FusionRecordingInput {
  recording_id: string;
  lesson_title?: string | null;
  subject?: string | null;
  class_name?: string | null;
  recorded_at?: string | null;
  transcript?: string | null;
  narrative_summary?: string | null;
  review_markdown?: string | null;
  knowledge_points?: unknown;
}

export interface PassiveExtractedGraphRecord {
  event_id: string;
  kind: "learning" | "interaction" | "family";
  student_ids: string[];
  student_labels: string[];
  class_name: string;
  topic: string;
  summary: string;
  observed_on: string;
  source_kind: "chat" | "recording" | "grade_import" | "quick_note";
  source_ref: string;
  score?: number | null;
  is_weakness?: boolean;
}

const SOURCE_LABELS: Record<FusedGraphSource, string> = {
  zhixue: "智学网",
  seating: "排座",
  mentor: "师徒结对",
  duty: "值日分工",
  points: "课堂积分",
  event: "课堂观察",
  profile: "学生档案",
  recording: "课堂实录",
  grade_import: "成绩表导入",
};

const RELATION_LABELS: Record<RelationshipKind, string> = {
  buddy_pair: "互助结对",
  mentor_pair: "师徒结对",
  avoid_pair: "需避让同桌",
  same_desk: "同桌",
  study_group: "学习小组",
  duty_team: "值日搭档",
  peer_interaction: "同伴互动",
};

const RELATION_PRIORITY: Record<RelationshipKind, number> = {
  avoid_pair: 100,
  buddy_pair: 95,
  mentor_pair: 92,
  peer_interaction: 85,
  same_desk: 70,
  study_group: 45,
  duty_team: 35,
};

export function stableGraphHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function normalizeScorePct(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  if (raw > 0 && raw <= 1.0001) return Math.round(raw * 100);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function classifyMasteryFromRate(ratePct: number | null): KnowledgeMasteryLevel {
  if (ratePct === null) return "developing";
  if (ratePct < 65) return "weak";
  if (ratePct >= 85) return "solid";
  return "developing";
}

function classifyMasteryFromText(text: string): KnowledgeMasteryLevel {
  if (/(错|薄弱|卡壳|不会|漏|未掌握|失分|缺交|下滑|偏弱|易错|混淆)/u.test(text)) {
    return "weak";
  }
  if (/(全对|掌握|熟练|举一反三|稳固|突出|优秀|进步明显|满分|答对|很稳|扎实)/u.test(text)) {
    return "solid";
  }
  return "developing";
}

function inferInteractionToneFromText(text: string): "supportive" | "tense" | "neutral" {
  if (/(合作|互助|帮|带动|分享|默契|鼓励|积极|友好|师徒|结对|讲解)/u.test(text)) return "supportive";
  if (/(冲突|争吵|分歧|打闹|矛盾|摩擦|紧张|讲话|小话|分心|避让|干扰|走神)/u.test(text)) return "tense";
  return "neutral";
}

function inferFamilyContactLabel(note: string): string {
  if (/母亲|妈妈|母/u.test(note)) return "母亲";
  if (/父亲|爸爸|父/u.test(note)) return "父亲";
  if (/爷爷|奶奶|祖父|祖母/u.test(note)) return "祖辈";
  if (/外公|外婆|姥姥|姥爷/u.test(note)) return "外祖辈";
  if (/家访|面谈/u.test(note)) return "家访面谈";
  if (/微信|群/u.test(note)) return "微信沟通";
  if (/电话|致电/u.test(note)) return "电话沟通";
  return "家长联系";
}

function cleanTopicTitle(raw: string | null | undefined, fallback = "综合学情"): string {
  const s = String(raw || "")
    .replace(/^\d{1,2}月\d{1,2}日[：:\s-]*/u, "")
    .replace(/^【[^】]+】/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  return (s || fallback).slice(0, 36);
}

function symmetricPairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function extractClassGradeCode(raw: string): number | null {
  const s = raw.trim();
  if (/七年级|初一/u.test(s)) return 7;
  if (/八年级|初二/u.test(s)) return 8;
  if (/九年级|初三/u.test(s)) return 9;
  if (/高一/u.test(s)) return 10;
  if (/高二/u.test(s)) return 11;
  if (/高三/u.test(s)) return 12;
  const d = s.replace(/\D+/g, "");
  if (d.length === 3) {
    const first = Number(d[0]);
    if (first >= 1 && first <= 9) return first;
  }
  return null;
}

export function classesRoughlyMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = String(a || "").trim();
  const cb = String(b || "").trim();
  if (!ca || !cb || ca === "ALL" || cb === "ALL") return true;
  if (ca === cb) return true;
  const ga = extractClassGradeCode(ca);
  const gb = extractClassGradeCode(cb);
  if (ga !== null && gb !== null && ga !== gb) return false;
  const da = ca.replace(/\D+/g, "");
  const db = cb.replace(/\D+/g, "");
  if (!da || !db) return false;
  if (da === db) return true;
  const na = Number(da);
  const nb = Number(db);
  if (Number.isFinite(na) && Number.isFinite(nb)) {
    // 3-digit grade+class code (e.g. 703) matches 1-2 digit class number (e.g. 3班 / 03班)
    // without falsely matching 13班 (13) with 3班 (3).
    if (da.length >= 3 && db.length <= 2 && na % 100 === nb) return true;
    if (db.length >= 3 && da.length <= 2 && nb % 100 === na) return true;
  }
  return false;
}

function parseIsoDateMs(raw: string | null | undefined): number | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const ms = Date.parse(s.length === 10 ? `${s}T12:00:00+08:00` : s);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pure Multi-Source Student Knowledge & Relationship Graph Fusion Engine.
 * Guarantees strict single-student isolation when `singleStudentId` is set.
 */
export function buildFusedStudentGraph(params: {
  students: FusionStudentInput[];
  events: FusionEventInput[];
  zhixueSnapshots: FusionZhixueSnapshotInput[];
  studios: FusionStudioInput[];
  recordings?: FusionRecordingInput[];
  classFilter?: string | null;
  singleStudentId?: string | null;
  nowMs?: number;
}): FusedStudentGraphPayload {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const classFilter = String(params.classFilter || "ALL").trim() || "ALL";
  const singleStudentId = params.singleStudentId?.trim() || null;

  const allStudents = params.students.filter((s) => s.student_id && s.name?.trim());
  const scopedStudents = singleStudentId
    ? allStudents.filter((s) => s.student_id === singleStudentId)
    : classFilter === "ALL"
      ? allStudents
      : allStudents.filter((s) => classesRoughlyMatch(s.class_name, classFilter));

  const focalStudent = singleStudentId ? scopedStudents[0] || null : null;
  const scopedIdSet = new Set(scopedStudents.map((s) => s.student_id));
  const studentById = new Map<string, FusionStudentInput>();
  const studentByName = new Map<string, FusionStudentInput>();
  for (const st of allStudents) {
    studentById.set(st.student_id, st);
    const nm = st.name.trim();
    // Prefer in-scope student when duplicate names exist across classes
    if (!studentByName.has(nm) || scopedIdSet.has(st.student_id)) {
      studentByName.set(nm, st);
    }
  }

  const resolveStudent = (nameOrId: string | null | undefined): FusionStudentInput | null => {
    const key = String(nameOrId || "").trim();
    if (!key) return null;
    return studentById.get(key) || studentByName.get(key) || null;
  };

  const knowledgeItems: FusedKnowledgeItem[] = [];
  const knowledgeDedupe = new Set<string>();
  const pushKnowledge = (item: FusedKnowledgeItem) => {
    // Strict single-student isolation: NEVER leak other students' knowledge items!
    if (singleStudentId && item.student_id !== singleStudentId) return;
    if (!singleStudentId && classFilter !== "ALL" && !scopedIdSet.has(item.student_id)) return;
    const key = `${item.student_id}|${item.source}|${item.topic}|${item.date || ""}|${item.summary.slice(0, 24)}`;
    if (knowledgeDedupe.has(key)) return;
    knowledgeDedupe.add(key);
    knowledgeItems.push(item);
  };

  const rawEdges: FusedRelationshipEdge[] = [];
  const edgeBestByPairKind = new Map<string, FusedRelationshipEdge>();
  const avoidPairSet = new Set<string>();

  const pushEdge = (edge: FusedRelationshipEdge) => {
    if (!edge.student_a_name || !edge.student_b_name || edge.student_a_name === edge.student_b_name) {
      return;
    }
    if (edge.relation_kind === "avoid_pair") {
      avoidPairSet.add(symmetricPairKey(edge.student_a_name, edge.student_b_name));
    }
    // Single-student mode: keep ONLY direct 1-hop edges touching focal student, anchored as student_a
    if (singleStudentId) {
      const aMatch = edge.student_a_id === singleStudentId;
      const bMatch = edge.student_b_id === singleStudentId;
      if (!aMatch && !bMatch) return;
      if (bMatch && !aMatch) {
        edge = {
          ...edge,
          student_a_id: edge.student_b_id,
          student_a_name: edge.student_b_name,
          student_b_id: edge.student_a_id,
          student_b_name: edge.student_a_name,
        };
      }
    } else if (classFilter !== "ALL") {
      if (!scopedIdSet.has(edge.student_a_id) && !scopedIdSet.has(edge.student_b_id)) return;
    }

    const pKey = `${symmetricPairKey(edge.student_a_name, edge.student_b_name)}|${edge.relation_kind}`;
    const existing = edgeBestByPairKind.get(pKey);
    if (!existing) {
      edgeBestByPairKind.set(pKey, edge);
      rawEdges.push(edge);
    } else if ((edge.date || "") > (existing.date || "")) {
      edgeBestByPairKind.set(pKey, edge);
      const idx = rawEdges.indexOf(existing);
      if (idx >= 0) rawEdges[idx] = edge;
    }
  };

  const familyItems: FusedFamilyItem[] = [];
  const familyDedupe = new Set<string>();
  const pushFamily = (item: FusedFamilyItem) => {
    if (singleStudentId && item.student_id !== singleStudentId) return;
    if (!singleStudentId && classFilter !== "ALL" && !scopedIdSet.has(item.student_id)) return;
    const key = `${item.student_id}|${item.summary.slice(0, 32)}`;
    if (familyDedupe.has(key)) return;
    familyDedupe.add(key);
    familyItems.push(item);
  };

  // Track per-student coverage & latest observation timestamp
  const avgScoreByStudentId = new Map<string, number>();
  const manualObsCountByStudentId = new Map<string, number>();
  const lastObsDateByStudentId = new Map<string, string>();
  const recordStudentObsDate = (studentId: string, dateStr: string | null | undefined, countAsManual = false) => {
    if (countAsManual) {
      manualObsCountByStudentId.set(studentId, (manualObsCountByStudentId.get(studentId) || 0) + 1);
    }
    const clean = String(dateStr || "").trim().slice(0, 10);
    if (!clean) return;
    const prev = lastObsDateByStudentId.get(studentId) || "";
    if (clean > prev) lastObsDateByStudentId.set(studentId, clean);
  };

  // -------------------------------------------------------------------------
  // Source 1: Zhixue Snapshots (Zero-effort 51+ student mastery & weak points!)
  // -------------------------------------------------------------------------
  const sortedZhixue = [...params.zhixueSnapshots].sort((a, b) => {
    const aRecent = a.month === "recent" ? 1 : 0;
    const bRecent = b.month === "recent" ? 1 : 0;
    if (aRecent !== bRecent) return bRecent - aRecent;
    return String(b.synced_at || "").localeCompare(String(a.synced_at || ""));
  });

  for (const snap of sortedZhixue) {
    const subject = String(snap.subject_name || "数学").trim() || "数学";
    const syncedDate = String(snap.synced_at || "").slice(0, 10) || null;
    const snapStudents = Array.isArray(snap.students_json) ? snap.students_json : [];

    for (const zs of snapStudents) {
      const stu = resolveStudent(zs.name);
      if (!stu) continue;
      const avgPct = normalizeScorePct(zs.averageScoreRate);
      if (avgPct !== null && !avgScoreByStudentId.has(stu.student_id)) {
        avgScoreByStudentId.set(stu.student_id, avgPct);
      }
      const records = Array.isArray(zs.records) ? zs.records : [];
      // Pick up to 3 most diagnostic homework items per student (weakest + latest strong)
      const scoredRecs = records
        .map((r) => ({
          title: cleanTopicTitle(r.title, `${subject}作业`),
          rate: normalizeScorePct(r.scoreRate),
          date: String(r.deployedAt || syncedDate || "").slice(0, 10) || null,
          homeworkId: String(r.homeworkId || ""),
        }))
        .filter((r) => r.rate !== null);

      if (scoredRecs.length > 0) {
        const weakOnes = scoredRecs.filter((r) => (r.rate ?? 100) < 70).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0)).slice(0, 2);
        const strongOne = scoredRecs.filter((r) => (r.rate ?? 0) >= 85).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).slice(0, 1);
        const picks = [...weakOnes, ...strongOne];
        if (picks.length === 0) picks.push(scoredRecs[0]);

        for (const p of picks) {
          const mastery = classifyMasteryFromRate(p.rate);
          pushKnowledge({
            id: `zx:${stu.student_id}:${stableGraphHash(`${subject}|${p.homeworkId || p.title}`).slice(0, 10)}`,
            student_id: stu.student_id,
            student_name: stu.name.trim(),
            class_name: stu.class_name?.trim() || String(snap.class_name || ""),
            subject,
            topic: p.title,
            mastery,
            score_rate: p.rate,
            summary: `${subject}「${p.title}」得分率 ${p.rate}%（${mastery === "weak" ? "薄弱待补" : mastery === "solid" ? "掌握稳固" : "巩固中"}）`,
            date: p.date,
            source: "zhixue",
            source_label: SOURCE_LABELS.zhixue,
          });
        }
      } else if (avgPct !== null) {
        const mastery = classifyMasteryFromRate(avgPct);
        pushKnowledge({
          id: `zx-avg:${stu.student_id}:${stableGraphHash(`${subject}|${snap.month || "recent"}`).slice(0, 8)}`,
          student_id: stu.student_id,
          student_name: stu.name.trim(),
          class_name: stu.class_name?.trim() || String(snap.class_name || ""),
          subject,
          topic: `${subject}阶段综合`,
          mastery,
          score_rate: avgPct,
          summary: `智学网${subject}综合得分率 ${avgPct}%（${mastery === "weak" ? "需重点补弱" : mastery === "solid" ? "表现稳固" : "稳步巩固中"}）`,
          date: syncedDate,
          source: "zhixue",
          source_label: SOURCE_LABELS.zhixue,
        });
      }
    }

    // Class-level weak points sample students
    const weakPts = Array.isArray(snap.weak_points_json) ? snap.weak_points_json : [];
    for (const wp of weakPts) {
      const topic = cleanTopicTitle(wp.topic || wp.title, `${subject}高频易错`);
      const rate = normalizeScorePct(wp.avgScoreRate);
      const samples = Array.isArray(wp.sampleStudents) ? wp.sampleStudents : [];
      for (const sName of samples) {
        const stu = resolveStudent(sName);
        if (!stu) continue;
        pushKnowledge({
          id: `zx-wp:${stu.student_id}:${stableGraphHash(`${subject}|${topic}`).slice(0, 10)}`,
          student_id: stu.student_id,
          student_name: stu.name.trim(),
          class_name: stu.class_name?.trim() || String(snap.class_name || ""),
          subject,
          topic,
          mastery: "weak",
          score_rate: rate,
          summary: `智学网高频薄弱点「${topic}」失分（班级均分率 ${rate ?? "—"}%）`,
          date: syncedDate,
          source: "zhixue",
          source_label: SOURCE_LABELS.zhixue,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Source 2: Classroom Studios (Seating / Buddy / Avoid / Mentor / Duty / Points)
  // -------------------------------------------------------------------------
  for (const studio of params.studios) {
    const state = studio.state_json && typeof studio.state_json === "object" ? studio.state_json : {};
    const clsName = String(studio.class_name || state.className || "").trim();
    const updatedDate = String(studio.updated_at || state.generatedAt || "").slice(0, 10) || null;

    if (studio.kind === "seating") {
      const seatStudents = Array.isArray(state.students)
        ? (state.students as Array<{ name?: string }>)
        : [];
      const groups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];
      const avoidPairs = Array.isArray(state.avoidPairs)
        ? (state.avoidPairs as Array<{ a?: string; b?: string; active?: boolean; reason?: string }>)
        : [];
      const buddyPairs = Array.isArray(state.buddyPairs)
        ? (state.buddyPairs as Array<{ a?: string; b?: string; active?: boolean; reason?: string }>)
        : [];

      // Explicit avoid pairs (highest signal for relationships!)
      for (const rule of avoidPairs) {
        if (!rule || rule.active === false) continue;
        const sa = resolveStudent(rule.a);
        const sb = resolveStudent(rule.b);
        if (!sa || !sb || sa.student_id === sb.student_id) continue;
        pushEdge({
          id: `seat-avoid:${stableGraphHash(symmetricPairKey(sa.student_id, sb.student_id)).slice(0, 10)}`,
          student_a_id: sa.student_id,
          student_a_name: sa.name.trim(),
          student_b_id: sb.student_id,
          student_b_name: sb.name.trim(),
          class_name: sa.class_name?.trim() || clsName,
          relation_kind: "avoid_pair",
          relation_label: RELATION_LABELS.avoid_pair,
          tone: "tense",
          summary: sanitizeSensitiveLabeling(rule.reason?.trim() || "排座规则：同坐易分心讲话，建议保持距离"),
          date: updatedDate,
          source: "seating",
          source_label: SOURCE_LABELS.seating,
        });
      }

      // Explicit buddy pairs
      for (const rule of buddyPairs) {
        if (!rule || rule.active === false) continue;
        const sa = resolveStudent(rule.a);
        const sb = resolveStudent(rule.b);
        if (!sa || !sb || sa.student_id === sb.student_id) continue;
        pushEdge({
          id: `seat-buddy:${stableGraphHash(symmetricPairKey(sa.student_id, sb.student_id)).slice(0, 10)}`,
          student_a_id: sa.student_id,
          student_a_name: sa.name.trim(),
          student_b_id: sb.student_id,
          student_b_name: sb.name.trim(),
          class_name: sa.class_name?.trim() || clsName,
          relation_kind: "buddy_pair",
          relation_label: RELATION_LABELS.buddy_pair,
          tone: "supportive",
          summary: sanitizeSensitiveLabeling(rule.reason?.trim() || "排座互助结对，学习上可互相带动"),
          date: updatedDate,
          source: "seating",
          source_label: SOURCE_LABELS.seating,
        });
      }

      // Same-desk & study-group edges from live seating plan
      for (let gi = 0; gi < groups.length; gi += 1) {
        const g = Array.isArray(groups[gi]) ? groups[gi] : [];
        const groupLabel = `第 ${gi + 1} 组`;
        const resolvedMembers = g
          .map((idx, pos) => {
            if (idx === null || idx === undefined || !seatStudents[idx]?.name) return null;
            const st = resolveStudent(seatStudents[idx].name);
            return st ? { st, pos } : null;
          })
          .filter((x): x is { st: FusionStudentInput; pos: number } => Boolean(x));

        for (let i = 0; i < resolvedMembers.length; i += 1) {
          for (let j = i + 1; j < resolvedMembers.length; j += 1) {
            const a = resolvedMembers[i];
            const b = resolvedMembers[j];
            if (a.st.student_id === b.st.student_id) continue;
            const isSameDesk = Math.floor(a.pos / 2) === Math.floor(b.pos / 2);
            const relKind: RelationshipKind = isSameDesk ? "same_desk" : "study_group";
            pushEdge({
              id: `seat-${relKind}:${stableGraphHash(symmetricPairKey(a.st.student_id, b.st.student_id)).slice(0, 10)}`,
              student_a_id: a.st.student_id,
              student_a_name: a.st.name.trim(),
              student_b_id: b.st.student_id,
              student_b_name: b.st.name.trim(),
              class_name: a.st.class_name?.trim() || clsName,
              relation_kind: relKind,
              relation_label: RELATION_LABELS[relKind],
              tone: "neutral",
              summary: isSameDesk ? `${groupLabel}同桌` : `${groupLabel}学习小组成员`,
              group_label: groupLabel,
              date: updatedDate,
              source: "seating",
              source_label: SOURCE_LABELS.seating,
            });
          }
        }
      }
    } else if (studio.kind === "mentor_pair") {
      const pairs = Array.isArray(state.pairs)
        ? (state.pairs as Array<{ groupLabel?: string; mentors?: string[]; apprentices?: string[] }>)
        : [];
      for (const grp of pairs) {
        const mentors = Array.isArray(grp.mentors) ? grp.mentors : [];
        const apprentices = Array.isArray(grp.apprentices) ? grp.apprentices : [];
        for (const mName of mentors) {
          const sm = resolveStudent(mName);
          if (!sm) continue;
          for (const aName of apprentices) {
            const sa = resolveStudent(aName);
            if (!sa || sa.student_id === sm.student_id) continue;
            pushEdge({
              id: `mentor:${stableGraphHash(symmetricPairKey(sm.student_id, sa.student_id)).slice(0, 10)}`,
              student_a_id: sm.student_id,
              student_a_name: sm.name.trim(),
              student_b_id: sa.student_id,
              student_b_name: sa.name.trim(),
              class_name: sm.class_name?.trim() || clsName,
              relation_kind: "mentor_pair",
              relation_label: RELATION_LABELS.mentor_pair,
              tone: "supportive",
              summary: `${grp.groupLabel || "师徒组"}：${sm.name.trim()}（师傅）帮扶 ${sa.name.trim()}（徒弟）`,
              group_label: grp.groupLabel || null,
              date: updatedDate,
              source: "mentor",
              source_label: SOURCE_LABELS.mentor,
            });
          }
        }
      }
      const logs = Array.isArray(state.logs)
        ? (state.logs as Array<{ actorName?: string; partnerName?: string; label?: string; topic?: string; date?: string }>)
        : [];
      for (const log of logs.slice(0, 80)) {
        const sa = resolveStudent(log.actorName);
        if (sa && log.topic) {
          pushKnowledge({
            id: `mlog:${sa.student_id}:${stableGraphHash(`${log.date}|${log.topic}|${log.label}`).slice(0, 10)}`,
            student_id: sa.student_id,
            student_name: sa.name.trim(),
            class_name: sa.class_name?.trim() || clsName,
            subject: "综合",
            topic: cleanTopicTitle(log.topic, "师徒过关"),
            mastery: classifyMasteryFromText(`${log.label || ""} ${log.topic || ""}`),
            score_rate: null,
            summary: sanitizeSensitiveLabeling(`师徒记录「${log.label || "过关"}」：${log.topic}`),
            date: log.date || updatedDate,
            source: "mentor",
            source_label: SOURCE_LABELS.mentor,
          });
        }
      }
    } else if (studio.kind === "duty") {
      const units = Array.isArray(state.units)
        ? (state.units as Array<{ name?: string; members?: string[] }>)
        : [];
      for (const unit of units) {
        const members = (Array.isArray(unit.members) ? unit.members : [])
          .map((nm) => resolveStudent(nm))
          .filter((x): x is FusionStudentInput => Boolean(x));
        const uLabel = unit.name?.trim() || "值日组";
        for (let i = 0; i < members.length; i += 1) {
          for (let j = i + 1; j < members.length; j += 1) {
            if (members[i].student_id === members[j].student_id) continue;
            pushEdge({
              id: `duty:${stableGraphHash(symmetricPairKey(members[i].student_id, members[j].student_id)).slice(0, 10)}`,
              student_a_id: members[i].student_id,
              student_a_name: members[i].name.trim(),
              student_b_id: members[j].student_id,
              student_b_name: members[j].name.trim(),
              class_name: members[i].class_name?.trim() || clsName,
              relation_kind: "duty_team",
              relation_label: RELATION_LABELS.duty_team,
              tone: "neutral",
              summary: `${uLabel}值日搭档`,
              group_label: uLabel,
              date: updatedDate,
              source: "duty",
              source_label: SOURCE_LABELS.duty,
            });
          }
        }
      }
    } else if (studio.kind === "points") {
      const logs = Array.isArray(state.logs)
        ? (state.logs as Array<{ target?: string; targets?: string[]; delta?: number; reason?: string; time?: string; kind?: string }>)
        : [];
      for (const log of logs.slice(0, 80)) {
        if (log.kind === "redeem") continue;
        const targets = Array.isArray(log.targets) && log.targets.length > 0 ? log.targets : log.target ? [log.target] : [];
        const reason = sanitizeSensitiveLabeling(String(log.reason || "").trim());
        if (!reason) continue;
        const delta = Number(log.delta || 0);
        const dateStr = String(log.time || updatedDate || "").slice(0, 10) || null;
        for (const tName of targets.slice(0, 4)) {
          const st = resolveStudent(tName);
          if (!st) continue;
          pushKnowledge({
            id: `pts:${st.student_id}:${stableGraphHash(`${dateStr}|${delta}|${reason}`).slice(0, 10)}`,
            student_id: st.student_id,
            student_name: st.name.trim(),
            class_name: st.class_name?.trim() || clsName,
            subject: "课堂表现",
            topic: cleanTopicTitle(reason, delta >= 0 ? "课堂亮点" : "课堂规范"),
            mastery: delta >= 0 ? "solid" : "developing",
            score_rate: null,
            summary: `积分${delta >= 0 ? `+${delta}` : delta}：${reason}`,
            date: dateStr,
            source: "points",
            source_label: SOURCE_LABELS.points,
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Source 3: Student Profiles (error_patterns / trajectory / parent_notes)
  // -------------------------------------------------------------------------
  for (const st of scopedStudents) {
    const prof = st.profile || {};
    const clsName = st.class_name?.trim() || "";
    const errPatterns = Array.isArray(prof.error_patterns) ? prof.error_patterns : [];
    for (let i = 0; i < errPatterns.length; i += 1) {
      const raw = errPatterns[i];
      const txt =
        typeof raw === "string"
          ? raw.trim()
          : raw && typeof raw === "object"
            ? String((raw as { pattern?: string; topic?: string; note?: string }).pattern || (raw as { topic?: string }).topic || (raw as { note?: string }).note || "").trim()
            : "";
      if (!txt) continue;
      pushKnowledge({
        id: `prof-err:${st.student_id}:${i}`,
        student_id: st.student_id,
        student_name: st.name.trim(),
        class_name: clsName,
        subject: "学科易错",
        topic: cleanTopicTitle(txt, "易错模式"),
        mastery: "weak",
        score_rate: null,
        summary: sanitizeSensitiveLabeling(`档案错因：${txt}`),
        date: null,
        source: "profile",
        source_label: SOURCE_LABELS.profile,
      });
    }

    const trajectory = Array.isArray(prof.trajectory) ? prof.trajectory : [];
    for (let i = 0; i < trajectory.length; i += 1) {
      const tr = trajectory[i] as {
        date?: string;
        event?: string;
        label?: string;
        subject?: string;
        score?: number;
        max_score?: number;
        score_rate?: number;
        note?: string;
      } | null;
      if (!tr || typeof tr !== "object") continue;
      const titleLabel = String(tr.label || tr.event || "").trim();
      const maxSc =
        typeof tr.max_score === "number" && Number.isFinite(tr.max_score) && tr.max_score > 0
          ? tr.max_score
          : null;
      const scoreText =
        typeof tr.score === "number"
          ? maxSc && maxSc !== 100
            ? `${tr.score}/${maxSc}分`
            : `${tr.score}分`
          : null;
      const summary = [titleLabel, scoreText, tr.note]
        .filter(Boolean)
        .join(" · ")
        .trim();
      if (!summary) continue;
      let scoreRate: number | null = null;
      if (typeof tr.score_rate === "number" && Number.isFinite(tr.score_rate)) {
        scoreRate =
          tr.score_rate > 0 && tr.score_rate <= 1
            ? Math.round(tr.score_rate * 100)
            : Math.max(0, Math.min(100, Math.round(tr.score_rate)));
      } else if (typeof tr.score === "number" && Number.isFinite(tr.score)) {
        scoreRate = maxSc
          ? Math.max(0, Math.min(100, Math.round((tr.score / maxSc) * 100)))
          : tr.score >= 0 && tr.score <= 100
            ? Math.round(tr.score)
            : null;
      }
      pushKnowledge({
        id: `prof-traj:${st.student_id}:${i}`,
        student_id: st.student_id,
        student_name: st.name.trim(),
        class_name: clsName,
        subject: String(tr.subject || "").trim() || "学业轨迹",
        topic: cleanTopicTitle(titleLabel, "学业轨迹"),
        mastery: scoreRate !== null ? classifyMasteryFromRate(scoreRate) : classifyMasteryFromText(summary),
        score_rate: scoreRate,
        summary: sanitizeSensitiveLabeling(summary),
        date: tr.date || null,
        source: "profile",
        source_label: SOURCE_LABELS.profile,
      });
    }

    const parentNotes = Array.isArray(prof.parent_notes) ? prof.parent_notes : [];
    for (let i = 0; i < parentNotes.length; i += 1) {
      const pn = parentNotes[i] as { date?: string; note?: string } | string | null;
      const noteText = typeof pn === "string" ? pn.trim() : String(pn?.note || "").trim();
      const noteDate = typeof pn === "object" && pn ? pn.date || null : null;
      if (!noteText) continue;
      pushFamily({
        id: `fam:${st.student_id}:${i}`,
        student_id: st.student_id,
        student_name: st.name.trim(),
        class_name: clsName,
        contact_label: inferFamilyContactLabel(noteText),
        summary: sanitizeSensitiveLabeling(noteText),
        date: noteDate,
        source: "parent_note",
      });
      recordStudentObsDate(st.student_id, noteDate, false);
    }
  }

  // -------------------------------------------------------------------------
  // Source 4: Student Events (manual observations, peer interactions, auto-captured events)
  // -------------------------------------------------------------------------
  for (const ev of params.events) {
    const summary = sanitizeSensitiveLabeling(String(ev.summary || "").trim());
    if (!summary) continue;
    const dateStr = String(ev.observed_on || ev.recorded_at || ev.updated_at || "").slice(0, 10) || null;
    const topic = cleanTopicTitle(ev.canonical_topic || ev.topic, ev.kind === "interaction" ? "同伴互动" : "课堂观察");

    // Strict ID-first matching: NEVER bleed across classes via student_labels when student_ids is already present
    const resolvedStudents: FusionStudentInput[] = [];
    const seenIds = new Set<string>();
    const rawSids = Array.isArray(ev.student_ids) ? ev.student_ids.filter(Boolean) : [];
    if (rawSids.length > 0) {
      for (const sid of rawSids) {
        const s = resolveStudent(sid);
        if (s && !seenIds.has(s.student_id)) {
          seenIds.add(s.student_id);
          resolvedStudents.push(s);
        }
      }
    } else {
      const evCls = String(ev.class_name || "").trim();
      for (const lbl of Array.isArray(ev.student_labels) ? ev.student_labels : []) {
        const s = resolveStudent(lbl);
        if (s && !seenIds.has(s.student_id) && (!evCls || classesRoughlyMatch(s.class_name, evCls))) {
          seenIds.add(s.student_id);
          resolvedStudents.push(s);
        }
      }
    }
    if (resolvedStudents.length === 0) continue;

    const isAutoEvent = String(ev.event_id || "").startsWith("ev-auto-");
    const evSource: FusedGraphSource = String(ev.event_id || "").startsWith("ev-auto-rec-")
      ? "recording"
      : String(ev.event_id || "").startsWith("ev-auto-grd-")
        ? "grade_import"
        : "event";

    for (const st of resolvedStudents) {
      recordStudentObsDate(st.student_id, dateStr, !isAutoEvent || evSource === "event");
    }

    if (ev.kind === "interaction" && resolvedStudents.length >= 2) {
      const tone = inferInteractionToneFromText(summary);
      for (let i = 0; i < resolvedStudents.length; i += 1) {
        for (let j = i + 1; j < resolvedStudents.length; j += 1) {
          pushEdge({
            id: `ev-rel:${ev.event_id}:${i}:${j}`,
            student_a_id: resolvedStudents[i].student_id,
            student_a_name: resolvedStudents[i].name.trim(),
            student_b_id: resolvedStudents[j].student_id,
            student_b_name: resolvedStudents[j].name.trim(),
            class_name: resolvedStudents[i].class_name?.trim() || String(ev.class_name || ""),
            relation_kind: "peer_interaction",
            relation_label: RELATION_LABELS.peer_interaction,
            tone,
            summary,
            date: dateStr,
            source: evSource,
            source_label: SOURCE_LABELS[evSource],
            raw_event_id: ev.event_id,
          });
        }
      }
    } else if (ev.kind === "family") {
      for (const st of resolvedStudents) {
        pushFamily({
          id: `ev-fam:${ev.event_id}:${st.student_id}`,
          student_id: st.student_id,
          student_name: st.name.trim(),
          class_name: st.class_name?.trim() || String(ev.class_name || ""),
          contact_label: inferFamilyContactLabel(summary),
          summary,
          date: dateStr,
          source: "event",
        });
      }
    } else {
      for (const st of resolvedStudents) {
        pushKnowledge({
          id: `ev-k:${ev.event_id}:${st.student_id}`,
          student_id: st.student_id,
          student_name: st.name.trim(),
          class_name: st.class_name?.trim() || String(ev.class_name || ""),
          subject: "课堂观察",
          topic,
          mastery: classifyMasteryFromText(summary),
          score_rate: null,
          summary,
          date: dateStr,
          source: evSource,
          source_label: SOURCE_LABELS[evSource],
          raw_event_id: ev.event_id,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Source 5: Classroom Recordings (extract explicit student callouts from transcripts)
  // -------------------------------------------------------------------------
  const rosterNames = scopedStudents.map((s) => s.name.trim()).filter((n) => n.length >= 2);
  for (const rec of params.recordings || []) {
    const recText = [
      typeof rec.narrative_summary === "string" ? rec.narrative_summary : "",
      typeof rec.review_markdown === "string" ? rec.review_markdown.slice(0, 4000) : "",
      typeof rec.transcript === "string" ? rec.transcript.slice(0, 12_000) : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (!recText || rosterNames.length === 0) continue;
    const hitNames = matchRosterStudentsInText(recText, rosterNames);
    const recDate = String(rec.recorded_at || "").slice(0, 10) || null;
    const topic = cleanTopicTitle(rec.lesson_title, `${rec.subject || "课堂"}互动`);
    for (const nm of hitNames) {
      const stu = resolveStudent(nm);
      if (!stu) continue;
      const idx = recText.indexOf(nm);
      const snippet = recText.slice(Math.max(0, idx - 18), Math.min(recText.length, idx + 48)).replace(/\s+/gu, " ").trim();
      pushKnowledge({
        id: `rec:${rec.recording_id}:${stu.student_id}`,
        student_id: stu.student_id,
        student_name: stu.name.trim(),
        class_name: stu.class_name?.trim() || String(rec.class_name || ""),
        subject: String(rec.subject || "课堂实录"),
        topic,
        mastery: classifyMasteryFromText(snippet),
        score_rate: null,
        summary: sanitizeSensitiveLabeling(`课堂实录提及：${snippet}`),
        date: recDate,
        source: "recording",
        source_label: SOURCE_LABELS.recording,
      });
    }
  }

  // Sort relationship edges by priority (avoid/buddy/mentor/interaction/same_desk before large cliques)
  rawEdges.sort((a, b) => {
    const pa = RELATION_PRIORITY[a.relation_kind] ?? 10;
    const pb = RELATION_PRIORITY[b.relation_kind] ?? 10;
    if (pa !== pb) return pb - pa;
    return String(b.date || "").localeCompare(String(a.date || ""));
  });
  const finalEdges = singleStudentId ? rawEdges.slice(0, 40) : rawEdges.slice(0, 180);

  // Build Topic Mastery Summaries + Peer-Tutor Pairings (avoiding avoidPairs!)
  const topicMap = new Map<
    string,
    {
      topic: string;
      subject: string;
      weak: Set<string>;
      developing: Set<string>;
      solid: Set<string>;
      rates: number[];
      count: number;
    }
  >();
  for (const item of knowledgeItems) {
    const tKey = `${item.subject}|${item.topic}`;
    const cur = topicMap.get(tKey) || {
      topic: item.topic,
      subject: item.subject,
      weak: new Set<string>(),
      developing: new Set<string>(),
      solid: new Set<string>(),
      rates: [],
      count: 0,
    };
    cur.count += 1;
    if (item.score_rate !== null) cur.rates.push(item.score_rate);
    if (item.mastery === "weak") cur.weak.add(item.student_name);
    else if (item.mastery === "solid") cur.solid.add(item.student_name);
    else cur.developing.add(item.student_name);
    topicMap.set(tKey, cur);
  }

  const topicSummaries: KnowledgeTopicSummary[] = Array.from(topicMap.values())
    .map((t) => {
      const weakArr = Array.from(t.weak);
      const solidArr = Array.from(t.solid);
      const suggestions: Array<{ tutor: string; learner: string; reason: string }> = [];
      const usedTutors = new Set<string>();
      for (const learner of weakArr.slice(0, 6)) {
        const tutor = solidArr.find(
          (cand) =>
            cand !== learner &&
            !usedTutors.has(cand) &&
            !avoidPairSet.has(symmetricPairKey(cand, learner)),
        );
        if (tutor) {
          usedTutors.add(tutor);
          suggestions.push({
            tutor,
            learner,
            reason: `「${t.topic}」${tutor}掌握稳固、${learner}待巩固，且不在避让名单`,
          });
        }
        if (suggestions.length >= 4) break;
      }
      const avg =
        t.rates.length > 0 ? Math.round(t.rates.reduce((a, b) => a + b, 0) / t.rates.length) : null;
      return {
        topic: t.topic,
        subject: t.subject,
        weak_students: weakArr,
        developing_students: Array.from(t.developing),
        solid_students: solidArr,
        avg_score_rate: avg,
        source_count: t.count,
        peer_tutor_suggestions: suggestions,
      };
    })
    .sort((a, b) => b.weak_students.length - a.weak_students.length || b.source_count - a.source_count)
    .slice(0, 24);

  // Build Per-Student Coverage & Blindspot Radar
  const knowledgeCountByStudent = new Map<string, number>();
  const sourceBreakdown: Record<string, number> = {};
  for (const k of knowledgeItems) {
    knowledgeCountByStudent.set(k.student_id, (knowledgeCountByStudent.get(k.student_id) || 0) + 1);
    sourceBreakdown[k.source] = (sourceBreakdown[k.source] || 0) + 1;
  }
  const relationCountByStudent = new Map<string, number>();
  for (const e of finalEdges) {
    relationCountByStudent.set(e.student_a_id, (relationCountByStudent.get(e.student_a_id) || 0) + 1);
    relationCountByStudent.set(e.student_b_id, (relationCountByStudent.get(e.student_b_id) || 0) + 1);
    sourceBreakdown[e.source] = (sourceBreakdown[e.source] || 0) + 1;
  }
  const familyCountByStudent = new Map<string, number>();
  for (const f of familyItems) {
    familyCountByStudent.set(f.student_id, (familyCountByStudent.get(f.student_id) || 0) + 1);
  }

  const studentSummaries: StudentCoverageEntry[] = scopedStudents.map((st) => {
    const kc = knowledgeCountByStudent.get(st.student_id) || 0;
    const rc = relationCountByStudent.get(st.student_id) || 0;
    const oc = manualObsCountByStudentId.get(st.student_id) || 0;
    const fc = familyCountByStudent.get(st.student_id) || 0;
    const lastObs = lastObsDateByStudentId.get(st.student_id) || null;
    const lastMs = parseIsoDateMs(lastObs);
    const daysSince = lastMs !== null ? Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000)) : null;
    const traits = Array.isArray(st.profile?.traits)
      ? st.profile!.traits.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
      : [];
    const isBlindspot = oc === 0 || (daysSince !== null && daysSince > 30);
    return {
      student_id: st.student_id,
      name: st.name.trim(),
      class_name: st.class_name?.trim() || "",
      knowledge_count: kc,
      relation_count: rc,
      observation_count: oc,
      family_count: fc,
      avg_score_rate: avgScoreByStudentId.get(st.student_id) ?? null,
      traits,
      last_observed_at: lastObs,
      days_since_last_observation: daysSince,
      is_quiet_blindspot: isBlindspot,
    };
  });

  // Prioritize quiet blindspot students: zero observations first, then oldest observation, then alphabetical
  const blindspotStudents = studentSummaries
    .filter((s) => s.is_quiet_blindspot)
    .sort((a, b) => {
      if (a.observation_count !== b.observation_count) return a.observation_count - b.observation_count;
      const da = a.days_since_last_observation ?? 9999;
      const db = b.days_since_last_observation ?? 9999;
      if (da !== db) return db - da;
      return a.name.localeCompare(b.name, "zh-CN");
    });

  const coverageRadar: ClassCoverageRadar = {
    total_students: studentSummaries.length,
    knowledge_covered: studentSummaries.filter((s) => s.knowledge_count > 0).length,
    relation_covered: studentSummaries.filter((s) => s.relation_count > 0).length,
    observation_covered: studentSummaries.filter((s) => s.observation_count > 0).length,
    family_covered: studentSummaries.filter((s) => s.family_count > 0).length,
    blindspot_count: blindspotStudents.length,
    source_breakdown: sourceBreakdown,
    blindspot_students: blindspotStudents.slice(0, 30),
  };

  // Sort knowledge items: weak first, then newest date
  knowledgeItems.sort((a, b) => {
    const mw = (m: KnowledgeMasteryLevel) => (m === "weak" ? 0 : m === "developing" ? 1 : 2);
    if (mw(a.mastery) !== mw(b.mastery)) return mw(a.mastery) - mw(b.mastery);
    return String(b.date || "").localeCompare(String(a.date || ""));
  });

  return {
    generated_at: nowIso,
    class_filter: focalStudent ? focalStudent.class_name?.trim() || classFilter : classFilter,
    single_student_id: singleStudentId,
    knowledge_items: singleStudentId ? knowledgeItems.slice(0, 60) : knowledgeItems.slice(0, 260),
    relationship_edges: finalEdges,
    family_items: familyItems.slice(0, 120),
    topic_summaries: topicSummaries,
    coverage_radar: coverageRadar,
    student_summaries: studentSummaries,
  };
}

// ============================================================================
// Part B: Pure Idempotent Passive Graph Extractor (Chat / Recordings / Grade Sheets)
// ============================================================================

const KNOWLEDGE_TOPIC_PATTERNS: Array<{ re: RegExp; topic: string }> = [
  { re: /一元一次方程|解方程|移项|去分母|去括号/u, topic: "一元一次方程" },
  { re: /二元一次方程|方程组/u, topic: "二元一次方程组" },
  { re: /有理数|正负数|绝对值|数轴|乘方/u, topic: "有理数与数轴" },
  { re: /整式|合并同类项|代数式|化简求值/u, topic: "整式加减" },
  { re: /几何|角|线段|平行线|三角形|证明|辅助线/u, topic: "几何与图形" },
  { re: /函数|坐标系|一次函数|反比例|二次函数/u, topic: "函数与图像" },
  { re: /应用题|列方程|行程|工程|利润/u, topic: "应用题建模" },
  { re: /计算|口算|粗心|漏负号|漏写单位|符号错/u, topic: "计算与符号规范" },
  { re: /审题|读题|理解题意/u, topic: "审题与读题" },
  { re: /古诗|背诵|默写|文言文|阅读理解|作文/u, topic: "语文读写背诵" },
  { re: /单词|语法|完形|听力|阅读/u, topic: "英语听说读写" },
];

const PEER_RELATION_RE = /(同桌|互助|帮扶|带(?:着|动)|辅导|合作|搭档|一起讨论|讲话|说小话|打闹|冲突|争吵|分心|矛盾|摩擦|避让|不要坐一起)/u;
const LEARNING_CUE_RE = /(错|弱|卡壳|不会|漏|没掌握|全对|掌握|进步|答对|举手|思考|思路清晰|满分|分|及格|不及格|优秀|作业|小测|月考|期中|期末|单元测)/u;

function inferTopicFromClause(clause: string, fallbackTopic?: string): string {
  for (const p of KNOWLEDGE_TOPIC_PATTERNS) {
    if (p.re.test(clause)) return p.topic;
  }
  return cleanTopicTitle(fallbackTopic, "课堂表现");
}

/**
 * Extracts idempotent knowledge / peer-interaction / score records from freeform teacher chat,
 * pasted grade tables, or classroom recording transcripts without requiring any manual form.
 */
export function extractPassiveGraphRecordsFromText(params: {
  text: string;
  roster: Array<{ student_id: string; name: string; class_name?: string | null }>;
  sourceKind: "chat" | "recording" | "grade_import" | "quick_note";
  sourceRef: string;
  observedOn?: string;
  defaultTopic?: string;
}): PassiveExtractedGraphRecord[] {
  const raw = String(params.text || "").trim();
  if (raw.length < 4 || params.roster.length === 0) return [];

  const observedOn = (params.observedOn || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const byName = new Map(params.roster.map((s) => [s.name.trim(), s]));
  const rosterNames = Array.from(byName.keys()).filter((n) => n.length >= 2);
  if (rosterNames.length === 0) return [];

  const segments = raw
    .split(/[\n。！？；;]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3)
    .slice(0, 120);

  const out: PassiveExtractedGraphRecord[] = [];
  const seenIds = new Set<string>();
  const prefix =
    params.sourceKind === "recording"
      ? "ev-auto-rec-"
      : params.sourceKind === "grade_import"
        ? "ev-auto-grd-"
        : params.sourceKind === "quick_note"
          ? "ev-auto-qn-"
          : "ev-auto-chat-";

  for (const seg of segments) {
    const matchedNames = matchRosterStudentsInText(seg, rosterNames);
    if (matchedNames.length === 0) continue;

    const safety = evaluateL4SafetyGate({ text: seg, audience: "teacher_internal", externalSend: false });
    if (safety.decision === "veto") continue;
    const cleanSeg = sanitizeSensitiveLabeling(seg).slice(0, 180);

    // 1. Structured score row (e.g. "测试生甲 92分" / "| 测试生甲 | 86 |" / "测试生甲: 58")
    const scoreMatch =
      matchedNames.length === 1
        ? seg.match(/(?:^|[\s|｜:：,，\t])(\d{1,3}(?:\.\d)?)\s*(?:分|%|[\s|｜,，\t]|$)/u)
        : null;
    const parsedScore = scoreMatch ? Number.parseFloat(scoreMatch[1]) : null;
    const validScore = parsedScore !== null && Number.isFinite(parsedScore) && parsedScore >= 0 && parsedScore <= 150 ? parsedScore : null;

    if (params.sourceKind === "grade_import" && matchedNames.length === 1 && validScore !== null) {
      const stu = byName.get(matchedNames[0])!;
      const topic = cleanTopicTitle(params.defaultTopic, "阶段测验成绩");
      const eid = `${prefix}${stableGraphHash(`${params.sourceRef}|${stu.student_id}|${topic}|${validScore}`).slice(0, 12)}`;
      if (!seenIds.has(eid)) {
        seenIds.add(eid);
        out.push({
          event_id: eid,
          kind: "learning",
          student_ids: [stu.student_id],
          student_labels: [stu.name.trim()],
          class_name: stu.class_name?.trim() || "",
          topic,
          summary: `${topic}：${validScore}分（${cleanSeg.slice(0, 90)}）`,
          observed_on: observedOn,
          source_kind: params.sourceKind,
          source_ref: params.sourceRef,
          score: validScore,
          is_weakness: validScore < 65,
        });
      }
      continue;
    }

    // 2. Peer interaction / relationship edge (2+ students + peer relationship cue)
    if (matchedNames.length >= 2 && PEER_RELATION_RE.test(seg)) {
      const studentsHit = matchedNames.slice(0, 4).map((n) => byName.get(n)!).filter(Boolean);
      const sortedIds = studentsHit.map((s) => s.student_id).sort();
      const topic = inferInteractionToneFromText(seg) === "tense" ? "同伴纪律/避让" : "同伴互助协作";
      const eid = `${prefix}${stableGraphHash(`${params.sourceRef}|interaction|${sortedIds.join(",")}|${topic}`).slice(0, 12)}`;
      if (!seenIds.has(eid)) {
        seenIds.add(eid);
        out.push({
          event_id: eid,
          kind: "interaction",
          student_ids: studentsHit.map((s) => s.student_id),
          student_labels: studentsHit.map((s) => s.name.trim()),
          class_name: studentsHit[0]?.class_name?.trim() || "",
          topic,
          summary: cleanSeg,
          observed_on: observedOn,
          source_kind: params.sourceKind,
          source_ref: params.sourceRef,
        });
      }
      continue;
    }

    // 3. Learning / knowledge observation (explicit learning cue or quick_note)
    if (params.sourceKind === "quick_note" || LEARNING_CUE_RE.test(seg) || KNOWLEDGE_TOPIC_PATTERNS.some((p) => p.re.test(seg))) {
      const topic = inferTopicFromClause(seg, params.defaultTopic);
      const isWeakness = classifyMasteryFromText(seg) === "weak";
      for (const nm of matchedNames.slice(0, 4)) {
        const stu = byName.get(nm);
        if (!stu) continue;
        const eid = `${prefix}${stableGraphHash(`${params.sourceRef}|learning|${stu.student_id}|${topic}|${cleanSeg.slice(0, 40)}`).slice(0, 12)}`;
        if (seenIds.has(eid)) continue;
        seenIds.add(eid);
        out.push({
          event_id: eid,
          kind: "learning",
          student_ids: [stu.student_id],
          student_labels: [stu.name.trim()],
          class_name: stu.class_name?.trim() || "",
          topic,
          summary: cleanSeg,
          observed_on: observedOn,
          source_kind: params.sourceKind,
          source_ref: params.sourceRef,
          score: validScore,
          is_weakness: isWeakness,
        });
      }
      continue;
    }

    // 3b. M126 (P3): Single-student attendance / health / classroom behavior / emotion casual remark capture
    const ATTENDANCE_OR_BEHAVIOR_RE =
      /(请假|发烧|生病|病假|事假|迟到|早退|旷课|情绪|哭|开心|状态很好|状态不佳|分心|走神|打瞌睡|睡觉|积极发言|主动举手|违纪|说话|插嘴|作业没交|缺交|忘带|家长联系|表扬|进步明显|找我谈|家访)/u;
    if (ATTENDANCE_OR_BEHAVIOR_RE.test(seg)) {
      const isAttendance = /(请假|发烧|生病|病假|事假|迟到|早退|旷课)/u.test(seg);
      const topic = isAttendance ? "考勤与请假" : "课堂状态与表现";
      for (const nm of matchedNames.slice(0, 4)) {
        const stu = byName.get(nm);
        if (!stu) continue;
        const eid = `${prefix}${stableGraphHash(`${params.sourceRef}|interaction|${stu.student_id}|${topic}|${cleanSeg.slice(0, 40)}`).slice(0, 12)}`;
        if (seenIds.has(eid)) continue;
        seenIds.add(eid);
        out.push({
          event_id: eid,
          kind: "interaction",
          student_ids: [stu.student_id],
          student_labels: [stu.name.trim()],
          class_name: stu.class_name?.trim() || "",
          topic,
          summary: cleanSeg,
          observed_on: observedOn,
          source_kind: params.sourceKind,
          source_ref: params.sourceRef,
        });
      }
    }
  }

  return out.slice(0, 60);
}

/**
 * Idempotently persists passive graph extractions into `edupi.student_events`
 * (and updates `student_profiles.profile.trajectory` for grade_import rows).
 */
export async function persistPassiveGraphExtractions(params: {
  adminDb: AdminDb;
  workspaceId: string;
  records: PassiveExtractedGraphRecord[];
}): Promise<{
  inserted_events: number;
  updated_profiles: number;
  failed_events: number;
  errors: string[];
}> {
  const { adminDb, workspaceId, records } = params;
  if (!records || records.length === 0) {
    return { inserted_events: 0, updated_profiles: 0, failed_events: 0, errors: [] };
  }

  let insertedEvents = 0;
  let updatedProfiles = 0;
  let failedEvents = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (const rec of records.slice(0, 60)) {
    // Enforce real SQL CHECK constraint: edupi.student_events.kind in ('learning', 'interaction')
    // and NOT NULL columns: recorded_at, source (jsonb object)
    const dbKind: "learning" | "interaction" =
      rec.kind === "interaction" || rec.kind === "family" ? "interaction" : "learning";
    const sourcePayload: Record<string, unknown> = {
      origin: rec.source_kind || "graph_fusion",
      ref: rec.source_ref || rec.event_id,
      ...(rec.kind === "family" ? { subkind: "family" } : {}),
    };

    const { data, error } = await adminDb
      .from("student_events")
      .upsert(
        {
          workspace_id: workspaceId,
          event_id: rec.event_id,
          kind: dbKind,
          class_name: rec.class_name || null,
          student_ids: rec.student_ids,
          student_labels: rec.student_labels,
          topic: rec.topic,
          canonical_topic: rec.topic,
          summary: rec.summary,
          observed_on: rec.observed_on,
          recorded_at: nowIso,
          source: sourcePayload,
          revision: 1,
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,event_id", ignoreDuplicates: true },
      )
      .select("event_id")
      .maybeSingle();

    if (error) {
      failedEvents += 1;
      errors.push(`${rec.event_id}: ${error.message || "write_failed"}`);
    } else if (data?.event_id) {
      insertedEvents += 1;
    }

    // For grade sheet imports with numeric scores, append idempotently into profile.trajectory
    // Skip when source_ref starts with "scoresheet:" or "score-sheet:" because score-sheet-intake.ts already writes the canonical trajectory entry.
    const refStr = String(rec.source_ref || "");
    const alreadyManagedByScoreSheet = refStr.startsWith("scoresheet:") || refStr.startsWith("score-sheet:");
    if (
      !alreadyManagedByScoreSheet &&
      rec.source_kind === "grade_import" &&
      typeof rec.score === "number" &&
      rec.student_ids.length === 1
    ) {
      const sid = rec.student_ids[0];
      const { data: stRow } = await adminDb
        .from("student_profiles")
        .select("student_id,profile,revision")
        .eq("workspace_id", workspaceId)
        .eq("student_id", sid)
        .is("deleted_at", null)
        .maybeSingle();
      if (stRow) {
        const prof = stRow.profile && typeof stRow.profile === "object" ? { ...(stRow.profile as Record<string, unknown>) } : {};
        const traj = Array.isArray(prof.trajectory) ? [...(prof.trajectory as Array<Record<string, unknown>>)] : [];
        const alreadyHas = traj.some(
          (t) =>
            String(t?.date || "") === rec.observed_on &&
            (String(t?.event || "") === rec.topic || String(t?.label || "") === rec.topic),
        );
        if (!alreadyHas) {
          traj.push({
            date: rec.observed_on,
            label: rec.topic,
            event: rec.topic,
            score: rec.score,
            max_score: 100,
            score_rate: rec.score,
            note: "成绩表自动入图谱",
          });
          prof.trajectory = traj.slice(-40);
          prof.updated_at = nowIso;
          const { error: pErr } = await adminDb
            .from("student_profiles")
            .update({ profile: prof, revision: Number(stRow.revision || 0) + 1, updated_at: nowIso })
            .eq("workspace_id", workspaceId)
            .eq("student_id", sid);
          if (!pErr) updatedProfiles += 1;
        }
      }
    }
  }

  return {
    inserted_events: insertedEvents,
    updated_profiles: updatedProfiles,
    failed_events: failedEvents,
    errors,
  };
}

/**
 * Loads all 5 live data sources from Supabase in parallel and builds the fused graph.
 */
export async function loadFusedStudentGraphFromDb(params: {
  adminDb: AdminDb;
  workspaceId: string;
  classFilter?: string | null;
  singleStudentId?: string | null;
}): Promise<FusedStudentGraphPayload> {
  const { adminDb, workspaceId } = params;
  const [studentsRes, eventsRes, zhixueRes, studiosRes, recordingsRes] = await Promise.all([
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(240),
    adminDb
      .from("student_events")
      .select("event_id,kind,class_name,student_ids,student_labels,topic,canonical_topic,summary,observed_on,recorded_at,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(200),
    adminDb
      .from("zhixue_snapshots")
      .select("snapshot_key,class_name,subject_name,month,synced_at,students_json,weak_points_json")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(6),
    adminDb
      .from("classroom_studios")
      .select("kind,class_name,updated_at,state_json")
      .eq("workspace_id", workspaceId)
      .in("kind", ["seating", "mentor_pair", "duty", "points"])
      .limit(20),
    adminDb
      .from("classroom_recordings")
      .select("recording_id,lesson_title,subject,class_name,recorded_at,transcript,narrative_summary,review_markdown,knowledge_points")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("recorded_at", { ascending: false })
      .limit(6),
  ]);

  return buildFusedStudentGraph({
    students: Array.isArray(studentsRes.data) ? studentsRes.data : [],
    events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
    zhixueSnapshots: Array.isArray(zhixueRes.data) ? zhixueRes.data : [],
    studios: Array.isArray(studiosRes.data) ? studiosRes.data : [],
    recordings: Array.isArray(recordingsRes.data) ? recordingsRes.data : [],
    classFilter: params.classFilter,
    singleStudentId: params.singleStudentId,
  });
}

/**
 * Compact query formatter for Agent tool `edupi_student_graph_query`.
 */
export function formatFusedGraphQueryResult(
  graph: FusedStudentGraphPayload,
  query: {
    mode?: "overview" | "student" | "topic" | "blindspots" | "relationships" | "peer_tutor_pairs";
    studentName?: string | null;
    topicKeyword?: string | null;
  },
) {
  const mode = query.mode || "overview";

  if (mode === "blindspots") {
    return {
      ok: true,
      mode,
      coverage: {
        total_students: graph.coverage_radar.total_students,
        knowledge_covered: graph.coverage_radar.knowledge_covered,
        relation_covered: graph.coverage_radar.relation_covered,
        observation_covered: graph.coverage_radar.observation_covered,
        family_covered: graph.coverage_radar.family_covered,
        blindspot_count: graph.coverage_radar.blindspot_count,
      },
      quiet_blindspot_students: graph.coverage_radar.blindspot_students.slice(0, 12).map((s) => ({
        student_id: s.student_id,
        name: s.name,
        class_name: s.class_name,
        avg_score_rate: s.avg_score_rate,
        knowledge_count: s.knowledge_count,
        relation_count: s.relation_count,
        observation_count: s.observation_count,
        last_observed_at: s.last_observed_at,
      })),
    };
  }

  if (mode === "student" && query.studentName) {
    const needle = query.studentName.trim();
    const stu = graph.student_summaries.find((s) => s.name === needle || s.name.includes(needle));
    if (!stu) return { ok: false, error: `未在图谱中找到学生「${needle}」` };
    const kItems = graph.knowledge_items.filter((k) => k.student_id === stu.student_id).slice(0, 16);
    const rEdges = graph.relationship_edges
      .filter((e) => e.student_a_id === stu.student_id || e.student_b_id === stu.student_id)
      .slice(0, 16)
      .map((e) => ({
        partner: e.student_a_id === stu.student_id ? e.student_b_name : e.student_a_name,
        relation: e.relation_label,
        tone: e.tone,
        summary: e.summary,
        source: e.source_label,
      }));
    const fItems = graph.family_items.filter((f) => f.student_id === stu.student_id).slice(0, 8);
    return {
      ok: true,
      mode,
      student: stu,
      knowledge: kItems.map((k) => ({
        topic: k.topic,
        subject: k.subject,
        mastery: k.mastery,
        score_rate: k.score_rate,
        summary: k.summary,
        source: k.source_label,
        date: k.date,
      })),
      relationships: rEdges,
      family: fItems.map((f) => ({ contact: f.contact_label, summary: f.summary, date: f.date })),
    };
  }

  if (mode === "topic" || mode === "peer_tutor_pairs") {
    const kw = String(query.topicKeyword || "").trim().toLowerCase();
    const matched = kw
      ? graph.topic_summaries.filter((t) => `${t.subject} ${t.topic}`.toLowerCase().includes(kw))
      : graph.topic_summaries.slice(0, 8);
    return {
      ok: true,
      mode,
      topics: matched.slice(0, 10),
    };
  }

  if (mode === "relationships") {
    const avoid = graph.relationship_edges.filter((e) => e.relation_kind === "avoid_pair").slice(0, 15);
    const supportive = graph.relationship_edges
      .filter((e) => e.tone === "supportive")
      .slice(0, 15);
    const tenseInteractions = graph.relationship_edges
      .filter((e) => e.relation_kind === "peer_interaction" && e.tone === "tense")
      .slice(0, 12);
    return {
      ok: true,
      mode,
      total_edges: graph.relationship_edges.length,
      avoid_pairs: avoid.map((e) => ({ a: e.student_a_name, b: e.student_b_name, reason: e.summary })),
      supportive_pairs: supportive.map((e) => ({
        a: e.student_a_name,
        b: e.student_b_name,
        relation: e.relation_label,
        summary: e.summary,
      })),
      tense_interactions: tenseInteractions.map((e) => ({
        a: e.student_a_name,
        b: e.student_b_name,
        summary: e.summary,
        date: e.date,
      })),
    };
  }

  return {
    ok: true,
    mode: "overview",
    class_filter: graph.class_filter,
    coverage: {
      total_students: graph.coverage_radar.total_students,
      knowledge_covered: graph.coverage_radar.knowledge_covered,
      relation_covered: graph.coverage_radar.relation_covered,
      observation_covered: graph.coverage_radar.observation_covered,
      family_covered: graph.coverage_radar.family_covered,
      blindspot_count: graph.coverage_radar.blindspot_count,
      source_breakdown: graph.coverage_radar.source_breakdown,
    },
    top_weak_topics: graph.topic_summaries.slice(0, 6).map((t) => ({
      topic: t.topic,
      subject: t.subject,
      weak_count: t.weak_students.length,
      solid_count: t.solid_students.length,
      avg_score_rate: t.avg_score_rate,
      peer_tutor_suggestions: t.peer_tutor_suggestions.slice(0, 2),
    })),
    avoid_pairs_count: graph.relationship_edges.filter((e) => e.relation_kind === "avoid_pair").length,
    supportive_pairs_count: graph.relationship_edges.filter((e) => e.tone === "supportive").length,
    quiet_blindspot_sample: graph.coverage_radar.blindspot_students.slice(0, 6).map((s) => s.name),
  };
}

// ============================================================================
// M92: Graph-Driven Conflict-Free Smart Mentor Pairing Engine
// ============================================================================

export interface GraphMentorPairGroupProposal {
  groupIndex: number;
  groupLabel: string;
  members: string[];
  mentors: string[];
  apprentices: string[];
  complementary_topics: string[];
  reason: string;
}

export interface GraphMentorPairProposal {
  class_name: string;
  generated_at: string;
  total_students: number;
  avoid_pairs_respected: number;
  complementary_matches: number;
  buddy_matches: number;
  unpaired_names: string[];
  groups: GraphMentorPairGroupProposal[];
}

function makeUnorderedPairKey(a: string, b: string): string {
  const x = a.trim();
  const y = b.trim();
  return x < y ? `${x}||${y}` : `${y}||${x}`;
}

/**
 * Pure graph-driven 1-on-1 (or 1-on-2 for odd class sizes) mentor pairing planner.
 * Guarantees ZERO `avoid_pair` / tense conflicts inside any suggested mentor group,
 * maximizes complementary topic coverage (mentor solid vs apprentice weak/developing),
 * and rewards existing supportive `buddy_pair` / `mentor_pair` bonds.
 */
const FORBIDDEN_MATCH_WEIGHT = -1_000_000;

/**
 * M136: Exact deterministic Kuhn-Munkres (Hungarian) maximum-weight bipartite matching solver.
 * Finds the global optimal assignment maximizing total pair score across all (apprentice, mentor) pairs
 * in O(n^3) (~1ms for a 60-student class), strictly forbidding avoid_pair edges (<= FORBIDDEN_MATCH_WEIGHT).
 * Returns array `matchColForRow` where `matchColForRow[i]` is the matched column index (or -1 if unmatched).
 */
export function solveMaxWeightBipartiteMatching(weights: readonly (readonly number[])[]): number[] {
  const nRows = weights.length;
  const nCols = nRows > 0 ? weights[0].length : 0;
  if (nRows === 0 || nCols === 0) return new Array(nRows).fill(-1);

  const dim = Math.max(nRows, nCols);
  // Convert maximization to non-negative minimization cost matrix.
  // Unmatched/dummy slots have score 0 so valid positive/zero edges beat leaving a student unpaired,
  // while forbidden edges (-1e6) are priced massively worse than dummy slots so they are NEVER chosen.
  let maxVal = 0;
  for (let i = 0; i < nRows; i += 1) {
    for (let j = 0; j < nCols; j += 1) {
      const v = weights[i][j];
      if (v > maxVal) maxVal = v;
    }
  }
  const FORBIDDEN_COST = maxVal + 1_000_000;

  // 1-indexed Hungarian arrays
  const cost: number[][] = Array.from({ length: dim + 1 }, () => new Array(dim + 1).fill(maxVal));
  for (let i = 0; i < nRows; i += 1) {
    for (let j = 0; j < nCols; j += 1) {
      const w = weights[i][j];
      cost[i + 1][j + 1] = w <= FORBIDDEN_MATCH_WEIGHT / 2 ? FORBIDDEN_COST : maxVal - w;
    }
  }

  const u = new Array<number>(dim + 1).fill(0);
  const v = new Array<number>(dim + 1).fill(0);
  const p = new Array<number>(dim + 1).fill(0);
  const way = new Array<number>(dim + 1).fill(0);

  for (let i = 1; i <= dim; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(dim + 1).fill(Infinity);
    const used = new Array<boolean>(dim + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= dim; j += 1) {
        if (used[j]) continue;
        const cur = cost[i0][j] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= dim; j += 1) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const result = new Array<number>(nRows).fill(-1);
  for (let j = 1; j <= nCols; j += 1) {
    const i = p[j];
    if (i >= 1 && i <= nRows) {
      if (weights[i - 1][j - 1] > FORBIDDEN_MATCH_WEIGHT / 2) {
        result[i - 1] = j - 1;
      }
    }
  }
  return result;
}

/**
 * Zone of Proximal Development (ZPD / 最近发展区) score bonus:
 * Peaks when mentor leads apprentice by 10–28 percentage points so coaching feels natural and effective.
 */
function computeZpdGradientBonus(mentorStrength: number, apprenticeStrength: number): number {
  const gap = Math.max(0, mentorStrength - apprenticeStrength);
  if (gap >= 0.10 && gap <= 0.28) return 18;
  if (gap > 0.28) return Math.max(6, Math.round(18 - (gap - 0.28) * 32));
  return Math.round((gap / 0.10) * 14);
}

/**
 * Pure Graph-Driven Mentor-Apprentice Pairing Engine (M92 + M136 Hungarian Global Optimum).
 */
export function buildGraphDrivenMentorPairPlan(
  graph: FusedStudentGraphPayload,
  options?: { className?: string },
): GraphMentorPairProposal {
  const className =
    (options?.className && options.className !== "ALL" ? options.className : "") ||
    (graph.class_filter && graph.class_filter !== "ALL" ? graph.class_filter : "") ||
    graph.student_summaries[0]?.class_name ||
    "当前班级";

  const students = graph.student_summaries.filter((s) => Boolean(s.name?.trim()));
  if (students.length < 2) {
    return {
      class_name: className,
      generated_at: new Date().toISOString(),
      total_students: students.length,
      avoid_pairs_respected: 0,
      complementary_matches: 0,
      buddy_matches: 0,
      unpaired_names: students.map((s) => s.name),
      groups: [],
    };
  }

  const avoidSet = new Set<string>();
  const buddySet = new Set<string>();
  for (const edge of graph.relationship_edges) {
    if (!edge.student_a_name || !edge.student_b_name) continue;
    const key = makeUnorderedPairKey(edge.student_a_name, edge.student_b_name);
    if (edge.relation_kind === "avoid_pair" || edge.tone === "tense") {
      avoidSet.add(key);
    } else if (
      edge.relation_kind === "buddy_pair" ||
      edge.relation_kind === "mentor_pair" ||
      edge.tone === "supportive"
    ) {
      buddySet.add(key);
    }
  }

  const solidByStudent = new Map<string, Set<string>>();
  const weakByStudent = new Map<string, Set<string>>();
  const scoreAccumulator = new Map<string, { sum: number; count: number }>();

  const toUnitRate = (v: number | null | undefined): number | null => {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    if (v > 1) return Math.min(1, Math.max(0, v / 100));
    if (v >= 0) return Math.min(1, v);
    return null;
  };

  for (const k of graph.knowledge_items) {
    if (k.mastery === "solid") {
      if (!solidByStudent.has(k.student_id)) solidByStudent.set(k.student_id, new Set());
      solidByStudent.get(k.student_id)!.add(k.topic);
    } else {
      if (!weakByStudent.has(k.student_id)) weakByStudent.set(k.student_id, new Set());
      weakByStudent.get(k.student_id)!.add(k.topic);
    }
    const unitRate = toUnitRate(k.score_rate);
    const inferred = unitRate ?? (k.mastery === "solid" ? 0.9 : k.mastery === "developing" ? 0.76 : 0.56);
    const acc = scoreAccumulator.get(k.student_id) || { sum: 0, count: 0 };
    acc.sum += inferred;
    acc.count += 1;
    scoreAccumulator.set(k.student_id, acc);
  }

  const ranked = students
    .map((s) => {
      const acc = scoreAccumulator.get(s.student_id);
      const unitAvg = toUnitRate(s.avg_score_rate);
      const strength =
        unitAvg !== null
          ? unitAvg
          : acc && acc.count > 0
            ? acc.sum / acc.count
            : 0.72;
      return {
        student: s,
        strength,
        solid: solidByStudent.get(s.student_id) || new Set<string>(),
        weak: weakByStudent.get(s.student_id) || new Set<string>(),
      };
    })
    .sort((a, b) => {
      if (b.strength !== a.strength) return b.strength - a.strength;
      if (b.solid.size !== a.solid.size) return b.solid.size - a.solid.size;
      return a.student.name.localeCompare(b.student.name, "zh-Hans-CN");
    });

  const mentorCount = Math.floor(ranked.length / 2);
  const mentorPool = ranked.slice(0, mentorCount);
  const allApprentices = ranked.slice(mentorCount).reverse(); // weakest first
  // Guarantee the `mentorCount` most-in-need apprentices get dedicated 1-on-1 Hungarian slots;
  // any single odd median student attaches afterward to the highest-compatibility conflict-free trio.
  const apprenticePool = allApprentices.slice(0, mentorCount);
  const overflowApprentices = allApprentices.slice(mentorCount);

  // M136: Build exact pair-weight matrix and solve globally optimal assignment via Hungarian algorithm
  const pairMeta: Array<Array<{ topics: string[]; isBuddy: boolean; score: number }>> = [];
  const weightMatrix: number[][] = [];
  for (let ai = 0; ai < apprenticePool.length; ai += 1) {
    const app = apprenticePool[ai];
    const rowWeights: number[] = [];
    const rowMeta: Array<{ topics: string[]; isBuddy: boolean; score: number }> = [];
    for (let mi = 0; mi < mentorPool.length; mi += 1) {
      const men = mentorPool[mi];
      const pairKey = makeUnorderedPairKey(men.student.name, app.student.name);
      if (avoidSet.has(pairKey)) {
        rowWeights.push(FORBIDDEN_MATCH_WEIGHT);
        rowMeta.push({ topics: [], isBuddy: false, score: FORBIDDEN_MATCH_WEIGHT });
        continue;
      }
      const compTopics: string[] = [];
      for (const topic of app.weak) {
        if (men.solid.has(topic)) compTopics.push(topic);
      }
      const isBuddy = buddySet.has(pairKey);
      // Diminishing marginal topic returns: giving 2 apprentices 1 complementary topic each (45+45=90)
      // strictly beats stacking 2 topics onto 1 apprentice while leaving another with 0 (63+0=63).
      const topicBonus = compTopics.length > 0 ? 45 + (compTopics.length - 1) * 18 : 0;
      // Weaker apprentices have higher priority for a dedicated 1-on-1 slot over the odd 3rd-member seat.
      const needPriority = Math.round(Math.max(0, 0.9 - app.strength) * 40);
      const score =
        10 +
        topicBonus +
        (isBuddy ? 22 : 0) +
        needPriority +
        computeZpdGradientBonus(men.strength, app.strength);
      rowWeights.push(score);
      rowMeta.push({ topics: compTopics.slice(0, 3), isBuddy, score });
    }
    weightMatrix.push(rowWeights);
    pairMeta.push(rowMeta);
  }

  const matchedMentorCols = solveMaxWeightBipartiteMatching(weightMatrix);
  const pairedGroups: GraphMentorPairGroupProposal[] = [];
  const unpaired: typeof ranked = [...overflowApprentices];
  let complementaryMatches = 0;
  let buddyMatches = 0;

  for (let ai = 0; ai < apprenticePool.length; ai += 1) {
    const app = apprenticePool[ai];
    const mi = matchedMentorCols[ai];
    if (mi === undefined || mi < 0 || !mentorPool[mi]) {
      unpaired.push(app);
      continue;
    }
    const bestMentor = mentorPool[mi];
    const meta = pairMeta[ai][mi];
    if (meta.topics.length > 0) complementaryMatches += 1;
    if (meta.isBuddy) buddyMatches += 1;

    const reasons: string[] = [];
    if (meta.topics.length > 0) {
      reasons.push(
        `在「${meta.topics.slice(0, 2).join("、")}」形成稳固带薄弱互补（${Math.round(bestMentor.strength * 100)}% 带 ${Math.round(app.strength * 100)}%）`,
      );
    } else if (bestMentor.strength - app.strength >= 0.08) {
      reasons.push(
        `学科均分阶梯匹配（${Math.round(bestMentor.strength * 100)}% 带 ${Math.round(app.strength * 100)}%）`,
      );
    } else {
      reasons.push("均衡互助、同频复讲");
    }
    if (meta.isBuddy) reasons.push("延续既有互助搭档关系");

    const idx = pairedGroups.length;
    pairedGroups.push({
      groupIndex: idx,
      groupLabel: `第 ${idx + 1} 组`,
      members: [bestMentor.student.name, app.student.name],
      mentors: [bestMentor.student.name],
      apprentices: [app.student.name],
      complementary_topics: meta.topics,
      reason: reasons.join("；"),
    });
  }

  // Handle any extra odd student by attaching to the highest-compatibility conflict-free group (<3 members)
  const stillUnpaired: string[] = [];
  const rankedByName = new Map(ranked.map((r) => [r.student.name, r]));
  for (const extra of unpaired) {
    let bestGrp: GraphMentorPairGroupProposal | null = null;
    let bestAttachScore = -Infinity;
    for (const grp of pairedGroups) {
      if (grp.members.length >= 3) continue;
      const conflicts = grp.members.some((m) =>
        avoidSet.has(makeUnorderedPairKey(m, extra.student.name)),
      );
      if (conflicts) continue;
      let attachScore = 0;
      for (const mName of grp.mentors) {
        const men = rankedByName.get(mName);
        if (men) {
          for (const t of extra.weak) {
            if (men.solid.has(t)) attachScore += 30;
          }
          attachScore += computeZpdGradientBonus(men.strength, extra.strength);
        }
      }
      for (const mName of grp.members) {
        if (buddySet.has(makeUnorderedPairKey(mName, extra.student.name))) attachScore += 20;
      }
      if (attachScore > bestAttachScore) {
        bestAttachScore = attachScore;
        bestGrp = grp;
      }
    }
    if (bestGrp) {
      bestGrp.members.push(extra.student.name);
      bestGrp.apprentices.push(extra.student.name);
    } else {
      stillUnpaired.push(extra.student.name);
    }
  }

  return {
    class_name: className,
    generated_at: new Date().toISOString(),
    total_students: students.length,
    avoid_pairs_respected: avoidSet.size,
    complementary_matches: complementaryMatches,
    buddy_matches: buddyMatches,
    unpaired_names: stillUnpaired,
    groups: pairedGroups,
  };
}

// ============================================================================
// M93: Zero-Name Class Diagnosis Digest for Parent Meetings & Grade Reports
// ============================================================================

export interface ZeroNameTopicBand {
  topic: string;
  subject: string;
  weak_count: number;
  developing_count: number;
  solid_count: number;
  total_tracked: number;
  weak_ratio_pct: number;
  avg_score_rate: number | null;
  home_school_tip: string;
}

export interface ZeroNameClassDiagnosisDigest {
  class_name: string;
  generated_at: string;
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  avg_class_score_rate: number | null;
  supportive_edges_count: number;
  top_weak_topics: ZeroNameTopicBand[];
  highlights: string[];
  home_school_actions: string[];
  markdown: string;
  expand_prompt: string;
  zero_name_verified: boolean;
  leaked_count: number;
}

function scrubKnownNamesFromText(text: string, knownNames: readonly string[]): string {
  let out = text;
  const sorted = [...knownNames]
    .map((n) => n.trim())
    .filter((n) => n.length >= 2)
    .sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    if (out.includes(name)) {
      out = out.split(name).join("部分同学");
    }
  }
  return out;
}

/**
 * Pure class-level aggregate diagnosis digest with hard zero-name-leak verification.
 * Strictly strips any accidental student name before returning and verifies via `checkZeroNameLeak`.
 */
export function buildZeroNameClassDiagnosisDigest(
  graph: FusedStudentGraphPayload,
  options?: { className?: string },
): ZeroNameClassDiagnosisDigest {
  const knownNames = Array.from(
    new Set(
      graph.student_summaries
        .map((s) => String(s.name || "").trim())
        .filter((n) => n.length >= 2),
    ),
  );

  const rawClassName =
    (options?.className && options.className !== "ALL" ? options.className : "") ||
    (graph.class_filter && graph.class_filter !== "ALL" ? graph.class_filter : "") ||
    graph.student_summaries[0]?.class_name ||
    "本班";
  const className = scrubKnownNamesFromText(rawClassName, knownNames);

  const totalStudents = graph.coverage_radar.total_students;
  const knowledgeCovered = graph.coverage_radar.knowledge_covered;
  const relationCovered = graph.coverage_radar.relation_covered;

  const scoreSamples: number[] = [];
  for (const s of graph.student_summaries) {
    if (typeof s.avg_score_rate === "number" && Number.isFinite(s.avg_score_rate)) {
      const pct = s.avg_score_rate <= 1 ? Math.round(s.avg_score_rate * 100) : Math.round(s.avg_score_rate);
      scoreSamples.push(Math.min(100, Math.max(0, pct)));
    }
  }
  const avgClassScoreRate =
    scoreSamples.length > 0
      ? Math.round(scoreSamples.reduce((a, b) => a + b, 0) / scoreSamples.length)
      : null;

  const supportiveEdgesCount = graph.relationship_edges.filter((e) => e.tone === "supportive").length;

  const topWeakTopics: ZeroNameTopicBand[] = [...graph.topic_summaries]
    .sort((a, b) => {
      if (b.weak_students.length !== a.weak_students.length) {
        return b.weak_students.length - a.weak_students.length;
      }
      const ra = a.avg_score_rate ?? 100;
      const rb = b.avg_score_rate ?? 100;
      return ra - rb;
    })
    .slice(0, 6)
    .map((t) => {
      const weakCount = t.weak_students.length;
      const devCount = t.developing_students.length;
      const solidCount = t.solid_students.length;
      const totalTracked = weakCount + devCount + solidCount;
      const weakRatioPct = totalTracked > 0 ? Math.round((weakCount / totalTracked) * 100) : 0;
      const avgPct =
        typeof t.avg_score_rate === "number" && Number.isFinite(t.avg_score_rate)
          ? t.avg_score_rate <= 1
            ? Math.round(t.avg_score_rate * 100)
            : Math.round(t.avg_score_rate)
          : null;
      const cleanTopic = scrubKnownNamesFromText(t.topic, knownNames);
      const cleanSubject = scrubKnownNamesFromText(t.subject || "学科", knownNames);
      const tip =
        weakRatioPct >= 30
          ? `课堂将安排 10 分钟集中变式回讲，建议在家让孩子口述「${cleanTopic}」核心步骤再练 2 题。`
          : `多数同学已基本过关，建议结合错题本对「${cleanTopic}」做 5 分钟自检抽查。`;
      return {
        topic: cleanTopic,
        subject: cleanSubject,
        weak_count: weakCount,
        developing_count: devCount,
        solid_count: solidCount,
        total_tracked: totalTracked,
        weak_ratio_pct: weakRatioPct,
        avg_score_rate: avgPct,
        home_school_tip: tip,
      };
    });

  const highlights: string[] = [
    `全班共 ${totalStudents} 名同学，已完成 ${knowledgeCovered} 人的阶段学情汇总${
      avgClassScoreRate !== null ? `，近期整体平均得分率约 ${avgClassScoreRate}%` : ""
    }，整体学习节奏平稳。`,
    supportiveEdgesCount > 0
      ? `班级已形成 ${supportiveEdgesCount} 组同桌与师徒互助联结，课间互相讲题、结对过关氛围积极。`
      : `班级已建立小组互助与值日协同机制，后续将继续强化课后 5 分钟同伴复讲。`,
    topWeakTopics.length > 0
      ? `下阶段重点攻克「${topWeakTopics.slice(0, 2).map((t) => t.topic).join("、")}」等共性易错模块，课堂分层巩固与基础过关同步推进。`
      : `近期各模块掌握较均衡，下阶段以习惯养成与稳步提速为主。`,
  ];

  const homeSchoolActions: string[] = [
    "每天晚间固定 10 分钟「口述错题」：请孩子不看答案讲清当天 1 道易错题的审题与关键步，比盲目刷题更有效。",
    "关注过程而非单次分数：先肯定孩子的书写规范、订正态度或按时完成，再一起看需要加强的具体知识点。",
    "保持规律作息与独立检查习惯：完成作业后留 3 分钟自查单位、符号与漏步，逐步减少非智力因素失分。",
  ];

  const topicLines =
    topWeakTopics.length > 0
      ? topWeakTopics
          .map(
            (t, idx) =>
              `${idx + 1}. **${t.subject} · ${t.topic}**：掌握稳固 ${t.solid_count} 人 / 巩固中 ${t.developing_count} 人 / 待补弱 ${t.weak_count} 人${
                t.avg_score_rate !== null ? `（班级均分率约 ${t.avg_score_rate}%）` : ""
              }\n   - 建议：${t.home_school_tip}`,
          )
          .join("\n")
      : "- 近期各主要知识点表现平稳，暂无明显集中失分板块。";

  const rawMarkdown = [
    `# ${className} 阶段学情诊断简报（零姓名脱敏版）`,
    "",
    `> 统计范围：班级聚合数据（共 ${totalStudents} 人，全程不含任何学生姓名，可直接用于家长会展示与家长群沟通）`,
    "",
    "## 一、班级整体态势",
    ...highlights.map((h) => `- ${h}`),
    "",
    "## 二、重点知识点掌握分布",
    topicLines,
    "",
    "## 三、家校协同 3 条实操建议",
    ...homeSchoolActions.map((a, idx) => `${idx + 1}. ${a}`),
  ].join("\n");

  const markdown = scrubKnownNamesFromText(rawMarkdown, knownNames);
  const expandPrompt = scrubKnownNamesFromText(
    [
      `请基于下面这份已完成零姓名校验的【${className}】班级聚合学情简报，帮我扩写一份 5 分钟家长会口语发言稿（温和、有干货、去套话）以及 5 页演示提纲，全程严禁出现任何学生姓名：`,
      "",
      markdown,
    ].join("\n"),
    knownNames,
  );

  const draftDigest: ZeroNameClassDiagnosisDigest = {
    class_name: className,
    generated_at: new Date().toISOString(),
    total_students: totalStudents,
    knowledge_covered: knowledgeCovered,
    relation_covered: relationCovered,
    avg_class_score_rate: avgClassScoreRate,
    supportive_edges_count: supportiveEdgesCount,
    top_weak_topics: topWeakTopics,
    highlights: highlights.map((h) => scrubKnownNamesFromText(h, knownNames)),
    home_school_actions: homeSchoolActions.map((a) => scrubKnownNamesFromText(a, knownNames)),
    markdown,
    expand_prompt: expandPrompt,
    zero_name_verified: false,
    leaked_count: 0,
  };

  const leakCheck = checkZeroNameLeak(draftDigest, knownNames);
  draftDigest.zero_name_verified = leakCheck.ok;
  draftDigest.leaked_count = leakCheck.leakedCount;
  return draftDigest;
}
