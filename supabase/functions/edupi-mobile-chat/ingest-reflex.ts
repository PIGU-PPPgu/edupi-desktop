import {
  buildDefaultStudioFromRoster,
  computeSeatingMetrics,
  makeStudioId,
  mutatePointsState,
  recomputeDutyFairness,
  swapSeatingPositions,
} from "./classroom-studios.ts";

export type IngestReflexLevel = "quiet" | "nudge" | "action";
export type IngestReflexSource = "student_event" | "points" | "mentor_pair" | "duty" | "document";
export type ReflexProposalKind =
  | "swap_seating_pair"
  | "create_followup_task"
  | "append_comment_evidence"
  | "award_points_delta";

export interface ReflexSeatingSwap {
  class_name: string;
  src_name: string;
  src_gi: number;
  src_pos: number;
  dst_name: string;
  dst_gi: number;
  dst_pos: number;
  delta_balance: number;
  reason: string;
}

export interface ReflexParentDraft {
  student_name: string;
  tone: "gentle" | "objective" | "praise" | "group_notice";
  title: string;
  body: string;
}

export interface ReflexProposal {
  id: string;
  kind: ReflexProposalKind;
  label: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface IngestReflexResult {
  ok: true;
  level: IngestReflexLevel;
  source: IngestReflexSource;
  class_name?: string | null;
  headline: string;
  summary: string;
  facts: string[];
  seating_swaps?: ReflexSeatingSwap[];
  parent_drafts?: ReflexParentDraft[];
  talking_points?: string[];
  proposals: ReflexProposal[];
  chain_id?: string | null;
  dedupe_key: string;
  external_send: false;
}

export interface RecentStudentEventLite {
  event_id?: string | null;
  kind?: string | null;
  summary?: string | null;
  topic?: string | null;
  observed_on?: string | null;
  class_name?: string | null;
  student_ids?: string[] | null;
  student_labels?: string[] | null;
}

export interface ZhixueStudentHint {
  student_name: string;
  latest_rate?: number | null;
  delta_rate?: number | null;
  tier?: string | null;
  exam_title?: string | null;
}

export interface StudentEventReflexInput {
  eventId?: string | null;
  className?: string | null;
  kind?: string | null;
  studentIds?: string[];
  studentNames: string[];
  summary: string;
  topic?: string | null;
  observedOn?: string | null;
  recentEvents?: RecentStudentEventLite[];
  seatingState?: Record<string, unknown> | null;
  pointsState?: Record<string, unknown> | null;
  zhixueHint?: ZhixueStudentHint | null;
  openTaskTitles?: string[];
  nowIso?: string;
}

export interface PointsReflexInput {
  className: string;
  scope: "student" | "group";
  target: string;
  targets?: string[];
  delta: number;
  reason: string;
  pointsState: Record<string, unknown>;
  recentPositiveEvent?: string | null;
  nowIso?: string;
}

export interface MentorCheckinReflexInput {
  className: string;
  groupIndex: number;
  label: string;
  actorName: string;
  partnerName?: string | null;
  topic?: string | null;
  delta?: number | null;
  pointsSynced?: boolean;
  mentorState: Record<string, unknown>;
  nowIso?: string;
}

export interface DutyReflexInput {
  className: string;
  slotIndex: number;
  done?: boolean;
  note?: string | null;
  dutyState: Record<string, unknown>;
  nowIso?: string;
}

export interface DocumentIntakeReflexInput {
  title?: string | null;
  fileName?: string | null;
  text: string;
  className?: string | null;
  sourceRef?: string | null;
  nowIso?: string;
}

export interface ExternalServiceStatusItem {
  id: string;
  label: string;
  connected: boolean;
  enabled?: boolean;
  lastStatus?: string | null;
}

export interface ExternalServicesPromptInput {
  questionBanks: ExternalServiceStatusItem[];
  zhixueConnected: boolean;
  zhixueSnapshotCount: number;
  hasWslhToken: boolean;
}

type EventPolarity = "concern" | "positive" | "neutral";
type BehaviorTopic =
  | "classroom_talk"
  | "conflict"
  | "attention"
  | "homework"
  | "attendance"
  | "emotion"
  | "positive_help"
  | "positive_study"
  | "general";

interface SeatStudentLite {
  name: string;
  talkative?: number;
  selfControl?: number;
  frontPriority?: boolean;
}

interface SeatCoord {
  name: string;
  studentIndex: number;
  gi: number;
  pos: number;
}

// ---------------------------------------------------------------------------
// Date & string utilities (runtime-agnostic: Deno + Node 24)
// ---------------------------------------------------------------------------

export function shanghaiTodayIso(nowMs = Date.now()): string {
  return new Date(nowMs + 8 * 3_600_000).toISOString().slice(0, 10);
}

function normalizeIsoDate(raw?: string | null, fallback?: string): string {
  const s = String(raw || "").trim();
  const m = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  return fallback || shanghaiTodayIso();
}

export function addDaysIso(baseIso: string, days: number): string {
  const clean = normalizeIsoDate(baseIso);
  const dt = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return shanghaiTodayIso();
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = new Date(`${normalizeIsoDate(earlierIso)}T00:00:00Z`).getTime();
  const b = new Date(`${normalizeIsoDate(laterIso)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 9999;
  return Math.floor((b - a) / 86_400_000);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function shortSnippet(raw: string, maxLen = 36): string {
  const clean = String(raw || "").replace(/\s+/g, " ").trim().replace(/[。！!；;，,]+$/, "");
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function slugPart(raw: string, maxLen = 28): string {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_-]+/gu, "");
  return (clean || "item").slice(0, maxLen);
}

function uniqueCleanNames(names: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of names) {
    const n = String(item || "").trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function normalizeLabelName(raw: unknown): string {
  const s = String(raw || "").trim();
  // Strip optional class suffix like "小明（七年级1班）" or "小明(七1)"
  return s.replace(/[（(][^（）()]{1,24}[）)]$/u, "").trim();
}

function extractLabels(evt: RecentStudentEventLite): string[] {
  if (!Array.isArray(evt.student_labels)) return [];
  return uniqueCleanNames(evt.student_labels.map((x) => normalizeLabelName(x)));
}

function extractIds(evt: RecentStudentEventLite): string[] {
  if (!Array.isArray(evt.student_ids)) return [];
  return uniqueCleanNames(evt.student_ids);
}

function eventMatchesStudent(evt: RecentStudentEventLite, studentName: string, studentId?: string | null): boolean {
  if (studentId) {
    const ids = extractIds(evt);
    if (ids.length > 0) return ids.includes(studentId);
  }
  return extractLabels(evt).includes(studentName);
}

// ---------------------------------------------------------------------------
// Polarity & behavior topic classification
// ---------------------------------------------------------------------------

const CONCERN_RE =
  /讲话|说话|聊天|交头接耳|传纸条|走神|发呆|分心|分神|违纪|打闹|起哄|插嘴|冲突|争吵|吵架|打架|推搡|矛盾|未交|缺交|漏交|忘带|迟到|早退|旷课|抄作业|作弊|玩手机|睡觉|趴桌|情绪低落|哭|顶嘴|消极|退步|下滑|粗心|漏题|不认真|拖拉|捣乱|影响他人|孤立|未完成|没交|纪律提醒|扣分/gu;

const POSITIVE_RE =
  /表扬|进步|改观|主动|认真|积极|帮助|互助|帮同学|讲题|满分|优秀|工整|整洁|担当|负责|热心|配合|举手|订正及时|全对|提升|突破|带动|耐心|值日认真|拾金不昧|礼貌|专注|独立完成|思路清晰|加分/gu;

const SEVERE_CONFLICT_RE = /冲突|争吵|吵架|打架|推搡|孤立|哭|作弊|抄作业|顶嘴|旷课/u;

export function classifyEventPolarity(summary: string, topic?: string | null): EventPolarity {
  const text = `${String(topic || "")} ${String(summary || "")}`.trim();
  if (!text) return "neutral";
  const concernHits = text.match(CONCERN_RE)?.length ?? 0;
  const positiveHits = text.match(POSITIVE_RE)?.length ?? 0;

  if (concernHits === 0 && positiveHits === 0) return "neutral";
  if (concernHits > 0 && positiveHits === 0) return "concern";
  if (positiveHits > 0 && concernHits === 0) return "positive";

  // Mixed statement: handle improvement contrasts like "以前走神但今天很专注"
  if (/(?:以前|之前|原本|过去|虽然).{0,12}(?:但|但是|今天|本次|明显|改观|进步|专注|认真)/u.test(text)) {
    return "positive";
  }
  if (SEVERE_CONFLICT_RE.test(text)) return "concern";
  return concernHits >= positiveHits ? "concern" : "positive";
}

export function inferBehaviorTopic(summary: string, topic?: string | null): BehaviorTopic {
  const text = `${String(topic || "")} ${String(summary || "")}`.trim();
  if (/冲突|争吵|吵架|打架|推搡|矛盾|打闹/u.test(text)) return "conflict";
  if (/讲话|说话|聊天|交头接耳|插嘴|传纸条/u.test(text)) return "classroom_talk";
  if (/走神|发呆|分心|分神|睡觉|趴桌|玩手机/u.test(text)) return "attention";
  if (/未交|缺交|漏交|没交|忘带|抄作业|拖拉|未完成/u.test(text)) return "homework";
  if (/迟到|早退|旷课/u.test(text)) return "attendance";
  if (/情绪|哭|低落|焦虑|顶嘴/u.test(text)) return "emotion";
  if (/帮同学|帮助|互助|讲题|带动|热心/u.test(text)) return "positive_help";
  if (/进步|专注|认真|积极|举手|满分|全对|优秀|工整|突破|订正及时/u.test(text)) return "positive_study";
  return "general";
}

function topicDisplayLabel(topic: BehaviorTopic): string {
  switch (topic) {
    case "classroom_talk":
      return "课堂讲话";
    case "conflict":
      return "同伴冲突";
    case "attention":
      return "课堂分心";
    case "homework":
      return "作业拖欠";
    case "attendance":
      return "考勤异常";
    case "emotion":
      return "情绪波动";
    case "positive_help":
      return "互助讲题";
    case "positive_study":
      return "学习进步";
    default:
      return "课堂表现";
  }
}

// ---------------------------------------------------------------------------
// Seating neighbor lookup & Top-2 net-gain swap solver (pure, non-mutating)
// ---------------------------------------------------------------------------

export interface SeatingPairAnalysis {
  relation: "same_desk" | "same_group" | "different_group" | "unknown";
  pairNames: [string, string] | null;
  groupLabel: string | null;
  deskmateOfPrimary: string | null;
  swaps: ReflexSeatingSwap[];
}

function indexSeatingCoords(state: Record<string, unknown>): {
  students: SeatStudentLite[];
  groups: Array<Array<number | null>>;
  locked: Set<string>;
  colsPerRow: number;
  byName: Map<string, SeatCoord>;
} {
  const students = Array.isArray(state.students) ? (state.students as SeatStudentLite[]) : [];
  const groups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];
  const locked = new Set(
    Array.isArray(state.lockedNames) ? state.lockedNames.map((n) => String(n || "").trim()) : [],
  );
  const colsPerRow = Math.max(1, Number(state.colsPerRow || 4));
  const byName = new Map<string, SeatCoord>();

  for (let gi = 0; gi < groups.length; gi += 1) {
    const g = Array.isArray(groups[gi]) ? groups[gi] : [];
    for (let pos = 0; pos < g.length; pos += 1) {
      const si = g[pos];
      if (typeof si !== "number" || !students[si]) continue;
      const name = String(students[si].name || "").trim();
      if (name && !byName.has(name)) {
        byName.set(name, { name, studentIndex: si, gi, pos });
      }
    }
  }
  return { students, groups, locked, colsPerRow, byName };
}

export function findBestSeatingSwapsForStudents(
  seatingState: Record<string, unknown> | null | undefined,
  className: string,
  targetNames: readonly string[],
  options?: { topic?: BehaviorTopic; includePrimaryDeskmate?: boolean },
): SeatingPairAnalysis {
  if (!seatingState || typeof seatingState !== "object") {
    return { relation: "unknown", pairNames: null, groupLabel: null, deskmateOfPrimary: null, swaps: [] };
  }
  const { students, groups, locked, colsPerRow, byName } = indexSeatingCoords(seatingState);
  if (groups.length < 2 || byName.size < 2) {
    return { relation: "unknown", pairNames: null, groupLabel: null, deskmateOfPrimary: null, swaps: [] };
  }

  const seatedTargets = uniqueCleanNames(targetNames)
    .map((n) => byName.get(n))
    .filter((c): c is SeatCoord => Boolean(c));

  if (seatedTargets.length === 0) {
    return { relation: "unknown", pairNames: null, groupLabel: null, deskmateOfPrimary: null, swaps: [] };
  }

  // Primary student's deskmate lookup (even if only 1 student was named in the observation)
  const primary = seatedTargets[0];
  const primaryGroup = groups[primary.gi] || [];
  const matePos = primary.pos % 2 === 0 ? primary.pos + 1 : primary.pos - 1;
  const mateIdx = matePos >= 0 && matePos < primaryGroup.length ? primaryGroup[matePos] : null;
  const deskmateOfPrimary =
    typeof mateIdx === "number" && students[mateIdx]?.name
      ? String(students[mateIdx].name).trim()
      : null;

  let relation: SeatingPairAnalysis["relation"] = "different_group";
  let pairNames: [string, string] | null = null;
  let conflictGi: number | null = null;

  for (let i = 0; i < seatedTargets.length; i += 1) {
    for (let j = i + 1; j < seatedTargets.length; j += 1) {
      const a = seatedTargets[i];
      const b = seatedTargets[j];
      if (a.gi === b.gi) {
        const isSameDesk = Math.floor(a.pos / 2) === Math.floor(b.pos / 2);
        if (isSameDesk) {
          relation = "same_desk";
          pairNames = [a.name, b.name];
          conflictGi = a.gi;
          break;
        }
        if (relation !== "same_desk") {
          relation = "same_group";
          pairNames = [a.name, b.name];
          conflictGi = a.gi;
        }
      }
    }
    if (relation === "same_desk") break;
  }

  // If single student with repeated classroom talk, optionally evaluate moving away from current deskmate
  let virtualPair: [string, string] | null = pairNames;
  const movableSeats: SeatCoord[] = [];
  if (pairNames) {
    const cA = byName.get(pairNames[0]);
    const cB = byName.get(pairNames[1]);
    if (cA && !locked.has(cA.name)) movableSeats.push(cA);
    if (cB && !locked.has(cB.name)) movableSeats.push(cB);
  } else if (
    seatedTargets.length === 1 &&
    options?.includePrimaryDeskmate &&
    deskmateOfPrimary &&
    (options.topic === "classroom_talk" || options.topic === "conflict")
  ) {
    virtualPair = [primary.name, deskmateOfPrimary];
    conflictGi = primary.gi;
    if (!locked.has(primary.name)) movableSeats.push(primary);
  }

  if (!virtualPair || movableSeats.length === 0) {
    return {
      relation: seatedTargets.length >= 2 ? relation : "unknown",
      pairNames,
      groupLabel: conflictGi !== null ? `第 ${conflictGi + 1} 组` : null,
      deskmateOfPrimary,
      swaps: [],
    };
  }

  // Clone state and inject a temporary virtual avoid pair so computeSeatingMetrics reflects separating them
  const evalBase = cloneJson(seatingState);
  const existingAvoid = Array.isArray(evalBase.avoidPairs)
    ? (evalBase.avoidPairs as Array<{ a?: string; b?: string; active?: boolean }>)
    : [];
  const hasRuleAlready = existingAvoid.some(
    (r) =>
      r &&
      r.active !== false &&
      ((r.a === virtualPair![0] && r.b === virtualPair![1]) ||
        (r.a === virtualPair![1] && r.b === virtualPair![0])),
  );
  if (!hasRuleAlready) {
    evalBase.avoidPairs = [...existingAvoid, { a: virtualPair[0], b: virtualPair[1], active: true }];
  }

  const baseMetrics = computeSeatingMetrics(evalBase);
  const involvedSet = new Set(virtualPair);

  interface ScoredSwap {
    swap: ReflexSeatingSwap;
    avoidViolations: number;
    frontMissed: number;
    deltaBalance: number;
    penaltyGain: number;
  }

  const candidates: ScoredSwap[] = [];
  const seenKeys = new Set<string>();

  for (const src of movableSeats) {
    const srcStu = students[src.studentIndex];
    for (let dstGi = 0; dstGi < groups.length; dstGi += 1) {
      if (dstGi === src.gi) continue;
      const dstGroup = Array.isArray(groups[dstGi]) ? groups[dstGi] : [];
      for (let dstPos = 0; dstPos < dstGroup.length; dstPos += 1) {
        const dstIdx = dstGroup[dstPos];
        if (typeof dstIdx !== "number" || !students[dstIdx]) continue;
        const dstStu = students[dstIdx];
        const dstName = String(dstStu.name || "").trim();
        if (!dstName || involvedSet.has(dstName) || locked.has(dstName)) continue;

        const dedupeKey = `${src.gi}:${src.pos}->${dstGi}:${dstPos}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        try {
          const swapped = swapSeatingPositions(evalBase, {
            srcGi: src.gi,
            srcPos: src.pos,
            dstGi,
            dstPos,
            forceLocked: false,
          });
          const after = computeSeatingMetrics(swapped);
          const deltaBalance = round1(after.balanceScore - baseMetrics.balanceScore);
          const penaltyGain = round2(baseMetrics.penalty - after.penalty);
          if (after.avoidViolations >= baseMetrics.avoidViolations && penaltyGain <= 0) {
            continue;
          }

          const dstRow = Math.floor(dstGi / colsPerRow);
          const srcRow = Math.floor(src.gi / colsPerRow);
          const notes: string[] = [];
          notes.push(relation === "same_desk" ? "拆开同桌" : "拆开同组");
          if (srcStu?.frontPriority && dstRow === 0) notes.push("保留前排");
          if (dstStu?.frontPriority && srcRow === 0) notes.push("不挤占前排");
          const newMatePos = dstPos % 2 === 0 ? dstPos + 1 : dstPos - 1;
          const newMateIdx = newMatePos >= 0 && newMatePos < dstGroup.length ? dstGroup[newMatePos] : null;
          if (typeof newMateIdx === "number" && students[newMateIdx]) {
            const sc = Number(students[newMateIdx].selfControl ?? 0.5);
            if (sc >= 0.7) notes.push(`新同桌${students[newMateIdx].name}自控较稳`);
          }
          const sign = deltaBalance >= 0 ? "+" : "";
          notes.push(`均衡分 ${sign}${deltaBalance}`);

          candidates.push({
            swap: {
              class_name: className,
              src_name: src.name,
              src_gi: src.gi,
              src_pos: src.pos,
              dst_name: dstName,
              dst_gi: dstGi,
              dst_pos: dstPos,
              delta_balance: deltaBalance,
              reason: `将${src.name}（第${src.gi + 1}组）与${dstName}（第${dstGi + 1}组）对调：${notes.join("，")}`,
            },
            avoidViolations: after.avoidViolations,
            frontMissed: after.frontMissed,
            deltaBalance,
            penaltyGain,
          });
        } catch {
          // Skip locked or invalid seats
        }
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.avoidViolations !== b.avoidViolations) return a.avoidViolations - b.avoidViolations;
    if (a.frontMissed !== b.frontMissed) return a.frontMissed - b.frontMissed;
    if (b.deltaBalance !== a.deltaBalance) return b.deltaBalance - a.deltaBalance;
    return b.penaltyGain - a.penaltyGain;
  });

  // Prefer diversity: if top candidates exist for two different dst seats, take top 2 distinct pairs
  const top: ReflexSeatingSwap[] = [];
  const usedPairs = new Set<string>();
  for (const c of candidates) {
    const k = [c.swap.src_name, c.swap.dst_name].sort().join("::");
    if (usedPairs.has(k)) continue;
    usedPairs.add(k);
    top.push(c.swap);
    if (top.length >= 2) break;
  }

  return {
    relation,
    pairNames,
    groupLabel: conflictGi !== null ? `第 ${conflictGi + 1} 组` : null,
    deskmateOfPrimary,
    swaps: top,
  };
}

