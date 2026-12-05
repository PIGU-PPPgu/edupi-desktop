// L4 Event-Driven Zhixue Homework Scan -> Connected Action Chain Engine (M73)
// Zero external dependencies — runs identically in Deno Edge Runtime and Node.js tests.
//
// Invariants:
//   - Strictly grounded in real Zhixue snapshot records; zero invented student data.
//   - All parent message drafts stay `external_send: false` and forbid cross-student names.
//   - Points sync is atomic and fully reversible via tagged `batch_id`.
//   - Parent meeting snapshot refresh passes strict zero-name verification.

import { checkZeroNameLeak } from "./classroom-studios.ts";

export interface ZhixueReportStudent {
  studentId?: string;
  name: string;
  score?: number | null;
  scoreRate?: number | null;
  classRank?: number | null;
}

export interface ZhixueHomeworkReport {
  homeworkId: string;
  title: string;
  deployedAt?: string;
  classReport?: {
    score?: number | null;
    totalNum?: number | null;
    submitNum?: number | null;
    scoreRate?: number | null;
  };
  students?: ZhixueReportStudent[];
}

export interface ZhixueRosterStudent {
  studentId?: string;
  name: string;
  averageScoreRate?: number | null;
  records?: Array<{
    homeworkId?: string;
    title?: string;
    score?: number | null;
    scoreRate?: number | null;
    deployedAt?: string;
  }>;
}

export interface ZhixueWeakPoint {
  title?: string;
  topic?: string;
  name?: string;
  lowCount?: number;
  errorRate?: number;
  avgScoreRate?: number;
  gradeRate?: number;
}

export interface ZhixueSnapshotInput {
  snapshot_key?: string;
  class_name?: string;
  subject_name?: string;
  synced_at?: string;
  reports_json?: ZhixueHomeworkReport[];
  students_json?: ZhixueRosterStudent[];
  weak_points_json?: ZhixueWeakPoint[];
}

export interface TieredStudentItem {
  name: string;
  studentId?: string;
  score?: number | null;
  scoreRate?: number | null;
  tier: "missing" | "retry" | "focus" | "excellent" | "ok";
  action: string;
}

export interface StreakAlertItem {
  name: string;
  kind: "consecutive_missing" | "consecutive_low";
  count: number;
  recentTitles: string[];
  suggestion: string;
}

export interface HomeworkScanFacts {
  homework_id: string;
  homework_title: string;
  deployed_at: string;
  class_name: string;
  subject_name: string;
  total_count: number;
  submitted_count: number;
  missing_count: number;
  submit_rate: number;
  avg_score: number | null;
  avg_score_rate: number | null;
  missing_students: TieredStudentItem[];
  retry_students: TieredStudentItem[];
  focus_students: TieredStudentItem[];
  excellent_students: TieredStudentItem[];
  ok_students: TieredStudentItem[];
  weak_topics: Array<{ topic: string; avgScoreRate: number | null; errorRate: number | null; lowCount: number }>;
  streak_alerts: StreakAlertItem[];
  snapshot_date: string;
}

export type ProposalKind =
  | "sync_points"
  | "generate_variant_pdf"
  | "parent_drafts"
  | "append_comment_evidence"
  | "refresh_meeting_snapshot"
  | "create_followup_task";

export interface HomeworkProposalItem {
  id: ProposalKind;
  title: string;
  summary: string;
  status: "pending" | "applied" | "skipped" | "undone";
  weight: number;
  external_send: false;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  applied_at?: string | null;
}

export interface PointsDeltaPreview {
  name: string;
  delta: number;
  reason: string;
  tier: "excellent" | "ok" | "missing";
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Normalize score rate onto 0..100 scale (Zhixue stores e.g. 93.8, but guard against 0..1 fractions).
 */
export function normalizeScoreRatePct(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > 0 && n <= 1.0) return round1(n * 100);
  return round1(Math.min(100, n));
}

/**
 * Normalize class aliases so "3班", "703班", "七(3)班", "七年级3班" can link cleanly.
 */
