// EduPi M100 (#5 & #7): School Notice -> Task + 52-Student Collection Checklist
// & Cross-Source (>=2 independent categories within 14d) Homeroom Care Radar.
// Zero DB migrations: stores checklists in `edupi.memories` (`kind: "notice_collection_checklist"`),
// links tasks in `edupi.tasks`, and evaluates care radar cleanly from fused graph + trends + events.

import {
  matchRosterStudentsInText,
  sanitizeSensitiveLabeling,
} from "./l4-perception.ts";
import {
  classesRoughlyMatch,
  stableGraphHash,
  type FusedStudentGraphPayload,
  type FusionEventInput,
} from "./student-graph-fusion.ts";
import type { ClassLongitudinalTrendsPayload } from "./class-trends-and-brief.ts";

export const NOTICE_COLLECTION_MEMORY_KIND = "notice_collection_checklist";

export interface NoticeCollectionStudentItem {
  student_id: string;
  name: string;
  submitted: boolean;
  submitted_at: string | null;
}

export interface NoticeCollectionChecklist {
  collection_id: string;
  title: string;
  class_name: string;
  due_date: string | null;
  target_scope: string;
  required_items: string[];
  schedule_impact: string | null;
  source_excerpt: string;
  created_on: string;
  updated_at: string;
  linked_task_id: string | null;
  students: NoticeCollectionStudentItem[];
  submitted_count: number;
  pending_count: number;
  unsubmitted_reminder_draft: string;
}

export type CareSignalCategory =
  | "attendance"
  | "missing_homework"
  | "score_slip"
  | "relation_friction"
  | "family_gap";

export interface CareRadarEvidencePoint {
  date: string;
  category: CareSignalCategory;
  category_label: string;
  summary: string;
}

export interface CareRadarStudentCard {
  student_id: string;
  name: string;
  class_name: string;
  care_level: "priority" | "watch";
  signal_categories: CareSignalCategory[];
  signal_labels: string[];
  signal_count: number;
  summary_line: string;
  timeline: CareRadarEvidencePoint[];
  talk_outline: string[];
  parent_icebreaker_draft: string;
}

export interface CrossSourceCareRadarPayload {
  class_name: string;
  generated_at: string;
  window_days: number;
  scanned_students: number;
  flagged_count: number;
  priority_count: number;
  cards: CareRadarStudentCard[];
  summary_line: string;
}

const WEEKDAY_CN: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

function addDaysIso(baseIso: string, deltaDays: number): string {
  const baseMs = Date.parse(`${baseIso}T12:00:00+08:00`);
  if (!Number.isFinite(baseMs)) return baseIso;
  return new Date(baseMs + deltaDays * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 10);
}

