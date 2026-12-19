// EduPi M99 (#4 & #6): Homework Correction Ledger + 7-Day Reforge Quiz + Exam Review Clusters / 1-Page Personal Mistake Sheets
// Zero DB migrations: derives pending corrections & clusters from M90 Fused Graph, records resolved
// clearances idempotently in `student_events` (`source_ref: "correction-pass:..."`) & optional +1 points.

import { mutatePointsState } from "./classroom-studios.ts";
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
  type FusionEventInput,
  type PassiveExtractedGraphRecord,
} from "./student-graph-fusion.ts";

export type CorrectionUrgencyTier = "critical" | "due" | "fresh";

export interface CorrectionLedgerItem {
  item_key: string;
  student_id: string;
  student_name: string;
  class_name: string;
  subject: string;
  topic: string;
  score_rate: number | null;
  first_seen_date: string;
  days_pending: number;
  summary: string;
  due_for_reforge: boolean;
  /** M135: Ebbinghaus memory retention estimate R(t) = exp(-t / S) in 5..99% */
  retention_pct: number;
  stability_days: number;
  is_relapsed: boolean;
  urgency_tier: CorrectionUrgencyTier;
  urgency_score: number;
}

export interface ReforgeTopicCandidate {
  topic: string;
  subject: string;
  student_count: number;
  sample_students: string[];
  max_days_pending: number;
  avg_retention_pct: number;
  relapsed_count: number;
  reason: string;
}

export interface CorrectionLedgerPayload {
  class_name: string;
  generated_at: string;
  pending_count: number;
  resolved_recent_count: number;
  reforge_due_count: number;
  pending_items: CorrectionLedgerItem[];
  resolved_recent: Array<{
    student_name: string;
    topic: string;
    resolved_on: string;
  }>;
  reforge_candidates: ReforgeTopicCandidate[];
  reforge_quiz_prompt: string;
}

export interface ExamReviewCluster {
  cluster_id: string;
  title: string;
  focus_topics: string[];
  student_count: number;
  students: Array<{
    student_id: string;
    name: string;
    avg_score_rate: number | null;
  }>;
  study_goal: string;
  cluster_pack_prompt: string;
}

export interface PersonalMistakePacketSpec {
  student_id: string;
  name: string;
  class_name: string;
  avg_score_rate: number | null;
  weak_topics: string[];
  error_cues: string[];
  personal_sheet_prompt: string;
}

export interface ExamReviewClustersPayload {
  class_name: string;
  generated_at: string;
  total_students: number;
  clusters: ExamReviewCluster[];
  personal_packets: PersonalMistakePacketSpec[];
}

function parseDateMs(raw: string | null | undefined, fallbackMs: number): number {
  const s = String(raw || "").trim();
  if (!s) return fallbackMs;
  const iso = s.length === 10 ? `${s}T12:00:00+08:00` : s;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : fallbackMs;
}

function normPct(raw: number | null | undefined): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return raw > 0 && raw <= 1 ? Math.round(raw * 100) : Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * M135: Ebbinghaus memory retention model R(t) = exp(-t / S).
 * Lower initial score_rate or prior relapse (failed again after a prior clearance)
 * reduces stability S so fragile errors surface for early reforge before total forgetting.
 */
export function computeEbbinghausRetention(params: {
  daysPending: number;
  scoreRate: number | null;
  isRelapsed: boolean;
}): {
  retention_pct: number;
  stability_days: number;
  urgency_tier: CorrectionUrgencyTier;
  urgency_score: number;
  due_for_reforge: boolean;
} {
  const t = Math.max(0, params.daysPending);
  const score = params.scoreRate;
  let baseS = 6.0;
  if (score !== null) {
    if (score < 45) baseS = 3.2;
    else if (score < 58) baseS = 4.4;
    else if (score < 68) baseS = 5.8;
    else baseS = 7.4;
  }
  const stability = Math.round((params.isRelapsed ? baseS * 0.55 : baseS) * 10) / 10;
  const rawRetention = Math.exp(-t / Math.max(1.5, stability)) * 100;
  const retentionPct = Math.max(5, Math.min(99, Math.round(rawRetention)));

  const lowScoreBoost = score !== null ? Math.max(0, Math.round((70 - score) * 0.35)) : 4;
  const relapseBoost = params.isRelapsed ? 22 : 0;
  const urgencyScore = Math.max(0, Math.min(100, Math.round((100 - retentionPct) + relapseBoost + lowScoreBoost)));

  const urgencyTier: CorrectionUrgencyTier =
    params.isRelapsed || retentionPct <= 42 || t >= 10
      ? "critical"
      : t >= 5 || retentionPct <= 65
        ? "due"
        : "fresh";

  return {
    retention_pct: retentionPct,
    stability_days: stability,
    urgency_tier: urgencyTier,
    urgency_score: urgencyScore,
    due_for_reforge: urgencyTier !== "fresh",
  };
}