// ---------------------------------------------------------------------------
// Points log scanner (14-day window)
// ---------------------------------------------------------------------------

interface PointsLogLite {
  id?: string;
  time?: string;
  target?: string;
  targets?: string[];
  delta?: number;
  reason?: string;
  kind?: string;
}

function summarizePointsForStudent(
  pointsState: Record<string, unknown> | null | undefined,
  studentName: string,
  todayIso: string,
  windowDays = 14,
): {
  deductCount: number;
  praiseCount: number;
  netDelta: number;
  latestPositiveReason: string | null;
} {
  if (!pointsState || !Array.isArray(pointsState.logs)) {
    return { deductCount: 0, praiseCount: 0, netDelta: 0, latestPositiveReason: null };
  }
  const clean = studentName.trim();
  let deductCount = 0;
  let praiseCount = 0;
  let netDelta = 0;
  let latestPositiveReason: string | null = null;

  for (const raw of pointsState.logs as PointsLogLite[]) {
    if (!raw || raw.kind === "redeem") continue;
    const names = Array.isArray(raw.targets) && raw.targets.length > 0
      ? raw.targets.map((x) => String(x || "").trim())
      : [String(raw.target || "").trim()];
    if (!names.includes(clean)) continue;
    const logDate = normalizeIsoDate(raw.time, todayIso);
    const age = daysBetweenIso(logDate, todayIso);
    if (age < 0 || age > windowDays) continue;
    const d = Number(raw.delta || 0);
    if (!Number.isFinite(d) || d === 0) continue;
    netDelta += d;
    if (d < 0) {
      deductCount += 1;
    } else if (d > 0) {
      praiseCount += 1;
      if (!latestPositiveReason && raw.reason) {
        latestPositiveReason = shortSnippet(String(raw.reason), 28);
      }
    }
  }
  return { deductCount, praiseCount, netDelta, latestPositiveReason };
}

// ---------------------------------------------------------------------------
// Parent communication drafts (先扬后抑, never auto-sent)
// ---------------------------------------------------------------------------

