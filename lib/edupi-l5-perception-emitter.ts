/**
 * Local-only, non-blocking perception event builders and emitter for EduPi L5 Engine (Wave B).
 *
 * Security & privacy invariants:
 * - Strictly loopback (`external_send: false`, `fact_write: false`)
 * - Never blocks or fails primary teacher routes (1.5s bounded timeout, errors swallowed)
 * - Never called in cloud write scope
 * - Redacts credentials/secrets before writing to the isolated L5 perception inbox
 * - Never fabricates numeric student scores; multi-subject totals (>150) stay descriptive in `content`
 * - Never promotes unconfirmed (`held` / `inferred`) calendar entries as confirmed `dueDate` deadlines
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ClassroomRecord, GradeInput } from "./edupi-classroom-types";
import {
  getActiveEduPiL5DaemonTarget,
  getEduPiL5OfflineSpoolDir,
  type ActiveL5DaemonTarget,
} from "./edupi-l5-daemon-supervisor";

export type L5PerceptionSource =
  | "zhixue_score_alert"
  | "academic_portal_notice"
  | "im_message"
  | "web_intel_alert";

export type L5PerceptionChannel = "admin_group" | "parent_dm" | "parent_group";

export interface L5ExternalPerceptionEventInput {
  eventId: string;
  source: L5PerceptionSource;
  receivedAt?: string;
  sender?: string;
  channel?: L5PerceptionChannel;
  title?: string;
  content: string;
  dueDate?: string;
  dueTime?: string;
  alreadyHandled?: boolean;
  student?: {
    id: string;
    name: string;
    baselineScore?: number;
    currentScore?: number;
    missingHomeworkCount?: number;
    weakConcepts?: string[];
  };
}

const MAX_BATCH_EVENTS = 50;
const MAX_GRADE_STUDENT_ALERTS = 15;
const DEFAULT_EMIT_TIMEOUT_MS = 1_500;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(candidate: string): boolean {
  if (!ISO_DATE_RE.test(candidate)) return false;
  const parsed = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === candidate;
}

export function redactL5PerceptionText(value: unknown, maxLen = 1000): string {
  return String(value ?? "")
    .replace(/\r\n?/gu, "\n")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/gu, "[REDACTED_KEY]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/gu, "[REDACTED_KEY]")
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/gu, "[REDACTED_KEY]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gu, "[REDACTED_KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/giu, "Bearer [REDACTED]")
    .replace(
      /(["']?(?:api[_-]?key|app[_-]?secret|client[_-]?secret|password|passcode|token|cookie|authorization)["']?\s*[:=：]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;，；}]+)/giu,
      "$1[REDACTED]"
    )
    .trim()
    .slice(0, maxLen);
}

export function extractL5DueDate(text: unknown): string | undefined {
  const match = String(text ?? "").match(/\b(20\d{2})[-/](\d{2})[-/](\d{2})\b/u);
  if (!match) return undefined;
  const candidate = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(candidate) ? candidate : undefined;
}

export function computeL5PerceptionEventId(prefix: string, key: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "perc";
  const digest = crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
  return `${safePrefix}-${digest}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNum(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function buildMaterialIntakePerceptionEvent(params: {
  stagingId?: string;
  title?: string;
  kind?: string;
  subject?: string | null;
  classId?: string | null;
  receipt?: Record<string, unknown> | null;
  lessonProposal?: Record<string, unknown> | null;
}): L5ExternalPerceptionEventInput | null {
  const receiptStatus = String(params.receipt?.status ?? "");
  if (receiptStatus !== "accepted" && receiptStatus !== "modified") return null;
  const appliedIds = Array.isArray(params.receipt?.applied_ids)
    ? params.receipt?.applied_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const key = appliedIds[0] || params.stagingId || params.title || "";
  if (!key) return null;
  const cleanTitle = redactL5PerceptionText(params.title || "未命名教学材料", 120);
  const parts = [`教师已录入教学材料《${cleanTitle}》`];
  if (params.kind) parts.push(`类型：${redactL5PerceptionText(params.kind, 32)}`);
  if (params.subject) parts.push(`学科：${redactL5PerceptionText(params.subject, 32)}`);
  if (params.classId) parts.push(`班级：${redactL5PerceptionText(params.classId, 40)}`);
  // Only mention verified lesson date in prose when proposed; never promote `held`/`inferred` events into `dueDate`.
  const lessonStatus = String(params.lessonProposal?.status ?? "");
  const lessonDate =
    lessonStatus === "proposed" && typeof params.lessonProposal?.lesson_date === "string"
      ? params.lessonProposal.lesson_date.trim()
      : "";
  if (lessonDate && isValidIsoDate(lessonDate)) {
    parts.push(`关联备课日期建议：${lessonDate}`);
  }
  return {
    eventId: computeL5PerceptionEventId("intake-mat", `${key}:${receiptStatus}`),
    source: "academic_portal_notice",
    sender: "desktop:intake-material",
    channel: "admin_group",
    title: `新增教学材料：${cleanTitle}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("；"), 1000),
  };
}

const BLOCKED_CALENDAR_STATES = new Set([
  "held",
  "pending_review",
  "cancelled",
  "deleted",
  "rejected",
]);

export function buildCalendarOrTimetableIntakePerceptionEvents(params: {
  kind: "calendar" | "timetable";
  command?: unknown;
  receipt?: unknown;
}): L5ExternalPerceptionEventInput[] {
  const receipt = asRecord(params.receipt);
  const status = String(receipt?.status ?? "");
  // Strictly require an explicit accepted/modified mutation receipt
  if (status !== "accepted" && status !== "modified") return [];
  const cmd = asRecord(params.command);
  const hasAppliedArray = Array.isArray(receipt?.applied_ids);
  const appliedIds = hasAppliedArray
    ? (receipt!.applied_ids as unknown[]).filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    : [];
  const appliedSet = new Set(appliedIds.map((id) => id.trim()));
  const rejectedSet = new Set(
    Array.isArray(receipt?.rejected_ids)
      ? (receipt!.rejected_ids as unknown[])
          .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          .map((id) => id.trim())
      : []
  );
  // Replay / duplicate / full-hold receipts with zero applied IDs must not emit new confirmed events
  if (hasAppliedArray && appliedSet.size === 0) return [];

  if (params.kind === "timetable") {
    const slots = Array.isArray(cmd?.slots) ? cmd.slots : Array.isArray(cmd?.items) ? cmd.items : [];
    const key = appliedIds.join(",") || String(receipt?.command_id || cmd?.command_type || "timetable");
    const countLabel = slots.length > 0 ? `共 ${slots.length} 条课表时段` : "课表已更新";
    return [
      {
        eventId: computeL5PerceptionEventId("intake-tt", `${key}:${status}:${slots.length}`),
        source: "academic_portal_notice",
        sender: "desktop:intake-timetable",
        channel: "admin_group",
        title: "课表导入已更新",
        content: redactL5PerceptionText(`教师已完成本地课表导入（${countLabel}）。`, 500),
      },
    ];
  }

  const rawEvents = Array.isArray(cmd?.events)
    ? cmd.events
    : cmd?.event && typeof cmd.event === "object"
      ? [cmd.event]
      : [];
  const out: L5ExternalPerceptionEventInput[] = [];
  for (let i = 0; i < rawEvents.length && out.length < 15; i += 1) {
    const ev = asRecord(rawEvents[i]);
    if (!ev) continue;
    const state = String(ev.state ?? "confirmed").trim().toLowerCase();
    const confidence = String(ev.confidence ?? "confirmed").trim().toLowerCase();
    // Never elevate held, pending_review, cancelled, rejected, deleted, or inferred events as confirmed deadlines
    if (BLOCKED_CALENDAR_STATES.has(state) || confidence === "inferred") continue;
    const explicitId = String(ev.event_id || ev.id || "").trim();
    if (explicitId && rejectedSet.has(explicitId)) continue;
    if (hasAppliedArray && explicitId && !appliedSet.has(explicitId)) continue;
    if (hasAppliedArray && !explicitId && i >= appliedIds.length) continue;
    const name = redactL5PerceptionText(ev.name || ev.title || "", 120);
    const rawDate = String(ev.date || ev.start_date || "").trim().slice(0, 10);
    if (!name) continue;
    const dueDate = isValidIsoDate(rawDate) ? rawDate : undefined;
    const evId = explicitId || appliedIds[i] || `${name}:${rawDate}`;
    if (rejectedSet.has(evId)) continue;
    const notes = redactL5PerceptionText(ev.notes || "", 400);
    const timeInterval = asRecord(ev.time_interval);
    const rawTime =
      typeof ev.time === "string"
        ? ev.time.trim()
        : typeof timeInterval?.start === "string"
          ? timeInterval.start.trim()
          : "";
    const dueTimeMatch = rawTime.match(/(\d{2}:\d{2})/);
    const dueTime = dueTimeMatch ? dueTimeMatch[1] : undefined;
    out.push({
      eventId: computeL5PerceptionEventId("intake-cal", `${evId}:${dueDate || ""}:${name}`),
      source: "academic_portal_notice",
      sender: "desktop:intake-calendar",
      channel: "admin_group",
      title: `日程确认：${name}`.slice(0, 200),
      content: redactL5PerceptionText(
        `已确认日程「${name}」${dueDate ? `（${dueDate}${dueTime ? ` ${dueTime}` : ""}）` : ""}${notes ? `：${notes}` : ""}`,
        1000
      ),
      ...(dueDate ? { dueDate } : {}),
      ...(dueTime ? { dueTime } : {}),
    });
  }
  // Only fall back to batch summary when command omitted `events` array completely (never when all events were filtered out)
  if (out.length === 0 && rawEvents.length === 0 && appliedIds.length > 0) {
    out.push({
      eventId: computeL5PerceptionEventId("intake-cal-batch", appliedIds.join(",")),
      source: "academic_portal_notice",
      sender: "desktop:intake-calendar",
      channel: "admin_group",
      title: "校历日程已更新",
      content: `教师已导入 ${appliedIds.length} 条本地校历日程。`,
    });
  }
  return out;
}

export function buildClassroomGradesPerceptionEvents(
  record: ClassroomRecord | undefined,
  action: "save" | "publish"
): L5ExternalPerceptionEventInput[] {
  if (!record || record.domain !== "grades") return [];
  const input = record.input as GradeInput | undefined;
  if (!input || !Array.isArray(input.subjects) || !Array.isArray(input.rows)) return [];
  const title = redactL5PerceptionText(input.title || "班级测验", 120);
  const className = redactL5PerceptionText(input.class_name || "当前班级", 60);
  const totalMax = input.subjects.reduce((sum, subj) => {
    const m = finiteNum(subj?.max_score);
    return sum + (m !== null && m > 0 ? m : 0);
  }, 0);
  const hasMaxScoreChanged =
    Array.isArray(record.issues) &&
    record.issues.some((issue) => issue?.code === "MAX_SCORE_CHANGED");
  const isSingleBoundedSubject =
    !hasMaxScoreChanged && input.subjects.length === 1 && totalMax > 0 && totalMax <= 150;
  const events: L5ExternalPerceptionEventInput[] = [];

  const scoredCount = input.rows.length;
  const subjectNames = input.subjects
    .map((s) => redactL5PerceptionText(s?.name || "", 32))
    .filter(Boolean)
    .slice(0, 6);
  events.push({
    eventId: computeL5PerceptionEventId("grade-rec", `${record.id}:r${record.revision}:${action}`),
    source: "zhixue_score_alert",
    sender: "desktop:classroom-grades",
    channel: "admin_group",
    title: `${className}成绩${action === "publish" ? "已发布" : "已更新"}：${title}`.slice(0, 200),
    content: redactL5PerceptionText(
      `[班级成绩] ${className}「${title}」（${input.date || "近期"}，rev ${record.revision}）${subjectNames.length > 0 ? `科目：${subjectNames.join("、")}，` : ""}共 ${scoredCount} 条记录。`,
      800
    ),
  });

  // Collect per-student drops / low scores strictly from verified student_id rows (no fabricated scores)
  type Candidate = { severity: number; event: L5ExternalPerceptionEventInput };
  const candidates: Candidate[] = [];
  const comparisonRows = Array.isArray(record.result?.comparison?.students)
    ? record.result.comparison.students
    : [];
  const comparisonById = new Map(
    comparisonRows
      .filter((row) => typeof row?.student_id === "string" && row.student_id.trim().length > 0)
      .map((row) => [row.student_id.trim(), row])
  );

  for (const row of input.rows) {
    const studentId = typeof row?.student_id === "string" ? row.student_id.trim() : "";
    const studentName = redactL5PerceptionText(row?.name || "", 60);
    if (!studentId || !studentName) continue;

    const cmp = comparisonById.get(studentId);
    const cmpRecord = asRecord(cmp);
    const delta = finiteNum(cmp?.delta);
    const percentDelta = finiteNum(cmpRecord?.percent_delta);
    const before = finiteNum(cmp?.before);
    const after = finiteNum(cmp?.after);
    const numericScores = input.subjects
      .map((subj) => {
        const val = finiteNum(row.scores?.[subj.name]);
        const max = finiteNum(subj.max_score);
        return val !== null && max !== null && max > 0 ? { name: subj.name, val, max } : null;
      })
      .filter((item): item is { name: string; val: number; max: number } => item !== null);
    if (numericScores.length === 0 && (before === null || after === null)) continue;

    // Core comparePairs always reports percent_delta on the 0..100 percentage-point scale over
    // the common compared subjects, so prefer it whenever available (covers both MAX_SCORE_CHANGED
    // and newly added subjects absent from the baseline).
    const dropRatio =
      percentDelta !== null
        ? -percentDelta / 100
        : !hasMaxScoreChanged && delta !== null && totalMax > 0
          ? -delta / totalMax
          : 0;
    const isDrop = hasMaxScoreChanged
      ? dropRatio >= 0.1
      : delta !== null && (delta <= -10 || dropRatio >= 0.1);
    const sumVal = numericScores.reduce((acc, s) => acc + s.val, 0);
    const sumMax = numericScores.reduce((acc, s) => acc + s.max, 0);
    const scoreRatePct = numericScores.length > 0 && sumMax > 0 ? Math.round((sumVal / sumMax) * 100) : null;
    const isLow = scoreRatePct !== null && scoreRatePct < 60;
    if (!isDrop && !isLow) continue;

    const noteParts: string[] = [`[班级成绩] ${studentName}在「${title}」`];
    if (isDrop && hasMaxScoreChanged && dropRatio >= 0.1) {
      noteParts.push(`得分率较基线下降约 ${Math.round(dropRatio * 100)}%（满分制已变更）`);
    } else if (isDrop && before !== null && after !== null && delta !== null) {
      noteParts.push(`较基线 ${before}→${after}（${delta > 0 ? `+${delta}` : delta}）`);
    }
    if (scoreRatePct !== null) {
      noteParts.push(`得分率 ${scoreRatePct}%`);
    }

    // Only attach raw baselineScore & currentScore as an atomic same-scale pair (never fabricate 0 for absent students
    // and never overwrite a lone currentScore against an unrelated prior baselineScore).
    const canAttachRawScorePair =
      isSingleBoundedSubject &&
      before !== null &&
      after !== null &&
      before >= 0 &&
      before <= 150 &&
      after >= 0 &&
      after <= 150;

    const severity = (isDrop ? Math.max(15, (hasMaxScoreChanged ? 0 : Math.abs(delta ?? 0)) + dropRatio * 100) : 0) +
      (isLow && scoreRatePct !== null ? 60 - scoreRatePct : 0);

    candidates.push({
      severity,
      event: {
        eventId: computeL5PerceptionEventId(
          "grade-stu",
          `${record.id}:r${record.revision}:${action}:${studentId}`
        ),
        source: "zhixue_score_alert",
        sender: "desktop:classroom-grades",
        channel: "admin_group",
        title: `成绩关注：${studentName}（${title}）`.slice(0, 200),
        content: redactL5PerceptionText(noteParts.join("，"), 1000),
        student: {
          id: studentId.slice(0, 64),
          name: studentName.slice(0, 64),
          ...(canAttachRawScorePair ? { baselineScore: before, currentScore: after } : {}),
        },
      },
    });
  }

  candidates.sort((a, b) => b.severity - a.severity);
  for (const item of candidates.slice(0, MAX_GRADE_STUDENT_ALERTS)) {
    events.push(item.event);
  }
  return events;
}

export function buildWebIntelPromotePerceptionEvent(params: {
  itemId: string;
  target: string;
  note?: string | null;
  scope?: { class_id?: string | null; subject?: string | null } | null;
  result?: unknown;
}): L5ExternalPerceptionEventInput | null {
  const itemId = String(params.itemId || "").trim();
  const target = String(params.target || "").trim();
  if (!itemId || !target) return null;
  const resObj = asRecord(params.result);
  const itemObj = asRecord(resObj?.item);
  const itemTitle = redactL5PerceptionText(itemObj?.title || resObj?.title || itemId, 120);
  const itemSummary = redactL5PerceptionText(itemObj?.summary || "", 400);
  const note = redactL5PerceptionText(params.note || "", 300);
  const parts = [`已将教研情报「${itemTitle}」采纳到 ${target}`];
  if (params.scope?.class_id) parts.push(`班级：${redactL5PerceptionText(params.scope.class_id, 40)}`);
  if (params.scope?.subject) parts.push(`学科：${redactL5PerceptionText(params.scope.subject, 40)}`);
  if (itemSummary) parts.push(itemSummary);
  if (note) parts.push(`备注：${note}`);
  const content = redactL5PerceptionText(parts.join("；"), 1000);
  // Only treat an explicit date in the teacher's `note` (or explicit deadline phrase) as `dueDate`,
  // never an article's title/summary publication date.
  const dueDate =
    extractL5DueDate(note) ||
    (() => {
      const m = `${itemTitle} ${itemSummary}`.match(
        /(?:截止|前提交|前完成|前报送|deadline)[^\d]{0,12}(20\d{2})[-/](\d{2})[-/](\d{2})/iu
      );
      if (!m) return undefined;
      const candidate = `${m[1]}-${m[2]}-${m[3]}`;
      return isValidIsoDate(candidate) ? candidate : undefined;
    })();
  return {
    eventId: computeL5PerceptionEventId("webintel", `${itemId}:${target}`),
    source: "web_intel_alert",
    sender: "desktop:web-intel",
    channel: "admin_group",
    title: `采纳教研情报：${itemTitle}`.slice(0, 200),
    content,
    ...(dueDate ? { dueDate } : {}),
  };
}

const EMITTABLE_AMBIENT_STATUSES = new Set(["applied", "queued", "corrected"]);

export function buildAmbientMessagePerceptionEvent(params: {
  sessionId: string;
  messageId: string;
  text: string;
  status: string;
  domain?: string;
  occurredAt?: string;
}): L5ExternalPerceptionEventInput | null {
  if (!EMITTABLE_AMBIENT_STATUSES.has(String(params.status || ""))) return null;
  const content = redactL5PerceptionText(params.text, 1000);
  if (!content) return null;
  const channel: L5PerceptionChannel =
    /教务|年级|处室|报表|截止|帮扶|汇总|通知|校办|教研/u.test(content)
      ? "admin_group"
      : /家长|孩子|爸爸|妈妈|请假/u.test(content)
        ? "parent_dm"
        : "admin_group";
  const dueDate = extractL5DueDate(content);
  return {
    eventId: computeL5PerceptionEventId(
      "ambient",
      `${params.sessionId}:${params.messageId}:${params.status}`
    ),
    source: "im_message",
    receivedAt: params.occurredAt || undefined,
    sender: `desktop:ambient${params.domain ? `:${params.domain}` : ""}`.slice(0, 80),
    channel,
    title: "教师对话捕获事项",
    content,
    ...(dueDate ? { dueDate } : {}),
  };
}

export function buildZhixueSyncCompletedPerceptionEvent(params: {
  flowId: string;
  className?: string;
  month?: string;
  syncedAt?: string;
  studentCount?: number;
  reportCount?: number;
  completeness?: string;
}): L5ExternalPerceptionEventInput | null {
  const flowId = String(params.flowId || "").trim();
  if (!flowId) return null;
  const className = redactL5PerceptionText(params.className || "当前班级", 60);
  const parts = [`智学网同步完成：${className}`];
  if (params.month) parts.push(`月份 ${redactL5PerceptionText(params.month, 16)}`);
  if (typeof params.reportCount === "number" && Number.isFinite(params.reportCount)) {
    parts.push(`报告 ${Math.max(0, Math.round(params.reportCount))} 份`);
  }
  if (typeof params.studentCount === "number" && Number.isFinite(params.studentCount)) {
    parts.push(`学生 ${Math.max(0, Math.round(params.studentCount))} 人`);
  }
  if (params.completeness === "empty") {
    parts.push("本周期无新增作业数据");
  }
  return {
    eventId: computeL5PerceptionEventId("zhixue-sync", flowId),
    source: "zhixue_score_alert",
    receivedAt: params.syncedAt || undefined,
    sender: "desktop:zhixue-sync",
    channel: "admin_group",
    title: `智学网同步完成：${className}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("，"), 800),
  };
}

export function buildTaskLifecyclePerceptionEvent(params: {
  taskId: string;
  action: "create" | "stage_change";
  title?: string | null;
  stage?: string | null;
  dueDate?: string | null;
  note?: string | null;
  revision?: number;
  cloudSynced?: boolean;
}): L5ExternalPerceptionEventInput | null {
  const id = String(params.taskId || "").trim();
  if (!id) return null;
  const stage = String(params.stage || (params.action === "create" ? "todo" : "")).trim();
  const isDone = stage === "done";
  const cleanTitle = redactL5PerceptionText(params.title || `任务 ${id}`, 120);
  const cleanNote = params.note ? redactL5PerceptionText(params.note, 240) : "";
  const dueDate =
    params.dueDate && isValidIsoDate(params.dueDate.trim()) ? params.dueDate.trim() : undefined;
  const parts =
    params.action === "create"
      ? [`教师创建待办任务《${cleanTitle}》`]
      : [isDone ? `教师已完成待办任务《${cleanTitle}》` : `教师更新任务《${cleanTitle}》状态为 ${stage}`];
  if (dueDate) parts.push(`截止日期：${dueDate}`);
  if (cleanNote) parts.push(`备注：${cleanNote}`);
  if (params.cloudSynced) parts.push("来源：云端同步工作区");
  const dedupeKey =
    params.action === "create"
      ? `task-create:${id}`
      : `task-stage:${id}:${stage}:${params.revision ?? 0}`;
  return {
    eventId: computeL5PerceptionEventId("task-life", dedupeKey),
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:task-board",
    channel: "admin_group",
    title: (isDone ? `任务已完成：${cleanTitle}` : `任务动态：${cleanTitle}`).slice(0, 200),
    content: redactL5PerceptionText(parts.join("，"), 800),
    ...(dueDate && !isDone ? { dueDate } : {}),
    ...(isDone ? { alreadyHandled: true } : {}),
  };
}

export function buildStudentEventPerceptionEvent(params: {
  eventId: string;
  action: "update_event" | "delete_event";
  topic?: string | null;
  observedOn?: string | null;
  revision?: number;
}): L5ExternalPerceptionEventInput | null {
  const eventId = String(params.eventId || "").trim();
  if (!eventId) return null;
  const topic = params.topic ? redactL5PerceptionText(params.topic, 80) : "课堂/学情记录";
  const observedOn =
    params.observedOn && isValidIsoDate(params.observedOn.trim()) ? params.observedOn.trim() : undefined;
  // Strictly de-identified metadata only (no free-text summary that might carry raw PII)
  const verb = params.action === "delete_event" ? "删除" : "更新";
  const parts = [`教师${verb}了 1 条学生成长记录`, `主题：${topic}`];
  if (observedOn) parts.push(`日期：${observedOn}`);
  return {
    eventId: computeL5PerceptionEventId(
      "stu-ev",
      `${eventId}:${params.action}:${params.revision ?? 0}`
    ),
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:student-events",
    channel: "admin_group",
    title: `学生成长记录${verb}：${topic}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("，"), 400),
  };
}

export function buildDingTalkAuthExpiredPerceptionEvent(params: {
  reason?: string;
  now?: Date;
} = {}): L5ExternalPerceptionEventInput {
  const now = params.now ?? new Date();
  const bj = new Date(now.getTime() + 8 * 3_600_000);
  // Deduplicate once per ISO week (YYYY-WW) so teacher gets a clean reminder without spam
  const startOfYear = new Date(Date.UTC(bj.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((bj.getTime() - startOfYear.getTime()) / 86_400_000 + startOfYear.getUTCDay() + 1) / 7);
  const weekKey = `${bj.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
  const cleanReason = params.reason ? redactL5PerceptionText(params.reason, 120) : "登录凭据已过期";
  return {
    eventId: computeL5PerceptionEventId("dt-auth", weekKey),
    source: "academic_portal_notice",
    receivedAt: now.toISOString(),
    sender: "desktop:dingtalk-auth",
    channel: "admin_group",
    title: "钉钉感知登录已失效，需重新授权",
    content: `钉钉 CLI 同步失败（${cleanReason}），请重新运行钉钉授权登录以恢复待办、日程与文档主动感知。`,
  };
}

const OFFLINE_QUEUE_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

function isExistingSymlinkOrNonDir(targetPath: string): boolean {
  try {
    const st = fs.lstatSync(targetPath);
    return st.isSymbolicLink() || !st.isDirectory();
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code !== "ENOENT";
  }
}

/**
 * Atomically spools unsent perception events as an immutable per-batch JSONL file inside
 * `perception-offline-spool/` using `O_CREAT | O_EXCL | O_NOFOLLOW` (`0o600`) + temp-file
 * rename. Because each batch lands in its own unique file, concurrent drains of
 * `perception-offline-queue.jsonl` by `scripts/edupi-local-perception-feeder.py` can fold
 * and unlink claimed spool files under `_offline_queue_lock` without ever discarding
 * concurrent Desktop writes.
 */