/**
 * Pure M99 (#4) Correction Ledger & Ebbinghaus 7-Day Reforge Analyzer.
 */
export function buildCorrectionLedgerAndReforgePlan(params: {
  fusedGraph: FusedStudentGraphPayload;
  events: FusionEventInput[];
  className?: string | null;
  nowMs?: number;
}): CorrectionLedgerPayload {
  const nowMs = params.nowMs ?? Date.now();
  const todayIso = new Date(nowMs + 8 * 3_600_000).toISOString().slice(0, 10);
  const cutoff14dMs = nowMs - 14 * 86_400_000;
  const classFilter = (params.className || "").trim();

  // 1. Collect correction clearances from student_events (strictly scoped to current class roster)
  const allowedStudentIds = new Set(
    (params.fusedGraph.student_summaries || [])
      .filter((s) =>
        classFilter && classFilter !== "ALL" ? classesRoughlyMatch(s.class_name, classFilter) : true,
      )
      .map((s) => s.student_id),
  );
  const resolvedByKey = new Map<string, string>(); // `${student_id}::${topic}` -> latest resolved date
  const resolvedRecent: Array<{ student_name: string; topic: string; resolved_on: string }> = [];

  for (const ev of params.events || []) {
    const summary = String(ev.summary || "");
    const topic = String(ev.canonical_topic || ev.topic || "").trim();
    const isResolved =
      summary.includes("[订正过关]") ||
      summary.includes("订正过关") ||
      summary.includes("错题已过关");
    if (!isResolved || !topic) continue;
    const evDate = String(ev.observed_on || ev.recorded_at || todayIso).slice(0, 10);
    const evMs = parseDateMs(evDate, nowMs);
    const sids = Array.isArray(ev.student_ids) ? ev.student_ids : [];
    const labels = Array.isArray(ev.student_labels) ? ev.student_labels : [];
    for (let i = 0; i < sids.length; i += 1) {
      const sid = String(sids[i] || "").trim();
      if (!sid) continue;
      if (allowedStudentIds.size > 0 && !allowedStudentIds.has(sid)) continue;
      const key = `${sid}::${topic}`;
      const prev = resolvedByKey.get(key);
      if (!prev || evDate > prev) resolvedByKey.set(key, evDate);
      if (evMs >= cutoff14dMs) {
        resolvedRecent.push({
          student_name: String(labels[i] || labels[0] || "同学"),
          topic,
          resolved_on: evDate,
        });
      }
    }
  }

  // 2. Build pending weak items per (student_id, topic)
  const itemMap = new Map<string, CorrectionLedgerItem>();
  for (const k of params.fusedGraph.knowledge_items || []) {
    if (k.mastery !== "weak") continue;
    if (classFilter && classFilter !== "ALL" && !classesRoughlyMatch(k.class_name, classFilter)) {
      continue;
    }
    const topic = String(k.topic || "").trim();
    if (!topic) continue;
    const key = `${k.student_id}::${topic}`;
    // Use stable baseline date for undated legacy profile error_patterns so cleared items never resurrect next day
    const hasExplicitDate = Boolean(k.date && /^\d{4}-\d{2}-\d{2}/u.test(String(k.date)));
    const itemDate = hasExplicitDate ? String(k.date).slice(0, 10) : "2026-01-01";
    const resolvedDate = resolvedByKey.get(key);
    if (resolvedDate && resolvedDate >= itemDate) continue;
    const isRelapsed = Boolean(resolvedDate && resolvedDate < itemDate);

    const itemMs = parseDateMs(hasExplicitDate ? itemDate : todayIso, nowMs);
    const daysPending = hasExplicitDate ? Math.max(0, Math.floor((nowMs - itemMs) / 86_400_000)) : 5;
    const scoreRate = normPct(k.score_rate);
    const ebbinghaus = computeEbbinghausRetention({
      daysPending,
      scoreRate,
      isRelapsed,
    });
    const existing = itemMap.get(key);
    if (
      !existing ||
      ebbinghaus.urgency_score > existing.urgency_score ||
      (ebbinghaus.urgency_score === existing.urgency_score && daysPending > existing.days_pending)
    ) {
      itemMap.set(key, {
        item_key: key,
        student_id: k.student_id,
        student_name: k.student_name,
        class_name: k.class_name,
        subject: k.subject || "学科",
        topic,
        score_rate: scoreRate,
        first_seen_date: itemDate,
        days_pending: daysPending,
        summary: sanitizeSensitiveLabeling(
          isRelapsed
            ? `【过关后复发】${k.summary || `「${topic}」再次失分，建议优先回炉`}`
            : k.summary || `「${topic}」待订正巩固`,
        ).slice(0, 120),
        due_for_reforge: ebbinghaus.due_for_reforge,
        retention_pct: ebbinghaus.retention_pct,
        stability_days: ebbinghaus.stability_days,
        is_relapsed: isRelapsed,
        urgency_tier: ebbinghaus.urgency_tier,
        urgency_score: ebbinghaus.urgency_score,
      });
    }
  }

  const pendingItems = Array.from(itemMap.values())
    .sort((a, b) => {
      if (b.urgency_score !== a.urgency_score) return b.urgency_score - a.urgency_score;
      if (b.days_pending !== a.days_pending) return b.days_pending - a.days_pending;
      return (a.score_rate ?? 60) - (b.score_rate ?? 60);
    })
    .slice(0, 120);

  // 3. Aggregate Ebbinghaus spaced-repetition reforge candidates (retention decay + relapse weighted)
  const topicAgg = new Map<
    string,
    {
      topic: string;
      subject: string;
      students: Set<string>;
      maxDays: number;
      retentionSum: number;
      retentionCount: number;
      relapsedCount: number;
    }
  >();
  for (const item of pendingItems) {
    if (!item.due_for_reforge) continue;
    const tk = `${item.subject}::${item.topic}`;
    if (!topicAgg.has(tk)) {
      topicAgg.set(tk, {
        topic: item.topic,
        subject: item.subject,
        students: new Set(),
        maxDays: 0,
        retentionSum: 0,
        retentionCount: 0,
        relapsedCount: 0,
      });
    }
    const agg = topicAgg.get(tk)!;
    agg.students.add(item.student_name);
    if (item.days_pending > agg.maxDays) agg.maxDays = item.days_pending;
    agg.retentionSum += item.retention_pct;
    agg.retentionCount += 1;
    if (item.is_relapsed) agg.relapsedCount += 1;
  }

  const reforgeCandidates: ReforgeTopicCandidate[] = Array.from(topicAgg.values())
    .map((a) => {
      const avgRetention =
        a.retentionCount > 0 ? Math.round(a.retentionSum / a.retentionCount) : 50;
      const relapseTag = a.relapsedCount > 0 ? `（含 ${a.relapsedCount} 人过关后复发）` : "";
      return {
        topic: a.topic,
        subject: a.subject,
        student_count: a.students.size,
        sample_students: Array.from(a.students).slice(0, 6),
        max_days_pending: a.maxDays,
        avg_retention_pct: avgRetention,
        relapsed_count: a.relapsedCount,
        reason: `预计记忆保留率仅 ${avgRetention}%${relapseTag}，最长已过 ${a.maxDays} 天仍有 ${a.students.size} 人未消账，适合安排 5 分钟回炉小测`,
      };
    })
    .sort((a, b) => {
      const scoreA = a.relapsed_count * 35 + a.student_count * 18 + (100 - a.avg_retention_pct);
      const scoreB = b.relapsed_count * 35 + b.student_count * 18 + (100 - b.avg_retention_pct);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.max_days_pending - a.max_days_pending;
    })
    .slice(0, 6);

  const canonicalClass =
    pendingItems[0]?.class_name ||
    params.fusedGraph.student_summaries[0]?.class_name ||
    classFilter ||
    "本班";
  const topTopics = (
    reforgeCandidates.length > 0
      ? reforgeCandidates.slice(0, 3).map((r) => r.topic)
      : Array.from(new Set(pendingItems.slice(0, 8).map((p) => p.topic))).slice(0, 3)
  ).filter(Boolean);

  const reforgeQuizPrompt = [
    `请按我的默认文档格式直接调用 edupi_produce_teaching_doc 为${canonicalClass}生成 1 页《7 天旧错回炉 5 分钟过关小测》，不要反问确认，直接生成文件。`,
    `重点回炉错题专题：${topTopics.join("、") || "近期高频薄弱点"}`,
    `结构要求：精选 3–4 道与原错题同源但换数字/换情境的短平快变式题（5 分钟可做完），解答题不画横线留纯净空行，卷面不出现任何学生姓名。`,
  ].join("\n");

  return {
    class_name: canonicalClass,
    generated_at: new Date(nowMs).toISOString(),
    pending_count: pendingItems.length,
    resolved_recent_count: resolvedRecent.length,
    reforge_due_count: reforgeCandidates.length,
    pending_items: pendingItems,
    resolved_recent: resolvedRecent.slice(0, 20),
    reforge_candidates: reforgeCandidates,
    reforge_quiz_prompt: reforgeQuizPrompt,
  };
}

