/**
 * M83-A: Weekly Homeroom Digest & Next-Week Action Plan (Deterministic, Zero-LLM).
 *
 * Aggregates a teacher's 7-day window of student_events, points/duty/mentor_pair/comments
 * studios, tasks, and pending L5 signals into a 1-page executive homeroom digest:
 * - Key metrics overview
 * - Focus students (Top 5) with 先扬后抑 gentle/objective copy-only parent drafts
 * - Praise spotlight (Top 5) with copy-only praise drafts
 * - Comment evidence increments (idempotent write into `comments` studio)
 * - Zero-name-leak class/parent meeting talking points (verified via checkZeroNameLeak)
 * - Next-week action items (idempotent one-tap convert to `tasks`)
 * - Copy-ready 1-page Markdown report
 *
 * Pure builder is runtime-agnostic (Deno Edge + Node 24 native TS stripping).
 * external_send is ALWAYS false.
 */

import {
  buildDefaultStudioFromRoster,
  checkZeroNameLeak,
  makeStudioId,
} from "./classroom-studios.ts";
import {
  addDaysIso,
  appendReflexEvidenceToCommentsState,
  classifyEventPolarity,
  shanghaiTodayIso,
} from "./ingest-reflex.ts";

export interface WeeklyDigestDraft {
  tone: "gentle" | "objective" | "praise";
  title: string;
  body: string;
}

export interface WeeklyFocusStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  concern_count: number;
  leave_count: number;
  points_net: number;
  reasons: string[];
  positive_anchor: string | null;
  drafts: WeeklyDigestDraft[];
}

export interface WeeklyPraiseStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  positive_count: number;
  points_net: number;
  highlights: string[];
  draft: WeeklyDigestDraft;
}

export interface WeeklyCommentEvidenceItem {
  student_name: string;
  class_name: string | null;
  bullet: string;
}

export interface WeeklyNextActionItem {
  id: string;
  category: "followup" | "duty" | "task" | "meeting" | "signals";
  priority: "high" | "normal";
  title: string;
  due_date: string;
  reason: string;
  note: string;
}

export interface WeeklyDigestMetrics {
  events_total: number;
  events_positive: number;
  events_concern: number;
  events_leave: number;
  points_plus_count: number;
  points_minus_count: number;
  duty_done_count: number;
  duty_total_count: number;
  duty_friday_spread: number;
  mentor_logs_count: number;
  mentor_missed_count: number;
  open_tasks_count: number;
  overdue_tasks_count: number;
  pending_signals_count: number;
}

export interface WeeklyHomeroomDigest {
  ok: true;
  week_start: string;
  week_end: string;
  week_label: string;
  week_offset: number;
  class_name: string | null;
  available_classes: string[];
  headline: string;
  metrics: WeeklyDigestMetrics;
  focus_students: WeeklyFocusStudent[];
  praise_students: WeeklyPraiseStudent[];
  comment_evidence: WeeklyCommentEvidenceItem[];
  meeting_points: string[];
  zero_name_leak_verified: boolean;
  next_week_actions: WeeklyNextActionItem[];
  markdown: string;
  generated_at: string;
  external_send: false;
}