export function bufferL5PerceptionEventsOffline(
  events: ReadonlyArray<L5ExternalPerceptionEventInput>,
  spoolDir: string
): number {
  if (!spoolDir || !path.isAbsolute(spoolDir) || events.length === 0) return 0;
  const resolvedSpoolDir = path.resolve(spoolDir);
  const parentDir = path.dirname(resolvedSpoolDir);
  let fd: number | null = null;
  let tmpPath: string | null = null;
  try {
    if (isExistingSymlinkOrNonDir(parentDir) || isExistingSymlinkOrNonDir(resolvedSpoolDir)) {
      return 0;
    }
    fs.mkdirSync(resolvedSpoolDir, { recursive: true, mode: 0o700 });
    const parentStat = fs.lstatSync(parentDir);
    const dirStat = fs.lstatSync(resolvedSpoolDir);
    if (
      parentStat.isSymbolicLink() ||
      !parentStat.isDirectory() ||
      dirStat.isSymbolicLink() ||
      !dirStat.isDirectory()
    ) {
      return 0;
    }
    const nowIso = new Date().toISOString();
    const lines: string[] = [];
    for (const ev of events) {
      lines.push(
        JSON.stringify({
          ...ev,
          receivedAt: ev.receivedAt || nowIso,
        })
      );
    }
    const payload = `${lines.join("\n")}\n`;
    const stamp = String(Date.now()).padStart(14, "0");
    const rand = crypto.randomBytes(6).toString("hex");
    const baseName = `${stamp}-${process.pid}-${rand}.jsonl`;
    tmpPath = path.join(resolvedSpoolDir, `.tmp-${baseName}`);
    const finalPath = path.join(resolvedSpoolDir, baseName);
    fd = fs.openSync(
      tmpPath,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | OFFLINE_QUEUE_NOFOLLOW,
      0o600
    );
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) return 0;
    fs.writeSync(fd, payload, null, "utf8");
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, finalPath);
    tmpPath = null;
    return events.length;
  } catch {
    return 0;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    if (tmpPath !== null) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }
}