function inferDueDateFromNotice(text: string, observedOn: string): string | null {
  const isoMatch = text.match(/\b(20\d{2}-\d{1,2}-\d{1,2})\b/u);
  if (isoMatch) {
    const [y, m, d] = isoMatch[1].split("-");
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const mdMatch = text.match(/(\d{1,2})月(\d{1,2})[日号]/u);
  if (mdMatch) {
    const year = observedOn.slice(0, 4);
    return `${year}-${mdMatch[1].padStart(2, "0")}-${mdMatch[2].padStart(2, "0")}`;
  }

  // Prefer relative date mentioned near submission / deadline verbs (e.g. "今天发放，请明天交回执单" -> tomorrow)
  const submitClauseMatch = text.match(
    /(?:请于?|务必|截止|前|之前)[^，。！？\n]{0,14}(今天|今日|今晚|明天|明日|后天|(?:本周|这周|下周)[一二三四五六日天])[^，。！？\n]{0,12}(?:前|之前|交|提交|上交|收齐|填|报|完成)?|(今天|今日|今晚|明天|明日|后天|(?:本周|这周|下周)[一二三四五六日天])[^，。！？\n]{0,10}(?:前|之前|交|提交|上交|收齐|截止)/u,
  );
  const relSource = (submitClauseMatch?.[1] || submitClauseMatch?.[2] || text).trim();

  const wkMatch = relSource.match(/(本周|这周|下周)([一二三四五六日天])/u) || text.match(/(本周|这周|下周)([一二三四五六日天])/u);
  if (wkMatch) {
    const baseMs = Date.parse(`${observedOn}T12:00:00+08:00`);
    const shifted = new Date(baseMs + 8 * 3_600_000);
    const jsDay = shifted.getUTCDay();
    const curWd = jsDay === 0 ? 7 : jsDay;
    const targetWd = WEEKDAY_CN[wkMatch[2]] || 5;
    let diff = targetWd - curWd;
    if (wkMatch[1] === "下周") diff += 7;
    else if (diff < 0) diff += 7;
    return addDaysIso(observedOn, diff);
  }
  if (/后天/u.test(relSource)) return addDaysIso(observedOn, 2);
  if (/明天|明日/u.test(relSource)) return addDaysIso(observedOn, 1);
  if (/今天|今日|今晚/u.test(relSource)) return observedOn;
  return null;
}

export function buildUnsubmittedReminderDraft(params: {
  title: string;
  dueDate: string | null;
  pendingNames: readonly string[];
}): string {
  if (params.pendingNames.length === 0) {
    return `【${params.title}】全班材料已全部收齐，辛苦各位家长支持！`;
  }
  const dueHint = params.dueDate ? `（截止 ${params.dueDate}）` : "";
  const shown = params.pendingNames.slice(0, 12).join("、");
  const tail = params.pendingNames.length > 12 ? ` 等 ${params.pendingNames.length} 位同学` : "";
  return `各位家长好，提醒一下「${params.title}」${dueHint}还差 ${shown}${tail} 未提交，麻烦方便时尽快补交，感谢配合！`;
}

/**
 * Pure M100 (#5) School Notice Parser -> Task Metadata + 52-Student Collection Checklist.
 */
export function parseSchoolNoticeToChecklist(params: {
  text: string;
  roster: Array<{ student_id: string; name: string; class_name?: string | null }>;
  defaultClassName?: string;
  observedOn: string;
  collectionId?: string;
}): NoticeCollectionChecklist {
  const cleanText = String(params.text || "").replace(/\r\n/gu, "\n").trim();
  const lines = cleanText
    .split(/\n+/u)
    .map((l) => l.trim())
    .filter(Boolean);

  const firstLine = (lines[0] || "学校通知材料收齐")
    .replace(/^[【\[]([^】\]]+)[】\]]/u, "$1 ")
    .replace(/^(通知|关于|紧急通知)[：:\s]*/u, "")
    .trim();
  const title = firstLine.slice(0, 40) || "学校通知材料收集";

  const dueDate = inferDueDateFromNotice(cleanText, params.observedOn);
  const targetScope = /家长|回执|签字/u.test(cleanText)
    ? "全班家长与学生"
    : /班干部|课代表/u.test(cleanText)
      ? "相关学生"
      : "全班同学";

  const itemHits: string[] = [];
  const itemMatches = cleanText.matchAll(
    /(?:交|提交|上交|收齐|带|填写|签字)\s*([^\s，。！？；,.;]{2,18}(?:表|单|回执|证明|材料|截图|照片|问卷|费|本|册))/gu,
  );
  for (const m of itemMatches) {
    const it = String(m[1] || "").trim();
    if (it && !itemHits.includes(it)) itemHits.push(it);
  }
  if (itemHits.length === 0) {
    if (/回执/u.test(cleanText)) itemHits.push("家长签字回执");
    else if (/截图/u.test(cleanText)) itemHits.push("完成截图");
    else if (/体检|健康/u.test(cleanText)) itemHits.push("体检/健康表");
    else itemHits.push("通知要求材料");
  }

  const schedMatch = cleanText.match(/[^。！？\n]*(?:调课|停课|体检|月考|期中|期末|运动会|研学|放假)[^。！？\n]*/u);
  const scheduleImpact = schedMatch ? schedMatch[0].trim().slice(0, 80) : null;

  const requestedClass = (params.defaultClassName || "").trim();
  let activeRoster: Array<{ student_id: string; name: string; class_name?: string | null }> = [];
  if (requestedClass && requestedClass !== "ALL") {
    activeRoster = params.roster.filter((r) => classesRoughlyMatch(r.class_name, requestedClass));
  } else {
    // If no explicit class was passed and multiple classes exist, scope to the primary class (largest roster)
    // so two different classes' same-name students NEVER mix into one checklist.
    const counts = new Map<string, number>();
    for (const r of params.roster) {
      const c = String(r.class_name || "").trim();
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    }
    let primaryClass = "";
    let maxCount = 0;
    for (const [c, n] of counts.entries()) {
      if (n > maxCount) {
        primaryClass = c;
        maxCount = n;
      }
    }
    activeRoster =
      counts.size > 1 && primaryClass
        ? params.roster.filter((r) => String(r.class_name || "").trim() === primaryClass)
        : params.roster;
  }
  const canonicalClass =
    (activeRoster[0]?.class_name || "").trim() || requestedClass || "本班";

  const students: NoticeCollectionStudentItem[] = activeRoster.slice(0, 80).map((r) => ({
    student_id: r.student_id,
    name: r.name,
    submitted: false,
    submitted_at: null,
  }));

  const nowIso = new Date().toISOString();
  const collectionId =
    params.collectionId ||
    `col_${stableGraphHash(`${params.observedOn}|${title}|${canonicalClass}`).slice(0, 12)}`;

  const pendingNames = students.map((s) => s.name);
  return {
    collection_id: collectionId,
    title,
    class_name: canonicalClass,
    due_date: dueDate,
    target_scope: targetScope,
    required_items: itemHits.slice(0, 5),
    schedule_impact: scheduleImpact,
    source_excerpt: cleanText.slice(0, 260),
    created_on: params.observedOn,
    updated_at: nowIso,
    linked_task_id: null,
    students,
    submitted_count: 0,
    pending_count: students.length,
    unsubmitted_reminder_draft: buildUnsubmittedReminderDraft({
      title,
      dueDate,
      pendingNames,
    }),
  };
}