function buildConcernParentDrafts(params: {
  studentName: string;
  className?: string | null;
  topicLabel: string;
  repeatCount: number;
  summary: string;
  relationHint?: string | null;
  positiveAnchor?: string | null;
  scoreHint?: string | null;
}): ReflexParentDraft[] {
  const { studentName, topicLabel, repeatCount, summary, relationHint, positiveAnchor, scoreHint } = params;
  const issueLine = repeatCount >= 2
    ? `近两周已出现 ${repeatCount} 次${topicLabel}情况（本次：${shortSnippet(summary, 30)}）`
    : `今天课堂上出现${topicLabel}情况（${shortSnippet(summary, 30)}）`;
  const seatClause = relationHint ? `，${relationHint}` : "";
  const scoreClause = scoreHint ? `，近期${scoreHint}` : "";

  const gentleOpen = positiveAnchor
    ? `${studentName}家长您好，孩子最近在班里「${shortSnippet(positiveAnchor, 28)}」，表现很积极，这点先向您报个喜。`
    : `${studentName}家长您好，和您轻松同步一下孩子近期在班里的状态。`;

  const gentleBody =
    `${gentleOpen}另外提醒一个小细节：${issueLine}${seatClause}${scoreClause}。` +
    `我在学校会先找孩子单独聊聊，帮他把注意力拉回课堂。晚上在家也麻烦您顺口鼓励几句，一起帮他稳住节奏，不用太严肃。`;

  const objectiveOpen = positiveAnchor
    ? `${studentName}家长您好，同步一下近期在校观察（亮点：${shortSnippet(positiveAnchor, 24)}）。`
    : `${studentName}家长您好，向您同步一条近期在校观察记录。`;

  const objectiveBody =
    `${objectiveOpen}${issueLine}${seatClause}${scoreClause}。` +
    `班里计划接下来三天重点观察${relationHint ? "，并视情况微调座位" : ""}。方便的话也请您了解一下孩子近期作息和状态，我们三天后再反馈进展。`;

  return [
    {
      student_name: studentName,
      tone: "gentle",
      title: `温和版 · 发给${studentName}家长`,
      body: gentleBody,
    },
    {
      student_name: studentName,
      tone: "objective",
      title: `客观版 · 发给${studentName}家长`,
      body: objectiveBody,
    },
  ];
}

function buildPraiseParentDraft(params: {
  studentName: string;
  count14d: number;
  detail: string;
  extraFact?: string | null;
}): ReflexParentDraft {
  const { studentName, count14d, detail, extraFact } = params;
  const body =
    `${studentName}家长您好，和您报个喜：孩子近两周已连续 ${count14d} 次收到正向记录，这次是「${shortSnippet(detail, 32)}」` +
    `${extraFact ? `（${extraFact}）` : ""}。回家可以具体夸一夸孩子的这点坚持，继续保持。`;
  return {
    student_name: studentName,
    tone: "praise",
    title: `表扬版 · 发给${studentName}家长`,
    body,
  };
}

// ---------------------------------------------------------------------------
// 1. Student Event Reflex Evaluator
// ---------------------------------------------------------------------------