const DRAINING_SPOOL_DIRS = new Set<string>();
const MAX_DRAIN_SPOOL_FILES_PER_PASS = 32;
const MAX_DRAIN_SPOOL_FILE_BYTES = 1_200_000;
const DEFAULT_STALE_CLAIM_MS = 120_000;

/**
 * Atomically claims and replays buffered Desktop spool files (`perception-offline-spool/*.jsonl`)
 * into the live local L5 daemon. Each file is claimed via POSIX `renameSync` to a hidden
 * `.claiming-*` dotfile (which Python's feeder ignores), then unlinked only after HTTP 2xx,
 * or restored cleanly on failure so concurrent drains never lose events.
 */
export async function drainL5OfflinePerceptionSpool(options: {
  env?: Record<string, string | undefined>;
  target?: ActiveL5DaemonTarget | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  offlineSpoolDir?: string | null;
  triggerCruise?: boolean;
  maxFiles?: number;
  staleClaimMs?: number;
} = {}): Promise<{ drained: number; filesProcessed: number; remainingFiles: number }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  const spoolDir =
    options.offlineSpoolDir !== undefined
      ? options.offlineSpoolDir
      : getEduPiL5OfflineSpoolDir(env);
  if (!spoolDir || !path.isAbsolute(spoolDir)) {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  const target = options.target;
  if (!target?.baseUrl) {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  const resolvedSpoolDir = path.resolve(spoolDir);
  const parentDir = path.dirname(resolvedSpoolDir);
  try {
    const parentStat = fs.lstatSync(parentDir);
    const dirStat = fs.lstatSync(resolvedSpoolDir);
    if (
      parentStat.isSymbolicLink() ||
      !parentStat.isDirectory() ||
      dirStat.isSymbolicLink() ||
      !dirStat.isDirectory()
    ) {
      return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
    }
  } catch {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  if (DRAINING_SPOOL_DIRS.has(resolvedSpoolDir)) {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0 };
  }
  DRAINING_SPOOL_DIRS.add(resolvedSpoolDir);
  let drained = 0;
  let filesProcessed = 0;
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const maxFiles = Math.max(1, Math.min(64, options.maxFiles ?? MAX_DRAIN_SPOOL_FILES_PER_PASS));
  const staleClaimMs = Math.max(1_000, options.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
  };

  try {
    const entries = fs.readdirSync(resolvedSpoolDir).sort();
    const nowMs = Date.now();
    // Self-heal stale `.claiming-*.jsonl` files left behind by hard process termination
    for (const name of entries) {
      if (!name.startsWith(".claiming-") || !name.endsWith(".jsonl")) continue;
      const stalePath = path.join(resolvedSpoolDir, name);
      try {
        const st = fs.lstatSync(stalePath);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        if (nowMs - st.mtimeMs >= staleClaimMs) {
          const recoveredName = `${String(nowMs).padStart(14, "0")}-${process.pid}-${crypto.randomBytes(6).toString("hex")}.jsonl`;
          fs.renameSync(stalePath, path.join(resolvedSpoolDir, recoveredName));
        }
      } catch {
        // ignore concurrent recovery
      }
    }

    const visibleFiles = fs
      .readdirSync(resolvedSpoolDir)
      .filter((name) => !name.startsWith(".") && name.endsWith(".jsonl"))
      .sort()
      .slice(0, maxFiles);

    for (let fileIdx = 0; fileIdx < visibleFiles.length; fileIdx += 1) {
      const name = visibleFiles[fileIdx];
      const filePath = path.join(resolvedSpoolDir, name);
      try {
        const st = fs.lstatSync(filePath);
        if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_DRAIN_SPOOL_FILE_BYTES) {
          continue;
        }
      } catch {
        continue;
      }

      const claimName = `.claiming-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${name}`;
      const claimingPath = path.join(resolvedSpoolDir, claimName);
      try {
        fs.renameSync(filePath, claimingPath);
      } catch {
        // Another consumer (e.g. Python feeder) already claimed or removed this file
        continue;
      }

      const parsed: L5ExternalPerceptionEventInput[] = [];
      let fd: number | null = null;
      try {
        fd = fs.openSync(claimingPath, fs.constants.O_RDONLY | OFFLINE_QUEUE_NOFOLLOW);
        const fst = fs.fstatSync(fd);
        if (!fst.isFile() || fst.size > MAX_DRAIN_SPOOL_FILE_BYTES) {
          fs.closeSync(fd);
          fd = null;
          continue;
        }
        const raw = fs.readFileSync(fd, "utf8");
        fs.closeSync(fd);
        fd = null;
        for (const rawLine of raw.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const obj = JSON.parse(line) as L5ExternalPerceptionEventInput;
            if (obj && typeof obj === "object" && typeof obj.content === "string" && obj.content.trim()) {
              parsed.push(obj);
            }
          } catch {
            // skip malformed line
          }
        }
      } catch {
        if (fd !== null) {
          try {
            fs.closeSync(fd);
          } catch {
            // ignore
          }
        }
        try {
          fs.renameSync(claimingPath, filePath);
        } catch {
          // ignore
        }
        continue;
      }

      if (parsed.length === 0) {
        try {
          fs.unlinkSync(claimingPath);
        } catch {
          // ignore
        }
        filesProcessed += 1;
        continue;
      }

      let sentCount = 0;
      let failed = false;
      const isLastFile = fileIdx === visibleFiles.length - 1;
      for (let i = 0; i < parsed.length; i += MAX_BATCH_EVENTS) {
        const chunk = parsed.slice(i, i + MAX_BATCH_EVENTS);
        const isLastChunk = i + MAX_BATCH_EVENTS >= parsed.length;
        const payload =
          chunk.length === 1
            ? { event: chunk[0], triggerCruise: options.triggerCruise !== false && isLastFile && isLastChunk }
            : { events: chunk, triggerCruise: options.triggerCruise !== false && isLastFile && isLastChunk };
        try {
          const res = await fetchImpl(`${target.baseUrl}/perception/ingest`, {
            method: "POST",
            headers,
            redirect: "error",
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
            cache: "no-store",
          });
          if (res.ok) {
            sentCount += chunk.length;
            drained += chunk.length;
          } else {
            failed = true;
            break;
          }
        } catch {
          failed = true;
          break;
        }
      }

      if (!failed) {
        try {
          fs.unlinkSync(claimingPath);
        } catch {
          // ignore
        }
        filesProcessed += 1;
      } else {
        if (sentCount === 0) {
          try {
            fs.renameSync(claimingPath, filePath);
          } catch {
            if (bufferL5PerceptionEventsOffline(parsed, resolvedSpoolDir) > 0) {
              try {
                fs.unlinkSync(claimingPath);
              } catch {
                // ignore
              }
            }
          }
        } else {
          const unsent = parsed.slice(sentCount);
          if (bufferL5PerceptionEventsOffline(unsent, resolvedSpoolDir) > 0) {
            try {
              fs.unlinkSync(claimingPath);
            } catch {
              // ignore
            }
          }
        }
        break;
      }
    }

    const remainingFiles = fs
      .readdirSync(resolvedSpoolDir)
      .filter((name) => !name.startsWith(".") && name.endsWith(".jsonl")).length;
    return { drained, filesProcessed, remainingFiles };
  } catch {
    return { drained, filesProcessed, remainingFiles: 0 };
  } finally {
    DRAINING_SPOOL_DIRS.delete(resolvedSpoolDir);
  }
}

