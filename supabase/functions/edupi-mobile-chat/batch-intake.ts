/**
 * M82-A: Deterministic Chinese Multi-Intent Homeroom Batch Intake Parser & Cloud Committer.
 *
 * Splits a single teacher utterance (typed or transcribed from voice_asr) into structured
 * homeroom items: student_event, points, duty_substitute, mentor_checkin, and task.
 *
 * Pure parsing helpers are runtime-agnostic (Deno Edge + Node 24 native TS stripping).
 * Guarantees:
 * - Zero fabricated students (only workspace student_profiles matches).
 * - Cross-class same-name students MUST be flagged for explicit teacher disambiguation.
 * - external_send is ALWAYS false (drafts are copy-only, never auto-sent).
 */

import {
  buildDefaultStudioFromRoster,
  makeStudioId,
  mutatePointsState,
  recordMentorCheckin,
  toggleDutySlot,
  type MentorPairGroup,
} from "./classroom-studios.ts";
import {
  addDaysIso,
  classifyEventPolarity,
  evaluateDocumentIntakeReflex,
  extractDeadlineIsoFromText,
  extractDeliverablesFromText,
  inferBehaviorTopic,
  persistReflexActionChainIfNeeded,
  runDutyReflexCloud,
  runMentorCheckinReflexCloud,
  runPointsReflexCloud,
  runStudentEventReflexCloud,
  shanghaiTodayIso,
  type IngestReflexResult,
} from "./ingest-reflex.ts";

export type BatchIntakeItemKind =
  | "student_event"
  | "points"
  | "duty_substitute"
  | "mentor_checkin"
  | "task";

export interface BatchRosterStudent {
  student_id: string;
  name: string;
  class_name: string | null;
}

export interface BatchDutySlotHint {
  class_name: string;
  slot_index: number;
  date: string;
  unit?: string;
  done?: boolean;
  note?: string;
}

export interface BatchAmbiguousStudent {
  name: string;
  candidates: Array<{
    student_id: string;
    name: string;
    class_name: string;
  }>;
}

export interface BatchIntakeDraftItem {
  id: string;
  kind: BatchIntakeItemKind;
  selected: boolean;
  source_clause: string;
  title: string;
  summary: string;
  class_name: string | null;
  confidence: "high" | "medium";
  needs_disambiguation: boolean;
  ambiguous_students?: BatchAmbiguousStudent[];
  warnings?: string[];
  // Kind-specific payload fields
  event_kind?: "learning" | "interaction";
  topic?: string | null;
  observed_on?: string;
  student_ids?: string[];
  student_names?: string[];
  points_scope?: "student" | "group";
  points_target?: string;
  points_delta?: number;
  points_reason?: string;
  duty_date?: string;
  duty_slot_index?: number | null;
  duty_done?: boolean | null;
  duty_absent_name?: string | null;
  duty_substitute_name?: string | null;
  duty_note?: string;
  duty_fallback_to_task?: boolean;
  mentor_group_id?: string | null;
  mentor_action?: "help" | "question" | "check_homework" | "missed";
  mentor_question_ref?: string | null;
  mentor_note?: string;
  task_title?: string;
  task_due_date?: string;
  task_due_time?: string | null;
  task_note?: string;
  task_deliverables?: string[];
  group_notice_draft?: string | null;
}

export interface BatchIntakeParseInput {
  text: string;
  roster: BatchRosterStudent[];
  defaultClassName?: string | null;
  nowIso?: string;
  groupNamesByClass?: Record<string, string[]>;
  dutySlots?: BatchDutySlotHint[];
  mentorEnabled?: boolean;
}

export interface BatchIntakeParseResult {
  ok: true;
  items: BatchIntakeDraftItem[];
  unparsed_clauses: string[];
  parser_mode: "deterministic" | "deterministic+llm";
  external_send: false;
}

export interface BatchIntakeCommitItemResult {
  id: string;
  kind: BatchIntakeItemKind;
  ok: boolean;
  skipped?: boolean;
  deduped?: boolean;
  code?: string;
  summary: string;
  error?: string;
  record_id?: string;
}

const WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  俩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const ACTION_VERBS_RE =
  /(?:讲话|说话|走神|睡觉|吵架|打闹|迟到|早退|旷课|请假|生病|发烧|缺勤|违纪|玩手机|抄作业|没交|未交|忘带|作业|表扬|积极|主动|讲题|进步|满分|优秀|帮扶|互助|加分|扣分|扣|奖|奖励|减|值日|打扫|扫地|替班|顶上|换|调班|提交|上交|报送|截稿|截止|汇总|通知|收齐|回收|交齐|交表|填表|填报|发群|开会|家长会|班会|记得|提醒|复查|谈话|联系家长|师徒|师傅|徒弟|查作业|提问|教务处|年级组|德育处|政教处|学校要求|学校通知)/u;

const LEARNING_CUES_RE =
  /(?:作业|默写|听写|背诵|考试|测验|小测|错题|订正|计算|几何|方程|函数|成绩|分数|进步|退步|退后|满分|及格|讲题|答对|举手|提问|预习|复习|笔记|试卷|卷子)/u;

const TASK_CUES_RE =
  /(?:提交|上交|报送|截稿|截止|汇总|收齐|回收|交齐|交表|填表|填报|发通知|发群|通知家长|教务处|年级组|德育处|政教处|学校要求|学校通知|班会|家长会|开会|记得|别忘|提醒我|联系家长|安排|准备|统计|核对|收集|上传|打印)/u;

const NOTICE_PARENTS_RE =
  /(?:各位家长|家长群|安全承诺书|回执|签字|体检|疫苗|报名表|研学|秋游|春游|运动会|征集|收费|缴费|告家长书|家长会|放假|接送)/u;

const DUTY_CUES_RE = /(?:值日|扫地|打扫|大扫除|倒垃圾|擦黑板|卫生)/u;

const MENTOR_CUES_RE = /(?:师徒|师傅|徒弟|结对|帮扶|查作业|帮.{1,4}讲题|问.{1,4}题)/u;

function fnv1aShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function normalizeIso(raw: string | null | undefined, fallback: string): string {
  const s = String(raw || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/u.test(s) ? s : fallback;
}

export function parseChineseSmallInt(raw: string): number | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^\d{1,3}$/u.test(s)) {
    const n = Number.parseInt(s, 10);
    return Number.isFinite(n) ? n : null;
  }
  if (s === "十") return 10;
  if (s.length === 1 && s in CN_DIGIT_MAP) return CN_DIGIT_MAP[s];
  const m = s.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/u);
  if (m) {
    const tens = m[1] ? CN_DIGIT_MAP[m[1]] : 1;
    const ones = m[2] ? CN_DIGIT_MAP[m[2]] : 0;
    return tens * 10 + ones;
  }
  return null;
}

function normalizeClassToken(raw: string): string {
  const s = raw.trim().replace(/\s+/gu, "");
  if (!s) return "";
  return s.endsWith("班") ? s : `${s}班`;
}

export function extractClassMention(
  clause: string,
  knownClasses: string[],
): string | null {
  const clean = clause.trim();
  if (!clean) return null;

  // 1) Exact known class names (longest first)
  const sortedKnown = [...knownClasses]
    .map((c) => c.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const kc of sortedKnown) {
    if (clean.includes(kc)) return kc;
    const bare = kc.replace(/班$/u, "");
    if (bare.length >= 2 && /^\d{3,4}$/u.test(bare)) {
      const re = new RegExp(`(?<!\\d)${bare}(?!\\d)`, "u");
      if (re.test(clean)) return kc;
    }
  }

  // 2) Patterns like 703班 / 七(3)班 / 七年级3班 / 初一3班 / 高二(1)班
  const gradeNum = clean.match(/(?<!\d)(\d{3,4})\s*班?/u);
  if (gradeNum) {
    const num = gradeNum[1];
    // Avoid matching time or years like 2026 or 1700
    const n = Number(num);
    if (n >= 101 && n <= 1299 && !(n >= 1900 && n <= 2099)) {
      const hit = sortedKnown.find((c) => c.startsWith(num));
      return hit || `${num}班`;
    }
  }
  const zhGrade = clean.match(
    /(?:[七八九一二三四五六]|初[一二三]|高[一二三])(?:年级)?[（(]?\s*(\d{1,2}|[一二三四五六七八九十]+)\s*[）)]?\s*班/u,
  );
  if (zhGrade) {
    const full = zhGrade[0].replace(/\s+/gu, "");
    const hit = sortedKnown.find((c) => c.includes(full) || full.includes(c));
    return hit || full;
  }
  const bareClass = clean.match(/(?:^|[^\d])(\d{1,2})\s*班/u);
  if (bareClass) {
    const num = bareClass[1];
    const hit = sortedKnown.filter((c) => c.endsWith(`${num}班`) || c.endsWith(`0${num}班`) || c.includes(`(${num})班`) || c.includes(`（${num}）班`));
    if (hit.length === 1) return hit[0];
    return `${num}班`;
  }
  return null;
}