/**
 * Matches spoken/typed clearance text (e.g. "张明远、李思涵订正过关了") or explicit keys to pending items.
 */
export function selectCorrectionItemsToResolve(params: {
  pendingItems: readonly CorrectionLedgerItem[];
  itemKeys?: readonly string[];
  spokenText?: string | null;
}): CorrectionLedgerItem[] {
  const byKey = new Map<string, CorrectionLedgerItem>();
  for (const item of params.pendingItems) byKey.set(item.item_key, item);

  const picked = new Map<string, CorrectionLedgerItem>();
  for (const k of params.itemKeys || []) {
    const found = byKey.get(String(k || "").trim());
    if (found) picked.set(found.item_key, found);
  }

  const spoken = String(params.spokenText || "").trim();
  if (spoken) {
    const names = Array.from(new Set(params.pendingItems.map((i) => i.student_name)));
    const matchedNames = new Set(matchRosterStudentsInText(spoken, names));
    if (matchedNames.size > 0) {
      // If spoken text also specifies a topic keyword, narrow to matching topic; otherwise clear all pending for matched students
      const topicSpecific = params.pendingItems.filter(
        (item) => matchedNames.has(item.student_name) && spoken.includes(item.topic),
      );
      const source =
        topicSpecific.length > 0
          ? topicSpecific
          : params.pendingItems.filter((item) => matchedNames.has(item.student_name));
      for (const item of source) picked.set(item.item_key, item);
    }
  }

  return Array.from(picked.values()).slice(0, 60);
}