export function evaluateStudentEventReflex(input: StudentEventReflexInput): IngestReflexResult {
  const todayIso = normalizeIsoDate(input.nowIso, shanghaiTodayIso());
  const observedOn = normalizeIsoDate(input.observedOn, todayIso);
  const names = uniqueCleanNames(input.studentNames);
  const ids = Array.isArray(input.studentIds) ? input.studentIds.map((x) => String(x || "").trim()) : [];
  const idByName = new Map<string, string>();
  for (let i = 0; i < names.length; i += 1) {
    if (ids[i]) idByName.set(names[i], ids[i]);
  }
  const primaryName = names[0] || "该生";
  const className = String(input.className || "").trim() || null;
  const summary = String(input.summary || "").trim();
  const polarity = classifyEventPolarity(summary, input.topic);
  const topic = inferBehaviorTopic(summary, input.topic);
  const topicLabel = topicDisplayLabel(topic);

  const rawRecent = Array.isArray(input.recentEvents) ? input.recentEvents : [];
  const hasCurrentInRecent = Boolean(
    input.eventId && rawRecent.some((e) => e.event_id && e.event_id === input.eventId),
  );
  const combined: RecentStudentEventLite[] = hasCurrentInRecent
    ? rawRecent
    : [
        {
          event_id: input.eventId || "__current__",
          kind: input.kind || "interaction",
          summary,
          topic: input.topic || null,
          observed_on: observedOn,
          class_name: className,
          student_ids: ids.filter(Boolean),
          student_labels: names,
        },
        ...rawRecent,
      ];

  // Count 14-day same-polarity events per involved student & same pair
  let maxRepeat14d = 0;
  let maxRepeatStudent = primaryName;
  let samePairCount14d = 0;
  let recentPositiveAnchor: string | null = null;

  for (const stu of names) {
    const stuId = idByName.get(stu) || null;
    let cnt = 0;
    for (const evt of combined) {
      if (!eventMatchesStudent(evt, stu, stuId)) continue;
      const dt = normalizeIsoDate(evt.observed_on, todayIso);
      const age = daysBetweenIso(dt, todayIso);
      if (age < -1 || age > 30) continue;
      const p = classifyEventPolarity(String(evt.summary || ""), evt.topic);
      if (p === "positive" && stu === primaryName && !recentPositiveAnchor && evt.event_id !== input.eventId) {
        recentPositiveAnchor = shortSnippet(String(evt.summary || ""), 30);
      }
      if (age <= 14 && polarity !== "neutral" && p === polarity) {
        cnt += 1;
      }
    }
    if (cnt > maxRepeat14d) {
      maxRepeat14d = cnt;
      maxRepeatStudent = stu;
    }
  }

  if (names.length >= 2 && polarity === "concern") {
    const [a, b] = names;
    const idA = idByName.get(a) || null;
    const idB = idByName.get(b) || null;
    for (const evt of combined) {
      if (!eventMatchesStudent(evt, a, idA) || !eventMatchesStudent(evt, b, idB)) continue;
      const age = daysBetweenIso(normalizeIsoDate(evt.observed_on, todayIso), todayIso);
      if (age < -1 || age > 14) continue;
      if (classifyEventPolarity(String(evt.summary || ""), evt.topic) === "concern") {
        samePairCount14d += 1;
      }
    }
  }

  const pts = summarizePointsForStudent(input.pointsState, primaryName, todayIso, 14);
  if (!recentPositiveAnchor && pts.latestPositiveReason) {
    recentPositiveAnchor = pts.latestPositiveReason;
  }

  const openTaskMatches = (input.openTaskTitles || []).filter((t) =>
    names.some((n) => n.length >= 2 && String(t || "").includes(n)),
  );

  const zhixue = input.zhixueHint || null;
  const hasScoreDrop = Boolean(zhixue && typeof zhixue.delta_rate === "number" && zhixue.delta_rate <= -0.1);
  const scoreHintText = zhixue && typeof zhixue.delta_rate === "number" && zhixue.delta_rate <= -0.08
    ? `得分率较上次下降 ${Math.round(Math.abs(zhixue.delta_rate) * 100)} 个百分点`
    : zhixue && typeof zhixue.latest_rate === "number" && zhixue.latest_rate < 0.6
      ? `最近作业得分率 ${Math.round(zhixue.latest_rate * 100)}%`
      : null;

  const seatingAnalysis = polarity === "concern" && className
    ? findBestSeatingSwapsForStudents(input.seatingState, className, names, {
        topic,
        includePrimaryDeskmate: maxRepeat14d >= 2 && topic === "classroom_talk",
      })
    : { relation: "unknown" as const, pairNames: null, groupLabel: null, deskmateOfPrimary: null, swaps: [] };

  const dedupeKey = `student_event:${slugPart(className || "all")}:${names.slice(0, 2).map((n) => slugPart(n, 12)).sort().join("_")}:${topic}:${todayIso}`;

  const facts: string[] = [];
  if (polarity === "concern" && maxRepeat14d >= 2) {
    facts.push(
      samePairCount14d >= 2 && names.length >= 2
        ? `${names[0]}与${names[1]}近 14 天第 ${samePairCount14d} 次相关记录`
        : `${maxRepeatStudent}近 14 天第 ${maxRepeat14d} 次提醒记录`,
    );
  }
  if (seatingAnalysis.relation === "same_desk" && seatingAnalysis.pairNames) {
    facts.push(`两人当前在${seatingAnalysis.groupLabel || "同组"}同桌`);
  } else if (seatingAnalysis.relation === "same_group" && seatingAnalysis.pairNames) {
    facts.push(`两人当前同在${seatingAnalysis.groupLabel || "同一小组"}`);
  } else if (seatingAnalysis.deskmateOfPrimary && polarity === "concern" && topic === "classroom_talk") {
    facts.push(`${primaryName}当前同桌为${seatingAnalysis.deskmateOfPrimary}`);
  }
  if (pts.deductCount >= 2 || pts.netDelta <= -3) {
    facts.push(`近 14 天积分扣分 ${pts.deductCount} 次（净 ${pts.netDelta} 分）`);
  } else if (polarity === "positive" && (pts.praiseCount >= 2 || pts.netDelta >= 4)) {
    facts.push(`近 14 天积分净 +${pts.netDelta} 分`);
  }
  if (scoreHintText) facts.push(scoreHintText);
  if (recentPositiveAnchor && polarity === "concern") {
    facts.push(`近期亮点：${recentPositiveAnchor}`);
  }
  if (openTaskMatches.length > 0) {
    facts.push(`已有 ${openTaskMatches.length} 条相关未完成跟进`);
  }

  // Case A: Concern event
  if (polarity === "concern") {
    const isSeatedPair = seatingAnalysis.relation === "same_desk" || seatingAnalysis.relation === "same_group";
    const isAction =
      maxRepeat14d >= 2 ||
      (isSeatedPair && topic === "conflict") ||
      pts.deductCount >= 3 ||
      pts.netDelta <= -4 ||
      hasScoreDrop;

    const isNudge = !isAction && isSeatedPair;

    if (isAction || isNudge) {
      const relationHint = seatingAnalysis.relation === "same_desk" && seatingAnalysis.pairNames
        ? `目前和${seatingAnalysis.pairNames[1] === primaryName ? seatingAnalysis.pairNames[0] : seatingAnalysis.pairNames[1]}同桌`
        : seatingAnalysis.relation === "same_group"
          ? `目前在${seatingAnalysis.groupLabel || "同一小组"}`
          : null;

      const proposals: ReflexProposal[] = [];
      if (seatingAnalysis.swaps.length > 0) {
        const best = seatingAnalysis.swaps[0];
        proposals.push({
          id: "swap_seating_pair_1",
          kind: "swap_seating_pair",
          label: `换座：${best.src_name} ⇄ ${best.dst_name}`,
          summary: best.reason,
          payload: {
            class_name: best.class_name,
            src_name: best.src_name,
            src_gi: best.src_gi,
            src_pos: best.src_pos,
            dst_name: best.dst_name,
            dst_gi: best.dst_gi,
            dst_pos: best.dst_pos,
            delta_balance: best.delta_balance,
          },
        });
      }
      const dueDate = addDaysIso(todayIso, 3);
      const followupTitle = names.length >= 2 && isSeatedPair
        ? `复查 ${names[0]}、${names[1]} ${topicLabel}情况`
        : `跟进 ${primaryName} ${topicLabel}情况`;
      proposals.push({
        id: "create_followup_task",
        kind: "create_followup_task",
        label: "3 天后复查",
        summary: `添加待办「${followupTitle}」（截止 ${dueDate}）`,
        payload: {
          title: followupTitle,
          due_date: dueDate,
          note: `关联记录：${shortSnippet(summary, 60)}${facts.length ? `；${facts.slice(0, 2).join("，")}` : ""}`,
          class_name: className,
          student_names: names,
        },
      });
      if (className) {
        proposals.push({
          id: "append_comment_evidence",
          kind: "append_comment_evidence",
          label: "存入评语素材",
          summary: `为 ${names.join("、")} 写入一条阶段观察素材`,
          payload: {
            class_name: className,
            student_names: names,
            bullet: `[班务观察 ${observedOn}] ${shortSnippet(summary, 64)}`,
          },
        });
      }

      const headline =
        samePairCount14d >= 2 && seatingAnalysis.relation === "same_desk" && names.length >= 2
          ? `${names[0]}与${names[1]}近 14 天第 ${samePairCount14d} 次同桌${topicLabel}`
          : maxRepeat14d >= 2
            ? `${maxRepeatStudent}近 14 天第 ${maxRepeat14d} 次${topicLabel}`
            : seatingAnalysis.relation === "same_desk" && names.length >= 2
              ? `${names[0]}与${names[1]}当前同桌，已留意本次${topicLabel}`
              : `${primaryName}${topicLabel}触发关联提醒`;

      const summaryParts: string[] = [];
      if (seatingAnalysis.swaps.length > 0) {
        summaryParts.push(`已算好 ${seatingAnalysis.swaps.length} 套换座方案（最优：${seatingAnalysis.swaps[0].src_name} ⇄ ${seatingAnalysis.swaps[0].dst_name}）`);
      }
      if (isAction) {
        summaryParts.push(
          recentPositiveAnchor
            ? `已备好 2 版家长沟通草稿（已带入近期亮点「${shortSnippet(recentPositiveAnchor, 18)}」）`
            : "已备好温和/客观 2 版家长沟通草稿（仅复制，不自动发送）",
        );
      } else {
        summaryParts.push("首次记录暂不打扰家长，可先观察或直接微调座位");
      }

      const talkingPoints = [
        recentPositiveAnchor
          ? `先肯定具体亮点（${shortSnippet(recentPositiveAnchor, 22)}），再问本次${topicLabel}的真实原因`
          : `课后 1 分钟私下聊，不贴标签，只复述具体事实「${shortSnippet(summary, 24)}」`,
        seatingAnalysis.swaps.length > 0
          ? "和学生约定观察 3 天或征询微调座位意愿，把主动权留给学生"
          : "定一个下节课就能做到的小目标（如举手/记笔记），3 天后复盘",
      ];

      return {
        ok: true,
        level: isAction ? "action" : "nudge",
        source: "student_event",
        class_name: className,
        headline,
        summary: summaryParts.join("；"),
        facts: facts.slice(0, 4),
        ...(seatingAnalysis.swaps.length > 0 ? { seating_swaps: seatingAnalysis.swaps } : {}),
        ...(isAction
          ? {
              parent_drafts: buildConcernParentDrafts({
                studentName: primaryName,
                className,
                topicLabel,
                repeatCount: Math.max(1, maxRepeat14d),
                summary,
                relationHint,
                positiveAnchor: recentPositiveAnchor,
                scoreHint: scoreHintText,
              }),
            }
          : {}),
        talking_points: talkingPoints,
        proposals,
        chain_id: null,
        dedupe_key: dedupeKey,
        external_send: false,
      };
    }
  }

  // Case B: Positive event repeating
  if (polarity === "positive" && (maxRepeat14d >= 2 || pts.praiseCount >= 3)) {
    const praiseCount = Math.max(maxRepeat14d, pts.praiseCount);
    const proposals: ReflexProposal[] = [];
    if (className) {
      proposals.push({
        id: "award_points_delta",
        kind: "award_points_delta",
        label: `奖励 ${primaryName} +2 分`,
        summary: `近 14 天累计 ${praiseCount} 次正向表现，同步加 2 分`,
        payload: {
          class_name: className,
          scope: "student",
          target: primaryName,
          targets: names,
          delta: 2,
          reason: `连续${topicLabel}奖励`,
        },
      });
      proposals.push({
        id: "append_comment_evidence",
        kind: "append_comment_evidence",
        label: "存入评语素材",
        summary: `写入 ${names.join("、")} 期末评语亮点素材`,
        payload: {
          class_name: className,
          student_names: names,
          bullet: `[班务亮点 ${observedOn}] ${shortSnippet(summary, 64)}`,
        },
      });
    }
    return {
      ok: true,
      level: "nudge",
      source: "student_event",
      class_name: className,
      headline: `${primaryName}近 14 天第 ${praiseCount} 次正向记录`,
      summary: "已备好表扬草稿，可一键加分并收入期末评语素材。",
      facts: facts.length > 0 ? facts.slice(0, 4) : [`近 14 天累计 ${praiseCount} 次正向观察`],
      parent_drafts: [
        buildPraiseParentDraft({
          studentName: primaryName,
          count14d: praiseCount,
          detail: summary,
          extraFact: pts.netDelta > 0 ? `近期积分净 +${pts.netDelta} 分` : null,
        }),
      ],
      proposals,
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  // Default: quiet (first-time routine observation, zero spam)
  return {
    ok: true,
    level: "quiet",
    source: "student_event",
    class_name: className,
    headline: `已记录 ${names.join("、") || "学生"} 观察`,
    summary: facts[0] || "暂无异常叠加信号，已归入学生档案。",
    facts: facts.slice(0, 2),
    proposals: [],
    chain_id: null,
    dedupe_key: dedupeKey,
    external_send: false,
  };
}

// ---------------------------------------------------------------------------
// 2. Points Mutation Reflex Evaluator
// ---------------------------------------------------------------------------

export function evaluatePointsReflex(input: PointsReflexInput): IngestReflexResult {
  const todayIso = normalizeIsoDate(input.nowIso, shanghaiTodayIso());
  const delta = Math.round(Number(input.delta || 0));
  const className = input.className.trim();
  const names = uniqueCleanNames(
    input.scope === "student"
      ? (Array.isArray(input.targets) && input.targets.length > 0 ? input.targets : [input.target])
      : [input.target],
  );
  const primary = names[0] || input.target || "目标";
  const dedupeKey = `points:${slugPart(className)}:${slugPart(primary)}:${delta < 0 ? "neg" : "pos"}:${todayIso}`;

  if (input.scope === "group") {
    const logs = Array.isArray(input.pointsState.logs) ? (input.pointsState.logs as PointsLogLite[]) : [];
    let negCnt = 0;
    let posCnt = 0;
    let net = 0;
    for (const l of logs) {
      if (!l || l.kind !== "group" || String(l.target || "").trim() !== primary) continue;
      const age = daysBetweenIso(normalizeIsoDate(l.time, todayIso), todayIso);
      if (age < 0 || age > 14) continue;
      const d = Number(l.delta || 0);
      net += d;
      if (d < 0) negCnt += 1;
      else if (d > 0) posCnt += 1;
    }
    if (delta < 0 && (negCnt >= 3 || net <= -5)) {
      const dueDate = addDaysIso(todayIso, 3);
      return {
        ok: true,
        level: "action",
        source: "points",
        class_name: className,
        headline: `${primary}近 14 天已扣分 ${negCnt} 次（净 ${net} 分）`,
        summary: "建议找组长复盘小组纪律与分工，3 天后复查。",
        facts: [`本次：${input.reason || "扣分"} ${delta} 分`, `14 天小组净分 ${net} 分`],
        talking_points: [
          `先找${primary}组长了解近期扣分集中在作业还是课堂纪律`,
          "确认是否需要微调组内座位或师徒分工",
        ],
        proposals: [
          {
            id: "create_followup_task",
            kind: "create_followup_task",
            label: "3 天后复盘小组",
            summary: `添加待办「复盘 ${className} ${primary} 积分下滑」（截止 ${dueDate}）`,
            payload: {
              title: `复盘 ${className} ${primary} 积分下滑`,
              due_date: dueDate,
              note: `14 天扣分 ${negCnt} 次，净 ${net} 分；本次原因：${input.reason || "扣分"}`,
              class_name: className,
            },
          },
        ],
        chain_id: null,
        dedupe_key: dedupeKey,
        external_send: false,
      };
    }
    if (delta > 0 && (posCnt >= 3 || net >= 6)) {
      return {
        ok: true,
        level: "nudge",
        source: "points",
        class_name: className,
        headline: `${primary}近 14 天累计加分 ${posCnt} 次（净 +${net} 分）`,
        summary: "小组势头不错，可在班会点名表扬。",
        facts: [`本次：${input.reason || "加分"} +${delta} 分`, `14 天小组净分 +${net} 分`],
        proposals: [],
        chain_id: null,
        dedupe_key: dedupeKey,
        external_send: false,
      };
    }
    return {
      ok: true,
      level: "quiet",
      source: "points",
      class_name: className,
      headline: `已更新 ${primary} 积分`,
      summary: `${input.reason || "积分变动"} ${delta > 0 ? `+${delta}` : delta} 分`,
      facts: [],
      proposals: [],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  const stat = summarizePointsForStudent(input.pointsState, primary, todayIso, 14);
  const posAnchor = input.recentPositiveEvent || stat.latestPositiveReason || null;

  if (delta < 0 && (stat.deductCount >= 3 || stat.netDelta <= -5)) {
    const dueDate = addDaysIso(todayIso, 3);
    const facts = [
      `近 14 天扣分 ${stat.deductCount} 次，净 ${stat.netDelta} 分`,
      `本次：${input.reason || "扣分"}（${delta}）`,
    ];
    if (posAnchor) facts.push(`近期亮点：${posAnchor}`);
    return {
      ok: true,
      level: "action",
      source: "points",
      class_name: className,
      headline: `${primary}近 14 天扣分 ${stat.deductCount} 次（净 ${stat.netDelta} 分）`,
      summary: "积分连续下滑，已生成谈话要点与温和/客观家长草稿。",
      facts,
      parent_drafts: buildConcernParentDrafts({
        studentName: primary,
        className,
        topicLabel: "积分连续扣分",
        repeatCount: stat.deductCount,
        summary: input.reason || "课堂提醒",
        positiveAnchor: posAnchor,
      }),
      talking_points: [
        posAnchor ? `先肯定「${shortSnippet(posAnchor, 22)}」，避免孩子产生抵触` : "先问清最近连续扣分是不是因为作息、作业量或邻座干扰",
        "约定一个 3 天内可赚回加分的具体行动，给正向出口",
      ],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: "3 天后复查",
          summary: `添加待办「跟进 ${primary} 积分连续扣分」（截止 ${dueDate}）`,
          payload: {
            title: `跟进 ${primary} 积分连续扣分`,
            due_date: dueDate,
            note: `14 天扣分 ${stat.deductCount} 次，净 ${stat.netDelta} 分；本次：${input.reason || "扣分"}`,
            class_name: className,
            student_names: [primary],
          },
        },
        {
          id: "append_comment_evidence",
          kind: "append_comment_evidence",
          label: "存入评语素材",
          summary: `记入 ${primary} 阶段行为提醒素材`,
          payload: {
            class_name: className,
            student_names: [primary],
            bullet: `[积分观察 ${todayIso}] 近两周扣分 ${stat.deductCount} 次（本次：${shortSnippet(input.reason || "扣分", 32)}）`,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  if (delta > 0 && (stat.praiseCount >= 3 || stat.netDelta >= 6)) {
    return {
      ok: true,
      level: "nudge",
      source: "points",
      class_name: className,
      headline: `${primary}近 14 天加分 ${stat.praiseCount} 次（净 +${stat.netDelta} 分）`,
      summary: "正向表现稳定，已备好表扬草稿，可收入评语素材。",
      facts: [
        `近 14 天加分 ${stat.praiseCount} 次，净 +${stat.netDelta} 分`,
        `本次：${input.reason || "加分"}（+${delta}）`,
      ],
      parent_drafts: [
        buildPraiseParentDraft({
          studentName: primary,
          count14d: Math.max(stat.praiseCount, 2),
          detail: input.reason || "课堂表现优秀",
          extraFact: `近两周积分净 +${stat.netDelta} 分`,
        }),
      ],
      proposals: [
        {
          id: "append_comment_evidence",
          kind: "append_comment_evidence",
          label: "存入评语素材",
          summary: `为 ${primary} 写入正向积分亮点`,
          payload: {
            class_name: className,
            student_names: [primary],
            bullet: `[积分亮点 ${todayIso}] 近两周累计加分 ${stat.praiseCount} 次、净 +${stat.netDelta} 分（${shortSnippet(input.reason || "表现积极", 28)}）`,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  return {
    ok: true,
    level: "quiet",
    source: "points",
    class_name: className,
    headline: `已更新 ${primary} 积分`,
    summary: `${input.reason || "积分变动"} ${delta > 0 ? `+${delta}` : delta} 分`,
    facts: [],
    proposals: [],
    chain_id: null,
    dedupe_key: dedupeKey,
    external_send: false,
  };
}

// ---------------------------------------------------------------------------
// 3. Mentor Pair Check-in Reflex Evaluator
// ---------------------------------------------------------------------------

interface MentorLogLite {
  date?: string;
  time?: string;
  groupIndex?: number;
  label?: string;
  actorName?: string;
  partnerName?: string;
  topic?: string;
  delta?: number;
}

const MENTOR_NEG_RE = /未完成|缺席|没问|未问|敷衍|未落实|未讲|未达标|扣分|提醒|未打卡|拖拉/u;

export function evaluateMentorCheckinReflex(input: MentorCheckinReflexInput): IngestReflexResult {
  const todayIso = normalizeIsoDate(input.nowIso, shanghaiTodayIso());
  const className = input.className.trim();
  const actor = input.actorName.trim();
  const partner = String(input.partnerName || "").trim() || null;
  const isNegNow =
    (typeof input.delta === "number" && input.delta < 0) ||
    MENTOR_NEG_RE.test(`${input.label} ${input.topic || ""}`);

  const logs = Array.isArray(input.mentorState.logs) ? (input.mentorState.logs as MentorLogLite[]) : [];
  let posCnt = 0;
  let negCnt = 0;
  for (const log of logs) {
    if (!log) continue;
    const samePerson =
      String(log.actorName || "").trim() === actor ||
      (partner && String(log.partnerName || "").trim() === actor);
    if (!samePerson) continue;
    const d = normalizeIsoDate(log.date || log.time, todayIso);
    const age = daysBetweenIso(d, todayIso);
    if (age < 0 || age > 14) continue;
    const neg =
      (typeof log.delta === "number" && log.delta < 0) ||
      MENTOR_NEG_RE.test(`${log.label || ""} ${log.topic || ""}`);
    if (neg) negCnt += 1;
    else posCnt += 1;
  }

  const pairLabel = partner ? `${actor} / ${partner}` : actor;
  const dedupeKey = `mentor_pair:${slugPart(className)}:${slugPart(actor)}:${isNegNow ? "neg" : "pos"}:${todayIso}`;

  if (isNegNow && negCnt >= 2) {
    const dueDate = addDaysIso(todayIso, 3);
    return {
      ok: true,
      level: "action",
      source: "mentor_pair",
      class_name: className,
      headline: `师徒结对 ${pairLabel} 近 14 天 ${negCnt} 次未落实`,
      summary: "帮扶节奏出现卡顿，建议抽查或调整结对分工。",
      facts: [
        `第 ${input.groupIndex + 1} 组 · 本次：${input.label}`,
        `近 14 天未达标 ${negCnt} 次`,
      ],
      talking_points: [
        `分别问问${actor}${partner ? `和${partner}` : ""}，卡在时间不够还是题目难度不匹配`,
        "如持续无互动，可在下周座位调整时更换结对组合",
      ],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: "3 天后复查结对",
          summary: `添加待办「复查 ${pairLabel} 师徒帮扶落实情况」（截止 ${dueDate}）`,
          payload: {
            title: `复查 ${pairLabel} 师徒帮扶落实情况`,
            due_date: dueDate,
            note: `第 ${input.groupIndex + 1} 组近 14 天 ${negCnt} 次未落实（本次：${input.label}）`,
            class_name: className,
            student_names: partner ? [actor, partner] : [actor],
          },
        },
        {
          id: "append_comment_evidence",
          kind: "append_comment_evidence",
          label: "存入评语素材",
          summary: `记录 ${actor} 近期帮扶待跟进情况`,
          payload: {
            class_name: className,
            student_names: [actor],
            bullet: `[师徒观察 ${todayIso}] 近两周 ${negCnt} 次${input.label}，需继续督促落实`,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  if (!isNegNow && posCnt >= 3) {
    const names = partner ? [actor, partner] : [actor];
    const proposals: ReflexProposal[] = [];
    if (!input.pointsSynced) {
      proposals.push({
        id: "award_points_delta",
        kind: "award_points_delta",
        label: `奖励 ${pairLabel} +2 分`,
        summary: `近 14 天互助打卡 ${posCnt} 次，同步积分表扬`,
        payload: {
          class_name: className,
          scope: "student",
          target: actor,
          targets: names,
          delta: 2,
          reason: "师徒互助坚持打卡",
        },
      });
    }
    proposals.push({
      id: "append_comment_evidence",
      kind: "append_comment_evidence",
      label: "存入评语素材",
      summary: `把 ${pairLabel} 互助记录收入评语素材`,
      payload: {
        class_name: className,
        student_names: names,
        bullet: `[师徒亮点 ${todayIso}] 近两周完成「${input.label}」等互助 ${posCnt} 次${input.topic ? `（如：${shortSnippet(input.topic, 20)}）` : ""}`,
      },
    });
    return {
      ok: true,
      level: "nudge",
      source: "mentor_pair",
      class_name: className,
      headline: `师徒结对 ${pairLabel} 近 14 天互助 ${posCnt} 次`,
      summary: "互助打卡稳定，已备好表扬草稿，可收入期末评语素材。",
      facts: [
        `第 ${input.groupIndex + 1} 组 · 本次：${input.label}`,
        `近 14 天正向互助 ${posCnt} 次`,
      ],
      parent_drafts: [
        buildPraiseParentDraft({
          studentName: actor,
          count14d: posCnt,
          detail: `${input.label}${input.topic ? `（${shortSnippet(input.topic, 18)}）` : ""}`,
          extraFact: partner ? `与${partner}结对互助` : null,
        }),
      ],
      proposals,
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  return {
    ok: true,
    level: "quiet",
    source: "mentor_pair",
    class_name: className,
    headline: `已记录 ${actor} · ${input.label}`,
    summary: `第 ${input.groupIndex + 1} 组师徒记录已保存。`,
    facts: [],
    proposals: [],
    chain_id: null,
    dedupe_key: dedupeKey,
    external_send: false,
  };
}

// ---------------------------------------------------------------------------
// 4. Duty Roster Reflex Evaluator
// ---------------------------------------------------------------------------

export function evaluateDutyReflex(input: DutyReflexInput): IngestReflexResult {
  const todayIso = normalizeIsoDate(input.nowIso, shanghaiTodayIso());
  const className = input.className.trim();
  const recomputed = recomputeDutyFairness(cloneJson(input.dutyState));
  const fairness = (recomputed.fairness || {}) as {
    totalCounts?: Record<string, number>;
    fridayCounts?: Record<string, number>;
    maxSpread?: number;
    fridaySpread?: number;
  };
  const totalCounts = fairness.totalCounts || {};
  const fridayCounts = fairness.fridayCounts || {};
  const maxSpread = Number(fairness.maxSpread || 0);
  const fridaySpread = Number(fairness.fridaySpread || 0);
  const note = String(input.note || "").trim();

  const pickExtremes = (counts: Record<string, number>): { maxU: string; maxV: number; minU: string; minV: number } | null => {
    const entries = Object.entries(counts);
    if (entries.length < 2) return null;
    entries.sort((a, b) => b[1] - a[1]);
    return {
      maxU: entries[0][0],
      maxV: entries[0][1],
      minU: entries[entries.length - 1][0],
      minV: entries[entries.length - 1][1],
    };
  };

  const dedupeKey = `duty:${slugPart(className)}:${todayIso}`;

  if (fridaySpread >= 2 || maxSpread >= 3) {
    const ext = fridaySpread >= 2 ? pickExtremes(fridayCounts) : pickExtremes(totalCounts);
    const metricLabel = fridaySpread >= 2 ? "周五大扫除" : "累计值日";
    const spreadVal = fridaySpread >= 2 ? fridaySpread : maxSpread;
    const dueDate = addDaysIso(todayIso, 2);
    const swapHint = ext
      ? `建议下次将「${ext.maxU}」（${ext.maxV} 次）与「${ext.minU}」（${ext.minV} 次）对调一次`
      : "建议在排班表中微调一次轮次";

    return {
      ok: true,
      level: "nudge",
      source: "duty",
      class_name: className,
      headline: `${metricLabel}次数极差已达 ${spreadVal} 次`,
      summary: `${swapHint}，保持各组公平。`,
      facts: [
        ...(fridaySpread >= 2 ? [`周五大扫除极差：${fridaySpread} 次`] : []),
        ...(maxSpread >= 3 ? [`累计值日极差：${maxSpread} 次`] : []),
        ...(ext ? [`最多 ${ext.maxU}(${ext.maxV}) / 最少 ${ext.minU}(${ext.minV})`] : []),
      ],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: "提醒下周调班",
          summary: `添加待办「均衡 ${className} ${metricLabel}排班」（截止 ${dueDate}）`,
          payload: {
            title: `均衡 ${className} ${metricLabel}排班`,
            due_date: dueDate,
            note: swapHint,
            class_name: className,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  if (note && /请假|缺席|未扫|未做|漏扫|调班|生病/u.test(note)) {
    const dueDate = addDaysIso(todayIso, 1);
    return {
      ok: true,
      level: "nudge",
      source: "duty",
      class_name: className,
      headline: "值日备注含缺席/未完成情况",
      summary: `备注「${shortSnippet(note, 30)}」，可建一条明日补位/复查提醒。`,
      facts: [`备注：${shortSnippet(note, 36)}`],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: "明日补位提醒",
          summary: `添加待办「复查 ${className} 值日补位」（截止 ${dueDate}）`,
          payload: {
            title: `复查 ${className} 值日补位`,
            due_date: dueDate,
            note: `值日备注：${shortSnippet(note, 60)}`,
            class_name: className,
          },
        },
      ],
      chain_id: null,
      dedupe_key: `duty_note:${slugPart(className)}:${input.slotIndex}:${todayIso}`,
      external_send: false,
    };
  }

  return {
    ok: true,
    level: "quiet",
    source: "duty",
    class_name: className,
    headline: "值日状态已更新",
    summary: `当前累计极差 ${maxSpread}、周五大扫除极差 ${fridaySpread}，分布均衡。`,
    facts: [],
    proposals: [],
    chain_id: null,
    dedupe_key: dedupeKey,
    external_send: false,
  };
}

// ---------------------------------------------------------------------------
// 5. Document Intake Reflex Evaluator (Notice / Score Sheet / Worksheet)
// ---------------------------------------------------------------------------

const DELIVERABLE_KEYWORDS = [
  "安全承诺书",
  "知情同意书",
  "报名表",
  "回执单",
  "统计表",
  "汇总表",
  "申请表",
  "登记表",
  "健康表",
  "家长签字",
  "承诺书",
  "回执",
  "名单",
  "照片",
  "证明",
  "作品",
  "总结",
  "征文",
];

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

export function extractDeadlineIsoFromText(text: string, nowIso: string): {
  iso: string;
  raw: string;
} | null {
  const cleanNow = normalizeIsoDate(nowIso);
  const nowYear = Number(cleanNow.slice(0, 4));
  const nowDt = new Date(`${cleanNow}T00:00:00Z`);

  const pad2 = (n: number) => String(n).padStart(2, "0");

  // 1) Explicit YYYY-MM-DD / YYYY/M/D / YYYY年M月D日
  const fullMatch = text.match(/(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/u);
  if (fullMatch) {
    const y = Number(fullMatch[1]);
    const m = Number(fullMatch[2]);
    const d = Number(fullMatch[3]);
    if (y >= 2020 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { iso: `${y}-${pad2(m)}-${pad2(d)}`, raw: fullMatch[0].trim() };
    }
  }

  // 2) M月D日 / M月D号 (prefer occurrences near 截止/前/之前/上交/提交)
  const mdRe = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/gu;
  let bestMd: { iso: string; raw: string; score: number } | null = null;
  for (const m of text.matchAll(mdRe)) {
    const mo = Number(m[1]);
    const dy = Number(m[2]);
    if (mo < 1 || mo > 12 || dy < 1 || dy > 31) continue;
    let yr = nowYear;
    const candidate = `${yr}-${pad2(mo)}-${pad2(dy)}`;
    if (daysBetweenIso(candidate, cleanNow) > 180) {
      yr += 1;
    }
    const iso = `${yr}-${pad2(mo)}-${pad2(dy)}`;
    const idx = m.index ?? 0;
    const ctx = text.slice(Math.max(0, idx - 12), idx + m[0].length + 14);
    const score = /截止|之前|前|上交|提交|报送|交齐|回收|晚|上午|下午/u.test(ctx) ? 2 : 1;
    if (!bestMd || score > bestMd.score) {
      bestMd = { iso, raw: m[0].trim(), score };
    }
  }
  if (bestMd) return { iso: bestMd.iso, raw: bestMd.raw };

  // 3) Relative expressions: 明天 / 后天 / 今天 / 本周X / 下周X
  if (/后天/u.test(text)) return { iso: addDaysIso(cleanNow, 2), raw: "后天" };
  if (/明天|明日/u.test(text)) return { iso: addDaysIso(cleanNow, 1), raw: "明天" };
  const wkMatch = text.match(/(本|这|下)周([一二三四五六日天])/u);
  if (wkMatch && !Number.isNaN(nowDt.getTime())) {
    const curDay = nowDt.getUTCDay() === 0 ? 7 : nowDt.getUTCDay();
    const targetDay = WEEKDAY_MAP[wkMatch[2]];
    let diff = targetDay - curDay;
    if (wkMatch[1] === "下") diff += 7;
    else if (diff < 0) diff += 7;
    return { iso: addDaysIso(cleanNow, diff), raw: wkMatch[0] };
  }
  if (/今天|今日|当天/u.test(text) && /截止|前|上交|提交|交齐/u.test(text)) {
    return { iso: cleanNow, raw: "今天" };
  }
  return null;
}

export function extractDeliverablesFromText(text: string): string[] {
  const found: string[] = [];
  for (const kw of DELIVERABLE_KEYWORDS) {
    if (!text.includes(kw)) continue;
    // Skip shorter substring if a more specific compound term was already matched
    if (found.some((existing) => existing.includes(kw))) continue;
    found.push(kw);
    if (found.length >= 4) break;
  }
  return found;
}

export function evaluateDocumentIntakeReflex(input: DocumentIntakeReflexInput): IngestReflexResult {
  const todayIso = normalizeIsoDate(input.nowIso, shanghaiTodayIso());
  const title = String(input.title || "").trim();
  const fileName = String(input.fileName || "").trim();
  const body = String(input.text || "").trim();
  const className = String(input.className || "").trim() || null;
  const hay = `${title}\n${fileName}\n${body.slice(0, 6000)}`;
  const docLabel = title || fileName || "该文档";
  const dedupeSeed = input.sourceRef || `${docLabel}:${body.slice(0, 48)}`;
  const dedupeKey = `document:${slugPart(dedupeSeed, 36)}:${todayIso}`;

  const noticeCues =
    hay.match(/通知|各班|班主任|上交|提交|报送|截止|交齐|回收|报名|家长会|体检|疫苗|运动会|研学|秋游|评选|放假|安全教育|收费|征集/gu)
      ?.length ?? 0;
  const deadline = extractDeadlineIsoFromText(hay, todayIso);
  const deliverables = extractDeliverablesFromText(hay);

  const scoreCues =
    hay.match(/成绩单|成绩表|总分|平均分|均分|班级排名|年级排名|及格率|优秀率|得分率|月考|期中|期末|分数/gu)
      ?.length ?? 0;
  const worksheetCues =
    hay.match(/选择题|填空题|解答题|计算题|参考答案|一元一次方程|随堂测|课前小练|单元测试卷/gu)
      ?.length ?? 0;

  // 1) School/Class Notice detection -> action
  const isNotice =
    (noticeCues >= 2 && (Boolean(deadline) || deliverables.length >= 1)) ||
    (noticeCues >= 1 && Boolean(deadline) && deliverables.length >= 1);

  if (isNotice && worksheetCues < 3) {
    const dueDate = deadline?.iso || addDaysIso(todayIso, 2);
    const dueLabel = deadline ? `${deadline.raw}（${deadline.iso}）` : `建议 ${dueDate} 前`;
    const delivText = deliverables.length > 0 ? deliverables.join("、") : "相关材料";
    const facts: string[] = [];
    if (deadline) facts.push(`截止时间：${dueLabel}`);
    if (deliverables.length > 0) facts.push(`需收齐：${delivText}`);
    if (facts.length === 0) facts.push("识别为班级/学校事务通知");

    const noticeTitle = title || (deliverables.length > 0 ? `${deliverables[0]}收集` : "学校通知事项");
    const taskTitle = `收齐${className ? ` ${className} ` : ""}${delivText}`;
    const groupDraft =
      `各位家长好，接学校通知，麻烦大家在 ${deadline ? deadline.raw : dueDate} 前配合完成并上交：${delivText}。` +
      `请孩子按时带到班里交齐，如有疑问随时私信我，谢谢配合。`;

    return {
      ok: true,
      level: "action",
      source: "document",
      class_name: className,
      headline: `识别到通知截止：${deadline ? deadline.raw : "需收齐材料"}（${delivText}）`,
      summary: "已提取截止时间与上交清单，并备好家长群通知草稿（仅复制，不自动发送）。",
      facts,
      parent_drafts: [
        {
          student_name: className || "班级家长群",
          tone: "group_notice",
          title: `家长群通知草稿 · ${shortSnippet(noticeTitle, 18)}`,
          body: groupDraft,
        },
      ],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: `添加截止待办 (${dueDate.slice(5)})`,
          summary: `创建待办「${taskTitle}」（截止 ${dueDate}）`,
          payload: {
            title: taskTitle,
            due_date: dueDate,
            note: `来源：${shortSnippet(docLabel, 32)}；需收齐：${delivText}`,
            class_name: className,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  // 2) Score sheet detection -> nudge
  if (scoreCues >= 3 && worksheetCues < 3) {
    const dueDate = addDaysIso(todayIso, 1);
    return {
      ok: true,
      level: "nudge",
      source: "document",
      class_name: className,
      headline: `识别到成绩表：${shortSnippet(docLabel, 24)}`,
      summary: "可继续做分层对比、波动学生排查，并同步到排座均衡与评语素材。",
      facts: ["识别为成绩/学情汇总表", "支持零姓名家长会脱敏汇总"],
      proposals: [
        {
          id: "create_followup_task",
          kind: "create_followup_task",
          label: "安排学情复盘",
          summary: `添加待办「复盘 ${shortSnippet(docLabel, 22)} 波动名单」（截止 ${dueDate}）`,
          payload: {
            title: `复盘 ${shortSnippet(docLabel, 22)} 波动名单`,
            due_date: dueDate,
            note: "核对进步与下滑学生，更新帮扶结对与评语素材",
            class_name: className,
          },
        },
      ],
      chain_id: null,
      dedupe_key: dedupeKey,
      external_send: false,
    };
  }

  // 3) Worksheet / regular material -> quiet
  return {
    ok: true,
    level: "quiet",
    source: "document",
    class_name: className,
    headline: `已读取 ${shortSnippet(docLabel, 24)}`,
    summary: "普通教学材料，未发现待办截止项。",
    facts: [],
    proposals: [],
    chain_id: null,
    dedupe_key: dedupeKey,
    external_send: false,
  };
}

// ---------------------------------------------------------------------------
// External connector prompt block (zero forced-call failures for unbound teachers)
// ---------------------------------------------------------------------------

export function formatExternalServicesPromptBlock(input: ExternalServicesPromptInput): string {
  const qbList = Array.isArray(input.questionBanks) ? input.questionBanks : [];
  const connectedQbs = qbList.filter((q) => q.connected && q.enabled !== false);
  const unboundQbs = qbList.filter((q) => !(q.connected && q.enabled !== false));

  const qbLine = connectedQbs.length > 0
    ? `- 题库与全网检索：**全网免登录公开检索已就绪**（已绑定 ${connectedQbs.map((q) => q.label).join("、")}${unboundQbs.length > 0 ? `；未绑定：${unboundQbs.map((q) => q.label).join("、")}` : ""}） → 出题/找真题/组卷默认直接调 \`edupi_web_search(mode="k12_questions")\` 全网免登录拿公开题干并配合近 30 天旧卷避重与验算直出成品，**绝不主动让老师跳转外站登录下载**；仅老师明确点名用自有菁优/21世纪账号时再调用对应题库。`
    : `- 题库与全网检索：**全网免登录公开检索已就绪**（外部题库均未绑定：菁优网 / 21世纪教育） → **不要空跑报错，也不要拒不出题**；直接调用 \`edupi_web_search(mode="k12_questions")\` 全网免登录检索公开真题（或基于材料/AI 拟题）+ \`edupi_python_compute\` 验算先把成品交出来，AI 拟题部分诚实标注「AI 拟题，发前请核对」。`;

  const zxLine = input.zhixueConnected
    ? `- 智学网学情：**已绑定**（云端快照 ${input.zhixueSnapshotCount} 份） → 可直接查真实薄弱点与作业提交情况。`
    : input.zhixueSnapshotCount > 0
      ? `- 智学网学情：**未在线绑定**（保留历史快照 ${input.zhixueSnapshotCount} 份） → 可参考历史快照并提醒如学校有账号可绑定更新，严禁编造新成绩。`
      : `- 智学网学情：**未绑定** → 不要空跑报错；需要成绩分析时请老师直接发 Excel/CSV/截图即可，严禁编造不存在的学生真实分数或排名。`;

  const wslhLine = input.hasWslhToken
    ? "- 万事留痕（成长档案）：**已连接** → 可同步读取/写入对应成长记录。"
    : "- 万事留痕（成长档案）：**未连接** → 直接写入当前 EduPi 独立学生档案，无需阻断。";

  return [
    "## 当前工作区外部服务状态（按真实状态分支，绝不空跑报错）",
    qbLine,
    zxLine,
    wslhLine,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Pure comment evidence append helper (used by executeReflexActionCloud)
// ---------------------------------------------------------------------------

export function appendReflexEvidenceToCommentsState(
  rawCommentsState: Record<string, unknown>,
  params: { studentNames: string[]; bullet: string },
): { state: Record<string, unknown>; touchedStudents: number } {
  const state = cloneJson(rawCommentsState);
  const students = Array.isArray(state.students)
    ? (state.students as Array<Record<string, unknown>>)
    : [];
  const targetSet = new Set(uniqueCleanNames(params.studentNames));
  const bullet = String(params.bullet || "").trim().slice(0, 140);
  if (!bullet || targetSet.size === 0) {
    return { state, touchedStudents: 0 };
  }

  let touchedStudents = 0;
  for (const st of students) {
    const name = String(st.name || "").trim();
    if (!targetSet.has(name)) continue;
    const ev = (st.evidence && typeof st.evidence === "object" && !Array.isArray(st.evidence)
      ? st.evidence
      : {}) as Record<string, unknown>;
    const events = Array.isArray(ev.events) ? ev.events.map((x) => String(x)) : [];
    if (!events.includes(bullet)) {
      events.unshift(bullet);
      ev.events = events.slice(0, 40);
      st.evidence = ev;
      if (st.richness === "偏少" && events.length >= 2) {
        st.richness = "适中";
      }
      touchedStudents += 1;
    }
  }
  state.students = students;
  return { state, touchedStudents };
}

// ---------------------------------------------------------------------------
// Thin Cloud DB Orchestration (service_role adminDb, strictly workspace-scoped)
// ---------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminDbLike = any;

function stableHashHex(raw: string): string {
  // 64-bit split FNV-1a deterministic hex (runtime-agnostic, handles full Unicode / Chinese names)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

export async function persistReflexActionChainIfNeeded(
  adminDb: AdminDbLike,
  workspaceId: string,
  reflex: IngestReflexResult,
): Promise<string | null> {
  if (reflex.level !== "action") return null;
  try {
    const cleanRef = String(reflex.dedupe_key || "").slice(0, 140) || `reflex:${Date.now()}`;
    const wsTag = workspaceId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "ws";
    const chainId = `chn_rfx_${wsTag}_${stableHashHex(`${workspaceId}:${cleanRef}`)}`;
    const nowIso = new Date().toISOString();
    const followupIso = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const row = {
      chain_id: chainId,
      workspace_id: workspaceId,
      trigger_kind: "ingest_reflex",
      source_ref: cleanRef,
      class_name: String(reflex.class_name || "").trim(),
      subject_name: "",
      title: reflex.headline.slice(0, 120),
      summary: reflex.summary.slice(0, 320),
      status: "detected",
      priority: reflex.source === "document" ? 78 : 74,
      facts_json: {
        source: reflex.source,
        facts: reflex.facts,
        seating_swaps: reflex.seating_swaps || [],
        parent_drafts: reflex.parent_drafts || [],
        talking_points: reflex.talking_points || [],
        external_send: false,
      },
      proposals_json: reflex.proposals.map((p) => ({
        id: p.id,
        kind: p.kind,
        label: p.label,
        summary: p.summary,
        status: "pending",
        payload: p.payload,
      })),
      next_followup_at: followupIso,
      updated_at: nowIso,
    };
    const { data, error } = await adminDb
      .from("l4_action_chains")
      .upsert(row, { onConflict: "workspace_id,trigger_kind,source_ref" })
      .select("chain_id")
      .maybeSingle();
    if (error) {
      console.warn("[ingest-reflex] persist l4_action_chains skipped:", error.message);
      return null;
    }
    const persistedId = String(data?.chain_id || chainId);
    reflex.chain_id = persistedId;
    return persistedId;
  } catch (err) {
    console.warn("[ingest-reflex] persist exception:", err);
    return null;
  }
}

function extractZhixueHintForStudent(
  snapRows: Array<Record<string, unknown>>,
  studentName: string,
): ZhixueStudentHint | null {
  const clean = studentName.trim();
  if (!clean || snapRows.length === 0) return null;
  const rates: number[] = [];
  let tier: string | null = null;
  let examTitle: string | null = null;

  for (const snap of snapRows) {
    const reports = Array.isArray(snap.reports_json) ? (snap.reports_json as Array<Record<string, unknown>>) : [];
    for (const rep of reports) {
      const stuList = Array.isArray(rep.students)
        ? (rep.students as Array<Record<string, unknown>>)
        : [];
      const hit = stuList.find((s) => String(s?.name || "").trim() === clean);
      if (hit) {
        const rawRate = Number(hit.scoreRate ?? hit.score_rate ?? hit.rate);
        if (Number.isFinite(rawRate)) {
          rates.push(rawRate > 1 ? rawRate / 100 : rawRate);
          if (!examTitle && (rep.title || rep.name)) {
            examTitle = String(rep.title || rep.name);
          }
        }
      }
      if (rates.length >= 2) break;
    }
    const studentsJson = Array.isArray(snap.students_json)
      ? (snap.students_json as Array<Record<string, unknown>>)
      : [];
    const sHit = studentsJson.find((s) => String(s?.name || "").trim() === clean);
    if (sHit && !tier && (sHit.tier || sHit.level)) {
      tier = String(sHit.tier || sHit.level);
    }
    if (rates.length >= 2) break;
  }

  if (rates.length === 0 && !tier) return null;
  return {
    student_name: clean,
    latest_rate: rates.length > 0 ? rates[0] : null,
    delta_rate: rates.length >= 2 ? round2(rates[0] - rates[1]) : null,
    tier,
    exam_title: examTitle,
  };
}

export async function runStudentEventReflexCloud(
  adminDb: AdminDbLike,
  workspaceId: string,
  params: {
    eventId?: string | null;
    studentIds?: string[];
    studentNames?: string[];
    className?: string | null;
    kind?: string | null;
    summary: string;
    topic?: string | null;
    observedOn?: string | null;
  },
): Promise<IngestReflexResult> {
  const todayIso = shanghaiTodayIso();
  const cutoff30 = addDaysIso(todayIso, -31);
  let resolvedNames = uniqueCleanNames(params.studentNames || []);
  let resolvedClass = String(params.className || "").trim() || null;

  const resolvedIds = uniqueCleanNames(params.studentIds || []);
  if ((resolvedNames.length === 0 || !resolvedClass) && resolvedIds.length > 0) {
    const { data: profs } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", workspaceId)
      .in("student_id", resolvedIds.slice(0, 12))
      .is("deleted_at", null);
    if (Array.isArray(profs)) {
      const nameById = new Map<string, string>();
      for (const p of profs as Array<{ student_id?: string; name?: string }>) {
        if (p.student_id && p.name) nameById.set(String(p.student_id), String(p.name).trim());
      }
      if (resolvedNames.length === 0) {
        resolvedNames = uniqueCleanNames(resolvedIds.map((sid) => nameById.get(sid) || ""));
      }
      if (!resolvedClass) {
        const firstCls = profs.find((p: { class_name?: string }) => String(p.class_name || "").trim());
        if (firstCls?.class_name) resolvedClass = String(firstCls.class_name).trim();
      }
    }
  }

  const studiosQuery = adminDb
    .from("classroom_studios")
    .select("kind,class_name,state_json")
    .eq("workspace_id", workspaceId)
    .in("kind", ["seating", "points"]);
  const scopedStudiosQuery = resolvedClass ? studiosQuery.eq("class_name", resolvedClass) : studiosQuery.limit(10);

  const [evRes, stRes, zxRes, taskRes] = await Promise.all([
    adminDb
      .from("student_events")
      .select("event_id,kind,summary,topic,observed_on,class_name,student_ids,student_labels")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .gte("observed_on", cutoff30)
      .order("observed_on", { ascending: false })
      .order("recorded_at", { ascending: false })
      .limit(120),
    scopedStudiosQuery,
    adminDb
      .from("zhixue_snapshots")
      .select("reports_json,students_json")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(2),
    adminDb
      .from("tasks")
      .select("title")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("stage", "done")
      .limit(40),
  ]);

  const studios = Array.isArray(stRes.data)
    ? (stRes.data as Array<{ kind?: string; class_name?: string; state_json?: Record<string, unknown> }>)
    : [];
  const seatingRow = studios.find((r) => r.kind === "seating");
  const pointsRow = studios.find((r) => r.kind === "points");
  if (!resolvedClass && seatingRow?.class_name) {
    resolvedClass = String(seatingRow.class_name).trim();
  }

  const zhixueHint = resolvedNames[0]
    ? extractZhixueHintForStudent(Array.isArray(zxRes.data) ? zxRes.data : [], resolvedNames[0])
    : null;

  if (evRes.error) {
    console.warn("[ingest-reflex] student_events query error:", evRes.error.message);
  }
  const reflex = evaluateStudentEventReflex({
    eventId: params.eventId || null,
    className: resolvedClass,
    kind: params.kind || "interaction",
    studentIds: resolvedIds,
    studentNames: resolvedNames,
    summary: params.summary,
    topic: params.topic || null,
    observedOn: params.observedOn || todayIso,
    recentEvents: Array.isArray(evRes.data) ? (evRes.data as RecentStudentEventLite[]) : [],
    seatingState: seatingRow?.state_json || null,
    pointsState: pointsRow?.state_json || null,
    zhixueHint,
    openTaskTitles: Array.isArray(taskRes.data)
      ? taskRes.data.map((t: { title?: string }) => String(t.title || ""))
      : [],
    nowIso: todayIso,
  });

  if (reflex.level === "action") {
    await persistReflexActionChainIfNeeded(adminDb, workspaceId, reflex);
  }
  return reflex;
}

export async function runPointsReflexCloud(
  adminDb: AdminDbLike,
  workspaceId: string,
  params: Omit<PointsReflexInput, "recentPositiveEvent">,
): Promise<IngestReflexResult> {
  const todayIso = shanghaiTodayIso();
  let recentPositiveEvent: string | null = null;
  const primary = params.scope === "student"
    ? (Array.isArray(params.targets) && params.targets.length > 0 ? params.targets[0] : params.target)
    : "";

  if (primary && params.delta < 0) {
    try {
      const cutoff30 = addDaysIso(todayIso, -31);
      const { data: evRows } = await adminDb
        .from("student_events")
        .select("summary,topic,student_labels")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .gte("observed_on", cutoff30)
        .order("observed_on", { ascending: false })
        .limit(40);
      for (const r of (evRows || []) as RecentStudentEventLite[]) {
        if (!extractLabels(r).includes(primary.trim())) continue;
        if (classifyEventPolarity(String(r.summary || ""), r.topic) === "positive") {
          recentPositiveEvent = shortSnippet(String(r.summary || ""), 30);
          break;
        }
      }
    } catch {
      // Best-effort positive anchor lookup
    }
  }

  const reflex = evaluatePointsReflex({ ...params, recentPositiveEvent, nowIso: todayIso });
  if (reflex.level === "action") {
    await persistReflexActionChainIfNeeded(adminDb, workspaceId, reflex);
  }
  return reflex;
}

export async function runMentorCheckinReflexCloud(
  adminDb: AdminDbLike,
  workspaceId: string,
  params: MentorCheckinReflexInput,
): Promise<IngestReflexResult> {
  const reflex = evaluateMentorCheckinReflex({ ...params, nowIso: shanghaiTodayIso() });
  if (reflex.level === "action") {
    await persistReflexActionChainIfNeeded(adminDb, workspaceId, reflex);
  }
  return reflex;
}

export async function runDutyReflexCloud(
  adminDb: AdminDbLike,
  workspaceId: string,
  params: DutyReflexInput,
): Promise<IngestReflexResult> {
  const reflex = evaluateDutyReflex({ ...params, nowIso: shanghaiTodayIso() });
  if (reflex.level === "action") {
    await persistReflexActionChainIfNeeded(adminDb, workspaceId, reflex);
  }
  return reflex;
}

export async function executeReflexActionCloud(
  adminDb: AdminDbLike,
  workspaceId: string,
  userId: string,
  params: {
    kind: string;
    payload: Record<string, unknown>;
    chainId?: string | null;
    proposalId?: string | null;
  },
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const kind = String(params.kind || "").trim();
  const payload = params.payload && typeof params.payload === "object" ? params.payload : {};
  const todayIso = shanghaiTodayIso();
  const nowIso = new Date().toISOString();

  const markChainProposalDone = async (execSummary: string) => {
    const chainId = String(params.chainId || "").trim();
    if (!chainId) return;
    try {
      const { data: cRow } = await adminDb
        .from("l4_action_chains")
        .select("chain_id,proposals_json,status")
        .eq("workspace_id", workspaceId)
        .eq("chain_id", chainId)
        .maybeSingle();
      if (!cRow) return;
      const list = Array.isArray(cRow.proposals_json)
        ? (cRow.proposals_json as Array<Record<string, unknown>>)
        : [];
      const nextList = list.map((p) => {
        const hit = (params.proposalId && p.id === params.proposalId) || p.kind === kind;
        return hit ? { ...p, status: "done", executed_at: nowIso, result_summary: execSummary } : p;
      });
      await adminDb
        .from("l4_action_chains")
        .update({
          proposals_json: nextList,
          status: cRow.status === "detected" || cRow.status === "notified" ? "in_progress" : cRow.status,
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("chain_id", chainId);
    } catch {
      // Best-effort chain status sync
    }
  };

  if (kind === "swap_seating_pair") {
    const className = String(payload.class_name || "").trim();
    const srcGi = Number(payload.src_gi);
    const srcPos = Number(payload.src_pos);
    const dstGi = Number(payload.dst_gi);
    const dstPos = Number(payload.dst_pos);
    if (!className || !Number.isInteger(srcGi) || !Number.isInteger(srcPos) || !Number.isInteger(dstGi) || !Number.isInteger(dstPos)) {
      return { status: 400, body: { ok: false, error: "invalid_payload", message: "换座参数不完整", external_send: false } };
    }
    const { data: row, error: readErr } = await adminDb
      .from("classroom_studios")
      .select("studio_id,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("class_name", className)
      .eq("kind", "seating")
      .maybeSingle();
    if (readErr) {
      return { status: 500, body: { ok: false, error: "db_error", message: readErr.message, external_send: false } };
    }
    if (!row) {
      return { status: 404, body: { ok: false, error: "studio_not_found", message: `未找到 ${className} 座位表`, external_send: false } };
    }
    const nextState = swapSeatingPositions((row.state_json || {}) as Record<string, unknown>, {
      srcGi,
      srcPos,
      dstGi,
      dstPos,
      forceLocked: payload.force_locked === true,
    });
    const { data: updated, error: updErr } = await adminDb
      .from("classroom_studios")
      .update({
        revision: Number(row.revision || 1) + 1,
        state_json: nextState,
        updated_by: userId,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("studio_id", row.studio_id)
      .eq("revision", row.revision)
      .select("studio_id,revision,state_json,updated_at")
      .maybeSingle();
    if (updErr) {
      return { status: 500, body: { ok: false, error: "db_error", message: updErr.message, external_send: false } };
    }
    if (!updated) {
      return { status: 409, body: { ok: false, error: "revision_conflict", message: "座位表已被更新，请刷新后重试", external_send: false } };
    }
    const srcName = String(payload.src_name || `第${srcGi + 1}组`).trim();
    const dstName = String(payload.dst_name || `第${dstGi + 1}组`).trim();
    const summary = `已完成换座：${srcName} ⇄ ${dstName}`;
    await markChainProposalDone(summary);
    return {
      status: 200,
      body: { ok: true, kind, summary, revision: updated.revision, studio_id: updated.studio_id, external_send: false },
    };
  }

  if (kind === "create_followup_task") {
    const title = String(payload.title || "").trim().slice(0, 120);
    if (!title) {
      return { status: 400, body: { ok: false, error: "missing_title", message: "请提供待办标题", external_send: false } };
    }
    const rawDue = String(payload.due_date || "").trim();
    const dueDate = /^\d{4}-\d{2}-\d{2}$/u.test(rawDue) ? rawDue : addDaysIso(todayIso, 3);
    const note = String(payload.note || "").trim().slice(0, 400);
    const taskId = `tsk-rfx-${crypto.randomUUID().slice(0, 12)}`;
    const { error: insErr } = await adminDb.from("tasks").insert({
      workspace_id: workspaceId,
      task_id: taskId,
      title,
      due_date: dueDate,
      note,
      stage: "todo",
      status: "planned",
      revision: 1,
      task: { task_id: taskId, title, due_date: dueDate, note, stage: "todo", source: "ingest_reflex" },
      external_send: false,
    });
    if (insErr) {
      return { status: 500, body: { ok: false, error: "db_error", message: insErr.message, external_send: false } };
    }
    const summary = `已添加待办「${title}」（截止 ${dueDate}）`;
    await markChainProposalDone(summary);
    return {
      status: 200,
      body: { ok: true, kind, task_id: taskId, title, due_date: dueDate, summary, external_send: false },
    };
  }

  if (kind === "append_comment_evidence") {
    const className = String(payload.class_name || "").trim();
    const studentNames = uniqueCleanNames(Array.isArray(payload.student_names) ? payload.student_names : []);
    const bullet = String(payload.bullet || "").trim().slice(0, 140);
    if (!className || studentNames.length === 0 || !bullet) {
      return { status: 400, body: { ok: false, error: "invalid_payload", message: "评语素材参数不完整", external_send: false } };
    }
    const { data: existingRow } = await adminDb
      .from("classroom_studios")
      .select("studio_id,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("class_name", className)
      .eq("kind", "comments")
      .maybeSingle();

    let row = existingRow as { studio_id: string; revision: number; state_json: Record<string, unknown> } | null;
    if (!row) {
      const { data: rosterRows } = await adminDb
        .from("student_profiles")
        .select("name")
        .eq("workspace_id", workspaceId)
        .eq("class_name", className)
        .is("deleted_at", null)
        .limit(120);
      const rosterNames = uniqueCleanNames([
        ...((rosterRows || []) as Array<{ name?: string }>).map((r) => r.name),
        ...studentNames,
      ]);
      const initState = buildDefaultStudioFromRoster(className, "comments", rosterNames);
      const { data: created, error: createErr } = await adminDb
        .from("classroom_studios")
        .insert({
          workspace_id: workspaceId,
          studio_id: makeStudioId(className, "comments"),
          class_name: className,
          kind: "comments",
          schema_version: 1,
          revision: 1,
          source: "ingest_reflex",
          snapshot_as_of: todayIso,
          state_json: initState,
          updated_by: userId,
        })
        .select("studio_id,revision,state_json")
        .single();
      if (createErr) {
        return { status: 500, body: { ok: false, error: "db_error", message: createErr.message, external_send: false } };
      }
      row = created;
    }

    const { state: nextCm, touchedStudents } = appendReflexEvidenceToCommentsState(row!.state_json || {}, {
      studentNames,
      bullet,
    });
    if (touchedStudents > 0) {
      const { error: updErr } = await adminDb
        .from("classroom_studios")
        .update({
          revision: Number(row!.revision || 1) + 1,
          state_json: nextCm,
          updated_by: userId,
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("studio_id", row!.studio_id);
      if (updErr) {
        return { status: 500, body: { ok: false, error: "db_error", message: updErr.message, external_send: false } };
      }
    }
    const summary = touchedStudents > 0
      ? `已存入 ${touchedStudents} 名学生评语素材`
      : "该条素材已存在，未重复写入";
    await markChainProposalDone(summary);
    return {
      status: 200,
      body: { ok: true, kind, touched_students: touchedStudents, summary, external_send: false },
    };
  }

  if (kind === "award_points_delta") {
    const className = String(payload.class_name || "").trim();
    const scope = payload.scope === "group" ? "group" : "student";
    const target = String(payload.target || "").trim();
    const targets = Array.isArray(payload.targets) ? uniqueCleanNames(payload.targets) : undefined;
    const delta = Math.round(Number(payload.delta || 0));
    const reason = String(payload.reason || "课堂表现奖励").trim().slice(0, 80);
    if (!className || (!target && (!targets || targets.length === 0)) || !Number.isFinite(delta) || delta === 0) {
      return { status: 400, body: { ok: false, error: "invalid_payload", message: "积分参数不完整", external_send: false } };
    }
    const { data: existingRow } = await adminDb
      .from("classroom_studios")
      .select("studio_id,revision,state_json")
      .eq("workspace_id", workspaceId)
      .eq("class_name", className)
      .eq("kind", "points")
      .maybeSingle();
    let row = existingRow as { studio_id: string; revision: number; state_json: Record<string, unknown> } | null;
    if (!row) {
      const { data: rosterRows } = await adminDb
        .from("student_profiles")
        .select("name")
        .eq("workspace_id", workspaceId)
        .eq("class_name", className)
        .is("deleted_at", null)
        .limit(120);
      const rosterNames = uniqueCleanNames([
        ...((rosterRows || []) as Array<{ name?: string }>).map((r) => r.name),
        ...(targets || []),
        target,
      ]);
      const initState = buildDefaultStudioFromRoster(className, "points", rosterNames);
      const { data: created, error: createErr } = await adminDb
        .from("classroom_studios")
        .insert({
          workspace_id: workspaceId,
          studio_id: makeStudioId(className, "points"),
          class_name: className,
          kind: "points",
          schema_version: 1,
          revision: 1,
          source: "ingest_reflex",
          snapshot_as_of: todayIso,
          state_json: initState,
          updated_by: userId,
        })
        .select("studio_id,revision,state_json")
        .single();
      if (createErr) {
        return { status: 500, body: { ok: false, error: "db_error", message: createErr.message, external_send: false } };
      }
      row = created;
    }
    const nextPt = mutatePointsState(row!.state_json || {}, {
      scope,
      target: target || (targets?.[0] ?? ""),
      targets,
      delta,
      reason,
    });
    const { data: updated, error: updErr } = await adminDb
      .from("classroom_studios")
      .update({
        revision: Number(row!.revision || 1) + 1,
        state_json: nextPt,
        updated_by: userId,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("studio_id", row!.studio_id)
      .eq("revision", row!.revision)
      .select("studio_id,revision")
      .maybeSingle();
    if (updErr) {
      return { status: 500, body: { ok: false, error: "db_error", message: updErr.message, external_send: false } };
    }
    if (!updated) {
      return { status: 409, body: { ok: false, error: "revision_conflict", message: "积分表已被更新，请刷新后重试", external_send: false } };
    }
    const who = targets && targets.length > 1 ? targets.join("、") : (target || targets?.[0] || "");
    const summary = `已为 ${who} ${delta > 0 ? `+${delta}` : delta} 分（${reason}）`;
    await markChainProposalDone(summary);
    return {
      status: 200,
      body: { ok: true, kind, summary, revision: updated.revision, external_send: false },
    };
  }

  return {
    status: 400,
    body: { ok: false, error: "unsupported_reflex_action", message: `不支持的操作类型：${kind}`, external_send: false },
  };
}
