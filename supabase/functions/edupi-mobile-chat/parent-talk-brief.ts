/**
 * M85-A: Student 10-Second Parent-Talk Brief & Post-Talk Followup Logger (Deterministic, Zero-LLM).
 *
 * Aggregates a single student's last 30 days of positive highlights, concern observations,
 * points delta/logs, duty participation, Zhixue weak knowledge points, and prior parent-talk
 * notes into an actionable "先扬后抑" (affirm-first, facts-next, joint-action) 3-step talking guide
 * plus 2 copy-only parent message drafts.
 *
 * Also supports idempotent post-talk logging (`recordParentTalkLogCloud`): writes an interaction
 * `student_events` row (`topic = "家校沟通"`) and optionally schedules a 7-day follow-up task
 * (`tsk-pt-*`). Strictly enforces `external_send: false`.
 */

import {
  addDaysIso,
  classifyEventPolarity,
  shanghaiTodayIso,
} from "./ingest-reflex.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ParentTalkDraft {
  kind: "invite" | "summary";
  title: string;
  body: string;
}

export interface ParentTalkOutlineStep {
  step: 1 | 2 | 3;
  heading: string;
  bullets: string[];
}

export interface ParentTalkBrief {
  ok: true;
  student_id: string | null;
  student_name: string;
  class_name: string | null;
  window_days: number;
  headline: string;
  metrics: {
    positive_count: number;
    concern_count: number;
    leave_count: number;
    points_net: number;
    points_plus: number;
    points_minus: number;
    duty_count: number;
    prior_parent_talks: number;
  };
  strengths: string[];
  concerns: string[];
  weak_points: string[];
  prior_talks: Array<{ date: string; summary: string }>;
  outline: ParentTalkOutlineStep[];
  drafts: ParentTalkDraft[];
  suggested_followup_date: string;
  suggested_followup_title: string;
  generated_at: string;
  external_send: false;
}

export interface ParentTalkBuildInput {
  nowIso?: string;
  windowDays?: number;
  student: {
    student_id?: string | null;
    name: string;
    class_name?: string | null;
  };
  events: Array<{
    event_id?: string;
    kind?: string;
    student_ids?: string[] | null;
    student_labels?: string[] | null;
    class_name?: string | null;
    topic?: string | null;
    summary?: string | null;
    observed_on?: string | null;
    recorded_at?: string | null;
  }>;
  studios: Array<{
    class_name?: string | null;
    kind: string;
    state_json?: Record<string, unknown> | null;
  }>;
  zhixueSnapshots?: Array<{
    class_name?: string | null;
    subject_name?: string | null;
    month?: string | null;
    students_json?: unknown;
    weak_points_json?: unknown;
  }>;
}

const LEAVE_RE = /(?:请假|病假|事假|生病|发烧|缺勤|缺席)/u;
const PARENT_TOPIC_RE = /(?:家校|家长|沟通|回访|谈话|致电|面谈)/u;

