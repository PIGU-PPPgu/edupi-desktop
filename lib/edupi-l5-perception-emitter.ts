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
import type { ClassroomRecord, DutyInput, GradeInput, SeatingInput } from "./edupi-classroom-types";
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
const SHANGHAI_OFFSET_MS = 8 * 3_600_000;
const WEEKDAY_CN_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 0,
  天: 0,
};

export interface ExtractL5DueDateOptions {
  /** Opt-in resolution of relative Chinese phrases ("今天/明天/后天/本周五/下周一"). Defaults to false for cloud-parser parity. */
  resolveRelative?: boolean;
  /** Optional YYYY-MM-DD reference date in Asia/Shanghai (defaults to today CST). */
  referenceYmd?: string;
}

function isValidIsoDate(candidate: string): boolean {
  if (!ISO_DATE_RE.test(candidate)) return false;
  const parsed = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === candidate;
}

function shanghaiTodayYmd(nowMs = Date.now()): string {
  return new Date(nowMs + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function shanghaiDateFromIsoOrFallback(iso: string | undefined, fallbackYmd?: string): string {
  if (iso) {
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
    const prefix = String(iso).slice(0, 10);
    if (isValidIsoDate(prefix)) return prefix;
  }
  return fallbackYmd && isValidIsoDate(fallbackYmd) ? fallbackYmd : shanghaiTodayYmd();
}

function addDaysYmd(baseYmd: string, deltaDays: number): string | undefined {
  if (!isValidIsoDate(baseYmd)) return undefined;
  const ms = Date.parse(`${baseYmd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return undefined;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function resolveMonthDayAgainstReference(month: number, day: number, refYmd: string): string | undefined {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  const refYear = Number(refYmd.slice(0, 4));
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const sameYear = `${refYear}-${mm}-${dd}`;
  const refMs = Date.parse(`${refYmd}T00:00:00Z`);
  if (isValidIsoDate(sameYear)) {
    const sameMs = Date.parse(`${sameYear}T00:00:00Z`);
    // If more than 60 days in the past (e.g. Dec notice mentioning Jan 5), roll to next year.
    if (refMs - sameMs > 60 * 86_400_000) {
      const nextYear = `${refYear + 1}-${mm}-${dd}`;
      if (isValidIsoDate(nextYear)) return nextYear;
    }
    return sameYear;
  }
  return undefined;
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

function resolveRelativePhrase(phrase: string, refYmd: string): string | undefined {
  if (/大后天/u.test(phrase)) return addDaysYmd(refYmd, 3);
  if (/后天/u.test(phrase)) return addDaysYmd(refYmd, 2);
  if (/明天|明日/u.test(phrase)) return addDaysYmd(refYmd, 1);
  if (/今天|今日|今晚|当天/u.test(phrase)) return refYmd;
  const wkMatch = phrase.match(/(?:(本|这|下)周?(?:周|星期)?|(?:周|星期))([一二三四五六日天])/u);
  if (wkMatch) {
    const scope = wkMatch[1] || "";
    const targetDow = WEEKDAY_CN_MAP[wkMatch[2]];
    if (targetDow !== undefined) {
      const refDow = new Date(`${refYmd}T00:00:00Z`).getUTCDay();
      const isoRef = refDow === 0 ? 7 : refDow;
      const isoTarget = targetDow === 0 ? 7 : targetDow;
      let delta = isoTarget - isoRef;
      if (scope === "下") delta += 7;
      else if (!scope && delta < 0) delta += 7;
      return addDaysYmd(refYmd, delta);
    }
  }
  return undefined;
}

export function extractL5DueDate(
  text: unknown,
  options: ExtractL5DueDateOptions = {}
): string | undefined {
  const raw = String(text ?? "").normalize("NFKC");
  if (!raw.trim()) return undefined;
  const refYmd =
    options.referenceYmd && isValidIsoDate(options.referenceYmd)
      ? options.referenceYmd
      : shanghaiTodayYmd();

  const isNegatedOrCanceled =
    /(?:(?:没有|无需|不用|不必|无)(?:需要|需)?(?:办理|提交|上交|交表|交作业|交|处理|安排|待办|事项|任务)|已取消.{0,8}(?:无需|不用|不必|不再)|(?:安排|通知|提交|交表|会议|考试).{0,4}已取消(?![，,。；;\s]*(?:改|调|延|顺延)))/u.test(
      raw
    );

  // Pass 1A (Highest priority): dates explicitly anchored to deadline/submission verbs across all formats
  // (evaluated BEFORE event anchors like "开会" so "2026年12月18日开会，12月20日前提交" -> "2026-12-20")
  const deadlineFullBefore = raw.match(
    /(?<!(?:\d|\d\.))(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|号)?\s*(?:之前|前|截止|截稿|上交|提交|报送|交表|交作业)/u
  );
  if (deadlineFullBefore) {
    const c = `${deadlineFullBefore[1]}-${String(Number(deadlineFullBefore[2])).padStart(2, "0")}-${String(Number(deadlineFullBefore[3])).padStart(2, "0")}`;
    return isValidIsoDate(c) ? c : undefined;
  }
  const deadlineFullAfter = raw.match(
    /(?:截止|截稿|之前|前提交|前上交|前完成|前报送|到期|提交|上交)[^0-9\n]{0,8}(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|号)?(?!(?:\d|\.\d))/u
  );
  if (deadlineFullAfter) {
    const c = `${deadlineFullAfter[1]}-${String(Number(deadlineFullAfter[2])).padStart(2, "0")}-${String(Number(deadlineFullAfter[3])).padStart(2, "0")}`;
    return isValidIsoDate(c) ? c : undefined;
  }
  const anchoredCnBefore = raw.match(
    /(?<![\d.年])(\d{1,2})月(\d{1,2})(?:日|号)\s*(?:之前|前|截止|截稿|上交|提交|报送|交表|交作业)/u
  );
  if (anchoredCnBefore) {
    return resolveMonthDayAgainstReference(Number(anchoredCnBefore[1]), Number(anchoredCnBefore[2]), refYmd);
  }
  const anchoredCnAfter = raw.match(
    /(?:截止|截稿|之前|前提交|前上交|前完成|前报送|到期)[^0-9\n]{0,8}(?<![\d年])(\d{1,2})月(\d{1,2})(?:日|号)/u
  );
  if (anchoredCnAfter) {
    return resolveMonthDayAgainstReference(Number(anchoredCnAfter[1]), Number(anchoredCnAfter[2]), refYmd);
  }
  const deadlineDotAfter = raw.match(
    /(?:截止|截稿|之前|前提交|前上交|前完成|前报送|到期)[^0-9\n]{0,6}(?<![\d/.-])(\d{1,2})[./](\d{1,2})(?![\d./分%])/u
  );
  if (deadlineDotAfter) {
    return resolveMonthDayAgainstReference(Number(deadlineDotAfter[1]), Number(deadlineDotAfter[2]), refYmd);
  }
  const deadlineDotBefore = raw.match(
    /(?<![vV\d./-])(\d{1,2})[./](\d{1,2})\s*(?:之前|前|截止|截稿|上交|提交|报送|交表|交作业)/u
  );
  if (deadlineDotBefore) {
    return resolveMonthDayAgainstReference(Number(deadlineDotBefore[1]), Number(deadlineDotBefore[2]), refYmd);
  }
  if (options.resolveRelative && !isNegatedOrCanceled) {
    const anchoredRel = raw.match(
      /(?<![上])((?:(?:下|本|这)?(?:周|星期))(?:周|星期)?[一二三四五六日天]|大后天|后天|明天|明日|今天|今日|今晚|当天)\s*(?:下班|晚上|上午|下午)?(?:之前|前|截止|截稿|交表|交作业|提交|上交|报送|交)/u
    );
    if (anchoredRel) {
      return resolveRelativePhrase(anchoredRel[1], refYmd);
    }
  }

  // Pass 1B: dates anchored to event verbs (meeting/exam/parent-meeting/open-class)
  const eventFullBefore = raw.match(
    /(?<!(?:\d|\d\.))(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|号)?\s*(?:开会|考试|测验|家长会|公开课)/u
  );
  if (eventFullBefore) {
    const c = `${eventFullBefore[1]}-${String(Number(eventFullBefore[2])).padStart(2, "0")}-${String(Number(eventFullBefore[3])).padStart(2, "0")}`;
    return isValidIsoDate(c) ? c : undefined;
  }
  const eventFullAfter = raw.match(
    /(?:开会|考试|测验|家长会|公开课)[^0-9\n]{0,8}(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|号)?(?!(?:\d|\.\d))/u
  );
  if (eventFullAfter) {
    const c = `${eventFullAfter[1]}-${String(Number(eventFullAfter[2])).padStart(2, "0")}-${String(Number(eventFullAfter[3])).padStart(2, "0")}`;
    return isValidIsoDate(c) ? c : undefined;
  }
  const eventDotAfter = raw.match(
    /(?:开会|考试|测验|家长会|公开课)[^0-9\n]{0,6}(?<![\d/.-])(\d{1,2})[./](\d{1,2})(?![\d./分%])/u
  );
  if (eventDotAfter) {
    return resolveMonthDayAgainstReference(Number(eventDotAfter[1]), Number(eventDotAfter[2]), refYmd);
  }
  const eventDotBefore = raw.match(
    /(?<![vV\d./-])(\d{1,2})[./](\d{1,2})\s*(?:开会|考试|测验|家长会|公开课)/u
  );
  if (eventDotBefore) {
    return resolveMonthDayAgainstReference(Number(eventDotBefore[1]), Number(eventDotBefore[2]), refYmd);
  }

  // Pass 2: Unanchored explicit dates — return only if unambiguous (single distinct date)
  const explicitDates = new Set<string>();
  const fullRe = /(?<!(?:\d|\d\.))(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|号)?(?!(?:\d|\.\d))/gu;
  let fm: RegExpExecArray | null;
  let sawInvalidExplicit = false;
  while ((fm = fullRe.exec(raw)) !== null) {
    const c = `${fm[1]}-${String(Number(fm[2])).padStart(2, "0")}-${String(Number(fm[3])).padStart(2, "0")}`;
    if (isValidIsoDate(c)) explicitDates.add(c);
    else sawInvalidExplicit = true;
  }
  const cnRe = /(?<![\d.年])(\d{1,2})月(\d{1,2})(?:日|号)/gu;
  let cm: RegExpExecArray | null;
  while ((cm = cnRe.exec(raw)) !== null) {
    const resolved = resolveMonthDayAgainstReference(Number(cm[1]), Number(cm[2]), refYmd);
    if (resolved) explicitDates.add(resolved);
    else sawInvalidExplicit = true;
  }
  if (explicitDates.size === 1) return [...explicitDates][0];
  if (explicitDates.size > 1 || sawInvalidExplicit) return undefined;

  // Pass 3: Unanchored relative Chinese deadlines (strictly opt-in; require action/schedule semantics
  // and exclude narrative/negated/completed remarks like "今天课堂表现很好，没有需办理的事项")
  if (!options.resolveRelative || isNegatedOrCanceled) return undefined;
  const scrubbed = raw.replace(/(?:今天|今日|昨天|昨日|刚才|刚刚)(?:收到|接到|看到|发现|得知|听闻|记录|登记|完成|表现|课堂)/gu, "");
  const relMatch = scrubbed.match(
    /(?<![上])((?:(?:下|本|这)?(?:周|星期))(?:周|星期)?[一二三四五六日天])(?=(?:前|截止|截稿|交|提交|上交|报送|开会|考|测|检查|汇报|下班|晚上|上午|下午|$|[\s，。；、]))/u
  );
  if (relMatch) {
    return resolveRelativePhrase(relMatch[1], refYmd);
  }
  const dayActionBefore = scrubbed.match(
    /(大后天|后天|明天|明日|今天|今日|今晚|当天)\s*(?:上午|下午|晚上|下班|放学|课前)?(?:前|之前|截止|截稿|提交|上交|交表|交作业|交齐|交|报送|开会|家长会|考试|测验|小测|公开课|检查|督导|汇报|完成|发)/u
  );
  if (dayActionBefore) {
    return resolveRelativePhrase(dayActionBefore[1], refYmd);
  }
  const dayActionAfter = scrubbed.match(
    /(?:截止|截稿|提交|上交|报送|开会|家长会|考试|测验|公开课)[^，。；\n]{0,6}(大后天|后天|明天|明日|今天|今日|今晚|当天)/u
  );
  if (dayActionAfter) {
    return resolveRelativePhrase(dayActionAfter[1], refYmd);
  }
  return undefined;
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
  const subjectStatSnippets: string[] = [];
  if (Array.isArray(record.result?.subjects)) {
    for (const st of record.result.subjects.slice(0, 4)) {
      const sName = redactL5PerceptionText(st?.name || "", 24);
      if (!sName) continue;
      const metrics: string[] = [];
      if (finiteNum(st.mean) !== null) metrics.push(`均分 ${Number(st.mean).toFixed(1)}`);
      if (finiteNum(st.median) !== null) metrics.push(`中位数 ${Number(st.median).toFixed(1)}`);
      if (finiteNum(st.pass_rate) !== null) {
        const pr = Number(st.pass_rate);
        metrics.push(`及格率 ${pr <= 1 ? (pr * 100).toFixed(1) : pr.toFixed(1)}%`);
      }
      if (finiteNum(st.excellent_rate) !== null) {
        const er = Number(st.excellent_rate);
        metrics.push(`优秀率 ${er <= 1 ? (er * 100).toFixed(1) : er.toFixed(1)}%`);
      }
      if (typeof st.missing === "number" && Number.isInteger(st.missing) && st.missing > 0) {
        metrics.push(`缺考 ${st.missing} 人`);
      }
      if (metrics.length > 0) {
        subjectStatSnippets.push(`${sName}（${metrics.join("、")}）`);
      }
    }
  }
  events.push({
    eventId: computeL5PerceptionEventId("grade-rec", `${record.id}:r${record.revision}:${action}`),
    source: "zhixue_score_alert",
    sender: "desktop:classroom-grades",
    channel: "admin_group",
    title: `${className}成绩${action === "publish" ? "已发布" : "已更新"}：${title}`.slice(0, 200),
    content: redactL5PerceptionText(
      `[班级成绩] ${className}「${title}」（${input.date || "近期"}，rev ${record.revision}）${subjectNames.length > 0 ? `科目：${subjectNames.join("、")}，` : ""}共 ${scoredCount} 条记录${subjectStatSnippets.length > 0 ? `；汇总：${subjectStatSnippets.join("；")}` : ""}。`,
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
  const dueDate = extractL5DueDate(content, {
    resolveRelative: true,
    referenceYmd: shanghaiDateFromIsoOrFallback(params.occurredAt),
  });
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

export function buildZhixueSyncIssuePerceptionEvent(params: {
  flowId: string;
  status: "needs_login" | "failed";
  className?: string;
  month?: string;
  error?: string;
  occurredAt?: string;
}): L5ExternalPerceptionEventInput | null {
  const flowId = String(params.flowId || "").trim();
  if (!flowId) return null;
  const className = redactL5PerceptionText(params.className || "当前班级", 60);
  const isAuth = params.status === "needs_login";
  const reason = redactL5PerceptionText(
    params.error || (isAuth ? "登录态已失效，需重新扫码" : "同步任务执行失败"),
    180
  );
  const parts = [
    isAuth
      ? `智学网登录态已失效（${className}），请重新扫码以恢复学情自动感知`
      : `智学网同步失败（${className}）：${reason}`,
  ];
  if (params.month) parts.push(`目标月份：${redactL5PerceptionText(params.month, 16)}`);
  // Use distinct operational source & sender so Core's deterministicScout NEVER counts
  // a login expiry or sync crash as a successful class grade sync!
  return {
    eventId: computeL5PerceptionEventId("zhixue-issue", `${flowId}:${params.status}`),
    source: "academic_portal_notice",
    receivedAt: params.occurredAt || new Date().toISOString(),
    sender: "desktop:zhixue-sync-alert",
    channel: "admin_group",
    title: (isAuth ? `智学网登录失效：${className}` : `智学网同步异常：${className}`).slice(0, 200),
    content: redactL5PerceptionText(parts.join("；"), 600),
  };
}

export function buildClassroomOpsPerceptionEvent(
  record: ClassroomRecord | undefined,
  action: "save" | "publish"
): L5ExternalPerceptionEventInput | null {
  if (!record || (record.domain !== "seating" && record.domain !== "duty")) return null;
  const verb = action === "publish" ? "已发布" : "已更新";
  if (record.domain === "seating") {
    const input = record.input as SeatingInput | undefined;
    if (!input) return null;
    const title = redactL5PerceptionText(input.title || "班级排座", 100);
    const className = redactL5PerceptionText(input.class_name || "当前班级", 60);
    const modeLabel = input.mode === "groups" ? "小组分组" : "座位表";
    const count = Array.isArray(input.student_ids) ? input.student_ids.length : 0;
    const groupCount = Array.isArray(record.result?.groups) ? record.result.groups.length : 0;
    const parts = [
      `[班务排座] ${className}「${title}」（${modeLabel}，rev ${record.revision}）${verb}`,
      count > 0 ? `覆盖 ${count} 人` : "",
      groupCount > 0 ? `共 ${groupCount} 组` : "",
    ].filter(Boolean);
    return {
      eventId: computeL5PerceptionEventId("cls-seat", `${record.id}:r${record.revision}:${action}`),
      source: "academic_portal_notice",
      receivedAt: record.updated_at || new Date().toISOString(),
      sender: "desktop:classroom-seating",
      channel: "admin_group",
      title: `${className}${modeLabel}${verb}：${title}`.slice(0, 200),
      content: redactL5PerceptionText(parts.join("，"), 600),
    };
  }
  const input = record.input as DutyInput | undefined;
  if (!input) return null;
  const title = redactL5PerceptionText(input.title || "班级值日表", 100);
  const className = redactL5PerceptionText(input.class_name || "当前班级", 60);
  const startDate = input.start_date && isValidIsoDate(input.start_date) ? input.start_date : undefined;
  const postsCount = Array.isArray(input.posts) ? input.posts.length : 0;
  const subsCount = Array.isArray(input.substitutions) ? input.substitutions.length : 0;
  const parts = [
    `[班务值日] ${className}「${title}」（rev ${record.revision}）${verb}`,
    startDate ? `起始日期 ${startDate}` : "",
    typeof input.days === "number" && input.days > 0 ? `周期 ${input.days} 天` : "",
    postsCount > 0 ? `${postsCount} 个岗位` : "",
    subsCount > 0 ? `含 ${subsCount} 条调班` : "",
  ].filter(Boolean);
  return {
    eventId: computeL5PerceptionEventId("cls-duty", `${record.id}:r${record.revision}:${action}`),
    source: "academic_portal_notice",
    receivedAt: record.updated_at || new Date().toISOString(),
    sender: "desktop:classroom-duty",
    channel: "admin_group",
    title: `${className}值日排班${verb}：${title}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("，"), 600),
  };
}

export function buildFamilyRecordPerceptionEvent(params: {
  factId: string;
  revision?: number;
  quality?: string | null;
  relationship?: string | null;
  observedOn?: string | null;
  note?: string | null;
  loggedAt?: string | null;
  status?: string | null;
}): L5ExternalPerceptionEventInput | null {
  const factId = String(params.factId || "").trim();
  if (!factId) return null;
  const qualityMap: Record<string, string> = {
    supportive: "配合",
    tense: "紧张需重点跟进",
    unknown: "待观察",
  };
  const qualityLabel = qualityMap[String(params.quality || "unknown")] || "已记录";
  const relation = params.relationship ? redactL5PerceptionText(params.relationship, 40) : "家长";
  const observedOn =
    params.observedOn && isValidIsoDate(params.observedOn.trim()) ? params.observedOn.trim() : undefined;
  const cleanNote = redactL5PerceptionText(params.note || "", 240);
  const parts = [
    `[家校沟通档案] 教师登记 1 条家校记录（对象：${relation}，状态：${qualityLabel}）`,
    observedOn ? `沟通日期：${observedOn}` : "",
    cleanNote ? `摘要：${cleanNote}` : "",
  ].filter(Boolean);
  // Logged communication records are historical teacher notes (not incoming unanswered parent DMs,
  // and initially pending_review — never promote into active parent_dm replies or unconfirmed dueDates).
  return {
    eventId: computeL5PerceptionEventId("fam-rec", factId),
    source: "academic_portal_notice",
    receivedAt: params.loggedAt || new Date().toISOString(),
    sender: "desktop:family-records",
    channel: "admin_group",
    title: `家校沟通档案（${qualityLabel}）`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("；"), 800),
    alreadyHandled: true,
  };
}