export interface WeeklyDigestBuildInput {
  nowIso?: string;
  weekOffset?: number;
  className?: string | null;
  roster: Array<{ student_id?: string; name: string; class_name?: string | null }>;
  events: Array<{
    event_id?: string;
    kind?: string;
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
  openTasks: Array<{
    task_id?: string;
    title?: string | null;
    due_date?: string | null;
    stage?: string | null;
    note?: string | null;
  }>;
  pendingSignals: Array<{
    signal_id?: string;
    source_kind?: string | null;
    title?: string | null;
    due_date?: string | null;
    status?: string | null;
  }>;
}

function fnv1aShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function normalizeIso(raw: string | null | undefined, fallback: string): string {
  const s = String(raw || "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/u.test(s) ? s : fallback;
}

function formatMdShort(iso: string): string {
  return `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`;
}

export function resolveWeekWindow(
  nowIso: string,
  weekOffsetRaw = 0,
): {
  weekStart: string;
  weekEnd: string;
  nextMonday: string;
  nextFriday: string;
  weekOffset: number;
  weekLabel: string;
} {
  const cleanNow = normalizeIso(nowIso, shanghaiTodayIso());
  const offset = Math.max(-8, Math.min(0, Math.trunc(Number(weekOffsetRaw) || 0)));
  const dt = new Date(`${cleanNow}T00:00:00Z`);
  const day = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay(); // Mon=1..Sun=7
  const thisMonday = addDaysIso(cleanNow, -(day - 1));
  const weekStart = addDaysIso(thisMonday, offset * 7);
  const weekEnd = addDaysIso(weekStart, 6);
  const nextMonday = addDaysIso(thisMonday, 7);
  const nextFriday = addDaysIso(thisMonday, 11);
  const suffix =
    offset === 0 ? "（本周）" : offset === -1 ? "（上周）" : `（${Math.abs(offset)}周前）`;
  return {
    weekStart,
    weekEnd,
    nextMonday,
    nextFriday,
    weekOffset: offset,
    weekLabel: `${formatMdShort(weekStart)} – ${formatMdShort(weekEnd)}${suffix}`,
  };
}

function snippet(text: string, maxLen = 36): string {
  const clean = String(text || "").replace(/\s+/gu, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function inRange(iso: string | null | undefined, start: string, end: string): boolean {
  const s = String(iso || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(s)) return false;
  return s >= start && s <= end;
}

const LEAVE_RE = /(?:请假|病假|事假|生病|发烧|缺勤|旷课|没来|缺席)/u;

export function buildWeeklyHomeroomDigest(input: WeeklyDigestBuildInput): WeeklyHomeroomDigest {
  const todayIso = normalizeIso(input.nowIso, shanghaiTodayIso());
  const win = resolveWeekWindow(todayIso, input.weekOffset ?? 0);
  const filterClass = String(input.className || "").trim() || null;

  const roster = Array.isArray(input.roster) ? input.roster : [];
  const availableClasses = Array.from(
    new Set(
      [
        ...roster.map((s) => String(s.class_name || "").trim()),
        ...(Array.isArray(input.studios)
          ? input.studios.map((st) => String(st.class_name || "").trim())
          : []),
      ].filter(Boolean),
    ),
  ).sort();

  const matchesClass = (cls: string | null | undefined): boolean => {
    if (!filterClass) return true;
    return String(cls || "").trim() === filterClass;
  };

  const studentClassMap = new Map<string, string>();
  const allKnownNames: string[] = [];
  for (const s of roster) {
    const nm = String(s.name || "").trim();
    if (!nm) continue;
    allKnownNames.push(nm);
    if (s.class_name && !studentClassMap.has(nm)) {
      studentClassMap.set(nm, String(s.class_name).trim());
    }
  }

  // Per-student accumulators
  interface StudentAcc {
    name: string;
    className: string | null;
    concernCount: number;
    positiveCount: number;
    leaveCount: number;
    pointsNet: number;
    pointsPlus: number;
    pointsMinus: number;
    concernReasons: string[];
    positiveHighlights: string[];
    positiveAnchor30d: string | null;
  }
  const accMap = new Map<string, StudentAcc>();
  const getAcc = (name: string, cls?: string | null): StudentAcc => {
    const clean = name.trim();
    const resolvedCls = (cls && cls.trim()) || studentClassMap.get(clean) || filterClass || null;
    const key = `${resolvedCls || ""}::${clean}`;
    let cur = accMap.get(key);
    if (!cur) {
      cur = {
        name: clean,
        className: resolvedCls,
        concernCount: 0,
        positiveCount: 0,
        leaveCount: 0,
        pointsNet: 0,
        pointsPlus: 0,
        pointsMinus: 0,
        concernReasons: [],
        positiveHighlights: [],
        positiveAnchor30d: null,
      };
      accMap.set(key, cur);
    }
    return cur;
  };

  const cutoff30 = addDaysIso(win.weekEnd, -30);
  let eventsTotal = 0;
  let eventsPositive = 0;
  let eventsConcern = 0;
  let eventsLeave = 0;
  const topicCounts = new Map<string, number>();

  for (const ev of Array.isArray(input.events) ? input.events : []) {
    if (!matchesClass(ev.class_name)) continue;
    const evDate = normalizeIso(ev.observed_on || ev.recorded_at, "");
    if (!evDate) continue;
    const summary = String(ev.summary || "").trim();
    const labels = Array.isArray(ev.student_labels)
      ? ev.student_labels.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    const pol = classifyEventPolarity(summary, ev.topic);
    const isLeave = LEAVE_RE.test(`${ev.topic || ""} ${summary}`);

    // Collect 30-day positive anchors for 先扬后抑 drafts
    if (evDate >= cutoff30 && evDate <= win.weekEnd && pol === "positive" && summary) {
      for (const nm of labels) {
        const acc = getAcc(nm, ev.class_name);
        if (!acc.positiveAnchor30d) acc.positiveAnchor30d = snippet(summary, 28);
      }
    }

    if (!inRange(evDate, win.weekStart, win.weekEnd)) continue;
    eventsTotal += 1;
    if (isLeave) eventsLeave += 1;
    if (pol === "positive") eventsPositive += 1;
    else if (pol === "concern") eventsConcern += 1;

    const topicKey = String(ev.topic || "").trim();
    if (topicKey && topicKey !== "general") {
      topicCounts.set(topicKey, (topicCounts.get(topicKey) || 0) + 1);
    }

    for (const nm of labels) {
      const acc = getAcc(nm, ev.class_name);
      if (isLeave) {
        acc.leaveCount += 1;
        if (summary && acc.concernReasons.length < 4) acc.concernReasons.push(snippet(summary, 30));
      } else if (pol === "concern") {
        acc.concernCount += 1;
        if (summary && acc.concernReasons.length < 4) acc.concernReasons.push(snippet(summary, 30));
      } else if (pol === "positive") {
        acc.positiveCount += 1;
        if (summary && acc.positiveHighlights.length < 4) acc.positiveHighlights.push(snippet(summary, 30));
      }
    }
  }

  // Studios: points, duty, mentor_pair
  let pointsPlusCount = 0;
  let pointsMinusCount = 0;
  let dutyDoneCount = 0;
  let dutyTotalCount = 0;
  let dutyFridaySpread = 0;
  const dutyAbsenceNotes: Array<{ date: string; className: string; note: string }> = [];
  let mentorLogsCount = 0;
  let mentorMissedCount = 0;

  for (const st of Array.isArray(input.studios) ? input.studios : []) {
    if (!matchesClass(st.class_name)) continue;
    const state = st.state_json && typeof st.state_json === "object" ? st.state_json : {};
    const cls = String(st.class_name || "").trim() || filterClass || "";

    if (st.kind === "points") {
      const logs = Array.isArray(state.logs) ? (state.logs as Array<Record<string, unknown>>) : [];
      for (const lg of logs) {
        const lDate = String(lg.date || lg.time || lg.at || lg.createdAt || "").slice(0, 10);
        if (!inRange(lDate, win.weekStart, win.weekEnd)) continue;
        if (lg.kind === "redeem" || lg.undone === true) continue;
        const delta = Number(lg.delta || 0);
        if (!Number.isFinite(delta) || delta === 0) continue;
        if (delta > 0) pointsPlusCount += 1;
        else pointsMinusCount += 1;
        const reason = snippet(String(lg.reason || ""), 24);
        const affected = Array.isArray(lg.affected)
          ? (lg.affected as unknown[]).map((x) => String(x || "").trim()).filter(Boolean)
          : typeof lg.target === "string" && lg.kind !== "group" && lg.target.trim()
            ? [lg.target.trim()]
            : [];
        for (const nm of affected) {
          const acc = getAcc(nm, cls);
          acc.pointsNet += delta;
          if (delta > 0) {
            acc.pointsPlus += delta;
            if (reason && acc.positiveHighlights.length < 4) {
              acc.positiveHighlights.push(`积分+${delta}（${reason}）`);
            }
          } else {
            acc.pointsMinus += Math.abs(delta);
            if (reason && acc.concernReasons.length < 4) {
              acc.concernReasons.push(`积分${delta}（${reason}）`);
            }
          }
        }
      }
    }

    if (st.kind === "duty") {
      const fairness =
        state.fairness && typeof state.fairness === "object"
          ? (state.fairness as Record<string, unknown>)
          : null;
      const fs = Number(fairness?.fridaySpread || 0);
      if (Number.isFinite(fs) && fs > dutyFridaySpread) dutyFridaySpread = fs;

      const slots = Array.isArray(state.slots)
        ? (state.slots as Array<Record<string, unknown>>)
        : [];
      for (const sl of slots) {
        const sDate = String(sl.date || "").slice(0, 10);
        if (!inRange(sDate, win.weekStart, win.weekEnd)) continue;
        dutyTotalCount += 1;
        if (sl.done === true) dutyDoneCount += 1;
        const note = String(sl.note || "").trim();
        if (note && /(?:请假|缺席|替班|未完成|没扫|调班)/u.test(note)) {
          dutyAbsenceNotes.push({ date: sDate, className: cls || "班级", note: snippet(note, 40) });
        }
      }
    }

    if (st.kind === "mentor_pair") {
      const logs = Array.isArray(state.logs) ? (state.logs as Array<Record<string, unknown>>) : [];
      for (const lg of logs) {
        const lDate = String(lg.date || lg.time || "").slice(0, 10);
        if (!inRange(lDate, win.weekStart, win.weekEnd)) continue;
        mentorLogsCount += 1;
        const label = String(lg.label || "");
        const delta = Number(lg.delta || 0);
        const actorName = String(lg.actorName || "").trim();
        if (delta < 0 || /未落实|没做|缺/u.test(label) || lg.rubricId === "missed") {
          mentorMissedCount += 1;
          if (actorName) {
            const acc = getAcc(actorName, cls);
            acc.concernCount += 1;
            if (acc.concernReasons.length < 4) acc.concernReasons.push(`师徒${label || "未落实"}`);
          }
        } else if (actorName) {
          const acc = getAcc(actorName, cls);
          acc.positiveCount += 1;
          if (acc.positiveHighlights.length < 4) {
            acc.positiveHighlights.push(`师徒${label || "互助"}`);
          }
        }
      }
    }
  }

  // Open tasks & pending signals
  const openTasks = (Array.isArray(input.openTasks) ? input.openTasks : []).filter(
    (t) => String(t.stage || "todo") !== "done",
  );
  const overdueTasks = openTasks.filter((t) => {
    const d = String(t.due_date || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/u.test(d) && d < todayIso;
  });
  const pendingSignals = (Array.isArray(input.pendingSignals) ? input.pendingSignals : []).filter(
    (s) => !s.status || s.status === "pending",
  );

  // Rank focus students (Top 5)
  const allAccs = Array.from(accMap.values());
  const focusStudents: WeeklyFocusStudent[] = allAccs
    .filter((a) => a.concernCount > 0 || a.leaveCount > 0 || a.pointsMinus >= 2 || a.pointsNet < 0)
    .sort((a, b) => {
      const scoreA = a.concernCount * 3 + a.pointsMinus * 2 + a.leaveCount * 2;
      const scoreB = b.concernCount * 3 + b.pointsMinus * 2 + b.leaveCount * 2;
      return scoreB - scoreA;
    })
    .slice(0, 5)
    .map((a) => {
      const tags: string[] = [];
      if (a.concernCount > 0) tags.push(`关注 ${a.concernCount} 次`);
      if (a.leaveCount > 0) tags.push(`请假 ${a.leaveCount} 次`);
      if (a.pointsNet < 0) tags.push(`本周 ${a.pointsNet} 分`);
      else if (a.pointsMinus > 0) tags.push(`扣 ${a.pointsMinus} 分`);
      const mainReason = a.concernReasons.slice(0, 2).join("、") || "本周状态有波动";
      const praisePrefix = a.positiveAnchor30d
        ? `这段时间孩子在「${a.positiveAnchor30d}」上表现不错，先给您报个喜。`
        : "和您同步一下孩子这周在校的整体情况。";

      const gentleBody =
        `${a.name}家长您好，${praisePrefix}` +
        `另外有个小情况需要一起留意：本周记录到 ${mainReason}。` +
        `下周我在校会多提醒和鼓励，周末在家也麻烦您温和聊聊作息和状态，不用太严肃，我们一起帮孩子稳住节奏。`;
      const objectiveBody =
        `${a.name}家长您好，同步孩子本周（${formatMdShort(win.weekStart)}–${formatMdShort(win.weekEnd)}）在校记录：${mainReason}。` +
        `下周班里会继续跟进观察，也请您在家配合关注，如有特殊情况欢迎随时联系。`;

      return {
        student_name: a.name,
        class_name: a.className,
        score_tag: tags.join(" · ") || "需跟进",
        concern_count: a.concernCount,
        leave_count: a.leaveCount,
        points_net: a.pointsNet,
        reasons: a.concernReasons.slice(0, 3),
        positive_anchor: a.positiveAnchor30d,
        drafts: [
          { tone: "gentle", title: `温和版 · ${a.name}家长（仅复制）`, body: gentleBody },
          { tone: "objective", title: `客观版 · ${a.name}家长（仅复制）`, body: objectiveBody },
        ],
      };
    });

  // Rank praise students (Top 5)
  const praiseStudents: WeeklyPraiseStudent[] = allAccs
    .filter((a) => (a.positiveCount > 0 || a.pointsPlus >= 2) && a.pointsNet >= 0 && a.concernCount === 0)
    .sort((a, b) => b.positiveCount * 3 + b.pointsPlus * 2 - (a.positiveCount * 3 + a.pointsPlus * 2))
    .slice(0, 5)
    .map((a) => {
      const tags: string[] = [];
      if (a.positiveCount > 0) tags.push(`亮点 ${a.positiveCount} 次`);
      if (a.pointsPlus > 0) tags.push(`+${a.pointsPlus} 分`);
      const hl = a.positiveHighlights.slice(0, 2).join("、") || "课堂表现积极稳定";
      return {
        student_name: a.name,
        class_name: a.className,
        score_tag: tags.join(" · ") || "本周亮点",
        positive_count: a.positiveCount,
        points_net: a.pointsNet,
        highlights: a.positiveHighlights.slice(0, 3),
        draft: {
          tone: "praise",
          title: `表扬草稿 · ${a.name}家长（仅复制）`,
          body: `${a.name}家长您好，跟您分享一个小好消息：孩子本周在班里表现很出色（${hl}），周末在家也请多多肯定和鼓励他！`,
        },
      };
    });

  // Comment evidence bullets ready to append into `comments` studio
  const commentEvidence: WeeklyCommentEvidenceItem[] = [];
  const tagDate = win.weekStart.slice(5);
  for (const p of praiseStudents) {
    if (p.highlights.length === 0) continue;
    commentEvidence.push({
      student_name: p.student_name,
      class_name: p.class_name,
      bullet: `[周度亮点 ${tagDate}] ${p.highlights.slice(0, 2).join("；")}`,
    });
  }
  for (const f of focusStudents) {
    if (f.reasons.length === 0) continue;
    commentEvidence.push({
      student_name: f.student_name,
      class_name: f.class_name,
      bullet: `[周度观察 ${tagDate}] ${f.reasons.slice(0, 2).join("；")}`,
    });
  }

  // Zero-name-leak class/parent meeting talking points
  const rawMeetingPoints: string[] = [];
  if (eventsPositive > 0 || pointsPlusCount > 0) {
    rawMeetingPoints.push(
      `正向氛围：本周共记录 ${eventsPositive} 次课堂亮点、${pointsPlusCount} 次积分表扬，整体有明显闪光表现，班会可先做集体肯定。`,
    );
  }
  const topTopics = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([t, c]) => `${t}（${c}次）`);
  if (eventsConcern > 0 || pointsMinusCount > 0) {
    rawMeetingPoints.push(
      `常规提醒：本周提醒/扣分合计 ${eventsConcern + pointsMinusCount} 次${topTopics.length > 0 ? `，集中在 ${topTopics.join("、")}` : ""}，建议班会重申课堂节奏，不对全班点名贴标签。`,
    );
  }
  if (eventsLeave > 0) {
    rawMeetingPoints.push(
      `出勤与健康：本周请假/缺勤记录 ${eventsLeave} 人次，换季注意提醒规律作息与作业补交衔接。`,
    );
  }
  if (dutyTotalCount > 0) {
    rawMeetingPoints.push(
      `值日运转：本周登记值日 ${dutyTotalCount} 次（已完成 ${dutyDoneCount} 次）${dutyFridaySpread >= 2 ? `，周五大扫除次数差为 ${dutyFridaySpread}，下周建议微调轮换保持公平` : "，轮换整体均衡"}。`,
    );
  }
  if (mentorLogsCount > 0) {
    rawMeetingPoints.push(
      `师徒互助：本周打卡 ${mentorLogsCount} 次${mentorMissedCount > 0 ? `（其中 ${mentorMissedCount} 次待补落实）` : "，落实情况良好"}。`,
    );
  }
  if (rawMeetingPoints.length === 0) {
    rawMeetingPoints.push("本周暂无新增班务记录，可先收集 1–2 个课堂亮点作为下周班会开场。");
  }

  // Hard scrub against known student names and verify via checkZeroNameLeak
  const scrubNames = (text: string): string => {
    let out = text;
    const sorted = [...new Set(allKnownNames)]
      .filter((n) => n.length >= 2)
      .sort((a, b) => b.length - a.length);
    for (const nm of sorted) {
      if (out.includes(nm)) out = out.replaceAll(nm, "部分同学");
    }
    return out;
  };
  const meetingPoints = rawMeetingPoints.map(scrubNames);
  const leakCheck = checkZeroNameLeak(meetingPoints, allKnownNames);

  // Next-week action plan (up to 6 prioritized items)
  const actions: WeeklyNextActionItem[] = [];
  const pushAction = (a: Omit<WeeklyNextActionItem, "id">) => {
    if (actions.length >= 6) return;
    actions.push({
      id: `wda_${fnv1aShort(`${win.weekStart}:${a.category}:${a.title}`)}`,
      ...a,
    });
  };

  if (focusStudents.length > 0) {
    const names = focusStudents.slice(0, 3).map((s) => s.student_name).join("、");
    pushAction({
      category: "followup",
      priority: "high",
      title: `下周重点跟进：${names}`,
      due_date: win.nextMonday,
      reason: `本周共 ${focusStudents.length} 位同学有连续波动或扣分记录`,
      note: focusStudents
        .slice(0, 3)
        .map((s) => `${s.student_name}（${s.score_tag}）`)
        .join("；"),
    });
  }
  if (overdueTasks.length > 0) {
    pushAction({
      category: "task",
      priority: "high",
      title: `清理 ${overdueTasks.length} 项逾期未完待办`,
      due_date: todayIso,
      reason: overdueTasks
        .slice(0, 2)
        .map((t) => snippet(String(t.title || ""), 18))
        .join("、"),
      note: `来自 ${win.weekLabel} 班务小结`,
    });
  }
  if (dutyFridaySpread >= 2) {
    pushAction({
      category: "duty",
      priority: "normal",
      title: `微调值日表（周五大扫除极差 ${dutyFridaySpread}）`,
      due_date: win.nextMonday,
      reason: "平衡各小组周五卫生任务次数",
      note: "可在班务 → 值日轮岗中点按两个日期直接互换",
    });
  } else if (dutyAbsenceNotes.length > 0) {
    pushAction({
      category: "duty",
      priority: "normal",
      title: `核对值日替班补位（${dutyAbsenceNotes.length} 条记录）`,
      due_date: win.nextMonday,
      reason: dutyAbsenceNotes[0].note,
      note: dutyAbsenceNotes.map((d) => `${d.date} ${d.note}`).join("；"),
    });
  }
  if (pendingSignals.length > 0) {
    const dtCnt = pendingSignals.filter((s) => s.source_kind === "dingtalk").length;
    pushAction({
      category: "signals",
      priority: pendingSignals.length >= 5 ? "high" : "normal",
      title: `集中处理 ${pendingSignals.length} 条待准备提醒`,
      due_date: win.nextMonday,
      reason: dtCnt > 0 ? `含 ${dtCnt} 条钉钉通知/待办` : "来自电脑文件与学情提醒",
      note: "在首页点「待准备」胶囊可展开草稿、转待办或批量标为已处理",
    });
  }
  if (praiseStudents.length > 0) {
    const pNames = praiseStudents.slice(0, 3).map((s) => s.student_name).join("、");
    pushAction({
      category: "meeting",
      priority: "normal",
      title: `班会公开表扬本周亮点同学`,
      due_date: win.nextMonday,
      reason: `候选：${pNames}${praiseStudents.length > 3 ? ` 等 ${praiseStudents.length} 人` : ""}`,
      note: "可先给家长发简短表扬反馈（草稿需手动复制发送）",
    });
  }
  if (actions.length === 0) {
    pushAction({
      category: "meeting",
      priority: "normal",
      title: "整理下周班级重点与值日核对",
      due_date: win.nextFriday,
      reason: "本周各项均已清零，保持例行节奏即可",
      note: `来自 ${win.weekLabel} 班务小结`,
    });
  }

  // Headline
  const hParts: string[] = [];
  if (eventsTotal > 0) hParts.push(`观察 ${eventsTotal} 条`);
  if (focusStudents.length > 0) hParts.push(`关注 ${focusStudents.length} 人`);
  if (praiseStudents.length > 0) hParts.push(`表扬 ${praiseStudents.length} 人`);
  if (openTasks.length > 0) hParts.push(`待办 ${openTasks.length} 项`);
  const headline = hParts.length > 0 ? hParts.join(" · ") : "本周暂无班务记录";

  // Copy-ready 1-page Markdown report
  const mdLines: string[] = [
    `# ${filterClass || "全班"}班务周报（${win.weekLabel}）`,
    "",
    `> ${headline}`,
    "",
    "## 一、核心数据",
    `- 学生观察：${eventsTotal} 条（亮点 ${eventsPositive} / 关注 ${eventsConcern} / 请假 ${eventsLeave}）`,
    `- 班级积分：加分 ${pointsPlusCount} 次 / 扣分 ${pointsMinusCount} 次`,
    `- 值日轮岗：完成 ${dutyDoneCount}/${dutyTotalCount} 次（周五极差 ${dutyFridaySpread}）`,
    ...(mentorLogsCount > 0 ? [`- 师徒互助：打卡 ${mentorLogsCount} 次（待落实 ${mentorMissedCount} 次）`] : []),
    `- 未清待办：${openTasks.length} 项（逾期 ${overdueTasks.length} 项）；待处理提醒：${pendingSignals.length} 条`,
    "",
  ];
  if (focusStudents.length > 0) {
    mdLines.push("## 二、重点关注学生");
    for (const s of focusStudents) {
      mdLines.push(`- **${s.student_name}**（${s.score_tag}）：${s.reasons.join("；") || "状态波动"}`);
    }
    mdLines.push("");
  }
  if (praiseStudents.length > 0) {
    mdLines.push("## 三、本周闪光表扬");
    for (const s of praiseStudents) {
      mdLines.push(`- **${s.student_name}**（${s.score_tag}）：${s.highlights.join("；") || "表现积极"}`);
    }
    mdLines.push("");
  }
  mdLines.push("## 四、下周班会 / 家长会要点（已脱敏，零学生姓名）");
  for (const pt of meetingPoints) {
    mdLines.push(`- ${pt}`);
  }
  mdLines.push("", "## 五、下周行动单");
  for (const a of actions) {
    mdLines.push(`- [ ] ${a.title}（截止 ${a.due_date}）— ${a.reason}`);
  }
  mdLines.push("", "---", "_注：家长沟通草稿仅供复制，不会自动发送。_");

  return {
    ok: true,
    week_start: win.weekStart,
    week_end: win.weekEnd,
    week_label: win.weekLabel,
    week_offset: win.weekOffset,
    class_name: filterClass,
    available_classes: availableClasses,
    headline,
    metrics: {
      events_total: eventsTotal,
      events_positive: eventsPositive,
      events_concern: eventsConcern,
      events_leave: eventsLeave,
      points_plus_count: pointsPlusCount,
      points_minus_count: pointsMinusCount,
      duty_done_count: dutyDoneCount,
      duty_total_count: dutyTotalCount,
      duty_friday_spread: dutyFridaySpread,
      mentor_logs_count: mentorLogsCount,
      mentor_missed_count: mentorMissedCount,
      open_tasks_count: openTasks.length,
      overdue_tasks_count: overdueTasks.length,
      pending_signals_count: pendingSignals.length,
    },
    focus_students: focusStudents,
    praise_students: praiseStudents,
    comment_evidence: commentEvidence.slice(0, 16),
    meeting_points: meetingPoints,
    zero_name_leak_verified: leakCheck.ok,
    next_week_actions: actions,
    markdown: mdLines.join("\n"),
    generated_at: new Date().toISOString(),
    external_send: false,
  };
}

// deno-lint-ignore no-explicit-any
type AdminDbLike = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function fetchWeeklyHomeroomDigestCloud(params: {
  adminDb: AdminDbLike;
  workspaceId: string;
  className?: string | null;
  weekOffset?: number;
}): Promise<WeeklyHomeroomDigest> {
  const { adminDb, workspaceId } = params;
  const todayIso = shanghaiTodayIso();
  const win = resolveWeekWindow(todayIso, params.weekOffset ?? 0);
  const cutoff30 = addDaysIso(win.weekEnd, -31);

  const [rosterRes, eventsRes, studiosRes, tasksRes, sigsRes] = await Promise.all([
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(500),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_labels,class_name,topic,summary,observed_on,recorded_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .gte("observed_on", cutoff30)
      .order("observed_on", { ascending: false })
      .limit(400),
    adminDb
      .from("classroom_studios")
      .select("class_name,kind,state_json")
      .eq("workspace_id", workspaceId)
      .in("kind", ["points", "duty", "mentor_pair"])
      .limit(60),
    adminDb
      .from("tasks")
      .select("task_id,title,due_date,stage,note")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("stage", "done")
      .limit(120),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id,source_kind,title,due_date,status")
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .limit(80),
  ]);

  return buildWeeklyHomeroomDigest({
    nowIso: todayIso,
    weekOffset: win.weekOffset,
    className: params.className || null,
    roster: Array.isArray(rosterRes.data) ? rosterRes.data : [],
    events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
    studios: Array.isArray(studiosRes.data) ? studiosRes.data : [],
    openTasks: Array.isArray(tasksRes.data) ? tasksRes.data : [],
    pendingSignals: Array.isArray(sigsRes.data) ? sigsRes.data : [],
  });
}

export async function applyWeeklyDigestActionCloud(params: {
  adminDb: AdminDbLike;
  workspaceId: string;
  userId: string;
  actionKind: "create_task" | "create_all_tasks" | "append_comment_evidence";
  weekStart?: string | null;
  className?: string | null;
  tasks?: Array<{ id?: string; title: string; due_date?: string | null; note?: string | null }>;
  evidenceItems?: Array<{ student_name: string; class_name?: string | null; bullet: string }>;
}): Promise<Record<string, unknown>> {
  const { adminDb, workspaceId, userId, actionKind } = params;
  const todayIso = shanghaiTodayIso();
  const weekStart = normalizeIso(params.weekStart, todayIso);
  const nowIso = new Date().toISOString();

  if (actionKind === "create_task" || actionKind === "create_all_tasks") {
    const list = (Array.isArray(params.tasks) ? params.tasks : []).slice(0, 8);
    if (list.length === 0) {
      return { ok: false, error: "missing_tasks", message: "请提供要转入待办的行动项", external_send: false };
    }
    let created = 0;
    let deduped = 0;
    const taskIds: string[] = [];
    for (const t of list) {
      const title = String(t?.title || "").trim().slice(0, 120);
      if (!title) continue;
      const dueDate = normalizeIso(t.due_date, addDaysIso(todayIso, 3));
      const note = String(t.note || `来自 ${weekStart} 班务周报`).trim().slice(0, 400);
      const seed = String(t.id || title).trim();
      const taskId = `tsk-wd-${fnv1aShort(`${workspaceId}:${weekStart}:${seed}`)}`;
      const { data: exists } = await adminDb
        .from("tasks")
        .select("task_id")
        .eq("workspace_id", workspaceId)
        .eq("task_id", taskId)
        .is("deleted_at", null)
        .maybeSingle();
      if (exists) {
        deduped += 1;
        taskIds.push(taskId);
        continue;
      }
      const { error: insErr } = await adminDb.from("tasks").insert({
        workspace_id: workspaceId,
        task_id: taskId,
        title,
        due_date: dueDate,
        note,
        stage: "todo",
        status: "planned",
        revision: 1,
        task: { task_id: taskId, title, due_date: dueDate, note, stage: "todo", source: "weekly_digest" },
        external_send: false,
      });
      if (insErr) {
        if (/duplicate key|23505/iu.test(String(insErr.message || ""))) {
          deduped += 1;
          taskIds.push(taskId);
        } else {
          throw new Error(insErr.message);
        }
      } else {
        created += 1;
        taskIds.push(taskId);
      }
    }
    return {
      ok: true,
      action_kind: actionKind,
      created,
      deduped,
      task_ids: taskIds,
      summary:
        created > 0
          ? `已添加 ${created} 项下周待办${deduped > 0 ? `（${deduped} 项已存在）` : ""}`
          : "所选行动项已在待办中",
      external_send: false,
    };
  }

  if (actionKind === "append_comment_evidence") {
    const items = (Array.isArray(params.evidenceItems) ? params.evidenceItems : []).slice(0, 20);
    if (items.length === 0) {
      return { ok: false, error: "missing_evidence", message: "暂无可写入的评语素材", external_send: false };
    }
    const { data: rosterRows } = await adminDb
      .from("student_profiles")
      .select("name,class_name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(500);
    const roster = Array.isArray(rosterRows)
      ? (rosterRows as Array<{ name: string; class_name?: string | null }>)
      : [];

    // Group bullets by className
    const byClass = new Map<string, Array<{ student_name: string; bullet: string }>>();
    for (const it of items) {
      const nm = String(it?.student_name || "").trim();
      const bullet = String(it?.bullet || "").trim().slice(0, 140);
      if (!nm || !bullet) continue;
      const cls =
        String(it.class_name || params.className || "").trim() ||
        String(roster.find((r) => r.name === nm)?.class_name || "").trim();
      if (!cls) continue;
      const list = byClass.get(cls) || [];
      list.push({ student_name: nm, bullet });
      byClass.set(cls, list);
    }

    let appendedTotal = 0;
    let skippedTotal = 0;
    for (const [cls, clsItems] of byClass.entries()) {
      const { data: existing } = await adminDb
        .from("classroom_studios")
        .select("studio_id,revision,state_json")
        .eq("workspace_id", workspaceId)
        .eq("class_name", cls)
        .eq("kind", "comments")
        .maybeSingle();

      const seedNames = roster
        .filter((r) => String(r.class_name || "").trim() === cls)
        .map((r) => r.name);
      let state: Record<string, unknown> = existing?.state_json
        ? (existing.state_json as Record<string, unknown>)
        : buildDefaultStudioFromRoster(cls, "comments", seedNames.length > 0 ? seedNames : clsItems.map((x) => x.student_name));

      let touchedInClass = 0;
      for (const ci of clsItems) {
        const res = appendReflexEvidenceToCommentsState(state, {
          studentNames: [ci.student_name],
          bullet: ci.bullet,
        });
        state = res.state;
        if (res.touchedStudents > 0) {
          appendedTotal += res.touchedStudents;
          touchedInClass += res.touchedStudents;
        } else {
          skippedTotal += 1;
        }
      }

      if (!existing) {
        await adminDb.from("classroom_studios").insert({
          workspace_id: workspaceId,
          studio_id: makeStudioId(cls, "comments"),
          class_name: cls,
          kind: "comments",
          schema_version: 1,
          revision: 1,
          source: "weekly_digest",
          state_json: state,
          updated_by: userId,
          updated_at: nowIso,
        });
      } else if (touchedInClass > 0) {
        await adminDb
          .from("classroom_studios")
          .update({
            revision: Number(existing.revision || 1) + 1,
            state_json: state,
            updated_by: userId,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("studio_id", existing.studio_id)
          .eq("revision", existing.revision);
      }
    }

    return {
      ok: true,
      action_kind: actionKind,
      appended: appendedTotal,
      skipped: skippedTotal,
      summary:
        appendedTotal > 0
          ? `已存入 ${appendedTotal} 条评语素材${skippedTotal > 0 ? `（${skippedTotal} 条已存在跳过）` : ""}`
          : "本周评语素材均已存入，无需重复添加",
      external_send: false,
    };
  }

  return { ok: false, error: "invalid_action_kind", message: "不支持的操作类型", external_send: false };
}