export function extractColloquialDateIso(
  clause: string,
  nowIso: string,
): { iso: string; raw: string; timeLabel: string | null } | null {
  const timeMatch = clause.match(/(?<!\d)([01]?\d|2[0-3])\s*[:：点时]\s*([0-5]\d|半)?/u);
  let timeLabel: string | null = null;
  if (timeMatch) {
    const hh = String(Number(timeMatch[1])).padStart(2, "0");
    const mm = timeMatch[2] === "半" ? "30" : timeMatch[2] ? timeMatch[2] : "00";
    timeLabel = `${hh}:${mm}`;
  } else if (/下班前|放学前/u.test(clause)) {
    timeLabel = "17:30";
  } else if (/中午前/u.test(clause)) {
    timeLabel = "12:00";
  } else if (/今晚|晚上/u.test(clause)) {
    timeLabel = "20:00";
  }

  const base = extractDeadlineIsoFromText(clause, nowIso);
  if (base) return { ...base, timeLabel };

  // Bare weekday without 本/这/下 (e.g. "周五前", "星期三值日", "礼拜四交")
  const bareWk = clause.match(/(?:^|[^本这上下])(?:周|星期|礼拜)([一二三四五六日天])/u);
  if (bareWk) {
    const nowDt = new Date(`${nowIso}T00:00:00Z`);
    if (!Number.isNaN(nowDt.getTime())) {
      const curDay = nowDt.getUTCDay() === 0 ? 7 : nowDt.getUTCDay();
      const targetDay = WEEKDAY_MAP[bareWk[1]];
      let diff = targetDay - curDay;
      if (diff < 0) diff += 7;
      return {
        iso: addDaysIso(nowIso, diff),
        raw: `周${bareWk[1]}`,
        timeLabel,
      };
    }
  }

  if (/今天|今日|今晚|下班前|放学前|当天/u.test(clause)) {
    return { iso: nowIso, raw: "今天", timeLabel };
  }
  if (/大后天/u.test(clause)) {
    return { iso: addDaysIso(nowIso, 3), raw: "大后天", timeLabel };
  }
  if (/昨天|昨日/u.test(clause)) {
    return { iso: addDaysIso(nowIso, -1), raw: "昨天", timeLabel };
  }
  return null;
}

export function splitIntakeClauses(rawText: string): string[] {
  const normalized = String(rawText || "")
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+/gu, " ")
    .trim()
    .slice(0, 2000);
  if (!normalized) return [];

  const strongParts = normalized
    .split(/(?:\n+|[。！？!?;；]+)/u)
    .map((s) => s.replace(/^(?:\d+[.、)）]\s*|[-*•]\s*)/u, "").trim())
    .filter(Boolean);

  const out: string[] = [];
  for (const part of strongParts) {
    // Also split on explicit transition cues when preceded by comma or space
    const softTokens = part
      .split(/\s*(?:[，,]|(?:\s+(?:另外|还有|顺便|同时|然后)))\s*/u)
      .map((s) => s.replace(/^(?:另外|还有|顺便|同时|然后)[，,、\s]*/u, "").trim())
      .filter(Boolean);

    let buf = "";
    for (const tok of softTokens) {
      if (!buf) {
        buf = tok;
        continue;
      }
      const leftHasAction = ACTION_VERBS_RE.test(buf);
      const rightIsBareModifier =
        /^(?:各?(?:加|扣|减|奖|奖励)\s*(?:\d+|[一二两三四五六七八九十]+)\s*分|已?完成|已?交|谢谢|麻烦.*|明天交|周五交)$/u.test(
          tok,
        );
      const rightStartsNewSentence =
        ACTION_VERBS_RE.test(tok) &&
        !rightIsBareModifier &&
        (buf.length >= 6 || leftHasAction);

      if (leftHasAction && rightStartsNewSentence) {
        out.push(buf);
        buf = tok;
      } else {
        buf = `${buf}，${tok}`;
      }
    }
    if (buf) out.push(buf);
  }
  return out.filter((c) => c.length >= 2).slice(0, 20);
}

interface ResolvedStudents {
  resolved: BatchRosterStudent[];
  ambiguous: BatchAmbiguousStudent[];
  matchedNamesInOrder: Array<{ name: string; index: number }>;
  inferredClass: string | null;
}

function resolveStudentsInClause(
  clause: string,
  roster: BatchRosterStudent[],
  explicitClassInUtterance: string | null,
): ResolvedStudents {
  const byName = new Map<string, BatchRosterStudent[]>();
  for (const s of roster) {
    const nm = String(s.name || "").trim();
    if (nm.length < 2) continue;
    const list = byName.get(nm) || [];
    list.push({
      student_id: String(s.student_id || "").trim(),
      name: nm,
      class_name: s.class_name ? String(s.class_name).trim() : null,
    });
    byName.set(nm, list);
  }

  const uniqueNames = Array.from(byName.keys()).sort((a, b) => b.length - a.length);
  const occupied: Array<[number, number]> = [];
  const hits: Array<{ name: string; index: number }> = [];

  for (const nm of uniqueNames) {
    let start = 0;
    while (start < clause.length) {
      const idx = clause.indexOf(nm, start);
      if (idx === -1) break;
      const end = idx + nm.length;
      const overlaps = occupied.some(([a, b]) => idx < b && end > a);
      if (!overlaps) {
        occupied.push([idx, end]);
        hits.push({ name: nm, index: idx });
        break; // dedupe repeated mentions of same student inside one clause
      }
      start = idx + 1;
    }
  }

  hits.sort((a, b) => a.index - b.index);

  const resolved: BatchRosterStudent[] = [];
  const ambiguous: BatchAmbiguousStudent[] = [];
  const normExplicit = explicitClassInUtterance ? normalizeClassToken(explicitClassInUtterance) : null;

  for (const h of hits) {
    const candidates = byName.get(h.name) || [];
    if (candidates.length === 1) {
      resolved.push(candidates[0]);
      continue;
    }
    if (normExplicit) {
      const narrowed = candidates.filter(
        (c) => c.class_name && normalizeClassToken(c.class_name) === normExplicit,
      );
      if (narrowed.length === 1) {
        resolved.push(narrowed[0]);
        continue;
      }
    }
    // Check if another unambiguously resolved student in the same clause anchors the class
    const distinctClasses = Array.from(
      new Set(candidates.map((c) => c.class_name || "未分班")),
    );
    if (distinctClasses.length === 1) {
      resolved.push(candidates[0]);
      continue;
    }
    ambiguous.push({
      name: h.name,
      candidates: candidates.map((c) => ({
        student_id: c.student_id,
        name: c.name,
        class_name: c.class_name || "未分班",
      })),
    });
  }

  // Second pass: if clause has >=1 unambiguous student from a single class, do NOT auto-collapse
  // cross-class same-name unless explicit class was written in the utterance — keep explicit selection safe!
  const resolvedClasses = Array.from(
    new Set(resolved.map((s) => s.class_name).filter((c): c is string => Boolean(c))),
  );
  const inferredClass =
    explicitClassInUtterance || (resolvedClasses.length === 1 ? resolvedClasses[0] : null);

  return { resolved, ambiguous, matchedNamesInOrder: hits, inferredClass };
}

function extractPointsDelta(clause: string): {
  delta: number;
  rawMatch: string;
  isEach: boolean;
} | null {
  const m = clause.match(
    /(各|每人|分别|全组)?\s*(加|奖|奖励|扣|减|扣除|减去)\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*分/u,
  );
  if (m) {
    const mag = parseChineseSmallInt(m[3]);
    if (mag && mag >= 1 && mag <= 50) {
      const isNeg = /^(?:扣|减)/u.test(m[2]);
      return {
        delta: isNeg ? -mag : mag,
        rawMatch: m[0],
        isEach: Boolean(m[1] && /^(?:各|每人|分别)$/u.test(m[1])),
      };
    }
  }
  const signed = clause.match(/(各|每人)?\s*([+-])\s*(\d{1,2})\s*分/u);
  if (signed) {
    const mag = Number.parseInt(signed[3], 10);
    if (mag >= 1 && mag <= 50) {
      return {
        delta: signed[2] === "-" ? -mag : mag,
        rawMatch: signed[0],
        isEach: Boolean(signed[1]),
      };
    }
  }
  return null;
}

function extractGroupMention(clause: string, knownGroups: string[]): string | null {
  for (const g of knownGroups) {
    if (g && clause.includes(g)) return g;
  }
  const gm = clause.match(/第\s*(\d{1,2}|[一二三四五六七八九十]{1,2})\s*(?:小?组)/u);
  if (gm) {
    const num = parseChineseSmallInt(gm[1]);
    if (num && num >= 1 && num <= 20) {
      const hit = knownGroups.find(
        (g) => g.includes(String(num)) || g === `第${num}组` || g === `${num}组`,
      );
      return hit || `第${num}组`;
    }
  }
  const gm2 = clause.match(/(?<!\d)(\d{1,2})\s*组/u);
  if (gm2) {
    const num = Number(gm2[1]);
    if (num >= 1 && num <= 20) {
      const hit = knownGroups.find((g) => g.includes(String(num)));
      return hit || `第${num}组`;
    }
  }
  return null;
}