export function buildLessonReflectionPerceptionEvent(params: {
  action: string;
  status?: string | null;
  factId?: string | null;
  entityId?: string | null;
  classId?: string | null;
  subject?: string | null;
  date?: string | null;
  predicate?: string | null;
  decision?: string | null;
  rawText?: string | null;
  revision?: number;
}): L5ExternalPerceptionEventInput | null {
  const key = String(params.factId || params.entityId || "").trim();
  if (!key) return null;
  const action = String(params.action || "").trim();
  const status = String(params.status || "").trim().toLowerCase();
  const decision = String(params.decision || "").trim().toLowerCase();
  if (action === "register") return null;

  const isRejectedOrWithdrawn =
    decision === "reject" || decision === "withdraw" || status === "rejected" || status === "withdrawn";
  const isAccepted = decision === "accept" || status === "accepted";

  // Pending captures ("capture" / "contentCapture" before teacher acceptance) must NOT
  // trigger proactive L5 tasks; wait until teacher explicitly accepts or rejects/withdraws.
  if (!isAccepted && !isRejectedOrWithdrawn) {
    return null;
  }

  const classId = redactL5PerceptionText(params.classId || "当前班级", 40);
  const subject = redactL5PerceptionText(params.subject || "学科", 40);
  const dateStr = params.date && isValidIsoDate(params.date.trim()) ? params.date.trim() : "";
  // Use a STABLE eventId keyed only by reflection fact/entity identity so a subsequent
  // reject/withdraw replaces and invalidates any previously accepted reflection event!
  const stableEventId = computeL5PerceptionEventId("reflect", key);

  if (isRejectedOrWithdrawn) {
    return {
      eventId: stableEventId,
      source: "academic_portal_notice",
      receivedAt: new Date().toISOString(),
      sender: "desktop:lesson-reflection",
      channel: "admin_group",
      title: `课后教学反思已撤销：${classId}${subject}`.slice(0, 200),
      content: `[课后反思] ${classId}${subject}${dateStr ? `（${dateStr}）` : ""}的反思记录已被驳回或撤回，无需触发后续任务。`,
      alreadyHandled: true,
    };
  }

  const snippet = redactL5PerceptionText(params.rawText || "", 260);
  const parts = [
    `[课后反思] ${classId}${subject}${dateStr ? `（${dateStr}）` : ""}`,
    params.predicate ? `维度：${redactL5PerceptionText(params.predicate, 40)}` : "",
    "复核结论：已采纳",
    snippet ? `要点：${snippet}` : "已完成课后复盘登记",
  ].filter(Boolean);
  return {
    eventId: stableEventId,
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:lesson-reflection",
    channel: "admin_group",
    title: `课后教学反思：${classId}${subject}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("；"), 800),
  };
}

export function buildScheduleConflictResolvedPerceptionEvent(params: {
  conflictId: string;
  kind: "calendar" | "timetable";
  canonicalId?: string;
  decision: string;
}): L5ExternalPerceptionEventInput | null {
  const conflictId = String(params.conflictId || "").trim();
  if (!conflictId) return null;
  const decisionMap: Record<string, string> = {
    keep_existing: "保留原有安排",
    replace_with_candidate: "采用新日程替换",
    keep_both_distinct: "两条安排并行保留",
  };
  const kindLabel = params.kind === "timetable" ? "课表" : "校历日程";
  const decisionLabel = decisionMap[params.decision] || redactL5PerceptionText(params.decision, 40);
  return {
    eventId: computeL5PerceptionEventId("sched-conf", `${conflictId}:${params.decision}`),
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:schedule-conflicts",
    channel: "admin_group",
    title: `${kindLabel}冲突已处理：${decisionLabel}`.slice(0, 200),
    content: redactL5PerceptionText(
      `教师已处理${kindLabel}冲突（${conflictId}），决定：${decisionLabel}${params.canonicalId ? `（对象 ${redactL5PerceptionText(params.canonicalId, 60)}）` : ""}。`,
      600
    ),
  };
}

export function buildTeachingPriorityPerceptionEvent(params: {
  priorityId: string;
  action: "create" | "update" | "restore" | "delete";
  revision: number;
  subject?: string | null;
  className?: string | null;
  topic?: string | null;
  note?: string | null;
  status?: string | null;
}): L5ExternalPerceptionEventInput | null {
  const id = String(params.priorityId || "").trim();
  if (!id) return null;
  const isDeleted = params.action === "delete" || String(params.status || "").toLowerCase() === "deleted";
  const topic = redactL5PerceptionText(params.topic || "教学重点", 100);
  const subject = params.subject ? redactL5PerceptionText(params.subject, 32) : "";
  const className = params.className ? redactL5PerceptionText(params.className, 40) : "";
  const note = params.note ? redactL5PerceptionText(params.note, 220) : "";
  const status = isDeleted ? "deleted" : String(params.status || "active").toLowerCase();
  const isInactive = isDeleted || status !== "active";
  const verb =
    isDeleted
      ? "删除"
      : params.action === "create"
        ? "新增"
        : params.action === "restore"
          ? "恢复"
          : status === "completed"
            ? "完成"
            : status === "paused"
              ? "暂停"
              : "更新";
  const parts = isDeleted
    ? [`[教学重点] 教师已删除教学重点（${id}），不再作为当前有效重点`]
    : [
        `[教学重点] 教师${verb}教学重点「${topic}」`,
        className ? `班级：${className}` : "",
        subject ? `学科：${subject}` : "",
        status ? `状态：${status}` : "",
        note ? `说明：${note}` : "",
      ].filter(Boolean);
  // Teaching priorities are thematic foci (no canonical due_date in Core), so never fabricate
  // a calendar dueDate that could linger after pause/complete/delete; key stably by priorityId.
  return {
    eventId: computeL5PerceptionEventId("teach-prio", id),
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:teaching-priorities",
    channel: "admin_group",
    title: `教学重点${verb}：${topic}`.slice(0, 200),
    content: redactL5PerceptionText(parts.join("；"), 800),
    ...(isInactive ? { alreadyHandled: true } : {}),
  };
}

export function buildStudentRosterImportPerceptionEvent(params: {
  sourceName: string;
  studentCount: number;
  requestId?: string;
}): L5ExternalPerceptionEventInput | null {
  const count = Math.max(0, Math.round(params.studentCount || 0));
  if (count <= 0) return null;
  const safeName = redactL5PerceptionText(params.sourceName || "学生名单", 100);
  const key = params.requestId || `${safeName}:${count}:${shanghaiTodayYmd()}`;
  return {
    eventId: computeL5PerceptionEventId("roster-imp", key),
    source: "academic_portal_notice",
    receivedAt: new Date().toISOString(),
    sender: "desktop:student-roster",
    channel: "admin_group",
    title: `学生名单已导入（共 ${count} 人）`.slice(0, 200),
    content: redactL5PerceptionText(
      `教师已完成本地学生名单导入（来源：${safeName}，共 ${count} 名学生，仅同步人数元数据，不含学生明细 PII）。`,
      500
    ),
  };
}

export function buildWebIntelActivityPerceptionEvent(params: {
  action: "collect" | "review";
  itemId?: string;
  decision?: string;
  note?: string | null;
  result?: unknown;
}): L5ExternalPerceptionEventInput | null {
  const resObj = asRecord(params.result);
  if (resObj?.ok === false) return null;
  if (params.action === "review") {
    const decision = String(params.decision || "").trim().toLowerCase();
    if (!params.itemId || !["accept", "bookmark", "flag_outdated", "dismiss", "reject", "withdraw"].includes(decision)) {
      return null;
    }
    const stableEventId = computeL5PerceptionEventId("webintel-rev", params.itemId);
    const isInvalidated =
      decision === "flag_outdated" || decision === "dismiss" || decision === "reject" || decision === "withdraw";
    if (isInvalidated) {
      // Key stably on itemId & emit neutral alreadyHandled tombstone so outdated/dismissed intel
      // invalidates any prior accept/bookmark event and never triggers downstream tasks from old titles!
      return {
        eventId: stableEventId,
        source: "web_intel_alert",
        receivedAt: new Date().toISOString(),
        sender: "desktop:web-intel",
        channel: "admin_group",
        title: "教研情报已标记过期/撤销",
        content: `[教研情报] 教师已将该条教研情报（${redactL5PerceptionText(params.itemId, 64)}）标记为过期或撤销，无需触发后续任务。`,
        alreadyHandled: true,
      };
    }
    const itemObj = asRecord(resObj?.item);
    const itemTitle = redactL5PerceptionText(itemObj?.title || params.itemId, 120);
    const note = params.note ? redactL5PerceptionText(params.note, 220) : "";
    const verb = decision === "accept" ? "确认采信" : "收藏";
    return {
      eventId: stableEventId,
      source: "web_intel_alert",
      receivedAt: new Date().toISOString(),
      sender: "desktop:web-intel",
      channel: "admin_group",
      title: `教研情报${verb}：${itemTitle}`.slice(0, 200),
      content: redactL5PerceptionText(
        `教师${verb}教研情报「${itemTitle}」${note ? `；备注：${note}` : ""}`,
        600
      ),
    };
  }
  const items = Array.isArray(resObj?.items)
    ? resObj.items
    : Array.isArray(resObj?.collected_items)
      ? resObj.collected_items
      : [];
  const contextResults = Array.isArray(resObj?.context_results) ? resObj.context_results : [];
  const addedCount =
    typeof resObj?.added_count === "number"
      ? resObj.added_count
      : typeof resObj?.new_items_count === "number"
        ? resObj.new_items_count
        : typeof resObj?.collected_count === "number"
          ? resObj.collected_count
          : items.length;
  if (!Number.isFinite(addedCount) || addedCount <= 0) return null;
  const activeContextResults = contextResults.filter((entry) => {
    const rec = asRecord(entry);
    if (!rec) return false;
    const rawAdded = rec.added_count ?? rec.new_items_count ?? rec.added;
    return typeof rawAdded === "number" ? rawAdded > 0 : false;
  });
  const sourceEntries =
    items.length > 0
      ? items
      : activeContextResults.length > 0
        ? activeContextResults
        : contextResults.filter((entry) => {
            const rec = asRecord(entry);
            return rec != null && rec.added_count === undefined && rec.new_items_count === undefined && rec.added === undefined;
          });
  const topTitles = sourceEntries
    .slice(0, 3)
    .map((entry) => {
      const rec = asRecord(entry);
      return redactL5PerceptionText(rec?.title || rec?.topic || "", 60);
    })
    .filter(Boolean);
  const finishedAt = typeof resObj?.finished_at === "string" ? resObj.finished_at : "";
  return {
    eventId: computeL5PerceptionEventId(
      "webintel-col",
      `${finishedAt || shanghaiTodayYmd()}:${addedCount}:${topTitles.join("|")}`
    ),
    source: "web_intel_alert",
    receivedAt: finishedAt || new Date().toISOString(),
    sender: "desktop:web-intel",
    channel: "admin_group",
    title: `合规教研情报采集新增 ${addedCount} 条`.slice(0, 200),
    content: redactL5PerceptionText(
      `最新教研情报已入库共 ${addedCount} 条${topTitles.length > 0 ? `：${topTitles.join("；")}` : ""}。`,
      700
    ),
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

type PerceptionSpoolDrainResult = {
  drained: number;
  filesProcessed: number;
  remainingFiles: number;
  quarantined?: number;
};
const DRAINING_PERCEPTION_PROMISES = new Map<string, Promise<PerceptionSpoolDrainResult>>();
const DRAINING_FEEDBACK_PROMISES = new Map<string, Promise<{ drained: number; remainingFiles: number }>>();
const MAX_DRAIN_SPOOL_FILES_PER_PASS = 32;
const MAX_DRAIN_SPOOL_FILE_BYTES = 1_200_000;
const DEFAULT_STALE_CLAIM_MS = 120_000;
const FEEDBACK_OFFLINE_SPOOL_SUBDIR = "feedback-offline-spool";
const PERMANENT_HTTP_REJECT_STATUSES = new Set([400, 404, 413, 415, 422]);

function isPreDispatchNetworkError(err: unknown): boolean {
  const rec = asRecord(err);
  const cause = asRecord(rec?.cause);
  const code = String(cause?.code || rec?.code || "").toUpperCase();
  return code === "ECONNREFUSED" || code === "ENOENT" || code === "EHOSTUNREACH" || code === "ENETUNREACH";
}

function writeRejectedSidecarFile(
  resolvedSpoolDir: string,
  events: ReadonlyArray<L5ExternalPerceptionEventInput>,
  origName: string
): boolean {
  if (events.length === 0) return true;
  try {
    if (isExistingSymlinkOrNonDir(resolvedSpoolDir)) return false;
    const safeBase = path.basename(origName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "item";
    const sidecarPath = path.join(
      resolvedSpoolDir,
      `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeBase}.rejected`
    );
    const fd = fs.openSync(
      sidecarPath,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | OFFLINE_QUEUE_NOFOLLOW,
      0o600
    );
    try {
      fs.writeSync(fd, `${events.map((ev) => JSON.stringify(ev)).join("\n")}\n`, null, "utf8");
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch {
    return false;
  }
}

function quarantineSpoolFile(
  resolvedSpoolDir: string,
  srcPath: string,
  origName: string,
  reason: string
): boolean {
  const quarantineDir = path.join(resolvedSpoolDir, "quarantine");
  try {
    if (isExistingSymlinkOrNonDir(resolvedSpoolDir) || isExistingSymlinkOrNonDir(quarantineDir)) {
      return false;
    }
    fs.mkdirSync(quarantineDir, { recursive: true, mode: 0o700 });
    const qStat = fs.lstatSync(quarantineDir);
    if (qStat.isSymbolicLink() || !qStat.isDirectory()) return false;
    const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "rejected";
    const safeBase = path.basename(origName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 96) || "item.jsonl";
    const dstPath = path.join(
      quarantineDir,
      `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeReason}-${safeBase}`
    );
    fs.renameSync(srcPath, dstPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Atomically claims and replays buffered Desktop spool files (`perception-offline-spool/*.jsonl`)
 * into the live local L5 daemon. Each file is claimed via POSIX `renameSync` to a hidden
 * `.claiming-*` dotfile (which Python's feeder ignores), then unlinked only after HTTP 2xx.
 * Oversize (>1.2 MB) and permanent HTTP 4xx (400/404/413/415/422) poison-pill files are
 * isolated into `quarantine/` instead of causing head-of-line blocking; transient 5xx/401/403/408/429
 * and network errors restore cleanly for retry.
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
} = {}): Promise<{ drained: number; filesProcessed: number; remainingFiles: number; quarantined?: number }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
  }
  const spoolDir =
    options.offlineSpoolDir !== undefined
      ? options.offlineSpoolDir
      : getEduPiL5OfflineSpoolDir(env);
  if (!spoolDir || !path.isAbsolute(spoolDir)) {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
  }
  const target = options.target;
  if (!target?.baseUrl) {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
  }
  const resolvedSpoolDir = path.resolve(spoolDir);
  const parentDir = path.dirname(resolvedSpoolDir);
  // Also drain any buffered implicit-feedback items sitting in sibling `feedback-offline-spool/`
  void drainL5OfflineFeedbackSpool({
    env,
    target,
    fetchImpl,
    timeoutMs: options.timeoutMs,
    feedbackSpoolDir: path.join(parentDir, FEEDBACK_OFFLINE_SPOOL_SUBDIR),
  }).catch(() => {});

  try {
    const parentStat = fs.lstatSync(parentDir);
    const dirStat = fs.lstatSync(resolvedSpoolDir);
    if (
      parentStat.isSymbolicLink() ||
      !parentStat.isDirectory() ||
      dirStat.isSymbolicLink() ||
      !dirStat.isDirectory()
    ) {
      return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
    }
  } catch {
    return { drained: 0, filesProcessed: 0, remainingFiles: 0, quarantined: 0 };
  }
  const inFlight = DRAINING_PERCEPTION_PROMISES.get(resolvedSpoolDir);
  if (inFlight) {
    // Share the active drain Promise so concurrent live `emitL5PerceptionEvents()` calls WAIT
    // for older offline events to finish draining instead of racing ahead and getting overwritten!
    await inFlight;
    let remainingAfterWait = 0;
    try {
      remainingAfterWait = fs
        .readdirSync(resolvedSpoolDir)
        .filter((name) => !name.startsWith(".") && name.endsWith(".jsonl")).length;
    } catch {
      remainingAfterWait = 0;
    }
    return { drained: 0, filesProcessed: 0, remainingFiles: remainingAfterWait, quarantined: 0 };
  }
  let drained = 0;
  let filesProcessed = 0;
  let quarantined = 0;
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const maxFiles = Math.max(1, Math.min(64, options.maxFiles ?? MAX_DRAIN_SPOOL_FILES_PER_PASS));
  const staleClaimMs = Math.max(1_000, options.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
  };

  const runDrain = async (): Promise<PerceptionSpoolDrainResult> => {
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
        if (st.isSymbolicLink() || !st.isFile()) {
          continue;
        }
        if (st.size > MAX_DRAIN_SPOOL_FILE_BYTES) {
          if (quarantineSpoolFile(resolvedSpoolDir, filePath, name, "oversize")) {
            quarantined += 1;
          }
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
          if (quarantineSpoolFile(resolvedSpoolDir, claimingPath, name, "oversize")) {
            quarantined += 1;
          }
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
      let transientFailed = false;
      const rejectedEvents: L5ExternalPerceptionEventInput[] = [];
      const unsentEvents: L5ExternalPerceptionEventInput[] = [];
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
          } else if (PERMANENT_HTTP_REJECT_STATUSES.has(res.status)) {
            if (chunk.length === 1) {
              rejectedEvents.push(chunk[0]);
            } else {
              // Bisect/isolate invalid event(s) individually so valid events in the same chunk and subsequent chunks still deliver!
              for (let j = 0; j < chunk.length; j += 1) {
                const single = chunk[j];
                try {
                  const singleRes = await fetchImpl(`${target.baseUrl}/perception/ingest`, {
                    method: "POST",
                    headers,
                    redirect: "error",
                    body: JSON.stringify({
                      event: single,
                      // Allow every successfully delivered single fallback event to request a cruise
                      // (Core debounces consecutive cruise triggers) so a trailing invalid event
                      // never prevents earlier valid events in the same chunk from triggering cruise!
                      triggerCruise: options.triggerCruise !== false,
                    }),
                    signal: AbortSignal.timeout(timeoutMs),
                    cache: "no-store",
                  });
                  if (singleRes.ok) {
                    sentCount += 1;
                    drained += 1;
                  } else if (PERMANENT_HTTP_REJECT_STATUSES.has(singleRes.status)) {
                    rejectedEvents.push(single);
                  } else {
                    transientFailed = true;
                    unsentEvents.push(...chunk.slice(j), ...parsed.slice(i + MAX_BATCH_EVENTS));
                    break;
                  }
                } catch {
                  transientFailed = true;
                  unsentEvents.push(...chunk.slice(j), ...parsed.slice(i + MAX_BATCH_EVENTS));
                  break;
                }
              }
              if (transientFailed) break;
            }
          } else {
            transientFailed = true;
            unsentEvents.push(...parsed.slice(i));
            break;
          }
        } catch {
          transientFailed = true;
          unsentEvents.push(...parsed.slice(i));
          break;
        }
      }

      let rejectedPreserved = true;
      if (rejectedEvents.length > 0) {
        const qDir = path.join(resolvedSpoolDir, "quarantine");
        let quarantinedOk = false;
        try {
          if (!isExistingSymlinkOrNonDir(resolvedSpoolDir) && !isExistingSymlinkOrNonDir(qDir)) {
            fs.mkdirSync(qDir, { recursive: true, mode: 0o700 });
            const qFile = path.join(
              qDir,
              `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-http4xx-${path.basename(name)}`
            );
            const qfd = fs.openSync(
              qFile,
              fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | OFFLINE_QUEUE_NOFOLLOW,
              0o600
            );
            try {
              fs.writeSync(qfd, `${rejectedEvents.map((ev) => JSON.stringify(ev)).join("\n")}\n`, null, "utf8");
            } finally {
              fs.closeSync(qfd);
            }
            quarantinedOk = true;
            quarantined += 1;
          }
        } catch {
          // fallback below
        }
        if (!quarantinedOk && sentCount === 0 && !transientFailed) {
          if (quarantineSpoolFile(resolvedSpoolDir, claimingPath, name, "http4xx")) {
            quarantined += 1;
            continue;
          }
        }
        if (!quarantinedOk) {
          rejectedPreserved = false;
        }
      }

      if (!transientFailed) {
        if (!rejectedPreserved) {
          // Quarantine directory was unavailable: preserve rejected events in a non-blocking `.rejected`
          // sidecar file so ZERO rejected events are lost while subsequent valid spool files STILL deliver!
          if (writeRejectedSidecarFile(resolvedSpoolDir, rejectedEvents, name)) {
            quarantined += 1;
            try {
              fs.unlinkSync(claimingPath);
            } catch {
              // ignore
            }
            filesProcessed += 1;
            continue;
          }
          // Last-resort fallback if spool dir itself is read-only: keep rejected events intact without dropping
          if (sentCount === 0) {
            try {
              fs.renameSync(claimingPath, filePath);
            } catch {
              // ignore
            }
          }
          continue;
        }
        try {
          fs.unlinkSync(claimingPath);
        } catch {
          // ignore
        }
        filesProcessed += 1;
      } else {
        const remainingToSave = rejectedPreserved ? unsentEvents : [...rejectedEvents, ...unsentEvents];
        const rewriteRemainingInPlace = (eventsToSave: L5ExternalPerceptionEventInput[]): boolean => {
          if (eventsToSave.length === 0 || isExistingSymlinkOrNonDir(resolvedSpoolDir)) return false;
          const tailTmpPath = path.join(
            resolvedSpoolDir,
            `.tail-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`
          );
          const payload = `${eventsToSave.map((ev) => JSON.stringify(ev)).join("\n")}\n`;
          try {
            const fd = fs.openSync(
              tailTmpPath,
              fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0),
              0o600
            );
            try {
              fs.writeFileSync(fd, payload, "utf8");
            } finally {
              try {
                fs.closeSync(fd);
              } catch {
                // ignore
              }
            }
            // Restore the unsent tail atomically at the EXACT original `filePath` queue position
            // so newer queued spool files NEVER overtake this older tail on subsequent drains!
            fs.renameSync(tailTmpPath, filePath);
            try {
              fs.unlinkSync(claimingPath);
            } catch {
              // ignore
            }
            return true;
          } catch {
            try {
              fs.unlinkSync(tailTmpPath);
            } catch {
              // ignore
            }
            return false;
          }
        };
        if (sentCount === 0 && rejectedEvents.length === 0) {
          try {
            fs.renameSync(claimingPath, filePath);
          } catch {
            if (!rewriteRemainingInPlace(parsed) && bufferL5PerceptionEventsOffline(parsed, resolvedSpoolDir) > 0) {
              try {
                fs.unlinkSync(claimingPath);
              } catch {
                // ignore
              }
            }
          }
        } else if (remainingToSave.length > 0) {
          if (
            !rewriteRemainingInPlace(remainingToSave) &&
            bufferL5PerceptionEventsOffline(remainingToSave, resolvedSpoolDir) > 0
          ) {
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
    return { drained, filesProcessed, remainingFiles, quarantined };
  } catch {
    return { drained, filesProcessed, remainingFiles: 0, quarantined };
  }
  };
  const drainPromise = runDrain();
  DRAINING_PERCEPTION_PROMISES.set(resolvedSpoolDir, drainPromise);
  try {
    return await drainPromise;
  } finally {
    if (DRAINING_PERCEPTION_PROMISES.get(resolvedSpoolDir) === drainPromise) {
      DRAINING_PERCEPTION_PROMISES.delete(resolvedSpoolDir);
    }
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

  // Drain (or await in-flight drain of) any older offline spool backlog FIRST so older states
  // (e.g. active teaching priority) NEVER replay AFTER newer live transitions (e.g. paused/deleted)!
  // Pass `triggerCruise` through so newly delivered offline events still trigger cruise even if the
  // subsequent live event is deduplicated by Core (Core debounces duplicate cruise triggers).
  if (resolvedSpoolDir) {
    let hasQueuedOrActive = DRAINING_PERCEPTION_PROMISES.has(resolvedSpoolDir);
    if (!hasQueuedOrActive) {
      try {
        hasQueuedOrActive =
          !isExistingSymlinkOrNonDir(resolvedSpoolDir) &&
          fs.readdirSync(resolvedSpoolDir).some((n) => n.endsWith(".jsonl"));
      } catch {
        hasQueuedOrActive = false;
      }
    }
    if (hasQueuedOrActive) {
      const preDrain = await drainL5OfflinePerceptionSpool({
        env,
        target,
        fetchImpl,
        timeoutMs,
        offlineSpoolDir: resolvedSpoolDir,
        triggerCruise,
      }).catch(() => ({ drained: 0, filesProcessed: 0, remainingFiles: 1, quarantined: 0 }));
      if (preDrain.remainingFiles > 0) {
        // Backlog could not fully clear (transient failure): append newer live events AFTER backlog
        // to preserve strict chronological replay ordering!
        const buffered = tryBufferRemaining(events);
        return buffered > 0 ? { emitted: 0, skipped: false, buffered } : { emitted: 0, skipped: true };
      }
    }
  }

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

function resolveFeedbackSpoolDir(env: Record<string, string | undefined>): string | null {
  const percSpool = getEduPiL5OfflineSpoolDir(env);
  if (!percSpool) return null;
  return path.join(path.dirname(path.resolve(percSpool)), FEEDBACK_OFFLINE_SPOOL_SUBDIR);
}

export function bufferL5ImplicitFeedbackOffline(
  payload: Record<string, unknown>,
  feedbackSpoolDir: string
): boolean {
  if (!feedbackSpoolDir || !path.isAbsolute(feedbackSpoolDir)) return false;
  const resolvedDir = path.resolve(feedbackSpoolDir);
  const parentDir = path.dirname(resolvedDir);
  let fd: number | null = null;
  let tmpPath: string | null = null;
  try {
    if (isExistingSymlinkOrNonDir(parentDir) || isExistingSymlinkOrNonDir(resolvedDir)) return false;
    fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
    const dirStat = fs.lstatSync(resolvedDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
    const stamp = String(Date.now()).padStart(14, "0");
    const rand = crypto.randomBytes(6).toString("hex");
    const baseName = `${stamp}-${process.pid}-${rand}.json`;
    tmpPath = path.join(resolvedDir, `.tmp-${baseName}`);
    const finalPath = path.join(resolvedDir, baseName);
    fd = fs.openSync(
      tmpPath,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | OFFLINE_QUEUE_NOFOLLOW,
      0o600
    );
    fs.writeSync(fd, `${JSON.stringify(payload)}\n`, null, "utf8");
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, finalPath);
    tmpPath = null;
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    if (tmpPath !== null) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
  }
}

export async function drainL5OfflineFeedbackSpool(options: {
  env?: Record<string, string | undefined>;
  target?: ActiveL5DaemonTarget | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  feedbackSpoolDir?: string | null;
  staleClaimMs?: number;
} = {}): Promise<{ drained: number; remainingFiles: number }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") return { drained: 0, remainingFiles: 0 };
  const dir =
    options.feedbackSpoolDir !== undefined
      ? options.feedbackSpoolDir
      : resolveFeedbackSpoolDir(env);
  if (!dir || !path.isAbsolute(dir) || !options.target?.baseUrl) {
    return { drained: 0, remainingFiles: 0 };
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return { drained: 0, remainingFiles: 0 };
  const resolvedDir = path.resolve(dir);
  const parentDir = path.dirname(resolvedDir);
  try {
    const pSt = fs.lstatSync(parentDir);
    const dSt = fs.lstatSync(resolvedDir);
    if (pSt.isSymbolicLink() || !pSt.isDirectory() || dSt.isSymbolicLink() || !dSt.isDirectory()) {
      return { drained: 0, remainingFiles: 0 };
    }
  } catch {
    return { drained: 0, remainingFiles: 0 };
  }
  const fbTarget = options.target;
  const activeFbDrain = DRAINING_FEEDBACK_PROMISES.get(resolvedDir);
  if (activeFbDrain) return activeFbDrain;
  let drained = 0;
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const staleClaimMs = Math.max(1_000, options.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS);
  const runFbDrain = async (): Promise<{ drained: number; remainingFiles: number }> => {
  try {
    // Self-heal stale `.claiming-*.json` files left behind by process termination mid-drain
    const nowMs = Date.now();
    for (const name of fs.readdirSync(resolvedDir).sort()) {
      if (!name.startsWith(".claiming-") || !name.endsWith(".json")) continue;
      const stalePath = path.join(resolvedDir, name);
      try {
        const st = fs.lstatSync(stalePath);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        if (nowMs - st.mtimeMs >= staleClaimMs) {
          const recoveredName = `${String(nowMs).padStart(14, "0")}-${process.pid}-${crypto.randomBytes(6).toString("hex")}.json`;
          fs.renameSync(stalePath, path.join(resolvedDir, recoveredName));
        }
      } catch {
        // ignore concurrent recovery
      }
    }

    const files = fs
      .readdirSync(resolvedDir)
      .filter((n) => !n.startsWith(".") && n.endsWith(".json"))
      .sort()
      .slice(0, 24);
    for (const name of files) {
      const filePath = path.join(resolvedDir, name);
      const claimPath = path.join(resolvedDir, `.claiming-${process.pid}-${Date.now()}-${name}`);
      try {
        const st = fs.lstatSync(filePath);
        if (st.isSymbolicLink() || !st.isFile() || st.size > 128_000) {
          if (st.isFile() && st.size > 128_000) quarantineSpoolFile(resolvedDir, filePath, name, "oversize");
          continue;
        }
        fs.renameSync(filePath, claimPath);
      } catch {
        continue;
      }
      let raw = "";
      let fd: number | null = null;
      try {
        fd = fs.openSync(claimPath, fs.constants.O_RDONLY | OFFLINE_QUEUE_NOFOLLOW);
        raw = fs.readFileSync(fd, "utf8");
        fs.closeSync(fd);
        fd = null;
        JSON.parse(raw);
      } catch {
        if (fd !== null) {
          try { fs.closeSync(fd); } catch {}
        }
        quarantineSpoolFile(resolvedDir, claimPath, name, "malformed");
        continue;
      }
      try {
        const res = await fetchImpl(`${fbTarget.baseUrl}/feedback/implicit`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(fbTarget.authToken ? { "x-edupi-l5-token": fbTarget.authToken } : {}),
          },
          redirect: "error",
          body: raw,
          signal: AbortSignal.timeout(timeoutMs),
          cache: "no-store",
        });
        if (res.ok) {
          try { fs.unlinkSync(claimPath); } catch {}
          drained += 1;
        } else if (PERMANENT_HTTP_REJECT_STATUSES.has(res.status)) {
          quarantineSpoolFile(resolvedDir, claimPath, name, `http${res.status}`);
        } else {
          const daemonSupportsDedup = res.headers?.get?.("x-edupi-l5-idempotent-feedback") === "1";
          if (
            res.status === 401 ||
            res.status === 403 ||
            res.status === 429 ||
            res.status === 503 ||
            daemonSupportsDedup
          ) {
            try { fs.renameSync(claimPath, filePath); } catch {}
          } else {
            // Ambiguous 5xx from legacy Core without requestId dedupe: do not risk duplicate writes
            try { fs.unlinkSync(claimPath); } catch {}
          }
          break;
        }
      } catch (err) {
        // Only restore for retry when failure occurred BEFORE reaching the daemon (e.g. ECONNREFUSED);
        // uncertain post-send drops against legacy Core lacking requestId dedupe must NOT duplicate rows!
        if (isPreDispatchNetworkError(err)) {
          try { fs.renameSync(claimPath, filePath); } catch {}
        } else {
          try { fs.unlinkSync(claimPath); } catch {}
        }
        break;
      }
    }
    const remainingFiles = fs
      .readdirSync(resolvedDir)
      .filter((n) => !n.startsWith(".") && n.endsWith(".json")).length;
    return { drained, remainingFiles };
  } catch {
    return { drained, remainingFiles: 0 };
  }
  };
  const fbPromise = runFbDrain();
  DRAINING_FEEDBACK_PROMISES.set(resolvedDir, fbPromise);
  try {
    return await fbPromise;
  } finally {
    if (DRAINING_FEEDBACK_PROMISES.get(resolvedDir) === fbPromise) {
      DRAINING_FEEDBACK_PROMISES.delete(resolvedDir);
    }
  }
}

/**
 * Non-blocking loopback forwarder for implicit feedback / chat preference distillation.
 * Attaches a stable idempotent `requestId` shared across live & offline-spooled retries
 * so timeouts never duplicate episodic outcomes on the Core L5 daemon.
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
    requestId?: string;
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
    bufferOffline?: boolean;
    feedbackSpoolDir?: string | null;
  } = {}
): Promise<{ sent: boolean; buffered?: boolean }> {
  const env = options.env ?? process.env;
  if (env.EDUPI_L5_DISABLE_AUTO_PERCEPTION === "1") {
    return { sent: false };
  }
  const requestId =
    typeof payload.requestId === "string" && payload.requestId.trim()
      ? payload.requestId.trim().slice(0, 96)
      : crypto.randomUUID();
  const stampedPayload = { ...payload, requestId };
  const feedbackSpoolDir =
    options.bufferOffline === false
      ? null
      : options.feedbackSpoolDir !== undefined
        ? options.feedbackSpoolDir
        : resolveFeedbackSpoolDir(env);
  const tryBuffer = (): { sent: boolean; buffered?: boolean } => {
    if (!feedbackSpoolDir) return { sent: false };
    const ok = bufferL5ImplicitFeedbackOffline(stampedPayload as unknown as Record<string, unknown>, feedbackSpoolDir);
    return ok ? { sent: false, buffered: true } : { sent: false };
  };

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return tryBuffer();
  const timeoutMs = Math.max(200, Math.min(5_000, options.timeoutMs ?? DEFAULT_EMIT_TIMEOUT_MS));
  const target =
    options.target !== undefined
      ? options.target
      : await getActiveEduPiL5DaemonTarget(env, { awaitStartupMs: Math.min(timeoutMs, 400) });
  if (!target?.baseUrl) return tryBuffer();

  try {
    const res = await fetchImpl(`${target.baseUrl}/feedback/implicit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(target.authToken ? { "x-edupi-l5-token": target.authToken } : {}),
      },
      redirect: "error",
      body: JSON.stringify(stampedPayload),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (res.ok) {
      if (feedbackSpoolDir) {
        void drainL5OfflineFeedbackSpool({ env, target, fetchImpl, timeoutMs, feedbackSpoolDir }).catch(() => {});
      }
      return { sent: true };
    }
    // Only buffer on explicit pre-commit transient statuses (429/503), never on ambiguous 500/post-send errors
    // unless Core explicitly advertises requestId deduplication (`x-edupi-l5-idempotent-feedback: 1`).
    const daemonSupportsDedup = res.headers?.get?.("x-edupi-l5-idempotent-feedback") === "1";
    if (res.status === 429 || res.status === 503 || (daemonSupportsDedup && !PERMANENT_HTTP_REJECT_STATUSES.has(res.status))) {
      return tryBuffer();
    }
    return { sent: false };
  } catch (err) {
    // Only spool offline when connection failed BEFORE reaching the daemon (e.g. ECONNREFUSED);
    // never blindly replay uncertain post-send drops against legacy Core daemons lacking requestId dedupe!
    if (isPreDispatchNetworkError(err)) {
      return tryBuffer();
    }
    return { sent: false };
  }
}