export function matchClassAlias(a: string, b: string): boolean {
  const ca = String(a || "").replace(/\s+/g, "").trim();
  const cb = String(b || "").replace(/\s+/g, "").trim();
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const parseGradeClass = (s: string): { grade: number | null; cls: string | null } => {
    const m = s.match(/(\d+)\s*[)）]?\s*班?$/u);
    if (!m) return { grade: null, cls: null };
    const digits = m[1];
    if (digits.length === 3) {
      return { grade: Number(digits[0]), cls: String(Number(digits.slice(1))) };
    }
    const prefix = s.slice(0, m.index ?? 0);
    let grade: number | null = null;
    if (/初一|七年?|7年/u.test(prefix)) grade = 7;
    else if (/初二|八年?|8年/u.test(prefix)) grade = 8;
    else if (/初三|九年?|9年/u.test(prefix)) grade = 9;
    return { grade, cls: String(Number(digits)) };
  };
  const pa = parseGradeClass(ca);
  const pb = parseGradeClass(cb);
  if (!pa.cls || !pb.cls || pa.cls !== pb.cls) return false;
  if (pa.grade !== null && pb.grade !== null && pa.grade !== pb.grade) return false;
  return true;
}

export function resolveStudioClassName(
  snapshotClass: string,
  availableStudioClasses: readonly string[],
): string {
  const clean = String(snapshotClass || "").trim();
  if (availableStudioClasses.includes(clean)) return clean;
  const matched = availableStudioClasses.find((c) => matchClassAlias(clean, c));
  return matched || clean || availableStudioClasses[0] || "当前班级";
}

export function sortReportsNewestFirst(reports: readonly ZhixueHomeworkReport[]): ZhixueHomeworkReport[] {
  return [...(reports || [])]
    .filter((r) => r && r.homeworkId && r.title)
    .sort((a, b) => {
      const ta = Date.parse(String(a.deployedAt || "")) || 0;
      const tb = Date.parse(String(b.deployedAt || "")) || 0;
      if (tb !== ta) return tb - ta;
      return String(b.homeworkId).localeCompare(String(a.homeworkId));
    });
}