function fnv1aShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function snippet(text: string, maxLen = 56): string {
  const clean = String(text || "").replace(/\s+/gu, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function isoDateOf(raw: string | null | undefined, fallback: string): string {
  const s = String(raw || "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/u.test(s) ? s : fallback;
}

function eventMatchesStudent(
  ev: ParentTalkBuildInput["events"][number],
  studentId: string | null,
  studentName: string,
  className: string | null,
): boolean {
  const ids = Array.isArray(ev.student_ids) ? ev.student_ids.map(String) : [];
  if (studentId && ids.includes(studentId)) return true;
  const labels = Array.isArray(ev.student_labels) ? ev.student_labels.map((s) => String(s || "").trim()) : [];
  if (!labels.includes(studentName)) return false;
  if (className && ev.class_name && String(ev.class_name).trim() !== className) {
    return false;
  }
  return true;
}

export function buildParentTalkBrief(input: ParentTalkBuildInput): ParentTalkBrief {
  const todayIso = isoDateOf(input.nowIso, shanghaiTodayIso());
  const windowDays = Math.max(7, Math.min(90, Math.trunc(Number(input.windowDays) || 30)));
  const startIso = addDaysIso(todayIso, -windowDays);
  const followupDate = addDaysIso(todayIso, 7);

  const studentId = input.student.student_id ? String(input.student.student_id).trim() : null;
  const studentName = String(input.student.name || "").trim() || "该生";
  const className = input.student.class_name ? String(input.student.class_name).trim() : null;

  let positiveCount = 0;
  let concernCount = 0;
  let leaveCount = 0;
  const strengths: string[] = [];
  const concerns: string[] = [];
  const priorTalks: Array<{ date: string; summary: string }> = [];

  const pushUnique = (list: string[], text: string, cap = 5) => {
    const clean = snippet(text, 56);
    if (!clean || list.length >= cap) return;
    if (!list.includes(clean)) list.push(clean);
  };

  const sortedEvents = [...(Array.isArray(input.events) ? input.events : [])].sort((a, b) => {
    const da = isoDateOf(a.observed_on || a.recorded_at, "1970-01-01");
    const db = isoDateOf(b.observed_on || b.recorded_at, "1970-01-01");
    return db.localeCompare(da);
  });

  for (const ev of sortedEvents) {
    if (!eventMatchesStudent(ev, studentId, studentName, className)) continue;
    const evDate = isoDateOf(ev.observed_on || ev.recorded_at, todayIso);
    const topic = String(ev.topic || "").trim();
    const summary = String(ev.summary || "").trim();
    const joined = `${topic} ${summary}`;

    if (PARENT_TOPIC_RE.test(topic)) {
      if (priorTalks.length < 4 && summary) {
        priorTalks.push({ date: evDate, summary: snippet(summary, 68) });
      }
      continue;
    }

    if (evDate < startIso) continue;

    const isLeave = LEAVE_RE.test(joined);
    const pol = classifyEventPolarity(`${topic} ${summary}`);
    if (isLeave) {
      leaveCount += 1;
      pushUnique(concerns, `${evDate.slice(5)} ${summary || "请假/考勤记录"}`);
    } else if (pol === "positive") {
      positiveCount += 1;
      pushUnique(strengths, `${evDate.slice(5)} ${summary || topic}`);
    } else if (pol === "concern") {
      concernCount += 1;
      pushUnique(concerns, `${evDate.slice(5)} ${summary || topic}`);
    } else if (summary) {
      pushUnique(strengths, `${evDate.slice(5)} ${summary}`);
    }
  }

  // Points & duty from classroom studios
  let pointsNet = 0;
  let pointsPlus = 0;
  let pointsMinus = 0;
  let dutyCount = 0;

  for (const st of Array.isArray(input.studios) ? input.studios : []) {
    if (className && st.class_name && String(st.class_name).trim() !== className) continue;
    const state = st.state_json && typeof st.state_json === "object" ? st.state_json : {};

    if (st.kind === "points") {
      const logs = Array.isArray(state.logs) ? (state.logs as Array<Record<string, unknown>>) : [];
      for (const lg of logs) {
        const lDate = String(lg.date || lg.time || lg.at || lg.createdAt || "").slice(0, 10);
        if (lDate && /^\d{4}-\d{2}-\d{2}$/u.test(lDate) && lDate < startIso) continue;
        if (lg.kind === "redeem" || lg.undone === true) continue;
        const delta = Number(lg.delta || 0);
        if (!Number.isFinite(delta) || delta === 0) continue;
        const affected = Array.isArray(lg.affected)
          ? (lg.affected as unknown[]).map((x) => String(x || "").trim())
          : typeof lg.target === "string" && lg.kind !== "group"
            ? [lg.target.trim()]
            : [];
        if (!affected.includes(studentName)) continue;

        pointsNet += delta;
        const reason = snippet(String(lg.reason || ""), 28);
        if (delta > 0) {
          pointsPlus += delta;
          if (reason) pushUnique(strengths, `积分 +${delta}（${reason}）`);
        } else {
          pointsMinus += Math.abs(delta);
          if (reason) pushUnique(concerns, `积分 ${delta}（${reason}）`);
        }
      }
    }

    if (st.kind === "duty") {
      const slots = Array.isArray(state.slots) ? (state.slots as Array<Record<string, unknown>>) : [];
      for (const sl of slots) {
        const sDate = String(sl.date || "").slice(0, 10);
        if (sDate && /^\d{4}-\d{2}-\d{2}$/u.test(sDate) && sDate < startIso) continue;
        const unit = String(sl.unit || "");
        const note = String(sl.note || "");
        const members = Array.isArray(sl.members) ? (sl.members as unknown[]).map(String) : [];
        if (members.includes(studentName) || unit.includes(studentName) || note.includes(studentName)) {
          dutyCount += 1;
        }
      }
    }
  }

  // Zhixue weak knowledge points / score hint
  const weakPoints: string[] = [];
  for (const snap of Array.isArray(input.zhixueSnapshots) ? input.zhixueSnapshots : []) {
    if (className && snap.class_name && String(snap.class_name).trim() !== className) continue;
    const stuList = Array.isArray(snap.students_json)
      ? (snap.students_json as Array<Record<string, unknown>>)
      : [];
    const matchedStu = stuList.find((s) => String(s?.name || "").trim() === studentName);
    if (matchedStu) {
      const rate = Number(matchedStu.scoreRate ?? matchedStu.avgScoreRate ?? NaN);
      if (Number.isFinite(rate)) {
        const subj = String(snap.subject_name || "学情");
        if (rate >= 85) {
          pushUnique(strengths, `${subj}近期得分率 ${Math.round(rate)}%`);
        } else if (rate < 70) {
          pushUnique(weakPoints, `${subj}近期得分率 ${Math.round(rate)}%，建议重点查漏补缺`, 4);
        }
      }
      const stuWeak = Array.isArray(matchedStu.weakPoints)
        ? (matchedStu.weakPoints as unknown[])
        : [];
      for (const wp of stuWeak) {
        const label =
          typeof wp === "string"
            ? wp
            : wp && typeof wp === "object"
              ? String((wp as Record<string, unknown>).title || (wp as Record<string, unknown>).name || "")
              : "";
        if (label.trim()) pushUnique(weakPoints, label.trim(), 4);
      }
    }
    if (weakPoints.length === 0 && Array.isArray(snap.weak_points_json)) {
      for (const wp of (snap.weak_points_json as Array<Record<string, unknown>>).slice(0, 2)) {
        const t = String(wp?.title || wp?.name || "").trim();
        if (t) pushUnique(weakPoints, `班级共性薄弱：${t}`, 3);
      }
    }
  }

  const step1Bullets =
    strengths.length > 0
      ? strengths.slice(0, 3)
      : ["先肯定孩子近期在校的稳定配合与积极点，再进入具体情况沟通。"];
  const step2Bullets = [
    ...concerns.slice(0, 3),
    ...weakPoints.slice(0, 2),
  ];
  if (step2Bullets.length === 0) {
    step2Bullets.push(`近 ${windowDays} 天暂无明显扣分或待跟进问题，可结合近期作业与作息做预防性交流。`);
  }
  const step3Bullets: string[] = [];
  if (concerns.length > 0 || weakPoints.length > 0) {
    step3Bullets.push("家校各盯一件具体小事（如每晚 15 分钟订正/整理书包），避免一次提过多要求。");
    step3Bullets.push(`约定 1 周后（${followupDate}）由老师反馈在校改善情况，及时正向鼓励。`);
  } else {
    step3Bullets.push("请家长在家转达老师的表扬，强化孩子的正向习惯。");
    step3Bullets.push("保持常规作息与阅读习惯即可，如有阶段波动随时同步。");
  }
  if (priorTalks.length > 0) {
    step3Bullets.push(`衔接上次沟通（${priorTalks[0].date}）：${snippet(priorTalks[0].summary, 36)}`);
  }

  const outline: ParentTalkOutlineStep[] = [
    { step: 1, heading: "1. 先扬 · 开场肯定", bullets: step1Bullets },
    { step: 2, heading: "2. 摆事实 · 近期关注点", bullets: step2Bullets },
    { step: 3, heading: "3. 定约定 · 家校协同", bullets: step3Bullets },
  ];

  const leadPositive = strengths[0]
    ? `最近在校有让人欣慰的表现：${strengths[0]}`
    : "最近在校整体配合度不错";
  const mainConcern = concerns[0] || weakPoints[0] || "";
  const inviteBody = mainConcern
    ? `${studentName}家长您好，${leadPositive}。最近有一处小情况想和您轻松同步一下（${mainConcern}），方便的话您看今天或明天哪个时间段方便简短沟通几分钟？`
    : `${studentName}家长您好，跟您报个喜：${leadPositive}，在家也可以多夸夸孩子，我们继续一起保持！`;
  const summaryBody = mainConcern
    ? `${studentName}家长您好，感谢刚才的沟通。我们一起先聚焦「${snippet(mainConcern, 24)}」这一项，在校我会及时提醒并鼓励，在家劳烦您温和督促。预计 ${followupDate.slice(5)} 我再向您反馈这一周的进步情况。`
    : `${studentName}家长您好，今天交流很顺畅。孩子在校的积极状态值得肯定，后续如有阶段变化我随时和您同步。`;

  const drafts: ParentTalkDraft[] = [
    { kind: "invite", title: "谈前邀约草稿", body: inviteBody },
    { kind: "summary", title: "谈后总结草稿", body: summaryBody },
  ];

  const headParts: string[] = [];
  if (strengths.length > 0) headParts.push(`闪光点 ${strengths.length} 条`);
  if (concerns.length > 0) headParts.push(`待跟进 ${concerns.length} 条`);
  if (pointsNet !== 0) headParts.push(`近${windowDays}天积分 ${pointsNet > 0 ? `+${pointsNet}` : pointsNet}`);
  if (priorTalks.length > 0) headParts.push(`历史沟通 ${priorTalks.length} 次`);
  const headline = headParts.length > 0 ? headParts.join(" · ") : `近 ${windowDays} 天暂无新增观察记录`;

  return {
    ok: true,
    student_id: studentId,
    student_name: studentName,
    class_name: className,
    window_days: windowDays,
    headline,
    metrics: {
      positive_count: positiveCount,
      concern_count: concernCount,
      leave_count: leaveCount,
      points_net: pointsNet,
      points_plus: pointsPlus,
      points_minus: pointsMinus,
      duty_count: dutyCount,
      prior_parent_talks: priorTalks.length,
    },
    strengths,
    concerns,
    weak_points: weakPoints,
    prior_talks: priorTalks,
    outline,
    drafts,
    suggested_followup_date: followupDate,
    suggested_followup_title: `${studentName}家校沟通 7 天复查`,
    generated_at: new Date().toISOString(),
    external_send: false,
  };
}

export async function fetchStudentParentTalkBriefCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  studentId?: string | null;
  studentName?: string | null;
  className?: string | null;
  windowDays?: number;
}): Promise<ParentTalkBrief> {
  const { adminDb, workspaceId } = params;
  const rawSid = String(params.studentId || "").trim() || null;
  let resolvedName = String(params.studentName || "").trim();
  let resolvedClass = String(params.className || "").trim() || null;
  let resolvedSid = rawSid;

  if (rawSid) {
    const { data: stu } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", workspaceId)
      .eq("student_id", rawSid)
      .is("deleted_at", null)
      .maybeSingle();
    if (stu) {
      resolvedName = String(stu.name || resolvedName).trim();
      resolvedClass = stu.class_name ? String(stu.class_name).trim() : resolvedClass;
      resolvedSid = String(stu.student_id || rawSid);
    }
  } else if (resolvedName) {
    let q = adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", workspaceId)
      .eq("name", resolvedName)
      .is("deleted_at", null)
      .limit(2);
    if (resolvedClass) q = q.eq("class_name", resolvedClass);
    const { data: rows } = await q;
    if (Array.isArray(rows) && rows.length === 1) {
      resolvedSid = String(rows[0].student_id || "");
      resolvedClass = rows[0].class_name ? String(rows[0].class_name).trim() : resolvedClass;
    }
  }

  const [evRes, stRes, zxRes] = await Promise.all([
    adminDb
      .from("student_events")
      .select("event_id,kind,student_ids,student_labels,class_name,topic,summary,observed_on,recorded_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("recorded_at", { ascending: false })
      .limit(300),
    adminDb
      .from("classroom_studios")
      .select("class_name,kind,state_json")
      .eq("workspace_id", workspaceId)
      .in("kind", ["points", "duty"])
      .limit(30),
    adminDb
      .from("zhixue_snapshots")
      .select("class_name,subject_name,month,students_json,weak_points_json")
      .eq("workspace_id", workspaceId)
      .order("synced_at", { ascending: false })
      .limit(4),
  ]);

  return buildParentTalkBrief({
    nowIso: shanghaiTodayIso(),
    windowDays: params.windowDays ?? 30,
    student: {
      student_id: resolvedSid,
      name: resolvedName || "该生",
      class_name: resolvedClass,
    },
    events: Array.isArray(evRes?.data) ? evRes.data : [],
    studios: Array.isArray(stRes?.data) ? stRes.data : [],
    zhixueSnapshots: Array.isArray(zxRes?.data) ? zxRes.data : [],
  });
}

export async function recordParentTalkLogCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  studentId?: string | null;
  studentName: string;
  className?: string | null;
  summary: string;
  createFollowupTask?: boolean;
  followupDays?: number;
  idempotencyKey?: string | null;
}): Promise<{
  ok: true;
  event_id: string;
  event_deduped: boolean;
  task_id: string | null;
  task_created: boolean;
  followup_due_date: string | null;
  external_send: false;
}> {
  const { adminDb, workspaceId } = params;
  const studentName = String(params.studentName || "").trim();
  const cleanSummary = String(params.summary || "").trim().slice(0, 600);
  const className = params.className ? String(params.className).trim().slice(0, 64) : null;
  const studentId = params.studentId ? String(params.studentId).trim() : null;
  const todayIso = shanghaiTodayIso();
  const nowIso = new Date().toISOString();

  const idemSeed =
    String(params.idempotencyKey || "").trim() ||
    `${workspaceId}|${studentId || studentName}|${todayIso}|${cleanSummary.slice(0, 80)}`;
  const eventId = `ev-pt-${fnv1aShort(idemSeed)}`;

  const { data: existingEv } = await adminDb
    .from("student_events")
    .select("event_id")
    .eq("workspace_id", workspaceId)
    .eq("event_id", eventId)
    .maybeSingle();

  let eventDeduped = false;
  if (existingEv) {
    eventDeduped = true;
  } else {
    const { error: evErr } = await adminDb.from("student_events").insert({
      workspace_id: workspaceId,
      event_id: eventId,
      kind: "interaction",
      student_ids: studentId ? [studentId] : [],
      student_labels: [studentName],
      class_name: className,
      topic: "家校沟通",
      summary: cleanSummary,
      observed_on: todayIso,
      recorded_at: nowIso,
      updated_at: nowIso,
      source: { origin: "parent_talk_brief", idempotency_key: params.idempotencyKey || null },
      history: [],
      external_send: false,
    });
    if (evErr) {
      throw new Error(`写入家校沟通记录失败：${evErr.message}`);
    }
  }

  let taskId: string | null = null;
  let taskCreated = false;
  let followupDueDate: string | null = null;

  if (params.createFollowupTask === true) {
    const days = Math.max(1, Math.min(30, Math.trunc(Number(params.followupDays) || 7)));
    followupDueDate = addDaysIso(todayIso, days);
    taskId = `tsk-pt-${fnv1aShort(`${workspaceId}|${studentId || studentName}|${followupDueDate}`)}`;

    const { data: existingTask } = await adminDb
      .from("tasks")
      .select("task_id")
      .eq("workspace_id", workspaceId)
      .eq("task_id", taskId)
      .maybeSingle();

    if (!existingTask) {
      const title = `${studentName}${className ? `（${className}）` : ""}家校沟通复查`;
      const note = `源自 ${todayIso} 家校沟通：${snippet(cleanSummary, 160)}`;
      const { error: tErr } = await adminDb.from("tasks").insert({
        workspace_id: workspaceId,
        task_id: taskId,
        title,
        due_date: followupDueDate,
        note,
        stage: "todo",
        status: "accepted",
        task: {
          source: "parent_talk_brief",
          student_id: studentId,
          student_name: studentName,
          class_name: className,
          source_event_id: eventId,
        },
        external_send: false,
        created_at: nowIso,
        updated_at: nowIso,
      });
      if (tErr) {
        throw new Error(`创建复查待办失败：${tErr.message}`);
      }
      taskCreated = true;
    }
  }

  return {
    ok: true,
    event_id: eventId,
    event_deduped: eventDeduped,
    task_id: taskId,
    task_created: taskCreated,
    followup_due_date: followupDueDate,
    external_send: false,
  };
}