function cleanReasonFromClause(
  clause: string,
  studentNames: string[],
  rawPointsMatch?: string,
  classMention?: string | null,
): string {
  let s = clause;
  if (rawPointsMatch) s = s.replace(rawPointsMatch, "");
  if (classMention) {
    s = s.replace(classMention, "");
    const bare = classMention.replace(/班$/u, "");
    if (/^\d{3,4}$/u.test(bare)) s = s.replace(new RegExp(`(?<!\\d)${bare}(?!\\d)`, "gu"), "");
  }
  for (const nm of studentNames) {
    s = s.replaceAll(nm, "");
  }
  s = s
    .replace(/^(?:今天|今日|刚才|刚刚|这节课|上节课|上午|下午|早读|晚自习)?(?:第[一二三四五六七八九十\d]+节课?)?/u, "")
    .replace(/(?:给|帮|对|把|和|与|跟|还有|、|，|,|\s)+/gu, " ")
    .replace(/^(?:的|因为|因|由于|全组)\s*/u, "")
    .replace(/\s*(?:的|了|啊|呀|吧|呢)$/u, "")
    .trim();
  return s.slice(0, 60);
}

function stripStudentSummary(clause: string, rawPointsMatch?: string): string {
  let s = clause.trim();
  if (rawPointsMatch) {
    s = s.replace(rawPointsMatch, "").replace(/[，,、\s]+$/u, "").trim();
  }
  return (s || clause).slice(0, 140);
}

function extractTaskTitle(clause: string, deliverables: string[]): string {
  if (deliverables.length > 0) {
    const verb = /收齐|回收|交齐|收集/u.test(clause)
      ? "收齐"
      : /填报|填表|汇总|统计/u.test(clause)
        ? "汇总提交"
        : /打印/u.test(clause)
          ? "打印"
          : "提交";
    return `${verb}${deliverables.slice(0, 2).join("、")}`.slice(0, 60);
  }
  let s = clause
    .replace(/^(?:教务处|年级组|德育处|政教处|学校|主任|领导)(?:通知|要求|说|让|发来)?[：:\s]*/u, "")
    .replace(/^(?:记得|别忘了?|提醒我|麻烦|请)\s*/u, "")
    .replace(/(?:今天|今日|明天|明日|后天|大后天|(?:本|这|下)?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{1,2}月\d{1,2}[日号]))(?:\s*(?:上午|下午|晚上|中午|下班|放学|\d{1,2}[:：点]\d{0,2}))?\s*(?:之?前|截止)?\s*/gu, "")
    .trim();
  if (s.length < 4) s = clause.trim();
  return s.slice(0, 60);
}

