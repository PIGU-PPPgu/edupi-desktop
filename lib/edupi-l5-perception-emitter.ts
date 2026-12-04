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
import type { ClassroomRecord, GradeInput } from "./edupi-classroom-types";
import {
  getActiveEduPiL5DaemonTarget,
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

export async function emitL5PerceptionEvents(
  rawEvents: ReadonlyArray<L5ExternalPerceptionEventInput | null | undefined>,
  options: {
    env?: Record<string, string | undefined>;
    target?: ActiveL5DaemonTarget | null;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    triggerCruise?: boolean;
  } = {}
): Promise<{ emitted: number; skipped: boolean }> {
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
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { emitted: 0, skipped: true };
  }
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const target =
    options.target !== undefined
      ? options.target
      : await getActiveEduPiL5DaemonTarget(env, { awaitStartupMs: Math.min(timeoutMs, 500) });
  if (!target?.baseUrl) {
    return { emitted: 0, skipped: true };
  }

  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
  };
  const triggerCruise = options.triggerCruise !== false;
  let emitted = 0;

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
      }
    } catch {
      // Never propagate daemon connectivity errors to primary teacher routes
      return { emitted, skipped: emitted === 0 };
    }
  }
  return { emitted, skipped: false };
}