export function extractZhixueHomeworkFacts(
  snapshot: ZhixueSnapshotInput,
  options?: {
    targetHomeworkId?: string;
    fallbackRosterNames?: readonly string[];
    resolvedClassName?: string;
  },
): HomeworkScanFacts | null {
  const reports = sortReportsNewestFirst(snapshot.reports_json || []);
  if (reports.length === 0) return null;

  const report = options?.targetHomeworkId
    ? reports.find((r) => r.homeworkId === options.targetHomeworkId) ?? reports[0]
    : reports[0];

  const className = options?.resolvedClassName || String(snapshot.class_name || "当前班级").trim();
  const subjectName = String(snapshot.subject_name || "数学").trim();

  // Build authoritative roster from snapshot.students_json (falling back to studio roster if empty)
  const rosterEntries: Array<{ name: string; studentId?: string }> = [];
  const seenRoster = new Set<string>();
  for (const s of snapshot.students_json || []) {
    const n = String(s?.name || "").trim();
    if (!n || seenRoster.has(n)) continue;
    seenRoster.add(n);
    rosterEntries.push({ name: n, studentId: s.studentId ? String(s.studentId) : undefined });
  }
  if (rosterEntries.length === 0 && options?.fallbackRosterNames) {
    for (const raw of options.fallbackRosterNames) {
      const n = String(raw || "").trim();
      if (!n || seenRoster.has(n)) continue;
      seenRoster.add(n);
      rosterEntries.push({ name: n });
    }
  }

  const submittedList = Array.isArray(report.students) ? report.students : [];
  const submittedById = new Set<string>();
  const submittedByName = new Set<string>();
  for (const st of submittedList) {
    if (st?.studentId) submittedById.add(String(st.studentId));
    const n = String(st?.name || "").trim();
    if (n) submittedByName.add(n);
  }

  const missingStudents: TieredStudentItem[] = [];
  for (const r of rosterEntries) {
    const isSub = (r.studentId && submittedById.has(r.studentId)) || submittedByName.has(r.name);
    if (!isSub) {
      missingStudents.push({
        name: r.name,
        studentId: r.studentId,
        score: null,
        scoreRate: null,
        tier: "missing",
        action: "今日放学前追交并核对是否漏扫",
      });
    }
  }

  const retryStudents: TieredStudentItem[] = [];
  const focusStudents: TieredStudentItem[] = [];
  const excellentStudents: TieredStudentItem[] = [];
  const okStudents: TieredStudentItem[] = [];
  const rates: number[] = [];

  for (const st of submittedList) {
    const name = String(st?.name || "").trim();
    if (!name) continue;
    const rate = normalizeScoreRatePct(st.scoreRate);
    const score = typeof st.score === "number" && Number.isFinite(st.score) ? round1(st.score) : null;
    if (rate !== null) rates.push(rate);

    if (rate !== null && rate < 60) {
      retryStudents.push({
        name,
        studentId: st.studentId ? String(st.studentId) : undefined,
        score,
        scoreRate: rate,
        tier: "retry",
        action: `得分率 ${rate}%，安排面批并重做基础错题`,
      });
    } else if (rate !== null && rate < 75) {
      focusStudents.push({
        name,
        studentId: st.studentId ? String(st.studentId) : undefined,
        score,
        scoreRate: rate,
        tier: "focus",
        action: `得分率 ${rate}%，完成错题订正后补 2 道变式题`,
      });
    } else if (rate !== null && rate >= 85) {
      excellentStudents.push({
        name,
        studentId: st.studentId ? String(st.studentId) : undefined,
        score,
        scoreRate: rate,
        tier: "excellent",
        action: `得分率 ${rate}%，可给小组加分或担任讲题搭档`,
      });
    } else {
      okStudents.push({
        name,
        studentId: st.studentId ? String(st.studentId) : undefined,
        score,
        scoreRate: rate,
        tier: "ok",
        action: "按时完成，常规订正即可",
      });
    }
  }

  retryStudents.sort((a, b) => (a.scoreRate ?? 0) - (b.scoreRate ?? 0));
  focusStudents.sort((a, b) => (a.scoreRate ?? 0) - (b.scoreRate ?? 0));
  excellentStudents.sort((a, b) => (b.scoreRate ?? 0) - (a.scoreRate ?? 0));

  const totalCount = Math.max(
    rosterEntries.length,
    Number(report.classReport?.totalNum || 0),
    submittedList.length,
  );
  const submittedCount = submittedList.length || Number(report.classReport?.submitNum || 0);
  const missingCount = Math.max(missingStudents.length, Math.max(0, totalCount - submittedCount));
  const submitRate = totalCount > 0 ? round1((submittedCount / totalCount) * 100) : 0;
  const avgScore =
    typeof report.classReport?.score === "number" && Number.isFinite(report.classReport.score)
      ? round1(report.classReport.score)
      : null;
  const avgScoreRate =
    rates.length > 0 ? round1(rates.reduce((a, b) => a + b, 0) / rates.length) : null;

  const weakTopics = (snapshot.weak_points_json || [])
    .map((w) => {
      const topic = String(w.topic || w.title || w.name || "").trim();
      if (!topic || topic.includes("作图-")) return null; // skip pure drawing items where scanner cannot grade strokes
      return {
        topic,
        avgScoreRate: normalizeScoreRatePct(w.avgScoreRate),
        errorRate: normalizeScoreRatePct(w.errorRate),
        lowCount: Number(w.lowCount || 0),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 6);

  // Detect consecutive missing or consecutive low (<60%) across recent 5 reports
  const recentFive = reports.slice(0, 5);
  const streakAlerts: StreakAlertItem[] = [];
  if (recentFive.length >= 2) {
    for (const r of rosterEntries) {
      let missStreak = 0;
      const missTitles: string[] = [];
      let lowStreak = 0;
      const lowTitles: string[] = [];

      for (const rep of recentFive) {
        const hit = (rep.students || []).find(
          (st) => (r.studentId && String(st.studentId || "") === r.studentId) || String(st.name || "").trim() === r.name,
        );
        if (!hit) {
          if (lowStreak === 0) {
            missStreak += 1;
            missTitles.push(rep.title);
          } else {
            break;
          }
        } else {
          const rt = normalizeScoreRatePct(hit.scoreRate);
          if (missStreak === 0 && rt !== null && rt < 60) {
            lowStreak += 1;
            lowTitles.push(rep.title);
          } else {
            break;
          }
        }
      }
      if (missStreak >= 2) {
        streakAlerts.push({
          name: r.name,
          kind: "consecutive_missing",
          count: missStreak,
          recentTitles: missTitles.slice(0, 3),
          suggestion: `连续 ${missStreak} 次未交作业，建议单独了解原因并与家长沟通`,
        });
      } else if (lowStreak >= 2) {
        streakAlerts.push({
          name: r.name,
          kind: "consecutive_low",
          count: lowStreak,
          recentTitles: lowTitles.slice(0, 3),
          suggestion: `连续 ${lowStreak} 次得分率低于 60%，建议课后 5 分钟一对一面批基础题`,
        });
      }
    }
  }
  streakAlerts.sort((a, b) => b.count - a.count);

  const deployedRaw = String(report.deployedAt || snapshot.synced_at || new Date().toISOString());
  const snapshotDate = deployedRaw.slice(0, 10);

  return {
    homework_id: String(report.homeworkId),
    homework_title: String(report.title).trim(),
    deployed_at: deployedRaw,
    class_name: className,
    subject_name: subjectName,
    total_count: totalCount,
    submitted_count: submittedCount,
    missing_count: missingCount,
    submit_rate: submitRate,
    avg_score: avgScore,
    avg_score_rate: avgScoreRate,
    missing_students: missingStudents,
    retry_students: retryStudents,
    focus_students: focusStudents,
    excellent_students: excellentStudents,
    ok_students: okStudents,
    weak_topics: weakTopics,
    streak_alerts: streakAlerts.slice(0, 15),
    snapshot_date: snapshotDate,
  };
}

export function buildSingleParentDraft(params: {
  studentName: string;
  homeworkTitle: string;
  subjectName: string;
  kind: "missing" | "retry";
  scoreRate?: number | null;
  allStudentNames: readonly string[];
}): string {
  const { studentName, homeworkTitle, subjectName, kind, scoreRate, allStudentNames } = params;
  let draft =
    kind === "missing"
      ? `家长您好，今天「${homeworkTitle}」${subjectName}作业系统里暂未看到${studentName}的提交记录（也可能是漏扫或忘交）。烦请晚上确认一下孩子是否已完成，明天带到学校补交或补扫，谢谢配合。`
      : `家长您好，今天「${homeworkTitle}」${subjectName}作业${studentName}已按时提交，目前得分率 ${scoreRate ?? "-"}%，有几道基础错题需要巩固。今晚烦请提醒孩子把错题重新遮住答案做一遍，明天课上我会再跟进核对。`;

  // Defensive cross-student leak scrub (hard guarantee)
  for (const other of allStudentNames) {
    const o = String(other || "").trim();
    if (o.length >= 2 && o !== studentName && draft.includes(o)) {
      draft = draft.split(o).join("该同学");
    }
  }
  return draft;
}

export function buildHomeworkActionProposals(
  facts: HomeworkScanFacts,
  weightsMap?: Record<string, number>,
): HomeworkProposalItem[] {
  const w = (k: ProposalKind) => Number(weightsMap?.[k] ?? 1.0);

  // 1. Points sync preview
  const pointItems: PointsDeltaPreview[] = [
    ...facts.excellent_students.map((s) => ({
      name: s.name,
      delta: 2,
      reason: `作业优秀：${facts.homework_title}`,
      tier: "excellent" as const,
    })),
    ...facts.ok_students.map((s) => ({
      name: s.name,
      delta: 1,
      reason: `按时完成：${facts.homework_title}`,
      tier: "ok" as const,
    })),
    ...facts.focus_students.map((s) => ({
      name: s.name,
      delta: 1,
      reason: `按时完成：${facts.homework_title}`,
      tier: "ok" as const,
    })),
    ...facts.missing_students.map((s) => ({
      name: s.name,
      delta: -1,
      reason: `作业缺交：${facts.homework_title}`,
      tier: "missing" as const,
    })),
  ];

  const allNames = [
    ...facts.missing_students,
    ...facts.retry_students,
    ...facts.focus_students,
    ...facts.excellent_students,
    ...facts.ok_students,
  ].map((s) => s.name);

  // 2. Individual zero-cross-name parent drafts (draft only, external_send = false)
  const drafts = [
    ...facts.missing_students.slice(0, 12).map((s) => ({
      name: s.name,
      kind: "missing" as const,
      text: buildSingleParentDraft({
        studentName: s.name,
        homeworkTitle: facts.homework_title,
        subjectName: facts.subject_name,
        kind: "missing",
        allStudentNames: allNames,
      }),
    })),
    ...facts.retry_students.slice(0, 10).map((s) => ({
      name: s.name,
      kind: "retry" as const,
      text: buildSingleParentDraft({
        studentName: s.name,
        homeworkTitle: facts.homework_title,
        subjectName: facts.subject_name,
        kind: "retry",
        scoreRate: s.scoreRate,
        allStudentNames: allNames,
      }),
    })),
  ];

  const topTopics = facts.weak_topics.slice(0, 3).map((t) => t.topic);
  const proposals: HomeworkProposalItem[] = [
    {
      id: "sync_points",
      title: "联动班级积分自动加减分",
      summary: `优秀 +2（${facts.excellent_students.length} 人）· 按时 +1（${facts.ok_students.length + facts.focus_students.length} 人）· 缺交 -1（${facts.missing_students.length} 人），入账后可一键撤销`,
      status: "pending",
      weight: w("sync_points"),
      external_send: false,
      payload: {
        rules: { excellent: 2, on_time: 1, missing: -1 },
        include_on_time: false, // default to crisp high-signal: excellent +2 & missing -1, user can toggle on_time +1!
        items_count: pointItems.length,
        excellent_count: facts.excellent_students.length,
        on_time_count: facts.ok_students.length + facts.focus_students.length,
        missing_count: facts.missing_students.length,
      },
    },
    {
      id: "generate_variant_pdf",
      title: "生成今日错题变式巩固小练（印刷版 PDF）",
      summary:
        topTopics.length > 0
          ? `围绕「${topTopics.join("、")}」按黑白留白模板生成 10 分钟变式练`
          : `围绕「${facts.homework_title}」薄弱点生成 10 分钟变式巩固小练 PDF`,
      status: "pending",
      weight: w("generate_variant_pdf"),
      external_send: false,
      payload: {
        topics: topTopics,
        output_format: "latex_pdf",
        template_category: "homework",
        title: `${facts.class_name}「${facts.homework_title}」变式巩固小练`,
      },
    },
    {
      id: "parent_drafts",
      title: "家长一对一提醒草稿",
      summary: `已备好 ${drafts.length} 条独立草稿（缺交 ${Math.min(12, facts.missing_students.length)} · 待订正 ${Math.min(10, facts.retry_students.length)}），仅复制使用、不自动发送`,
      status: "pending",
      weight: w("parent_drafts"),
      external_send: false,
      payload: {
        drafts,
      },
    },
    {
      id: "append_comment_evidence",
      title: "沉淀到期末评语素材库",
      summary: `将本次优秀、待订正与缺交记录追加为 ${facts.excellent_students.length + facts.retry_students.length + facts.missing_students.length} 条真实成长证据`,
      status: "pending",
      weight: w("append_comment_evidence"),
      external_send: false,
      payload: {
        homework_id: facts.homework_id,
        date: facts.snapshot_date,
      },
    },
    {
      id: "refresh_meeting_snapshot",
      title: "刷新家长会零姓名汇总数据",
      summary: `用最新智学网快照（截至 ${facts.snapshot_date}）更新家长会班级均分、提交率与薄弱点（零学生姓名）`,
      status: "pending",
      weight: w("refresh_meeting_snapshot"),
      external_send: false,
      payload: {
        snapshot_date: facts.snapshot_date,
      },
    },
    {
      id: "create_followup_task",
      title: "建立次日课前追交复提醒",
      summary:
        facts.missing_count > 0 || facts.retry_students.length > 0
          ? `跟踪 ${facts.missing_count} 名未交与 ${facts.retry_students.length} 名待订正同学，次日 07:45 提醒复核`
          : "记录本次作业复盘完成",
      status: "pending",
      weight: w("create_followup_task"),
      external_send: false,
      payload: {
        missing_count: facts.missing_count,
        retry_count: facts.retry_students.length,
      },
    },
  ];

  // Order smoothly keeping high-weight preferences toward the top
  return proposals.sort((a, b) => b.weight - a.weight);
}

/**
 * Atomically apply a batch of homework point adjustments into `points_state.json`.
 * Tagged with `batch_id` so `undoHomeworkPointsBatch` reverses the EXACT batch cleanly.
 */
export function applyHomeworkPointsBatch(
  rawState: Record<string, unknown>,
  params: {
    batchId: string;
    homeworkTitle: string;
    facts: HomeworkScanFacts;
    excellentDelta?: number;
    onTimeDelta?: number;
    missingDelta?: number;
    includeOnTime?: boolean;
    excludedNames?: readonly string[];
  },
): {
  state: Record<string, unknown>;
  appliedCount: number;
  unmatchedCount: number;
  summaryLine: string;
} {
  const state = JSON.parse(JSON.stringify(rawState || {})) as Record<string, unknown>;
  const students = Array.isArray(state.students)
    ? (state.students as Array<{ name: string; group: string; total: number; balance: number }>)
    : [];
  const logs = Array.isArray(state.logs)
    ? (state.logs as Array<Record<string, unknown>>)
    : [];

  // Prevent double-applying the same batchId
  if (logs.some((l) => l && l.batch_id === params.batchId)) {
    return {
      state,
      appliedCount: 0,
      unmatchedCount: 0,
      summaryLine: "该次作业积分已入账，未重复写入",
    };
  }

  const excluded = new Set((params.excludedNames || []).map((n) => String(n || "").trim()));
  const byName = new Map(students.map((s) => [String(s.name || "").trim(), s]));
  const exD = Math.trunc(params.excellentDelta ?? 2);
  const okD = params.includeOnTime ? Math.trunc(params.onTimeDelta ?? 1) : 0;
  const miD = Math.trunc(params.missingDelta ?? -1);
  const now = new Date().toISOString();

  const appliedDetails: Array<{ name: string; delta: number }> = [];
  let unmatchedCount = 0;

  const applyList = (list: readonly TieredStudentItem[], delta: number) => {
    if (delta === 0) return;
    for (const item of list) {
      if (excluded.has(item.name)) continue;
      const st = byName.get(item.name);
      if (!st) {
        unmatchedCount += 1;
        continue;
      }
      st.total = Number(st.total || 0) + delta;
      st.balance = Number(st.balance || 0) + delta;
      appliedDetails.push({ name: st.name, delta });
    }
  };

  applyList(params.facts.excellent_students, exD);
  if (okD !== 0) {
    applyList([...params.facts.ok_students, ...params.facts.focus_students], okD);
  }
  applyList(params.facts.missing_students, miD);

  if (appliedDetails.length > 0) {
    const plusCnt = appliedDetails.filter((d) => d.delta > 0).length;
    const minusCnt = appliedDetails.filter((d) => d.delta < 0).length;
    const net = appliedDetails.reduce((acc, d) => acc + d.delta, 0);
    logs.unshift({
      id: `plog_batch_${Date.now()}`,
      batch_id: params.batchId,
      time: now,
      target: `作业联动 · ${appliedDetails.length} 人`,
      targets: appliedDetails.map((d) => d.name),
      details: appliedDetails,
      delta: net,
      reason: `智学网「${params.homeworkTitle}」（+${plusCnt}人 / -${minusCnt}人）`,
      kind: "homework_batch",
    });
  }

  state.students = students;
  state.logs = logs.slice(0, 300);
  const summaryLine = `已写入 ${appliedDetails.length} 人积分${unmatchedCount > 0 ? `（${unmatchedCount} 人未在积分名册中）` : ""}`;
  return { state, appliedCount: appliedDetails.length, unmatchedCount, summaryLine };
}

export function undoHomeworkPointsBatch(
  rawState: Record<string, unknown>,
  batchId: string,
): { state: Record<string, unknown>; revertedCount: number } {
  const state = JSON.parse(JSON.stringify(rawState || {})) as Record<string, unknown>;
  const students = Array.isArray(state.students)
    ? (state.students as Array<{ name: string; total: number; balance: number }>)
    : [];
  const logs = Array.isArray(state.logs)
    ? (state.logs as Array<Record<string, unknown>>)
    : [];

  const idx = logs.findIndex((l) => l && l.batch_id === batchId);
  if (idx < 0) return { state, revertedCount: 0 };
  const [entry] = logs.splice(idx, 1);
  const details = Array.isArray(entry.details)
    ? (entry.details as Array<{ name: string; delta: number }>)
    : [];
  const byName = new Map(students.map((s) => [String(s.name || "").trim(), s]));
  let revertedCount = 0;
  for (const d of details) {
    const st = byName.get(String(d.name || "").trim());
    if (!st) continue;
    st.total = Number(st.total || 0) - Number(d.delta || 0);
    st.balance = Number(st.balance || 0) - Number(d.delta || 0);
    revertedCount += 1;
  }
  state.students = students;
  state.logs = logs;
  return { state, revertedCount };
}

/**
 * Append factual homework observations into `evidence_cards.json` (idempotent by homework tag).
 */
export function appendHomeworkEvidenceToComments(
  rawState: Record<string, unknown>,
  facts: HomeworkScanFacts,
): { state: Record<string, unknown>; updatedStudents: number } {
  const state = JSON.parse(JSON.stringify(rawState || {})) as Record<string, unknown>;
  const students = Array.isArray(state.students)
    ? (state.students as Array<{
        name: string;
        richness?: string;
        evidence?: {
          traits?: string[];
          events?: string[];
          trajectory?: string[];
          errorPatterns?: string[];
          insights?: string[];
          parentNotes?: string[];
        };
      }>)
    : [];
  const byName = new Map(students.map((s) => [String(s.name || "").trim(), s]));
  const marker = `${facts.snapshot_date}「${facts.homework_title}」`;
  let updated = 0;

  const pushUnique = (name: string, bucket: "events" | "trajectory", line: string) => {
    const st = byName.get(name);
    if (!st) return;
    if (!st.evidence || typeof st.evidence !== "object") {
      st.evidence = { traits: [], events: [], trajectory: [], errorPatterns: [], insights: [], parentNotes: [] };
    }
    const arr = Array.isArray(st.evidence[bucket]) ? st.evidence[bucket]! : [];
    if (arr.some((x) => String(x).includes(marker))) return;
    arr.unshift(line);
    st.evidence[bucket] = arr.slice(0, 30);
    const totalEvidence =
      (st.evidence.traits?.length || 0) +
      (st.evidence.events?.length || 0) +
      (st.evidence.trajectory?.length || 0) +
      (st.evidence.errorPatterns?.length || 0) +
      (st.evidence.insights?.length || 0) +
      (st.evidence.parentNotes?.length || 0);
    st.richness = totalEvidence >= 6 ? "充足" : totalEvidence >= 3 ? "适中" : "偏少";
    updated += 1;
  };

  for (const s of facts.excellent_students) {
    pushUnique(s.name, "trajectory", `${marker}作业得分率 ${s.scoreRate ?? "-"}%（表现优秀）`);
  }
  for (const s of facts.retry_students) {
    pushUnique(s.name, "events", `${marker}作业得分率 ${s.scoreRate ?? "-"}%（需基础错题订正）`);
  }
  for (const s of facts.missing_students) {
    pushUnique(s.name, "events", `${marker}未按时提交作业`);
  }

  state.students = students;
  return { state, updatedStudents: updated };
}

/**
 * Build a strictly ZERO-NAME aggregate parent meeting summary from live Zhixue snapshots.
 */
export function buildZeroNameMeetingSummaryFromZhixue(
  snapshot: ZhixueSnapshotInput,
  className: string,
  allKnownStudentNames: readonly string[],
  existingMeeting?: Record<string, unknown> | null,
): Record<string, unknown> {
  const reports = sortReportsNewestFirst(snapshot.reports_json || []);
  const latestDate = String(reports[0]?.deployedAt || snapshot.synced_at || new Date().toISOString()).slice(0, 10);
  const roster = snapshot.students_json || [];

  const submitRates: number[] = [];
  const avgScores: number[] = [];
  for (const rep of reports) {
    const tot = Number(rep.classReport?.totalNum || roster.length || 0);
    const sub = Array.isArray(rep.students) ? rep.students.length : Number(rep.classReport?.submitNum || 0);
    if (tot > 0 && sub > 0) submitRates.push((sub / tot) * 100);
    if (typeof rep.classReport?.score === "number" && rep.classReport.score > 0) {
      avgScores.push(rep.classReport.score);
    }
  }

  const stuRates = roster
    .map((s) => normalizeScoreRatePct(s.averageScoreRate))
    .filter((v): v is number => v !== null);

  const bands = [
    { label: "优秀（≥85%）", count: stuRates.filter((r) => r >= 85).length },
    { label: "良好（75–84%）", count: stuRates.filter((r) => r >= 75 && r < 85).length },
    { label: "中等（60–74%）", count: stuRates.filter((r) => r >= 60 && r < 75).length },
    { label: "待巩固（<60%）", count: stuRates.filter((r) => r < 60).length },
  ];

  const weakTopics = (snapshot.weak_points_json || [])
    .map((w) => {
      const name = String(w.topic || w.title || w.name || "").trim();
      if (!name || name.includes("作图-")) return null;
      const rate = normalizeScoreRatePct(w.avgScoreRate);
      const gradeRate = normalizeScoreRatePct(w.gradeRate);
      if (rate === null) return null;
      return { name, rate, ...(gradeRate !== null ? { gradeRate } : {}) };
    })
    .filter((x): x is { name: string; rate: number; gradeRate?: number } => Boolean(x))
    .slice(0, 8);

  const prev = existingMeeting && typeof existingMeeting === "object" ? existingMeeting : {};
  const summary: Record<string, unknown> = {
    className,
    subject: String(snapshot.subject_name || prev.subject || "数学"),
    period: `近 ${reports.length} 次智学网作业汇总`,
    studentCount: roster.length || Number(prev.studentCount || 0),
    avgScore: avgScores.length > 0 ? round1(avgScores.reduce((a, b) => a + b, 0) / avgScores.length) : (prev.avgScore ?? null),
    avgRate: stuRates.length > 0 ? round1(stuRates.reduce((a, b) => a + b, 0) / stuRates.length) : null,
    submitRate: submitRates.length > 0 ? round1(submitRates.reduce((a, b) => a + b, 0) / submitRates.length) : (prev.submitRate ?? null),
    validHw: reports.length || Number(prev.validHw || 0),
    bands: stuRates.length > 0 ? bands : (prev.bands ?? []),
    weakTopics: weakTopics.length > 0 ? weakTopics : (prev.weakTopics ?? []),
    hotspots: Array.isArray(prev.hotspots) ? prev.hotspots : [],
    gapQuestions: Array.isArray(prev.gapQuestions) ? prev.gapQuestions : [],
    snapshotAsOf: latestDate,
    sources: ["zhixue_snapshots"],
  };

  const gate = checkZeroNameLeak(summary, allKnownStudentNames);
  if (!gate.ok) {
    throw new Error(`privacy_name_leak:${gate.leakedCount}`);
  }
  return summary;
}

export function computeNextFeedbackWeight(
  current: number,
  outcome: "accepted" | "skipped" | "undone",
): number {
  const base = Number.isFinite(current) ? current : 1.0;
  const next =
    outcome === "accepted"
      ? base + 0.12
      : outcome === "skipped"
        ? base - 0.1
        : base - 0.15;
  return Math.round(Math.max(0.2, Math.min(2.5, next)) * 100) / 100;
}