export function parseBatchHomeroomIntake(input: BatchIntakeParseInput): BatchIntakeParseResult {
  const todayIso = normalizeIso(input.nowIso, shanghaiTodayIso());
  const roster = Array.isArray(input.roster) ? input.roster : [];
  const knownClasses = Array.from(
    new Set(
      [
        ...roster.map((s) => (s.class_name ? String(s.class_name).trim() : "")),
        input.defaultClassName ? String(input.defaultClassName).trim() : "",
      ].filter(Boolean),
    ),
  );
  const dutySlots = Array.isArray(input.dutySlots) ? input.dutySlots : [];
  const groupNamesByClass = input.groupNamesByClass || {};
  const clauses = splitIntakeClauses(input.text);

  const items: BatchIntakeDraftItem[] = [];
  const unparsed: string[] = [];
  let carriedClass: string | null = null;
  let seq = 0;
  const nextId = (kind: BatchIntakeItemKind, seed: string) => {
    seq += 1;
    return `bi_${seq}_${kind.slice(0, 3)}_${fnv1aShort(`${seq}:${seed}`)}`;
  };

  for (const clause of clauses) {
    if (items.length >= 20) break;
    const explicitClass = extractClassMention(clause, knownClasses);
    if (explicitClass) carriedClass = explicitClass;

    const studentMatch = resolveStudentsInClause(clause, roster, explicitClass || carriedClass);
    const hasStudents =
      studentMatch.resolved.length > 0 || studentMatch.ambiguous.length > 0;
    const allStudentNames = [
      ...studentMatch.resolved.map((s) => s.name),
      ...studentMatch.ambiguous.map((a) => a.name),
    ];
    const allStudentIds = studentMatch.resolved.map((s) => s.student_id);
    const effectiveClass =
      studentMatch.inferredClass ||
      explicitClass ||
      carriedClass ||
      (input.defaultClassName ? String(input.defaultClassName).trim() : null) ||
      (knownClasses.length === 1 ? knownClasses[0] : null);
    const knownGroups = effectiveClass && Array.isArray(groupNamesByClass[effectiveClass])
      ? groupNamesByClass[effectiveClass]
      : Object.values(groupNamesByClass).flat();

    const dateInfo = extractColloquialDateIso(clause, todayIso);
    const pointsInfo = extractPointsDelta(clause);
    const groupMention = extractGroupMention(clause, knownGroups);
    const hasDuty = DUTY_CUES_RE.test(clause);
    const hasLeaveOrSick = /(?:生病|发烧|感冒|请假|病假|事假|缺勤|没来)/u.test(clause);
    const hasMentor =
      MENTOR_CUES_RE.test(clause) && (input.mentorEnabled !== false || /师徒|师傅|徒弟|结对/u.test(clause));
    const deliverables = extractDeliverablesFromText(clause);
    const hasTask =
      TASK_CUES_RE.test(clause) || (deliverables.length > 0 && Boolean(dateInfo));

    let emittedForClause = 0;

    // 1) Duty substitute / completion / note
    if (hasDuty) {
      const targetDate = dateInfo?.iso || todayIso;
      const orderedHits = studentMatch.matchedNamesInOrder;
      let absentName: string | null = null;
      let subName: string | null = null;
      if (orderedHits.length >= 2) {
        const h0 = orderedHits[0];
        const h1 = orderedHits[1];
        const between = clause.slice(h0.index + h0.name.length, h1.index);
        if (/^\s*(?:来|去|帮|帮忙)?\s*(?:替|顶替|代|代替)\s*$/u.test(between)) {
          subName = h0.name;
          absentName = h1.name;
        } else {
          absentName = h0.name;
          subName = h1.name;
        }
      } else if (orderedHits.length === 1) {
        const h0 = orderedHits[0];
        const before = clause.slice(Math.max(0, h0.index - 4), h0.index);
        if (/(?:换|由|让|改由|改为)\s*$/u.test(before)) subName = h0.name;
        else absentName = h0.name;
      }

      const isDone = /(?:已完成|扫完了?|打扫完了?|做完了?|已值日)/u.test(clause) ? true : null;
      const matchedSlot = dutySlots.find(
        (sl) =>
          sl.date === targetDate &&
          (!effectiveClass || normalizeClassToken(sl.class_name) === normalizeClassToken(effectiveClass)),
      );

      const noteText =
        absentName && subName
          ? `${absentName}${hasLeaveOrSick ? "请假" : "调班"}，${subName}替班`
          : subName
            ? `${subName}替班值日`
            : absentName
              ? `${absentName}${hasLeaveOrSick ? "请假缺席值日" : "值日调整"}`
              : clause.slice(0, 60);

      const warnings: string[] = [];
      if (studentMatch.ambiguous.length > 0) {
        warnings.push(
          `「${studentMatch.ambiguous.map((a) => a.name).join("、")}」在多个班级存在，请先选择班级`,
        );
      }
      if (!matchedSlot) {
        warnings.push(`值日表未找到 ${targetDate} 对应槽位，确认后将自动转为待办提醒`);
      }

      // If student is sick/on leave, also emit a student_event for the absent student
      if (hasLeaveOrSick && absentName) {
        const absentResolved = studentMatch.resolved.filter((s) => s.name === absentName);
        const absentAmb = studentMatch.ambiguous.filter((a) => a.name === absentName);
        items.push({
          id: nextId("student_event", `${clause}:leave`),
          kind: "student_event",
          selected: true,
          source_clause: clause,
          title: `学生记录 · ${absentName}`,
          summary: `${absentName}${/发烧/u.test(clause) ? "发烧请假" : /生病/u.test(clause) ? "生病请假" : "请假"}`,
          class_name: absentResolved[0]?.class_name || effectiveClass,
          confidence: "high",
          needs_disambiguation: absentAmb.length > 0,
          ambiguous_students: absentAmb.length > 0 ? absentAmb : undefined,
          warnings:
            absentAmb.length > 0
              ? [`「${absentName}」在多个班级存在，请先选择班级`]
              : undefined,
          event_kind: "interaction",
          topic: "考勤请假",
          observed_on: todayIso,
          student_ids: absentResolved.map((s) => s.student_id),
          student_names: [absentName],
        });
        emittedForClause += 1;
      }

      items.push({
        id: nextId("duty_substitute", clause),
        kind: "duty_substitute",
        selected: true,
        source_clause: clause,
        title: absentName && subName ? `值日替班 · ${absentName} → ${subName}` : `值日记录 · ${targetDate.slice(5)}`,
        summary: `${targetDate}：${noteText}`,
        class_name: matchedSlot?.class_name || effectiveClass,
        confidence: matchedSlot ? "high" : "medium",
        needs_disambiguation: studentMatch.ambiguous.length > 0,
        ambiguous_students:
          studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
        warnings: warnings.length > 0 ? warnings : undefined,
        duty_date: targetDate,
        duty_slot_index: matchedSlot ? matchedSlot.slot_index : null,
        duty_done: isDone,
        duty_absent_name: absentName,
        duty_substitute_name: subName,
        duty_note: noteText,
        duty_fallback_to_task: !matchedSlot,
        student_ids: allStudentIds,
        student_names: allStudentNames,
      });
      emittedForClause += 1;
    }

    // 2) Mentor pair check-in
    if (hasMentor && hasStudents && !hasDuty) {
      const isMissed = /(?:没做|未做|未落实|没查|没问|偷懒|没帮)/u.test(clause);
      const isCheckHw = /查作业|检查作业|背诵|默写/u.test(clause);
      const isQuestion = /提问|问.{0,4}题|请教/u.test(clause);
      const mentorAction: "help" | "question" | "check_homework" | "missed" = isMissed
        ? "missed"
        : isCheckHw
          ? "check_homework"
          : isQuestion
            ? "question"
            : "help";
      const qRefMatch = clause.match(/第?\s*\d{1,3}\s*题/u);
      const actionLabel =
        mentorAction === "missed"
          ? "未落实"
          : mentorAction === "check_homework"
            ? "师傅查作业"
            : mentorAction === "question"
              ? "徒弟提问"
              : "师傅帮扶";
      items.push({
        id: nextId("mentor_checkin", clause),
        kind: "mentor_checkin",
        selected: true,
        source_clause: clause,
        title: `师徒打卡 · ${actionLabel}`,
        summary: `${allStudentNames.join("、")}：${clause.slice(0, 64)}`,
        class_name: effectiveClass,
        confidence: "medium",
        needs_disambiguation: studentMatch.ambiguous.length > 0,
        ambiguous_students:
          studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
        warnings:
          studentMatch.ambiguous.length > 0
            ? [`「${studentMatch.ambiguous.map((a) => a.name).join("、")}」在多个班级存在，请先选择班级`]
            : undefined,
        student_ids: allStudentIds,
        student_names: allStudentNames,
        mentor_action: mentorAction,
        mentor_question_ref: qRefMatch ? qRefMatch[0].replace(/\s+/gu, "") : null,
        mentor_note: clause.slice(0, 100),
      });
      emittedForClause += 1;
    }

    // 3) Points adjustment (group or students) + paired student observation when substantive
    if (pointsInfo && (hasStudents || groupMention)) {
      const reasonRaw = cleanReasonFromClause(
        clause,
        allStudentNames,
        pointsInfo.rawMatch,
        explicitClass,
      );
      const reason =
        reasonRaw || (pointsInfo.delta > 0 ? "课堂表现加分" : "纪律提醒扣分");
      const sign = pointsInfo.delta > 0 ? `+${pointsInfo.delta}` : String(pointsInfo.delta);

      if (hasStudents) {
        // Also emit a student_event when there is a meaningful behavior/learning reason
        if (reasonRaw.length >= 2 && !hasDuty && !hasMentor) {
          const eventKind: "learning" | "interaction" = LEARNING_CUES_RE.test(reasonRaw)
            ? "learning"
            : "interaction";
          const topic = inferBehaviorTopic(reasonRaw, null);
          items.push({
            id: nextId("student_event", clause),
            kind: "student_event",
            selected: true,
            source_clause: clause,
            title: `学生记录 · ${allStudentNames.join("、")}`,
            summary: stripStudentSummary(clause, pointsInfo.rawMatch),
            class_name: effectiveClass,
            confidence: "high",
            needs_disambiguation: studentMatch.ambiguous.length > 0,
            ambiguous_students:
              studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
            warnings:
              studentMatch.ambiguous.length > 0
                ? [`「${studentMatch.ambiguous.map((a) => a.name).join("、")}」在多个班级存在，请先选择班级`]
                : undefined,
            event_kind: eventKind,
            topic: topic === "general" ? null : topic,
            observed_on: dateInfo && /昨天|昨日/u.test(dateInfo.raw) ? dateInfo.iso : todayIso,
            student_ids: allStudentIds,
            student_names: allStudentNames,
          });
          emittedForClause += 1;
        }

        items.push({
          id: nextId("points", clause),
          kind: "points",
          selected: true,
          source_clause: clause,
          title: `积分 ${sign} · ${allStudentNames.join("、")}`,
          summary: `${pointsInfo.isEach && allStudentNames.length > 1 ? "每人" : ""}${sign} 分 · ${reason}`,
          class_name: effectiveClass,
          confidence: "high",
          needs_disambiguation: studentMatch.ambiguous.length > 0,
          ambiguous_students:
            studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
          warnings:
            studentMatch.ambiguous.length > 0
              ? [`「${studentMatch.ambiguous.map((a) => a.name).join("、")}」在多个班级存在，请先选择班级`]
              : !effectiveClass
                ? ["未识别到班级，请确认班级后再写入积分"]
                : undefined,
          points_scope: "student",
          points_target: allStudentNames[0],
          points_delta: pointsInfo.delta,
          points_reason: reason,
          student_ids: allStudentIds,
          student_names: allStudentNames,
        });
        emittedForClause += 1;
      } else if (groupMention) {
        items.push({
          id: nextId("points", `${clause}:grp`),
          kind: "points",
          selected: true,
          source_clause: clause,
          title: `小组积分 ${sign} · ${groupMention}`,
          summary: `${groupMention}全组 ${sign} 分 · ${reason}`,
          class_name: effectiveClass,
          confidence: "high",
          needs_disambiguation: false,
          warnings: !effectiveClass ? ["未识别到班级，请确认班级后再写入积分"] : undefined,
          points_scope: "group",
          points_target: groupMention,
          points_delta: pointsInfo.delta,
          points_reason: reason,
        });
        emittedForClause += 1;
      }
    } else if (hasStudents && !hasDuty && !hasMentor) {
      // Pure student observation (or student-specific followup task like "提醒我联系张三家长")
      const isPureReminder = /^(?:记得|别忘了?|提醒我|明天|周五|下午|晚上)?\s*(?:联系|打电话|找|约谈|跟进|复查)/u.test(
        clause,
      );
      if (isPureReminder) {
        const dueDate = dateInfo?.iso || addDaysIso(todayIso, 1);
        items.push({
          id: nextId("task", clause),
          kind: "task",
          selected: true,
          source_clause: clause,
          title: `待办 · ${extractTaskTitle(clause, deliverables)}`,
          summary: `截止 ${dueDate}${dateInfo?.timeLabel ? ` ${dateInfo.timeLabel}` : ""}`,
          class_name: effectiveClass,
          confidence: "high",
          needs_disambiguation: studentMatch.ambiguous.length > 0,
          ambiguous_students:
            studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
          task_title: extractTaskTitle(clause, deliverables),
          task_due_date: dueDate,
          task_due_time: dateInfo?.timeLabel || null,
          task_note: clause.slice(0, 200),
          student_ids: allStudentIds,
          student_names: allStudentNames,
        });
        emittedForClause += 1;
      } else {
        const eventKind: "learning" | "interaction" = LEARNING_CUES_RE.test(clause)
          ? "learning"
          : "interaction";
        const polarity = classifyEventPolarity(clause, null);
        const topic = inferBehaviorTopic(clause, null);
        items.push({
          id: nextId("student_event", clause),
          kind: "student_event",
          selected: true,
          source_clause: clause,
          title: `学生记录 · ${allStudentNames.join("、")}`,
          summary: clause.slice(0, 140),
          class_name: effectiveClass,
          confidence: polarity === "neutral" && !ACTION_VERBS_RE.test(clause) ? "medium" : "high",
          needs_disambiguation: studentMatch.ambiguous.length > 0,
          ambiguous_students:
            studentMatch.ambiguous.length > 0 ? studentMatch.ambiguous : undefined,
          warnings:
            studentMatch.ambiguous.length > 0
              ? [`「${studentMatch.ambiguous.map((a) => a.name).join("、")}」在多个班级存在，请先选择班级`]
              : undefined,
          event_kind: eventKind,
          topic: topic === "general" ? null : topic,
          observed_on: dateInfo && /昨天|昨日/u.test(dateInfo.raw) ? dateInfo.iso : todayIso,
          student_ids: allStudentIds,
          student_names: allStudentNames,
        });
        emittedForClause += 1;
      }
    }

    // 4) Notice / deadline task
    if (hasTask && emittedForClause === 0) {
      const dueDate = dateInfo?.iso || addDaysIso(todayIso, 2);
      const taskTitle = extractTaskTitle(clause, deliverables);
      const delivText = deliverables.length > 0 ? deliverables.join("、") : "";
      const needsParentNotice = NOTICE_PARENTS_RE.test(clause);
      const groupDraft = needsParentNotice
        ? `各位家长好，接学校通知，请于 ${dateInfo ? dateInfo.raw : dueDate}${dateInfo?.timeLabel ? ` ${dateInfo.timeLabel}` : ""} 前配合完成${delivText ? `并上交「${delivText}」` : `：${taskTitle}`}。如有疑问请随时私信联系，谢谢配合。`
        : null;
      items.push({
        id: nextId("task", clause),
        kind: "task",
        selected: true,
        source_clause: clause,
        title: `待办 · ${taskTitle}`,
        summary: `截止 ${dueDate}${dateInfo?.timeLabel ? ` ${dateInfo.timeLabel}` : ""}${delivText ? ` · 需交：${delivText}` : ""}`,
        class_name: effectiveClass,
        confidence: dateInfo || deliverables.length > 0 ? "high" : "medium",
        needs_disambiguation: false,
        task_title: taskTitle,
        task_due_date: dueDate,
        task_due_time: dateInfo?.timeLabel || null,
        task_note: clause.slice(0, 260),
        task_deliverables: deliverables.length > 0 ? deliverables : undefined,
        group_notice_draft: groupDraft,
      });
      emittedForClause += 1;
    }

    if (emittedForClause === 0) {
      unparsed.push(clause);
    }
  }

  return {
    ok: true,
    items: items.slice(0, 20),
    unparsed_clauses: unparsed,
    parser_mode: "deterministic",
    external_send: false,
  };
}