/**
 * Pure M100 (#5) toggle / spoken batch check-off mutator ("张明远、李思涵已交").
 */
export function applyNoticeCollectionToggle(params: {
  checklist: NoticeCollectionChecklist;
  studentIds?: readonly string[];
  spokenText?: string | null;
  markSubmitted?: boolean;
  nowIso?: string;
}): {
  checklist: NoticeCollectionChecklist;
  changed_names: string[];
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const idSet = new Set((params.studentIds || []).map((s) => String(s || "").trim()).filter(Boolean));
  const spoken = String(params.spokenText || "").trim();
  const spokenNames = spoken
    ? new Set(
        matchRosterStudentsInText(
          spoken,
          params.checklist.students.map((s) => s.name),
        ),
      )
    : new Set<string>();

  const changedNames: string[] = [];
  const nextStudents = params.checklist.students.map((s) => {
    const hitById = idSet.has(s.student_id);
    const hitBySpoken = spokenNames.has(s.name);
    if (!hitById && !hitBySpoken) return s;

    const nextSubmitted =
      typeof params.markSubmitted === "boolean"
        ? params.markSubmitted
        : hitBySpoken
          ? true
          : !s.submitted;
    if (nextSubmitted !== s.submitted) {
      changedNames.push(s.name);
      return {
        ...s,
        submitted: nextSubmitted,
        submitted_at: nextSubmitted ? nowIso : null,
      };
    }
    return s;
  });

  const submittedCount = nextStudents.filter((s) => s.submitted).length;
  const pendingNames = nextStudents.filter((s) => !s.submitted).map((s) => s.name);

  return {
    checklist: {
      ...params.checklist,
      students: nextStudents,
      submitted_count: submittedCount,
      pending_count: pendingNames.length,
      updated_at: nowIso,
      unsubmitted_reminder_draft: buildUnsubmittedReminderDraft({
        title: params.checklist.title,
        dueDate: params.checklist.due_date,
        pendingNames,
      }),
    },
    changed_names: changedNames,
  };
}

const CARE_CATEGORY_LABELS: Record<CareSignalCategory, string> = {
  attendance: "出勤/请假异动",
  missing_homework: "作业缺交/拖拉",
  score_slip: "成绩连续暗滑",
  relation_friction: "同伴/情绪波动",
  family_gap: "家校联系薄弱",
};

const ATTENDANCE_RE = /请假|缺勤|旷课|病假|发烧|迟到|未到校|早退/u;
const MISSING_HW_RE = /缺交|未交|没交|漏交|拖拉|未完成|没带作业|忘带作业/u;
const FRICTION_RE = /冲突|争吵|摩擦|打闹|情绪低落|哭|沉默|孤立|闷闷不乐|抵触|焦虑/u;
const FAMILY_GAP_RE = /未接|打不通|联系不上|失联|无人看管|家长忙|单亲压力|一直没回/u;

function parseEventMs(raw: string | null | undefined, fallbackMs: number): number {
  const s = String(raw || "").trim();
  if (!s) return fallbackMs;
  const ms = Date.parse(s.length === 10 ? `${s}T12:00:00+08:00` : s);
  return Number.isFinite(ms) ? ms : fallbackMs;
}