/**
 * Persists confirmed correction clearances idempotently to `student_events` + optional +1 points bonus.
 */
export async function commitCorrectionResolutions(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  items: readonly CorrectionLedgerItem[];
  awardPoints?: boolean;
  observedOn: string;
}): Promise<{
  ok: boolean;
  resolved_count: number;
  failed_count?: number;
  points_awarded: number;
  resolved_names: string[];
  error?: string;
  external_send: false;
}> {
  const { adminDb, workspaceId, actorId, items, awardPoints, observedOn } = params;
  if (items.length === 0) {
    return { ok: true, resolved_count: 0, points_awarded: 0, resolved_names: [], external_send: false };
  }

  const records: PassiveExtractedGraphRecord[] = items.map((item) => ({
    event_id: `ev-corr-${stableGraphHash(`${item.item_key}|${observedOn}`).slice(0, 12)}`,
    kind: "learning",
    student_ids: [item.student_id],
    student_labels: [item.student_name],
    class_name: item.class_name,
    topic: item.topic.slice(0, 48),
    summary: `[订正过关] ${item.student_name} 已完成「${item.topic}」错题订正复核过关`,
    observed_on: observedOn,
    source_kind: "quick_note",
    source_ref: `correction-pass:${observedOn}`,
    is_weakness: false,
  }));

  const persisted = await persistPassiveGraphExtractions({
    adminDb,
    workspaceId,
    records,
  });

  if (persisted.failed_events >= records.length) {
    return {
      ok: false,
      resolved_count: 0,
      failed_count: persisted.failed_events,
      points_awarded: 0,
      resolved_names: [],
      error: persisted.errors[0] || "订正过关事件写入失败",
      external_send: false,
    };
  }

  const uniqueStudents = new Map<string, { name: string; class_name: string }>();
  for (const item of items) {
    if (!uniqueStudents.has(item.student_id)) {
      uniqueStudents.set(item.student_id, { name: item.student_name, class_name: item.class_name });
    }
  }

  let pointsAwarded = 0;
  if (awardPoints && persisted.inserted_events > 0) {
    const { data: allPtRows } = await adminDb
      .from("classroom_studios")
      .select("studio_id,class_name,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("kind", "points")
      .limit(24);
    const ptRows = Array.isArray(allPtRows)
      ? (allPtRows as Array<{ studio_id: string; class_name: string; revision?: number; state_json?: Record<string, unknown> }>)
      : [];

    const byStudioId = new Map<string, { row: (typeof ptRows)[number]; names: string[] }>();
    for (const stu of uniqueStudents.values()) {
      const matched =
        ptRows.find((r) => String(r.class_name || "").trim() === stu.class_name) ||
        (stu.class_name ? ptRows.find((r) => classesRoughlyMatch(r.class_name, stu.class_name)) : null) ||
        (!stu.class_name && ptRows.length === 1 ? ptRows[0] : null);
      if (!matched || !matched.state_json) continue;
      if (!byStudioId.has(matched.studio_id)) {
        byStudioId.set(matched.studio_id, { row: matched, names: [] });
      }
      byStudioId.get(matched.studio_id)!.names.push(stu.name);
    }

    const nowIso = new Date().toISOString();
    for (const { row, names } of byStudioId.values()) {
      let st = row.state_json as Record<string, unknown>;
      let appliedHere = 0;
      for (const nm of names) {
        try {
          st = mutatePointsState(st, {
            scope: "student",
            target: nm,
            delta: 1,
            reason: "错题订正过关奖励",
          });
          appliedHere += 1;
        } catch {
          // student not in points roster
        }
      }
      if (appliedHere > 0) {
        const { error } = await adminDb
          .from("classroom_studios")
          .update({
            state_json: st,
            revision: Number(row.revision || 1) + 1,
            updated_by: actorId,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("studio_id", row.studio_id)
          .eq("revision", Number(row.revision || 1));
        if (!error) pointsAwarded += appliedHere;
      }
    }
  }

  return {
    ok: true,
    resolved_count: persisted.inserted_events,
    failed_count: persisted.failed_events,
    points_awarded: pointsAwarded,
    resolved_names: persisted.inserted_events > 0 ? Array.from(uniqueStudents.values()).map((s) => s.name) : [],
    external_send: false,
  };
}

/**
 * Pure M99 (#6) Pre-Exam Targeted Review Clusters (3-4 homogeneous clusters) + Per-Student 1-Page Mistake Packets.
 */
export function buildTargetedReviewClustersAndPackets(params: {
  fusedGraph: FusedStudentGraphPayload;
  className?: string | null;
  nowMs?: number;
}): ExamReviewClustersPayload {
  const nowMs = params.nowMs ?? Date.now();
  const classFilter = (params.className || "").trim();
  const students = (params.fusedGraph.student_summaries || []).filter((s) =>
    classFilter && classFilter !== "ALL" ? classesRoughlyMatch(s.class_name, classFilter) : true,
  );
  const canonicalClass = students[0]?.class_name || classFilter || "本班";

  // Map weak topics & error cues per student
  const weakTopicsByStu = new Map<string, string[]>();
  const cuesByStu = new Map<string, string[]>();
  for (const k of params.fusedGraph.knowledge_items || []) {
    if (k.mastery !== "weak") continue;
    if (classFilter && classFilter !== "ALL" && !classesRoughlyMatch(k.class_name, classFilter)) continue;
    const t = String(k.topic || "").trim();
    if (!t) continue;
    if (!weakTopicsByStu.has(k.student_id)) weakTopicsByStu.set(k.student_id, []);
    const arr = weakTopicsByStu.get(k.student_id)!;
    if (!arr.includes(t)) arr.push(t);
    if (k.summary) {
      if (!cuesByStu.has(k.student_id)) cuesByStu.set(k.student_id, []);
      const cArr = cuesByStu.get(k.student_id)!;
      const cleanCue = sanitizeSensitiveLabeling(k.summary).slice(0, 70);
      if (cleanCue && cArr.length < 3 && !cArr.includes(cleanCue)) cArr.push(cleanCue);
    }
  }

  // Pick up to 3 primary weakness cluster anchor topics by frequency across class
  const topicCounts = new Map<string, number>();
  for (const topics of weakTopicsByStu.values()) {
    for (const t of topics) topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
  }
  const topAnchorTopics = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([t]) => t);

  const clusterBuckets = new Map<string, { title: string; focusTopics: Set<string>; members: typeof students }>();
  for (const anchor of topAnchorTopics) {
    clusterBuckets.set(anchor, {
      title: `「${anchor}」专项突破簇`,
      focusTopics: new Set([anchor]),
      members: [],
    });
  }
  const miscWeakBucket = {
    title: "基础巩固综合簇",
    focusTopics: new Set<string>(),
    members: [] as typeof students,
  };
  const sprintBucket = {
    title: "综合拔高冲刺簇",
    focusTopics: new Set<string>(["综合变式", "压轴思路迁移"]),
    members: [] as typeof students,
  };

  for (const stu of students) {
    const stuWeaks = weakTopicsByStu.get(stu.student_id) || [];
    const anchorHit = topAnchorTopics.find((a) => stuWeaks.includes(a));
    if (anchorHit) {
      const b = clusterBuckets.get(anchorHit)!;
      b.members.push(stu);
      for (const extra of stuWeaks.slice(0, 2)) b.focusTopics.add(extra);
    } else if (stuWeaks.length > 0) {
      miscWeakBucket.members.push(stu);
      for (const t of stuWeaks.slice(0, 2)) miscWeakBucket.focusTopics.add(t);
    } else {
      sprintBucket.members.push(stu);
    }
  }

  const rawClusters: Array<{ id: string; title: string; focusTopics: string[]; members: typeof students; isSprint?: boolean }> = [];
  let idx = 1;
  for (const [anchor, b] of clusterBuckets.entries()) {
    if (b.members.length === 0) continue;
    rawClusters.push({
      id: `cluster-${idx++}`,
      title: b.title,
      focusTopics: Array.from(b.focusTopics).slice(0, 3),
      members: b.members,
    });
    void anchor;
  }
  if (miscWeakBucket.members.length > 0) {
    rawClusters.push({
      id: `cluster-${idx++}`,
      title: miscWeakBucket.title,
      focusTopics: Array.from(miscWeakBucket.focusTopics).slice(0, 3),
      members: miscWeakBucket.members,
    });
  }
  if (sprintBucket.members.length > 0) {
    rawClusters.push({
      id: `cluster-${idx++}`,
      title: sprintBucket.title,
      focusTopics: Array.from(sprintBucket.focusTopics).slice(0, 3),
      members: sprintBucket.members,
      isSprint: true,
    });
  }

  // Merge overflow clusters (>4) into the last non-sprint cluster so ZERO students are ever dropped
  while (rawClusters.length > 4) {
    const overflowIdx = rawClusters.length - 1;
    const overflow = rawClusters[overflowIdx];
    const targetIdx = overflow.isSprint ? overflowIdx - 1 : overflowIdx - 1;
    if (overflow.isSprint && overflowIdx >= 2) {
      // Keep sprint cluster intact; merge the two smallest weak clusters before it
      const weakLast = rawClusters.splice(overflowIdx - 1, 1)[0];
      const weakPrev = rawClusters[overflowIdx - 2];
      weakPrev.members = [...weakPrev.members, ...weakLast.members];
      weakPrev.focusTopics = Array.from(new Set([...weakPrev.focusTopics, ...weakLast.focusTopics])).slice(0, 4);
    } else {
      rawClusters.pop();
      const target = rawClusters[Math.max(0, targetIdx - 1)];
      target.members = [...target.members, ...overflow.members];
      target.focusTopics = Array.from(new Set([...target.focusTopics, ...overflow.focusTopics])).slice(0, 4);
    }
  }

  const clusters: ExamReviewCluster[] = rawClusters.map((rc) => {
    const focusStr = rc.focusTopics.join("、") || "核心易错基础";
    const goal = rc.isSprint
      ? "巩固高分稳度，攻克中档综合变式与压轴题关键突破口"
      : `集中消灭「${focusStr}」反复失分点，确保考前基础题与常规变式零失误`;
    const prompt = [
      `请按我的默认文档格式直接调用 edupi_produce_teaching_doc 为${canonicalClass}【${rc.title}（${rc.members.length}人）】生成 1–2 页考前精准提分专练，不要反问确认，直接生成文件。`,
      `核心主攻专题：${focusStr}`,
      `设计目标：${goal}`,
      `题量结构：${rc.isSprint ? "2 道中档综合变式 + 2 道压轴探究题（含关键思路提示）" : "2 道典型错因诊断对比题 + 4 道精准还原变式过关题"}；卷面不出现任何学生姓名，解答题留纯净空行。`,
    ].join("\n");
    return {
      cluster_id: rc.id,
      title: rc.title,
      focus_topics: rc.focusTopics,
      student_count: rc.members.length,
      students: rc.members.map((m) => ({
        student_id: m.student_id,
        name: m.name,
        avg_score_rate: normPct(m.avg_score_rate),
      })),
      study_goal: goal,
      cluster_pack_prompt: prompt,
    };
  });

  const personalPackets: PersonalMistakePacketSpec[] = students
    .filter((s) => (weakTopicsByStu.get(s.student_id) || []).length > 0)
    .sort((a, b) => (weakTopicsByStu.get(b.student_id)?.length || 0) - (weakTopicsByStu.get(a.student_id)?.length || 0))
    .slice(0, 80)
    .map((s) => {
      const weaks = (weakTopicsByStu.get(s.student_id) || []).slice(0, 3);
      const cues = cuesByStu.get(s.student_id) || [];
      const personalPrompt = [
        `请按我的默认文档格式直接调用 edupi_produce_teaching_doc 为${s.class_name || canonicalClass}「${s.name}」生成 1 页《考前个人专属错题巩固单》，不要反问确认，直接生成文件。`,
        `个人近 30 天重点薄弱专题：${weaks.join("、")}`,
        cues.length > 0 ? `个人高频错因线索：${cues.join("；")}` : "",
        `要求：页眉可标注学生姓名「${s.name}」，顶部给 3 条针对性避坑口诀，正文安排 4 道逐级变式巩固题（解答题留纯净空行不画横线），文末附自查清单。`,
      ]
        .filter(Boolean)
        .join("\n");
      return {
        student_id: s.student_id,
        name: s.name,
        class_name: s.class_name || canonicalClass,
        avg_score_rate: normPct(s.avg_score_rate),
        weak_topics: weaks,
        error_cues: cues,
        personal_sheet_prompt: personalPrompt,
      };
    });

  return {
    class_name: canonicalClass,
    generated_at: new Date(nowMs).toISOString(),
    total_students: students.length,
    clusters,
    personal_packets: personalPackets,
  };
}