export async function enrichBatchIntakeWithLlmFallback(params: {
  baseResult: BatchIntakeParseResult;
  roster: BatchRosterStudent[];
  defaultClassName?: string | null;
  nowIso: string;
  cloudCfg: { baseUrl: string; apiKey: string; modelId: string } | null;
}): Promise<BatchIntakeParseResult> {
  const { baseResult, roster, defaultClassName, nowIso, cloudCfg } = params;
  if (!cloudCfg?.apiKey) return baseResult;
  const targets = baseResult.unparsed_clauses.filter((c) => c.length >= 6);
  if (targets.length === 0) return baseResult;

  const knownClasses = Array.from(
    new Set(roster.map((s) => s.class_name || "").filter(Boolean)),
  ).slice(0, 12);
  const sysPrompt =
    "你是班主任速记结构化助手。仅把输入的未识别中文短句拆成 JSON 数组（不要 Markdown 围栏），每项格式：" +
    '{"kind":"student_event"|"points"|"task","clause":"原句","class_name":null|string,"student_names":string[],"summary":string,"points_delta":number|null,"task_title":string|null,"task_due_date":"YYYY-MM-DD"|null}。' +
    "严禁编造原句里没有的学生姓名；纯闲聊返回 []。";
  const userPrompt = `今天是 ${nowIso}。可选班级：${knownClasses.join("、") || "未提供"}。\n待拆短句：\n${targets.map((c, i) => `${i + 1}. ${c}`).join("\n")}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14_000);
    try {
      const body: Record<string, unknown> = {
        model: cloudCfg.modelId,
        temperature: 0.1,
        max_tokens: 800,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: userPrompt },
        ],
      };
      if (/deepseek/iu.test(`${cloudCfg.modelId} ${cloudCfg.baseUrl}`)) {
        body.thinking = { type: "disabled" };
      } else if (/qwen|dashscope/iu.test(`${cloudCfg.modelId} ${cloudCfg.baseUrl}`)) {
        body.enable_thinking = false;
      }
      const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cloudCfg.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!resp.ok) return baseResult;
      const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const raw = String(data?.choices?.[0]?.message?.content || "")
        .replace(/^```(?:json)?\s*/iu, "")
        .replace(/\s*```$/u, "")
        .trim();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) return baseResult;

      const added: BatchIntakeDraftItem[] = [];
      const consumed = new Set<string>();
      for (const entry of parsed.slice(0, 6)) {
        if (!entry || typeof entry !== "object") continue;
        const obj = entry as Record<string, unknown>;
        const clause = String(obj.clause || "").trim() || targets[0];
        const kind = String(obj.kind || "");
        const explicitClass =
          typeof obj.class_name === "string" && obj.class_name.trim()
            ? obj.class_name.trim()
            : extractClassMention(clause, knownClasses);
        // Always ground student names strictly against real workspace roster!
        const rosterRes = resolveStudentsInClause(
          `${clause} ${Array.isArray(obj.student_names) ? obj.student_names.join(" ") : ""}`,
          roster,
          explicitClass,
        );
        const effClass = rosterRes.inferredClass || explicitClass || defaultClassName || null;
        const allNames = [
          ...rosterRes.resolved.map((s) => s.name),
          ...rosterRes.ambiguous.map((a) => a.name),
        ];
        if (kind === "task") {
          const title = String(obj.task_title || obj.summary || clause).trim().slice(0, 60);
          const due = normalizeIso(String(obj.task_due_date || ""), addDaysIso(nowIso, 2));
          if (!title) continue;
          added.push({
            id: `bi_llm_tsk_${fnv1aShort(`${clause}:${added.length}`)}`,
            kind: "task",
            selected: true,
            source_clause: clause,
            title: `待办 · ${title}`,
            summary: `截止 ${due}`,
            class_name: effClass,
            confidence: "medium",
            needs_disambiguation: false,
            task_title: title,
            task_due_date: due,
            task_note: clause.slice(0, 200),
          });
          consumed.add(clause);
        } else if (kind === "student_event" && allNames.length > 0) {
          const sum = String(obj.summary || clause).trim().slice(0, 140);
          added.push({
            id: `bi_llm_evt_${fnv1aShort(`${clause}:${added.length}`)}`,
            kind: "student_event",
            selected: true,
            source_clause: clause,
            title: `学生记录 · ${allNames.join("、")}`,
            summary: sum,
            class_name: effClass,
            confidence: "medium",
            needs_disambiguation: rosterRes.ambiguous.length > 0,
            ambiguous_students: rosterRes.ambiguous.length > 0 ? rosterRes.ambiguous : undefined,
            event_kind: LEARNING_CUES_RE.test(sum) ? "learning" : "interaction",
            observed_on: nowIso,
            student_ids: rosterRes.resolved.map((s) => s.student_id),
            student_names: allNames,
          });
          consumed.add(clause);
        } else if (kind === "points" && allNames.length > 0) {
          const delta = Math.round(Number(obj.points_delta || 0));
          if (!delta || Math.abs(delta) > 50) continue;
          const reason = String(obj.summary || clause).trim().slice(0, 60);
          added.push({
            id: `bi_llm_pts_${fnv1aShort(`${clause}:${added.length}`)}`,
            kind: "points",
            selected: true,
            source_clause: clause,
            title: `积分 ${delta > 0 ? `+${delta}` : delta} · ${allNames.join("、")}`,
            summary: `${delta > 0 ? `+${delta}` : delta} 分 · ${reason}`,
            class_name: effClass,
            confidence: "medium",
            needs_disambiguation: rosterRes.ambiguous.length > 0,
            ambiguous_students: rosterRes.ambiguous.length > 0 ? rosterRes.ambiguous : undefined,
            points_scope: "student",
            points_target: allNames[0],
            points_delta: delta,
            points_reason: reason,
            student_ids: rosterRes.resolved.map((s) => s.student_id),
            student_names: allNames,
          });
          consumed.add(clause);
        }
      }

      if (added.length === 0) return baseResult;
      return {
        ok: true,
        items: [...baseResult.items, ...added].slice(0, 20),
        unparsed_clauses: baseResult.unparsed_clauses.filter((c) => !consumed.has(c)),
        parser_mode: "deterministic+llm",
        external_send: false,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return baseResult;
  }
}

// ============================================================================
// Cloud Persistence (service_role adminDb, strict workspaceId scoping)
// ============================================================================

// deno-lint-ignore no-explicit-any
type AdminDbLike = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function ensureAndMutateStudio(params: {
  adminDb: AdminDbLike;
  workspaceId: string;
  userId: string;
  className: string;
  kind: "points" | "duty" | "mentor_pair";
  roster: BatchRosterStudent[];
  mutator: (state: Record<string, unknown>) => Record<string, unknown>;
}): Promise<{ studioId: string; revision: number; nextState: Record<string, unknown> }> {
  const { adminDb, workspaceId, userId, className, kind, roster, mutator } = params;
  const nowIso = new Date().toISOString();
  const { data: existing, error: readErr } = await adminDb
    .from("classroom_studios")
    .select("studio_id,revision,state_json")
    .eq("workspace_id", workspaceId)
    .eq("class_name", className)
    .eq("kind", kind)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);

  if (!existing) {
    const classNames = roster
      .filter((s) => s.class_name && normalizeClassToken(s.class_name) === normalizeClassToken(className))
      .map((s) => s.name);
    const seedNames = classNames.length > 0 ? classNames : roster.map((s) => s.name);
    const defaultState = buildDefaultStudioFromRoster(className, kind, seedNames);
    const nextState = mutator(defaultState);
    const studioId = makeStudioId(className, kind);
    const { error: insErr } = await adminDb.from("classroom_studios").insert({
      workspace_id: workspaceId,
      studio_id: studioId,
      class_name: className,
      kind,
      schema_version: 1,
      revision: 1,
      source: "batch_intake",
      state_json: nextState,
      updated_by: userId,
      updated_at: nowIso,
    });
    if (insErr) throw new Error(insErr.message);
    return { studioId, revision: 1, nextState };
  }

  const nextState = mutator((existing.state_json || {}) as Record<string, unknown>);
  const nextRev = Number(existing.revision || 1) + 1;
  const { data: updated, error: updErr } = await adminDb
    .from("classroom_studios")
    .update({
      revision: nextRev,
      state_json: nextState,
      updated_by: userId,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("studio_id", existing.studio_id)
    .eq("revision", existing.revision)
    .select("studio_id,revision")
    .maybeSingle();
  if (updErr) throw new Error(updErr.message);
  if (!updated) throw new Error("并发更新冲突，请重试");
  return { studioId: updated.studio_id, revision: updated.revision, nextState };
}

export async function commitBatchHomeroomIntakeCloud(params: {
  adminDb: AdminDbLike;
  workspaceId: string;
  userId: string;
  items: BatchIntakeDraftItem[];
  idempotencyKey?: string | null;
}): Promise<{
  ok: true;
  results: BatchIntakeCommitItemResult[];
  committed_count: number;
  failed_count: number;
  reflexes: IngestReflexResult[];
  external_send: false;
}> {
  const { adminDb, workspaceId, userId } = params;
  const rawItems = Array.isArray(params.items) ? params.items.slice(0, 20) : [];
  const todayIso = shanghaiTodayIso();
  const nowIso = new Date().toISOString();
  const idemPrefix = String(params.idempotencyKey || "").trim().slice(0, 64);

  const { data: rosterRows } = await adminDb
    .from("student_profiles")
    .select("student_id,name,class_name")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .limit(400);
  const roster: BatchRosterStudent[] = Array.isArray(rosterRows)
    ? (rosterRows as BatchRosterStudent[])
    : [];
  const byId = new Map(roster.map((s) => [s.student_id, s]));
  const byName = new Map<string, BatchRosterStudent[]>();
  for (const s of roster) {
    const list = byName.get(s.name) || [];
    list.push(s);
    byName.set(s.name, list);
  }

  const resolveCommitStudents = (
    item: BatchIntakeDraftItem,
  ): { ok: true; students: BatchRosterStudent[]; className: string | null } | { ok: false; error: string } => {
    const pickedIds = Array.isArray(item.student_ids)
      ? item.student_ids.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    const pickedNames = Array.isArray(item.student_names)
      ? item.student_names.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    const explicitClass = item.class_name ? normalizeClassToken(item.class_name) : null;

    const matched: BatchRosterStudent[] = [];
    const seenIds = new Set<string>();
    for (const sid of pickedIds) {
      const hit = byId.get(sid);
      if (hit && !seenIds.has(hit.student_id)) {
        matched.push(hit);
        seenIds.add(hit.student_id);
      }
    }
    const resolvedNames = new Set(matched.map((m) => m.name));
    for (const nm of pickedNames) {
      if (resolvedNames.has(nm)) continue;
      const cands = byName.get(nm) || [];
      if (cands.length === 0) continue;
      if (cands.length === 1) {
        if (!seenIds.has(cands[0].student_id)) {
          matched.push(cands[0]);
          seenIds.add(cands[0].student_id);
        }
        continue;
      }
      if (explicitClass) {
        const narrowed = cands.filter(
          (c) => c.class_name && normalizeClassToken(c.class_name) === explicitClass,
        );
        if (narrowed.length === 1) {
          if (!seenIds.has(narrowed[0].student_id)) {
            matched.push(narrowed[0]);
            seenIds.add(narrowed[0].student_id);
          }
          continue;
        }
      }
      const distinctClasses = Array.from(new Set(cands.map((c) => c.class_name || "未分班")));
      return {
        ok: false,
        error: `「${nm}」在多个班级（${distinctClasses.join("、")}）存在，请先指定班级`,
      };
    }

    const derivedClass =
      item.class_name?.trim() ||
      matched.find((m) => m.class_name)?.class_name ||
      null;
    return { ok: true, students: matched, className: derivedClass };
  };

  const results: BatchIntakeCommitItemResult[] = [];
  const rawReflexes: IngestReflexResult[] = [];

  for (const item of rawItems) {
    const id = String(item?.id || `bi_${results.length + 1}`).slice(0, 64);
    const kind = item?.kind;
    if (!item || item.selected === false) {
      results.push({ id, kind: kind || "task", ok: true, skipped: true, summary: "已取消勾选，跳过" });
      continue;
    }

    try {
      if (kind === "student_event") {
        const resolved = resolveCommitStudents(item);
        if (!resolved.ok) {
          results.push({ id, kind, ok: false, code: "ambiguous_student", summary: item.title || "学生记录", error: resolved.error });
          continue;
        }
        if (resolved.students.length === 0) {
          results.push({ id, kind, ok: false, code: "student_not_found", summary: item.title || "学生记录", error: "未匹配到本工作区学生" });
          continue;
        }
        const summary = String(item.summary || item.source_clause || "").trim().slice(0, 500);
        if (!summary) {
          results.push({ id, kind, ok: false, code: "missing_summary", summary: "学生记录", error: "观察内容不能为空" });
          continue;
        }
        const evKind: "learning" | "interaction" =
          item.event_kind === "learning" ? "learning" : "interaction";
        const observedOn = normalizeIso(item.observed_on, todayIso);
        const eventId = idemPrefix
          ? `evt-bi-${fnv1aShort(`${workspaceId}:${idemPrefix}:${id}`)}`
          : `evt-bi-${crypto.randomUUID().slice(0, 14)}`;

        if (idemPrefix) {
          const { data: dup } = await adminDb
            .from("student_events")
            .select("event_id")
            .eq("workspace_id", workspaceId)
            .eq("event_id", eventId)
            .maybeSingle();
          if (dup) {
            results.push({ id, kind, ok: true, deduped: true, record_id: eventId, summary: `已记录：${resolved.students.map((s) => s.name).join("、")}` });
            continue;
          }
        }

        const studentIds = resolved.students.map((s) => s.student_id);
        const studentLabels = resolved.students.map((s) => s.name);
        const topic = item.topic ? String(item.topic).trim().slice(0, 80) : null;
        const { error: insErr } = await adminDb.from("student_events").insert({
          workspace_id: workspaceId,
          event_id: eventId,
          kind: evKind,
          student_ids: studentIds,
          student_labels: studentLabels,
          class_name: resolved.className,
          canonical_topic: topic,
          topic,
          summary,
          observed_on: observedOn,
          recorded_at: nowIso,
          updated_at: nowIso,
          revision: 1,
          source: { origin: "batch_intake", channel: "mobile" },
          history: [],
          external_send: false,
        });
        if (insErr) throw new Error(insErr.message);

        try {
          const rfx = await runStudentEventReflexCloud(adminDb, workspaceId, {
            eventId,
            studentIds,
            studentNames: studentLabels,
            className: resolved.className,
            kind: evKind,
            summary,
            topic,
            observedOn,
          });
          if (rfx && rfx.level !== "quiet") rawReflexes.push(rfx);
        } catch {
          // Best-effort reflex evaluation
        }

        results.push({
          id,
          kind,
          ok: true,
          record_id: eventId,
          summary: `已记观察：${studentLabels.join("、")}`,
        });
        continue;
      }

      if (kind === "points") {
        const scope: "student" | "group" = item.points_scope === "group" ? "group" : "student";
        const delta = Math.round(Number(item.points_delta || 0));
        if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100) {
          results.push({ id, kind, ok: false, code: "invalid_delta", summary: item.title || "积分调整", error: "积分变动值须为非零整数" });
          continue;
        }
        const reason = String(item.points_reason || (delta > 0 ? "课堂表现加分" : "纪律提醒扣分"))
          .trim()
          .slice(0, 80);

        let className = item.class_name?.trim() || null;
        let target = String(item.points_target || "").trim();
        let targets: string[] | undefined;

        if (scope === "student") {
          const resolved = resolveCommitStudents(item);
          if (!resolved.ok) {
            results.push({ id, kind, ok: false, code: "ambiguous_student", summary: item.title || "积分调整", error: resolved.error });
            continue;
          }
          if (resolved.students.length === 0) {
            results.push({ id, kind, ok: false, code: "student_not_found", summary: item.title || "积分调整", error: "未匹配到本工作区学生" });
            continue;
          }
          targets = resolved.students.map((s) => s.name);
          target = targets[0];
          className = resolved.className || className;
        }

        if (!className) {
          results.push({ id, kind, ok: false, code: "missing_class_name", summary: item.title || "积分调整", error: "请先指定班级" });
          continue;
        }

        const saved = await ensureAndMutateStudio({
          adminDb,
          workspaceId,
          userId,
          className,
          kind: "points",
          roster,
          mutator: (st) => mutatePointsState(st, { scope, target, targets, delta, reason }),
        });

        try {
          const rfx = await runPointsReflexCloud(adminDb, workspaceId, {
            className,
            scope,
            target,
            targets,
            delta,
            reason,
            pointsState: saved.nextState,
          });
          if (rfx && rfx.level !== "quiet") rawReflexes.push(rfx);
        } catch {
          // Best-effort
        }

        const sign = delta > 0 ? `+${delta}` : String(delta);
        results.push({
          id,
          kind,
          ok: true,
          record_id: saved.studioId,
          summary: `已更新积分：${scope === "group" ? target : (targets || [target]).join("、")} ${sign} 分`,
        });
        continue;
      }

      if (kind === "duty_substitute") {
        const resolved = resolveCommitStudents(item);
        if (!resolved.ok) {
          results.push({ id, kind, ok: false, code: "ambiguous_student", summary: item.title || "值日调整", error: resolved.error });
          continue;
        }
        const className = resolved.className || item.class_name?.trim() || null;
        const dutyDate = normalizeIso(item.duty_date, todayIso);
        const noteText = String(item.duty_note || item.summary || item.source_clause || "值日调整")
          .trim()
          .slice(0, 140);

        let updatedDuty = false;
        if (className) {
          const { data: dutyRow } = await adminDb
            .from("classroom_studios")
            .select("studio_id,revision,state_json")
            .eq("workspace_id", workspaceId)
            .eq("class_name", className)
            .eq("kind", "duty")
            .maybeSingle();
          const slots = Array.isArray(dutyRow?.state_json?.slots)
            ? (dutyRow.state_json.slots as Array<{ date?: string; done?: boolean; note?: string }>)
            : [];
          const targetIdx =
            typeof item.duty_slot_index === "number" &&
            Number.isInteger(item.duty_slot_index) &&
            item.duty_slot_index >= 0 &&
            item.duty_slot_index < slots.length
              ? item.duty_slot_index
              : slots.findIndex((sl) => String(sl.date || "").trim() === dutyDate);

          if (dutyRow && targetIdx >= 0) {
            const existingSlot = slots[targetIdx];
            const mergedNote = existingSlot?.note
              ? `${existingSlot.note}；${noteText}`.slice(0, 140)
              : noteText;
            const doneVal =
              typeof item.duty_done === "boolean" ? item.duty_done : Boolean(existingSlot?.done);
            const nextState = toggleDutySlot(
              (dutyRow.state_json || {}) as Record<string, unknown>,
              { slotIndex: targetIdx, done: doneVal, note: mergedNote },
            );
            const { data: updated, error: updErr } = await adminDb
              .from("classroom_studios")
              .update({
                revision: Number(dutyRow.revision || 1) + 1,
                state_json: nextState,
                updated_by: userId,
                updated_at: nowIso,
              })
              .eq("workspace_id", workspaceId)
              .eq("studio_id", dutyRow.studio_id)
              .eq("revision", dutyRow.revision)
              .select("studio_id")
              .maybeSingle();
            if (updErr) throw new Error(updErr.message);
            if (!updated) throw new Error("值日表并发冲突，请重试");
            updatedDuty = true;
            try {
              const rfx = await runDutyReflexCloud(adminDb, workspaceId, {
                className,
                slotIndex: targetIdx,
                done: doneVal,
                note: mergedNote,
                dutyState: nextState,
              });
              if (rfx && rfx.level !== "quiet") rawReflexes.push(rfx);
            } catch {
              // Best-effort
            }
            results.push({
              id,
              kind,
              ok: true,
              record_id: updated.studio_id,
              summary: `已更新 ${dutyDate} 值日备注：${noteText}`,
            });
          }
        }

        if (!updatedDuty) {
          const taskId = idemPrefix
            ? `tsk-bi-duty-${fnv1aShort(`${workspaceId}:${idemPrefix}:${id}`)}`
            : `tsk-bi-duty-${crypto.randomUUID().slice(0, 12)}`;
          const tTitle = `值日安排：${noteText}`.slice(0, 100);
          const { error: tErr } = await adminDb.from("tasks").insert({
            workspace_id: workspaceId,
            task_id: taskId,
            title: tTitle,
            due_date: dutyDate,
            note: `来自一句话速记（${className || "未指定班级"}值日表暂无 ${dutyDate} 槽位，已自动转为待办）`,
            stage: "todo",
            status: "planned",
            revision: 1,
            task: { task_id: taskId, title: tTitle, due_date: dutyDate, stage: "todo", source: "batch_intake_duty" },
            external_send: false,
          });
          if (tErr) throw new Error(tErr.message);
          results.push({
            id,
            kind,
            ok: true,
            record_id: taskId,
            summary: `已转为 ${dutyDate} 待办：${noteText}`,
          });
        }
        continue;
      }

      if (kind === "mentor_checkin") {
        const resolved = resolveCommitStudents(item);
        if (!resolved.ok) {
          results.push({ id, kind, ok: false, code: "ambiguous_student", summary: item.title || "师徒打卡", error: resolved.error });
          continue;
        }
        const className = resolved.className || item.class_name?.trim() || null;
        if (!className) {
          results.push({ id, kind, ok: false, code: "missing_class_name", summary: "师徒打卡", error: "请先指定班级" });
          continue;
        }
        const { data: mRow } = await adminDb
          .from("classroom_studios")
          .select("studio_id,revision,state_json")
          .eq("workspace_id", workspaceId)
          .eq("class_name", className)
          .eq("kind", "mentor_pair")
          .maybeSingle();
        if (!mRow) {
          results.push({ id, kind, ok: false, code: "studio_not_found", summary: item.title || "师徒打卡", error: `${className} 尚未初始化师徒结对分组` });
          continue;
        }
        const pairs = Array.isArray(mRow.state_json?.pairs)
          ? (mRow.state_json.pairs as MentorPairGroup[])
          : [];
        const targetNames = resolved.students.map((s) => s.name);
        const explicitGroupIdx =
          item.mentor_group_id && /^\d+$/u.test(item.mentor_group_id)
            ? Number.parseInt(item.mentor_group_id, 10)
            : null;
        const targetGroup =
          (explicitGroupIdx !== null
            ? pairs.find((g) => Number(g.groupIndex) === explicitGroupIdx)
            : undefined) ||
          pairs.find((g) =>
            targetNames.some(
              (nm) =>
                (g.mentors || []).includes(nm) ||
                (g.apprentices || []).includes(nm) ||
                (g.members || []).includes(nm),
            ),
          );
        if (!targetGroup) {
          results.push({ id, kind, ok: false, code: "group_not_found", summary: item.title || "师徒打卡", error: "未在师徒分组中找到对应学生" });
          continue;
        }
        const mAction = item.mentor_action === "missed"
          ? "missed"
          : item.mentor_action === "check_homework"
            ? "check_homework"
            : item.mentor_action === "question"
              ? "question"
              : "help";
        const rubricId =
          mAction === "missed"
            ? "missed"
            : mAction === "check_homework"
              ? "check_homework"
              : mAction === "question"
                ? "apprentice_question"
                : "mentor_help";
        const label =
          mAction === "missed"
            ? "未落实"
            : mAction === "check_homework"
              ? "师傅查作业"
              : mAction === "question"
                ? "徒弟提问"
                : "师傅帮扶";
        const actor: "mentor" | "apprentice" | "both" =
          mAction === "question" ? "apprentice" : mAction === "help" || mAction === "check_homework" ? "mentor" : "both";
        const mentorNm =
          targetNames.find((nm) => (targetGroup.mentors || []).includes(nm)) ||
          targetGroup.mentors?.[0] ||
          targetNames[0] ||
          "";
        const apprenticeNm =
          targetNames.find((nm) => (targetGroup.apprentices || []).includes(nm)) ||
          targetGroup.apprentices?.[0] ||
          targetNames.find((nm) => nm !== mentorNm) ||
          "";
        const actorName = actor === "apprentice" ? apprenticeNm || mentorNm : mentorNm || apprenticeNm;
        const partnerName = actorName === mentorNm ? apprenticeNm : mentorNm;
        const topicText = [item.mentor_question_ref || "", item.mentor_note || ""]
          .map((x) => x.trim())
          .filter(Boolean)
          .join(" · ")
          .slice(0, 120);
        const deltaVal = mAction === "missed" ? -1 : 1;
        const { state: nextState, entry } = recordMentorCheckin(
          (mRow.state_json || {}) as Record<string, unknown>,
          {
            groupIndex: targetGroup.groupIndex,
            rubricId,
            label,
            actor,
            actorName,
            partnerName: partnerName || undefined,
            topic: topicText || undefined,
            delta: deltaVal,
          },
        );
        const { data: updated, error: updErr } = await adminDb
          .from("classroom_studios")
          .update({
            revision: Number(mRow.revision || 1) + 1,
            state_json: nextState,
            updated_by: userId,
            updated_at: nowIso,
          })
          .eq("workspace_id", workspaceId)
          .eq("studio_id", mRow.studio_id)
          .eq("revision", mRow.revision)
          .select("studio_id")
          .maybeSingle();
        if (updErr) throw new Error(updErr.message);
        if (!updated) throw new Error("师徒打卡并发冲突，请重试");

        try {
          const rfx = await runMentorCheckinReflexCloud(adminDb, workspaceId, {
            className,
            groupIndex: targetGroup.groupIndex,
            label: entry.label,
            actorName: entry.actorName,
            partnerName: entry.partnerName || null,
            topic: entry.topic || null,
            delta: entry.delta ?? null,
            pointsSynced: false,
            mentorState: nextState,
          });
          if (rfx && rfx.level !== "quiet") rawReflexes.push(rfx);
        } catch {
          // Best-effort
        }
        results.push({
          id,
          kind,
          ok: true,
          record_id: entry.id,
          summary: `已记师徒打卡：${targetGroup.groupLabel} · ${entry.label}`,
        });
        continue;
      }

      if (kind === "task") {
        const title = String(item.task_title || item.title || "").replace(/^待办\s*[·:]\s*/u, "").trim().slice(0, 120);
        if (!title) {
          results.push({ id, kind, ok: false, code: "missing_title", summary: "待办", error: "待办标题不能为空" });
          continue;
        }
        const dueDate = normalizeIso(item.task_due_date, addDaysIso(todayIso, 2));
        const note = String(item.task_note || item.source_clause || "").trim().slice(0, 400);
        const taskId = idemPrefix
          ? `tsk-bi-${fnv1aShort(`${workspaceId}:${idemPrefix}:${id}`)}`
          : `tsk-bi-${crypto.randomUUID().slice(0, 12)}`;

        if (idemPrefix) {
          const { data: dup } = await adminDb
            .from("tasks")
            .select("task_id")
            .eq("workspace_id", workspaceId)
            .eq("task_id", taskId)
            .maybeSingle();
          if (dup) {
            results.push({ id, kind, ok: true, deduped: true, record_id: taskId, summary: `已建待办：${title}` });
            continue;
          }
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
          task: {
            task_id: taskId,
            title,
            due_date: dueDate,
            due_time: item.task_due_time || null,
            note,
            stage: "todo",
            source: "batch_intake",
          },
          external_send: false,
        });
        if (insErr) throw new Error(insErr.message);

        // If clause reads like a school notice, attach deterministic notice reflex draft
        try {
          const noticeRfx = evaluateDocumentIntakeReflex({
            title,
            text: `${item.source_clause || ""}\n${note}`,
            className: item.class_name || null,
            sourceRef: taskId,
            nowIso: todayIso,
          });
          if (noticeRfx.level === "action") {
            await persistReflexActionChainIfNeeded(adminDb, workspaceId, noticeRfx);
            rawReflexes.push(noticeRfx);
          }
        } catch {
          // Best-effort
        }

        results.push({
          id,
          kind,
          ok: true,
          record_id: taskId,
          summary: `已建待办：${title}（${dueDate.slice(5)}）`,
        });
        continue;
      }

      results.push({ id, kind: "task", ok: false, code: "unknown_kind", summary: "未知类型", error: `不支持的记录类型：${String(kind)}` });
    } catch (err) {
      results.push({
        id,
        kind: kind || "task",
        ok: false,
        code: "write_failed",
        summary: item.title || "写入失败",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Dedupe & rank reflexes: action first, then nudge, max 3
  const seenRfx = new Set<string>();
  const reflexes = rawReflexes
    .filter((r) => {
      if (!r || r.level === "quiet") return false;
      const k = r.dedupe_key || `${r.source}:${r.headline}`;
      if (seenRfx.has(k)) return false;
      seenRfx.add(k);
      return true;
    })
    .sort((a, b) => (a.level === "action" ? 0 : 1) - (b.level === "action" ? 0 : 1))
    .slice(0, 3);

  const committedCount = results.filter((r) => r.ok && !r.skipped).length;
  const failedCount = results.filter((r) => !r.ok).length;

  return {
    ok: true,
    results,
    committed_count: committedCount,
    failed_count: failedCount,
    reflexes,
    external_send: false,
  };
}

// ============================================================================
// M84-C: Photo / Sheet OCR Normalization -> Deterministic Batch Intake Text
// ============================================================================

const TABLE_DIVIDER_RE = /^[\s|:-]+$/u;
const TABLE_HEADER_CELL_RE =
  /^(?:序号|学号|编号|姓名|学生|班级|状态|情况|作业|成绩|分数|得分|备注|扣分|加分|原因|日期|项目|签字)$/u;

/**
 * Converts Markdown tables, checklists, or handwritten photo OCR transcripts
 * (missing-homework sheets, quiz scores, leave notes) into clean Chinese clauses
 * consumable by deterministic `parseBatchHomeroomIntake`.
 */
export function normalizePhotoOcrToIntakeText(rawOcr: string): string {
  const lines = String(rawOcr || "")
    .replace(/\r\n/gu, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const clauses: string[] = [];
  let activeSectionPrefix = "";

  for (const rawLine of lines) {
    if (clauses.length >= 30) break;
    if (TABLE_DIVIDER_RE.test(rawLine)) continue;
    if (rawLine.startsWith("```")) continue;

    // Markdown heading or section cue like "未交作业名单：" / "### 703班未交作业"
    const cleanLine = rawLine.replace(/^#+\s*/u, "").replace(/^[-*•·]\s+/u, "").trim();
    if (!cleanLine) continue;

    if (/^(?:未交|缺交|没交|迟交|补交|表扬|优秀|请假|病假|事假).{0,16}[：:]$/u.test(cleanLine)) {
      activeSectionPrefix = cleanLine.replace(/[：:]$/u, "").trim();
      continue;
    }

    // Markdown table row: | 张三 | 未交 | 扣1分 |  OR  | 1 | 李四 | 96 |
    if (cleanLine.includes("|")) {
      const cells = cleanLine
        .replace(/^\|+|\|+$/gu, "")
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length === 0) continue;
      if (cells.every((c) => TABLE_HEADER_CELL_RE.test(c))) continue;
      // Drop leading numeric serial column like "1" or "01"
      const bodyCells =
        cells.length >= 2 && /^\d{1,3}$/u.test(cells[0]) ? cells.slice(1) : cells;
      if (bodyCells.length === 0) continue;

      // Format numeric score cleanly: | 李四 | 96 | -> "李四测验得分 96 分"
      if (bodyCells.length === 2 && /^\d{1,3}(?:\.\d)?$/u.test(bodyCells[1])) {
        const score = Number(bodyCells[1]);
        if (score >= 0 && score <= 150) {
          clauses.push(`${bodyCells[0]}本次测验得分 ${bodyCells[1]} 分`);
          continue;
        }
      }
      clauses.push(bodyCells.join(" "));
      continue;
    }

    // Prefix-list line like "未交名单：张三、李四、王五" -> "张三、李四、王五 未交作业"
    const colonMatch = cleanLine.match(
      /^(未交(?:作业)?|缺交(?:作业)?|没交(?:作业)?|请假|病假|事假|表扬|优秀)(?:名单)?[：:]\s*(.+)$/u,
    );
    if (colonMatch) {
      const tag = colonMatch[1].trim();
      const body = colonMatch[2].trim();
      if (body && !/^(?:无|暂无|无缺交|全齐)$/u.test(body)) {
        const suffix = /^(?:未交|缺交|没交)$/u.test(tag) ? `${tag}作业` : tag;
        clauses.push(`${body}${suffix}`);
      }
      continue;
    }

    if (activeSectionPrefix && cleanLine.length <= 40 && !/(?:未交|缺交|请假|表扬|扣|加|分)/u.test(cleanLine)) {
      clauses.push(`${cleanLine}${activeSectionPrefix}`);
      continue;
    }

    clauses.push(cleanLine);
  }

  return clauses.join("；").slice(0, 1900);
}