export async function emitL5PerceptionEvents(
  rawEvents: ReadonlyArray<L5ExternalPerceptionEventInput | null | undefined>,
  options: {
    env?: Record<string, string | undefined>;
    target?: ActiveL5DaemonTarget | null;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    triggerCruise?: boolean;
    offlineSpoolDir?: string | null;
    bufferOffline?: boolean;
  } = {}
): Promise<{ emitted: number; skipped: boolean; buffered?: number }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") {
    return { emitted: 0, skipped: true };
  }
  const events = rawEvents.filter(
    (ev): ev is L5ExternalPerceptionEventInput =>
      Boolean(ev && typeof ev.content === "string" && ev.content.trim().length > 0)
  );
  if (events.length === 0) {
    return { emitted: 0, skipped: true };
  }
  const resolvedSpoolDir =
    options.bufferOffline === false
      ? null
      : options.offlineSpoolDir !== undefined
        ? options.offlineSpoolDir
        : getEduPiL5OfflineSpoolDir(env);

  const tryBufferRemaining = (remaining: ReadonlyArray<L5ExternalPerceptionEventInput>): number => {
    if (!resolvedSpoolDir || remaining.length === 0) return 0;
    return bufferL5PerceptionEventsOffline(remaining, resolvedSpoolDir);
  };

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    const buffered = tryBufferRemaining(events);
    return buffered > 0 ? { emitted: 0, skipped: false, buffered } : { emitted: 0, skipped: true };
  }
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const target =
    options.target !== undefined
      ? options.target
      : await getActiveEduPiL5DaemonTarget(env, { awaitStartupMs: Math.min(timeoutMs, 500) });
  if (!target?.baseUrl) {
    const buffered = tryBufferRemaining(events);
    return buffered > 0 ? { emitted: 0, skipped: false, buffered } : { emitted: 0, skipped: true };
  }

  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
  };
  const triggerCruise = options.triggerCruise !== false;
  let emitted = 0;
  let buffered = 0;

  for (let i = 0; i < events.length; i += MAX_BATCH_EVENTS) {
    const chunk = events.slice(i, i + MAX_BATCH_EVENTS);
    const isLastChunk = i + MAX_BATCH_EVENTS >= events.length;
    const payload =
      chunk.length === 1
        ? { event: chunk[0], triggerCruise: triggerCruise && isLastChunk }
        : { events: chunk, triggerCruise: triggerCruise && isLastChunk };
    try {
      const res = await fetchImpl(`${target.baseUrl}/perception/ingest`, {
        method: "POST",
        headers,
        redirect: "error",
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (res.ok) {
        emitted += chunk.length;
      } else {
        buffered += tryBufferRemaining(chunk);
      }
    } catch {
      // Never propagate daemon connectivity errors to primary teacher routes; buffer unsent tail cleanly
      buffered += tryBufferRemaining(events.slice(i));
      return buffered > 0
        ? { emitted, skipped: emitted === 0 && buffered === 0, buffered }
        : { emitted, skipped: emitted === 0 };
    }
  }
  if (emitted > 0 && buffered === 0 && resolvedSpoolDir) {
    await drainL5OfflinePerceptionSpool({
      env,
      target,
      fetchImpl,
      timeoutMs,
      offlineSpoolDir: resolvedSpoolDir,
      triggerCruise: false,
    }).catch(() => {});
  }
  return buffered > 0
    ? { emitted, skipped: emitted === 0 && buffered === 0, buffered }
    : { emitted, skipped: false };
}

const EXPLICIT_PREF_DIRECTIVE_RE =
  /(?:以后|今后|之后|每次|记住|偏好|习惯|请不要|不要再|别再|别写|不要写|尽量|控制在|不超过|先.+再|统一用|一律)/u;
const SENSITIVE_PII_REJECT_RE =
  /(?:1[3-9]\d{9}|\b\d{17}[\dXx]\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|```|<script)/iu;

/**
 * Extracts explicit, de-identified teacher style/preference directives from main-chat
 * prompts, RSI distill turns, or Core teacher feedback without blocking primary routes.
 */
export function extractExplicitChatPreferenceCues(rawText: unknown): {
  category:
    | "global"
    | "parent_meeting_pack"
    | "admin_followup_table"
    | "exam_prep_review"
    | "lesson_prep"
    | "parent_dm_reply"
    | "weekly_class_brief";
  cues: string[];
} {
  const clean = redactL5PerceptionText(rawText, 600);
  if (!clean || clean.length < 6 || SENSITIVE_PII_REJECT_RE.test(clean)) {
    return { category: "global", cues: [] };
  }
  const sentences = clean
    .split(/[。！？!?\n;；]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && s.length <= 160 && EXPLICIT_PREF_DIRECTIVE_RE.test(s));
  if (sentences.length === 0) {
    return { category: "global", cues: [] };
  }
  let category:
    | "global"
    | "parent_meeting_pack"
    | "admin_followup_table"
    | "exam_prep_review"
    | "lesson_prep"
    | "parent_dm_reply"
    | "weekly_class_brief" = "global";
  if (/家长私信|一对一|回复家长|私聊家长/u.test(clean)) category = "parent_dm_reply";
  else if (/家长会|班情简报|1v1提纲|沟通提纲/u.test(clean)) category = "parent_meeting_pack";
  else if (/周报|家长群通知|每周总结/u.test(clean)) category = "weekly_class_brief";
  else if (/备课|教案|学案|讲评课|板书/u.test(clean)) category = "lesson_prep";
  else if (/考试|复习|小卷|测验|错题/u.test(clean)) category = "exam_prep_review";
  else if (/教务|帮扶表|追踪表|统计表|汇总/u.test(clean)) category = "admin_followup_table";

  return { category, cues: sentences.slice(0, 3) };
}

/**
 * Maps Morning Desk cloud status actions to local L5 implicit feedback decisions.
 * Returns `null` for neutral/non-decision actions (e.g. `downloaded`, `ready`, unknown)
 * so explicit skips (`skipped`) and tweak requests (`tweaking`) are never misclassified
 * as positive approvals.
 */
export function mapMorningDeskActionToL5FeedbackDecision(
  kind: "deliverable" | "alert" | "signal",
  statusAction: unknown
): "approve" | "modify" | "dismiss" | null {
  const normalized = typeof statusAction === "string" ? statusAction.trim().toLowerCase() : "";
  if (!normalized) return null;
  if (kind === "deliverable") {
    if (normalized === "skipped" || normalized === "dismissed" || normalized === "rejected") {
      return "dismiss";
    }
    if (normalized === "tweaking" || normalized === "modified") {
      return "modify";
    }
    if (
      normalized === "submitted" ||
      normalized === "accepted" ||
      normalized === "approved" ||
      normalized === "done" ||
      normalized === "used"
    ) {
      return "approve";
    }
    return null;
  }
  if (normalized === "dismissed" || normalized === "skipped") {
    return "dismiss";
  }
  if (normalized === "done" || normalized === "accepted" || normalized === "approved") {
    return "approve";
  }
  return null;
}

/**
 * Non-blocking loopback forwarder for implicit feedback / chat preference distillation.
 */
export async function emitL5ImplicitFeedback(
  payload: {
    source:
      | "inline_edit"
      | "chat_distill"
      | "rsi_mirror"
      | "teacher_feedback"
      | "morning_desk"
      | "continue_in_chat";
    category?: string;
    runId?: string;
    originalText?: string;
    editedText?: string;
    feedbackText?: string;
    decision?: "approve" | "modify" | "dismiss";
  },
  options: {
    env?: Record<string, string | undefined>;
    target?: ActiveL5DaemonTarget | null;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {}
): Promise<{ sent: boolean }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") {
    return { sent: false };
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return { sent: false };
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const target =
    options.target !== undefined
      ? options.target
      : await getActiveEduPiL5DaemonTarget(env, { awaitStartupMs: Math.min(timeoutMs, 400) });
  if (!target?.baseUrl) return { sent: false };

  try {
    const res = await fetchImpl(`${target.baseUrl}/feedback/implicit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
      },
      redirect: "error",
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    return { sent: res.ok };
  } catch {
    return { sent: false };
  }
}