/**
 * Pure M100 (#7) Cross-Source Homeroom Care Radar.
 * Hard anti-noise invariant: ONLY flags a student when >= 2 DISTINCT signal categories
 * co-occur within the 14-day window (single isolated events never trigger false alarms).
 */
export function evaluateCrossSourceCareRadar(params: {
  fusedGraph: FusedStudentGraphPayload;
  trends?: ClassLongitudinalTrendsPayload | null;
  events: FusionEventInput[];
  className?: string | null;
  nowMs?: number;
  windowDays?: number;
}): CrossSourceCareRadarPayload {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays = params.windowDays ?? 14;
  const cutoffMs = nowMs - windowDays * 86_400_000;
  const todayIso = new Date(nowMs + 8 * 3_600_000).toISOString().slice(0, 10);
  const classFilter = (params.className || "").trim();

  const students = (params.fusedGraph.student_summaries || []).filter((s) =>
    classFilter && classFilter !== "ALL" ? classesRoughlyMatch(s.class_name, classFilter) : true,
  );
  const stuById = new Map(students.map((s) => [s.student_id, s]));
  const stuByName = new Map(students.map((s) => [s.name, s]));

  const evidenceByStu = new Map<string, Map<CareSignalCategory, CareRadarEvidencePoint[]>>();
  const sourceRefsByStu = new Map<string, Set<string>>();
  const pushEvidence = (
    studentId: string,
    category: CareSignalCategory,
    date: string,
    summary: string,
    evidenceSourceRef: string,
  ) => {
    if (!stuById.has(studentId)) return;
    if (!evidenceByStu.has(studentId)) evidenceByStu.set(studentId, new Map());
    if (!sourceRefsByStu.has(studentId)) sourceRefsByStu.set(studentId, new Set());
    const catMap = evidenceByStu.get(studentId)!;
    if (!catMap.has(category)) catMap.set(category, []);
    const arr = catMap.get(category)!;
    const clean = sanitizeSensitiveLabeling(summary).slice(0, 110);
    if (!clean || arr.some((x) => x.summary === clean)) return;
    arr.push({
      date,
      category,
      category_label: CARE_CATEGORY_LABELS[category],
      summary: clean,
    });
    sourceRefsByStu.get(studentId)!.add(evidenceSourceRef);
  };

  // 1. Scan recent 14d student_events across attendance, missing_homework, relation_friction, family_gap
  for (const ev of params.events || []) {
    const dt = String(ev.observed_on || ev.recorded_at || todayIso).slice(0, 10);
    const ms = parseEventMs(dt, nowMs);
    if (ms < cutoffMs) continue;
    const text = `${ev.topic || ""} ${ev.summary || ""}`.trim();
    if (!text) continue;

    // Strict ID-first matching: NEVER bleed across classes via student_labels when student_ids is already present
    const targetIds = new Set<string>();
    const rawSids = Array.isArray(ev.student_ids) ? ev.student_ids.filter(Boolean) : [];
    if (rawSids.length > 0) {
      for (const sid of rawSids) {
        if (stuById.has(sid)) targetIds.add(sid);
      }
    } else {
      const evCls = String(ev.class_name || "").trim();
      for (const nm of ev.student_labels || []) {
        const s = stuByName.get(String(nm).trim());
        if (s && (!evCls || classesRoughlyMatch(s.class_name, evCls))) {
          targetIds.add(s.student_id);
        }
      }
    }
    if (targetIds.size === 0) continue;

    const evRef = `ev:${ev.event_id || `${dt}:${text.slice(0, 24)}`}`;
    for (const sid of targetIds) {
      if (ATTENDANCE_RE.test(text)) {
        pushEvidence(sid, "attendance", dt, ev.summary || text, evRef);
      }
      if (MISSING_HW_RE.test(text)) {
        pushEvidence(sid, "missing_homework", dt, ev.summary || text, evRef);
      }
      if (FRICTION_RE.test(text)) {
        pushEvidence(sid, "relation_friction", dt, ev.summary || text, evRef);
      }
      if (FAMILY_GAP_RE.test(text)) {
        pushEvidence(sid, "family_gap", dt, ev.summary || text, evRef);
      }
    }
  }

  // 2. Fold in M94 silent slippers within 14d
  for (const slip of params.trends?.silent_slippers || []) {
    const ms = parseEventMs(slip.latest_date, nowMs);
    if (ms < cutoffMs) continue;
    pushEvidence(
      slip.student_id,
      "score_slip",
      slip.latest_date || todayIso,
      slip.reason,
      `trend:${slip.student_id}:${slip.latest_date || todayIso}`,
    );
  }

  // 3. Fold in recent dated tense relationship edges within 14d (skip undated static avoid_pairs)
  for (const edge of params.fusedGraph.relationship_edges || []) {
    if (edge.tone !== "tense" && edge.relation_kind !== "avoid_pair") continue;
    if (!edge.date) continue;
    const ms = parseEventMs(edge.date, nowMs);
    if (ms < cutoffMs) continue;
    const dt = edge.date;
    const edgeRef = `rel:${edge.edge_id || `${edge.student_a_id}:${edge.student_b_id}:${dt}`}`;
    if (stuById.has(edge.student_a_id)) {
      pushEvidence(edge.student_a_id, "relation_friction", dt, `同伴互动偏紧张：${edge.summary || edge.relation_label}`, edgeRef);
    }
    if (stuById.has(edge.student_b_id)) {
      pushEvidence(edge.student_b_id, "relation_friction", dt, `同伴互动偏紧张：${edge.summary || edge.relation_label}`, edgeRef);
    }
  }

  // 4. Emit cards ONLY when BOTH distinct categories >= 2 AND distinct independent events/sources >= 2
  const cards: CareRadarStudentCard[] = [];
  for (const [sid, catMap] of evidenceByStu.entries()) {
    const distinctSources = sourceRefsByStu.get(sid)?.size ?? 0;
    if (catMap.size < 2 || distinctSources < 2) continue;
    const stu = stuById.get(sid);
    if (!stu) continue;

    const categories = Array.from(catMap.keys());
    const labels = categories.map((c) => CARE_CATEGORY_LABELS[c]);
    const timeline = Array.from(catMap.values())
      .flat()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8);
    const careLevel: "priority" | "watch" = categories.length >= 3 ? "priority" : "watch";

    const firstEvidence = timeline[0]?.summary || "近期状态略有波动";
    const summaryLine = `近 ${windowDays} 天同时出现 ${categories.length} 类异动（${labels.join(" + ")}），建议近期抽 5 分钟温和了解情况。`;
    const talkOutline = [
      `① 破冰共情：先肯定 ${stu.name} 平时踏实的一面，不用质问口吻，问一句「这周是不是有点累，遇到什么不顺心的事？」`,
      `② 客观核实：对照近期记录（如：${firstEvidence.slice(0, 36)}），听孩子自己说说最卡住的一件事是什么。`,
      `③ 最小托底：共同约定未来 3 天 1 个最容易做到的小目标，并安排温和的同伴或课后小步支持。`,
    ];
    const parentDraft = `${stu.name}家长您好，这周在学校多留意了孩子的状态，发现近期在${labels.slice(0, 2).join("和")}方面有些波动（比如${firstEvidence.slice(0, 34)}），想和您温和通个气，了解下孩子最近在家休息和情绪怎么样，咱们家校一起帮孩子平稳过渡一下，您方便时回个消息或约个时间聊两句。`;

    cards.push({
      student_id: stu.student_id,
      name: stu.name,
      class_name: stu.class_name,
      care_level: careLevel,
      signal_categories: categories,
      signal_labels: labels,
      signal_count: timeline.length,
      summary_line: sanitizeSensitiveLabeling(summaryLine),
      timeline,
      talk_outline: talkOutline.map((l) => sanitizeSensitiveLabeling(l)),
      parent_icebreaker_draft: sanitizeSensitiveLabeling(parentDraft),
    });
  }

  cards.sort((a, b) => {
    if (a.care_level !== b.care_level) return a.care_level === "priority" ? -1 : 1;
    return b.signal_categories.length - a.signal_categories.length || b.signal_count - a.signal_count;
  });

  const canonicalClass = students[0]?.class_name || classFilter || "本班";
  const priorityCount = cards.filter((c) => c.care_level === "priority").length;

  return {
    class_name: canonicalClass,
    generated_at: new Date(nowMs).toISOString(),
    window_days: windowDays,
    scanned_students: students.length,
    flagged_count: cards.length,
    priority_count: priorityCount,
    cards: cards.slice(0, 15),
    summary_line:
      cards.length > 0
        ? `近 ${windowDays} 天扫描 ${students.length} 人：检出 ${cards.length} 位跨源多维异动（需优先关心 ${priorityCount} 位）`
        : `近 ${windowDays} 天扫描 ${students.length} 人：暂无同时命中 2 类以上异动的学生，整体平稳`,
  };
}
