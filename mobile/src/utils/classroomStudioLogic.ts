// Pure deterministic client logic for the 5 native Classroom Studios (M72.5).
// Mirrors Seat Studio v2, Duty Roster v2, Points Board v2, Comment Studio v2, and Parent Meeting v2.
// Zero React Native dependencies — directly testable under Node.js `node --test`.

export type ClassroomStudioKind =
  | 'points'
  | 'duty'
  | 'seating'
  | 'comments'
  | 'parent_meeting'
  | 'mentor_pair';

export interface MentorPairGroup {
  groupIndex: number;
  groupLabel: string;
  members: string[];
  mentors: string[];
  apprentices: string[];
}

export interface MentorCheckinLog {
  id: string;
  date: string;
  time: string;
  groupIndex: number;
  groupLabel: string;
  rubricId: string;
  label: string;
  actor: 'mentor' | 'apprentice' | 'both' | string;
  actorName: string;
  partnerName?: string;
  topic?: string;
  delta?: number;
  pointsLogId?: string;
}

export interface MentorPairStudioState {
  version?: number;
  generatedAt?: string;
  className?: string;
  source?: string;
  syncedFromSeatingAt?: string | null;
  pairs: MentorPairGroup[];
  logs: MentorCheckinLog[];
}

export interface PointsStudent {
  name: string;
  group: string;
  total: number;
  balance: number;
}

export interface PointsRule {
  id: string;
  label: string;
  delta: number;
  scope: 'student' | 'group' | 'both' | string;
}

export interface PointsReward {
  id: string;
  name: string;
  cost: number;
  desc?: string;
}

export interface PointsLog {
  id?: string;
  time: string;
  target: string;
  targets?: string[];
  delta: number;
  reason: string;
  kind: 'student' | 'group' | 'redeem' | string;
}

export interface PointsStudioState {
  version?: number;
  generatedAt?: string;
  className?: string;
  source?: string;
  students: PointsStudent[];
  rules: PointsRule[];
  rewards: PointsReward[];
  logs: PointsLog[];
}

export interface GroupPointsRow {
  group: string;
  memberCount: number;
  totalSum: number;
  avgTotal: number;
  balanceSum: number;
  members: PointsStudent[];
}

export interface DutySlot {
  week: number;
  dayIndex: number;
  date: string;
  weekday: string;
  isHeavy: boolean;
  unit: string;
  assignments: { role: string; name: string }[];
  done: boolean;
  note: string;
}

export interface DutyFairness {
  totalCounts: Record<string, number>;
  fridayCounts: Record<string, number>;
  maxSpread: number;
  fridaySpread: number;
}

export interface DutyStudioState {
  version?: number;
  generatedAt?: string;
  className?: string;
  mode?: 'group' | 'student' | string;
  startDate?: string;
  weeks?: number;
  daysPerWeek?: number;
  units: string[];
  prevTotal?: Record<string, number>;
  prevFriday?: Record<string, number>;
  slots: DutySlot[];
  fairness?: DutyFairness;
}

export interface SeatStudent {
  name: string;
  gender?: string;
  className?: string;
  scores?: Record<string, number>;
  talkative?: number;
  selfControl?: number;
  leadership?: number;
  emotionStable?: number;
  frontPriority?: boolean;
  frontReason?: string;
  note?: string;
  dimSource?: string;
  inferredReasons?: string[];
  edupiTraits?: string[];
  edupiInsights?: string[];
  edupiLatestEvent?: string;
  total?: number;
  rank?: number;
  slot?: number;
  biasDir?: string;
}

export interface SeatPairRule {
  a: string;
  b: string;
  active?: boolean;
  source?: string;
  reason?: string;
  date?: string;
}

export interface SeatingStudioState {
  version?: number;
  generatedAt?: string;
  className?: string;
  source?: string;
  configured?: boolean;
  confirmed?: boolean;
  confirmedAt?: string | null;
  layoutMode?: 'group' | 'desk' | string;
  groupSize?: number;
  groupSizes?: number[];
  podiumPos?: 'top' | 'bottom' | string;
  colsPerRow?: number;
  groupCount?: number;
  students: SeatStudent[];
  groups: (number | null)[][];
  lockedNames?: string[];
  avoidPairs?: SeatPairRule[];
  buddyPairs?: SeatPairRule[];
  initialMetrics?: {
    penalty?: number;
    balanceScore?: number;
    avoidViolations?: number;
    frontMissed?: number;
    balanceSD?: Record<string, number>;
  };
}

export interface SeatCoord {
  gi: number;
  pos: number;
}

export interface SeatAvoidViolation {
  gi: number;
  a: string;
  b: string;
  sameDesk: boolean;
  reason: string;
  source: string;
}

export interface SeatFrontViolation {
  gi: number;
  pos: number;
  rowNo: number;
  name: string;
  reason: string;
}

export interface ArrangementEval {
  penalty: number;
  balanceScore: number;
  avoidViolations: SeatAvoidViolation[];
  frontViolations: SeatFrontViolation[];
  buddyHits: number;
  conflictStudentNames: Set<string>;
}

export interface SwapCandidateEval {
  src: SeatCoord;
  dst: SeatCoord;
  srcName: string;
  dstName: string;
  deltaPenalty: number;
  deltaBalance: number;
  afterBalanceScore: number;
  avoidDelta: number;
  frontDelta: number;
  buddyDelta: number;
  isHardBad: boolean;
  locked: boolean;
  tone: 'good' | 'bad' | 'neutral';
  reasons: string[];
}

export interface CommentEvidence {
  traits?: string[];
  events?: string[];
  trajectory?: string[];
  errorPatterns?: string[];
  insights?: string[];
  parentNotes?: string[];
}

export interface CommentStudent {
  name: string;
  className?: string;
  strengths?: string[];
  improvements?: string[];
  progress?: string;
  comment: string;
  approved: boolean;
  aiGeneratedAt?: string;
  lowEvidence?: boolean;
  evidence?: CommentEvidence;
  richness?: '充足' | '适中' | '偏少' | string;
  source?: string;
}

export interface CommentsStudioState {
  version?: number;
  generatedAt?: string;
  className?: string;
  term?: string;
  students: CommentStudent[];
}

export interface CommentLintResult {
  name: string;
  length: number;
  errors: string[];
  warnings: string[];
  similarTo: { name: string; similarity: number }[];
}

export interface ParentMeetingState {
  className?: string;
  subject?: string;
  period?: string;
  studentCount?: number;
  avgScore?: number | null;
  avgRate?: number | null;
  gradeRate?: number | null;
  submitRate?: number | null;
  validHw?: number;
  bands?: { label: string; count: number }[];
  weakTopics?: { name: string; rate: number; gradeRate?: number | null }[];
  hotspots?: { topic: string; perStudent: number; wrongItems: number }[];
  gapQuestions?: {
    knowledge: string;
    type?: string;
    rate: number;
    gradeRate?: number | null;
    gap?: number | null;
  }[];
  snapshotAsOf?: string | null;
  sources?: string[];
}

export interface TeleprompterSection {
  id: string;
  heading: string;
  minutes: string;
  lines: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function pvariance(arr: number[]): number {
  if (arr.length < 2) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return arr.reduce((a, x) => a + (x - mean) ** 2, 0) / arr.length;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

// ---------------------------------------------------------------------------
// 1. POINTS FAIRNESS HELPERS
// ---------------------------------------------------------------------------

/** Rank groups fairly by group AVERAGE honor score (`total / memberCount`). */
export function computeGroupPointsRanking(students: readonly PointsStudent[]): GroupPointsRow[] {
  const map = new Map<string, PointsStudent[]>();
  for (const s of students || []) {
    const grp = String(s.group || '未分组').trim() || '未分组';
    const arr = map.get(grp) ?? [];
    arr.push(s);
    map.set(grp, arr);
  }
  const rows: GroupPointsRow[] = [];
  for (const [group, members] of map.entries()) {
    const totalSum = members.reduce((acc, m) => acc + Number(m.total || 0), 0);
    const balanceSum = members.reduce((acc, m) => acc + Number(m.balance || 0), 0);
    const avgTotal = members.length > 0 ? round2(totalSum / members.length) : 0;
    rows.push({
      group,
      memberCount: members.length,
      totalSum,
      avgTotal,
      balanceSum,
      members,
    });
  }
  rows.sort((a, b) => {
    if (b.avgTotal !== a.avgTotal) return b.avgTotal - a.avgTotal;
    if (b.totalSum !== a.totalSum) return b.totalSum - a.totalSum;
    return a.group.localeCompare(b.group, 'zh-CN', { numeric: true });
  });
  return rows;
}

/** Anti-labeling personal leaderboard: shows Top 15 by default unless teacher reveals full list. */
export function computePersonalPointsRanking(
  students: readonly PointsStudent[],
  showAll = false,
  topLimit = 15,
): { visible: PointsStudent[]; hiddenCount: number } {
  const sorted = [...(students || [])].sort((a, b) => {
    const dt = Number(b.total || 0) - Number(a.total || 0);
    if (dt !== 0) return dt;
    const db = Number(b.balance || 0) - Number(a.balance || 0);
    if (db !== 0) return db;
    return String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
  if (showAll || sorted.length <= topLimit) {
    return { visible: sorted, hiddenCount: 0 };
  }
  return {
    visible: sorted.slice(0, topLimit),
    hiddenCount: sorted.length - topLimit,
  };
}

// ---------------------------------------------------------------------------
// 2. DUTY ROSTER HELPERS
// ---------------------------------------------------------------------------

export function computeDutyFairness(state: DutyStudioState): DutyFairness {
  const totalCounts: Record<string, number> = {};
  const fridayCounts: Record<string, number> = {};
  const prevT = state.prevTotal ?? {};
  const prevF = state.prevFriday ?? {};
  for (const u of state.units || []) {
    totalCounts[u] = Number(prevT[u] || 0);
    fridayCounts[u] = Number(prevF[u] || 0);
  }
  for (const sl of state.slots || []) {
    const u = String(sl.unit || '');
    if (!u) continue;
    totalCounts[u] = (totalCounts[u] ?? Number(prevT[u] || 0)) + 1;
    const isFri = Boolean(sl.isHeavy) || sl.weekday === '周五' || Number(sl.dayIndex) === 4;
    if (isFri) {
      fridayCounts[u] = (fridayCounts[u] ?? Number(prevF[u] || 0)) + 1;
    } else if (!(u in fridayCounts)) {
      fridayCounts[u] = Number(prevF[u] || 0);
    }
  }
  const tVals = Object.values(totalCounts);
  const fVals = Object.values(fridayCounts);
  return {
    totalCounts,
    fridayCounts,
    maxSpread: tVals.length >= 2 ? Math.max(...tVals) - Math.min(...tVals) : 0,
    fridaySpread: fVals.length >= 2 ? Math.max(...fVals) - Math.min(...fVals) : 0,
  };
}

export function findTodayOrNextDutyIndex(slots: readonly DutySlot[], todayIso: string): number {
  if (!slots || slots.length === 0) return -1;
  const exact = slots.findIndex((s) => s.date === todayIso);
  if (exact >= 0) return exact;
  const upcomingUndone = slots.findIndex((s) => s.date >= todayIso && !s.done);
  if (upcomingUndone >= 0) return upcomingUndone;
  const anyUpcoming = slots.findIndex((s) => s.date >= todayIso);
  if (anyUpcoming >= 0) return anyUpcoming;
  const firstUndone = slots.findIndex((s) => !s.done);
  return firstUndone >= 0 ? firstUndone : slots.length - 1;
}

// ---------------------------------------------------------------------------
// 3. SEATING STUDIO V2 — EXACT TRUE NEW-NEIGHBOR SWAP EVALUATOR
// ---------------------------------------------------------------------------

const DESIRED_SLOTS = [1, 4, 2, 3];

function neighborPenalty(a: SeatStudent, b: SeatStudent): number {
  let p = 0;
  const ta = a.talkative ?? 0.5;
  const tb = b.talkative ?? 0.5;
  if (ta >= 0.68 && tb >= 0.68) p += 5.0;
  else if (ta >= 0.48 && tb >= 0.48) p += 1.6;

  const ca = a.selfControl ?? 0.5;
  const cb = b.selfControl ?? 0.5;
  if (ca <= 0.35 && cb <= 0.35) p += 4.5;
  else if (Math.min(ca, cb) <= 0.35 && Math.max(ca, cb) >= 0.75) p -= 0.8;

  const ea = a.emotionStable ?? 0.6;
  const eb = b.emotionStable ?? 0.6;
  if (ea <= 0.42 && eb <= 0.42) p += 2.4;

  const ba = a.biasDir || '均衡';
  const bb = b.biasDir || '均衡';
  if (ba !== '均衡' && bb !== '均衡') {
    p += ba === bb ? 2.2 : -1.0;
  }

  const la = a.leadership ?? 0.45;
  const lb = b.leadership ?? 0.45;
  if (Math.max(la, lb) >= 0.68 && Math.min(la, lb) <= 0.42) p -= 0.5;

  const sa = a.slot || 0;
  const sb = b.slot || 0;
  if (
    (sa === 1 && sb === 4) ||
    (sa === 4 && sb === 1) ||
    (sa === 2 && sb === 3) ||
    (sa === 3 && sb === 2)
  ) {
    p -= 1.5;
  } else if (sa && sa === sb) {
    p += 1.4;
  }
  return p;
}

function buildPairMap(pairs: readonly SeatPairRule[] | undefined): Map<string, SeatPairRule> {
  const m = new Map<string, SeatPairRule>();
  for (const r of pairs || []) {
    if (r && r.active !== false && r.a && r.b && r.a !== r.b) {
      m.set(pairKey(r.a, r.b), r);
    }
  }
  return m;
}

function getDeskmateIndex(group: readonly (number | null)[], pos: number): number | null {
  const mp = pos % 2 === 0 ? pos + 1 : pos - 1;
  if (mp < 0 || mp >= group.length) return null;
  const val = group[mp];
  return val === null || val === undefined ? null : val;
}

export function evaluateSeatingArrangement(
  groups: readonly (readonly (number | null)[])[],
  students: readonly SeatStudent[],
  avoidPairs?: readonly SeatPairRule[],
  buddyPairs?: readonly SeatPairRule[],
  colsPerRow = 4,
): ArrangementEval {
  const avoidMap = buildPairMap(avoidPairs);
  const buddyMap = buildPairMap(buddyPairs);
  const cols = Math.max(1, colsPerRow || 4);
  let penalty = 0;
  const avoidViolations: SeatAvoidViolation[] = [];
  const frontViolations: SeatFrontViolation[] = [];
  let buddyHits = 0;
  const conflictStudentNames = new Set<string>();

  for (let gi = 0; gi < groups.length; gi += 1) {
    const g = groups[gi] || [];
    const rowNo = Math.floor(gi / cols);
    for (let i = 0; i < g.length; i += 1) {
      const si = g[i];
      if (si === null || si === undefined) continue;
      const st = students[si];
      if (!st) continue;
      if (g.length === 4 && i < 4 && st.slot && st.slot !== DESIRED_SLOTS[i]) penalty += 6.0;
      if (st.frontPriority && rowNo > 0) {
        penalty += 18.0;
        frontViolations.push({
          gi,
          pos: i,
          rowNo,
          name: st.name,
          reason: st.frontReason || '',
        });
      }
    }

    for (let i = 0; i < g.length; i += 1) {
      const si = g[i];
      if (si === null || si === undefined || !students[si]) continue;
      const na = students[si].name;
      for (let j = i + 1; j < g.length; j += 1) {
        const sj = g[j];
        if (sj === null || sj === undefined || !students[sj]) continue;
        const nb = students[sj].name;
        const k = pairKey(na, nb);
        const av = avoidMap.get(k);
        if (av) {
          const sameDesk = Math.floor(i / 2) === Math.floor(j / 2);
          penalty += sameDesk ? 60.0 : 40.0;
          avoidViolations.push({
            gi,
            a: na,
            b: nb,
            sameDesk,
            reason: av.reason || '',
            source: av.source || 'manual',
          });
          conflictStudentNames.add(na);
          conflictStudentNames.add(nb);
        }
        if (buddyMap.has(k)) {
          penalty -= 4.0;
          buddyHits += 1;
        }
      }
    }

    for (let i = 0; i < g.length; i += 1) {
      const si = g[i];
      if (si === null || si === undefined || !students[si]) continue;
      if (i % 2 === 0 && i + 1 < g.length) {
        const right = g[i + 1];
        if (right !== null && right !== undefined && students[right]) {
          penalty += neighborPenalty(students[si], students[right]) * 1.0;
        }
      }
      if (i + 2 < g.length) {
        const back = g[i + 2];
        if (back !== null && back !== undefined && students[back]) {
          penalty += neighborPenalty(students[si], students[back]) * 0.65;
        }
      }
    }
  }

  const nonEmpty = groups
    .map((g) => (g || []).filter((x): x is number => x !== null && x !== undefined && Boolean(students[x])))
    .filter((g) => g.length > 0);
  if (nonEmpty.length === 0) {
    return {
      penalty: 0,
      balanceScore: 0,
      avoidViolations: [],
      frontViolations: [],
      buddyHits: 0,
      conflictStudentNames,
    };
  }
  if (nonEmpty.length >= 2) {
    for (const attr of ['selfControl', 'talkative', 'emotionStable'] as const) {
      const means = nonEmpty.map(
        (g) => g.reduce((a, si) => a + Number(students[si][attr] ?? 0.5), 0) / g.length,
      );
      penalty += 10.0 * pvariance(means);
    }
  }

  const pairCnt = Math.max(1, nonEmpty.reduce((acc, g) => acc + Math.max(1, g.length - 1), 0));
  const adjPen = penalty - avoidViolations.length * 40.0 - frontViolations.length * 18.0;
  const balanceScore = round1(
    clamp(
      82.0 - (adjPen / pairCnt) * 12.0 - avoidViolations.length * 15.0 - frontViolations.length * 6.0,
      0,
      99.5,
    ),
  );

  return {
    penalty: round2(penalty),
    balanceScore,
    avoidViolations,
    frontViolations,
    buddyHits,
    conflictStudentNames,
  };
}

/**
 * TRUE new-neighbor swap evaluator:
 * Simulates moving `src` to `dst`'s seat (with `dst`'s deskmate & group)
 * and `dst` to `src`'s seat (with `src`'s deskmate & group).
 * NEVER computes direct pairing score between `src` and `dst`.
 */
export function evaluateSeatingSwap(
  state: SeatingStudioState,
  src: SeatCoord,
  dst: SeatCoord,
  baseEval?: ArrangementEval,
  options?: { exposeSlots?: boolean },
): SwapCandidateEval | null {
  const srcSi = state.groups[src.gi]?.[src.pos];
  const dstSi = state.groups[dst.gi]?.[dst.pos];
  if (srcSi === null || srcSi === undefined || dstSi === null || dstSi === undefined) return null;
  if (src.gi === dst.gi && src.pos === dst.pos) return null;
  const sA = state.students[srcSi];
  const sB = state.students[dstSi];
  if (!sA || !sB) return null;

  const base =
    baseEval ??
    evaluateSeatingArrangement(
      state.groups,
      state.students,
      state.avoidPairs,
      state.buddyPairs,
      state.colsPerRow ?? 4,
    );

  const nextGroups = state.groups.map((g, idx) =>
    idx === src.gi || idx === dst.gi ? g.slice() : g,
  );
  nextGroups[src.gi][src.pos] = dstSi;
  nextGroups[dst.gi][dst.pos] = srcSi;

  const after = evaluateSeatingArrangement(
    nextGroups,
    state.students,
    state.avoidPairs,
    state.buddyPairs,
    state.colsPerRow ?? 4,
  );
  const deltaPenalty = round2(after.penalty - base.penalty);
  const deltaBalance = round1(after.balanceScore - base.balanceScore);
  const avoidDelta = after.avoidViolations.length - base.avoidViolations.length;
  const frontDelta = after.frontViolations.length - base.frontViolations.length;
  const buddyDelta = after.buddyHits - base.buddyHits;
  const isHardBad = avoidDelta > 0 || frontDelta > 0;
  const lockedSet = new Set(state.lockedNames ?? []);
  const locked = lockedSet.has(sA.name) || lockedSet.has(sB.name);

  const reasons: string[] = [];
  if (avoidDelta < 0) reasons.push(`化解 ${-avoidDelta} 处避让冲突`);
  if (avoidDelta > 0) {
    const baseSet = new Set(base.avoidViolations.map((v) => pairKey(v.a, v.b)));
    const created = after.avoidViolations.filter((v) => !baseSet.has(pairKey(v.a, v.b)));
    const label = created.slice(0, 2).map((v) => `${v.a}/${v.b}`).join('、');
    reasons.push(`触发避让冲突${label ? `（${label}）` : ''}`);
  }
  if (frontDelta < 0) reasons.push('满足前排照顾');
  if (frontDelta > 0) reasons.push('前排照顾离开首排');
  if (buddyDelta > 0) reasons.push('促成互助搭档同组');
  if (buddyDelta < 0) reasons.push('拆散互助搭档');

  const sameDesk = src.gi === dst.gi && Math.floor(src.pos / 2) === Math.floor(dst.pos / 2);
  if (sameDesk) {
    reasons.push('同桌左右互换');
  } else {
    const oldPairs: [SeatStudent, SeatStudent][] = [];
    const newPairs: [SeatStudent, SeatStudent][] = [];
    const oldMA = getDeskmateIndex(state.groups[src.gi], src.pos);
    const oldMB = getDeskmateIndex(state.groups[dst.gi], dst.pos);
    if (oldMA !== null && state.students[oldMA]) oldPairs.push([sA, state.students[oldMA]]);
    if (oldMB !== null && state.students[oldMB]) oldPairs.push([sB, state.students[oldMB]]);
    const newMA = getDeskmateIndex(nextGroups[dst.gi], dst.pos);
    const newMB = getDeskmateIndex(nextGroups[src.gi], src.pos);
    if (newMA !== null && state.students[newMA]) newPairs.push([sA, state.students[newMA]]);
    if (newMB !== null && state.students[newMB]) newPairs.push([sB, state.students[newMB]]);

    const countPairs = (
      arr: [SeatStudent, SeatStudent][],
      fn: (x: SeatStudent, y: SeatStudent) => boolean,
    ) => arr.reduce((c, [x, y]) => c + (fn(x, y) ? 1 : 0), 0);

    const dblTalkD =
      countPairs(newPairs, (x, y) => (x.talkative ?? 0.5) >= 0.68 && (y.talkative ?? 0.5) >= 0.68) -
      countPairs(oldPairs, (x, y) => (x.talkative ?? 0.5) >= 0.68 && (y.talkative ?? 0.5) >= 0.68);
    if (dblTalkD < 0) reasons.push('拆开双高活跃同桌');
    if (dblTalkD > 0) reasons.push('新邻座双高活跃易讲话');

    const dblLowCtrlD =
      countPairs(newPairs, (x, y) => (x.selfControl ?? 0.5) <= 0.35 && (y.selfControl ?? 0.5) <= 0.35) -
      countPairs(oldPairs, (x, y) => (x.selfControl ?? 0.5) <= 0.35 && (y.selfControl ?? 0.5) <= 0.35);
    if (dblLowCtrlD < 0) reasons.push('避免双低自控相邻');
    if (dblLowCtrlD > 0) reasons.push('新邻座双低自控');

    const guideD =
      countPairs(
        newPairs,
        (x, y) =>
          Math.min(x.selfControl ?? 0.5, y.selfControl ?? 0.5) <= 0.35 &&
          Math.max(x.selfControl ?? 0.5, y.selfControl ?? 0.5) >= 0.75,
      ) -
      countPairs(
        oldPairs,
        (x, y) =>
          Math.min(x.selfControl ?? 0.5, y.selfControl ?? 0.5) <= 0.35 &&
          Math.max(x.selfControl ?? 0.5, y.selfControl ?? 0.5) >= 0.75,
      );
    if (guideD > 0) reasons.push('强自控带动弱自控');

    const biasCompD =
      countPairs(
        newPairs,
        (x, y) =>
          (x.biasDir || '均衡') !== '均衡' &&
          (y.biasDir || '均衡') !== '均衡' &&
          x.biasDir !== y.biasDir,
      ) -
      countPairs(
        oldPairs,
        (x, y) =>
          (x.biasDir || '均衡') !== '均衡' &&
          (y.biasDir || '均衡') !== '均衡' &&
          x.biasDir !== y.biasDir,
      );
    const biasSameD =
      countPairs(
        newPairs,
        (x, y) =>
          (x.biasDir || '均衡') !== '均衡' &&
          (y.biasDir || '均衡') !== '均衡' &&
          x.biasDir === y.biasDir,
      ) -
      countPairs(
        oldPairs,
        (x, y) =>
          (x.biasDir || '均衡') !== '均衡' &&
          (y.biasDir || '均衡') !== '均衡' &&
          x.biasDir === y.biasDir,
      );
    if (biasCompD > 0) reasons.push('新同桌文理互补');
    if (biasSameD > 0) reasons.push('新同桌同向偏科扎堆');
    if (biasSameD < 0 && biasCompD <= 0) reasons.push('缓解同向偏科');

    const leadD =
      countPairs(
        newPairs,
        (x, y) =>
          Math.max(x.leadership ?? 0.45, y.leadership ?? 0.45) >= 0.68 &&
          Math.min(x.leadership ?? 0.45, y.leadership ?? 0.45) <= 0.42,
      ) -
      countPairs(
        oldPairs,
        (x, y) =>
          Math.max(x.leadership ?? 0.45, y.leadership ?? 0.45) >= 0.68 &&
          Math.min(x.leadership ?? 0.45, y.leadership ?? 0.45) <= 0.42,
      );
    if (leadD > 0) reasons.push('组织带动更均衡');

    if (sA.slot && sB.slot) {
      if (sA.slot === sB.slot && reasons.length < 2) {
        reasons.push(options?.exposeSlots ? `同为 ${sA.slot} 号段，保持原结构` : '保持原有小组结构');
      } else if (sA.slot !== sB.slot && (src.pos < 4 || dst.pos < 4)) {
        reasons.push(
          options?.exposeSlots
            ? `跨号段调整（${sA.slot} ↔ ${sB.slot}）`
            : '会改变原有小组搭配',
        );
      }
    }
  }

  if (reasons.length === 0) {
    if (deltaPenalty < -0.2) reasons.push('整体小组分布更均衡');
    else if (deltaPenalty > 0.2) reasons.push('整体均衡度略有下降');
    else reasons.push('整体均衡度基本不变');
  }

  const tone: 'good' | 'bad' | 'neutral' = isHardBad
    ? 'bad'
    : deltaPenalty <= -0.3
      ? 'good'
      : deltaPenalty >= 2.0
        ? 'bad'
        : 'neutral';

  return {
    src,
    dst,
    srcName: sA.name,
    dstName: sB.name,
    deltaPenalty,
    deltaBalance,
    afterBalanceScore: after.balanceScore,
    avoidDelta,
    frontDelta,
    buddyDelta,
    isHardBad,
    locked,
    tone,
    reasons: reasons.slice(0, 5),
  };
}

export function rankSwapCandidatesForSeat(
  state: SeatingStudioState,
  src: SeatCoord,
  options?: { exposeSlots?: boolean },
): {
  baseEval: ArrangementEval;
  byCoordKey: Map<string, SwapCandidateEval>;
  best: SwapCandidateEval[];
  risky: SwapCandidateEval[];
} {
  const baseEval = evaluateSeatingArrangement(
    state.groups,
    state.students,
    state.avoidPairs,
    state.buddyPairs,
    state.colsPerRow ?? 4,
  );
  const byCoordKey = new Map<string, SwapCandidateEval>();
  const all: SwapCandidateEval[] = [];
  for (let gi = 0; gi < state.groups.length; gi += 1) {
    const g = state.groups[gi] || [];
    for (let pos = 0; pos < g.length; pos += 1) {
      if (gi === src.gi && pos === src.pos) continue;
      const ev = evaluateSeatingSwap(state, src, { gi, pos }, baseEval, options);
      if (!ev) continue;
      byCoordKey.set(`${gi}:${pos}`, ev);
      all.push(ev);
    }
  }
  const best = all
    .filter((c) => !c.locked && !c.isHardBad)
    .sort((a, b) => a.deltaPenalty - b.deltaPenalty)
    .slice(0, 6);
  const risky = all
    .filter((c) => c.isHardBad || c.deltaPenalty >= 6)
    .sort((a, b) => b.deltaPenalty - a.deltaPenalty)
    .slice(0, 4);
  return { baseEval, byCoordKey, best, risky };
}

// ---------------------------------------------------------------------------
// 4. COMMENTS STUDIO V2 — LIVE LINTER & 2-GRAM JACCARD DUPLICATE CHECK
// ---------------------------------------------------------------------------

const HARSH_REDLINES = [
  '笨', '懒惰', '无可救药', '差生', '学渣', '拖后腿', '屡教不改',
  '脑子不灵', '没救', '讨厌', '丢人', '活该', '倒数第一', '垫底',
];

const CLICHE_ENCOURAGE = [
  '希望孩子越来越好', '相信在老师和家长的共同努力下', '共同努力', '取得更大的进步',
  '未来可期', '再接再厉', '更上一层楼', '前程似锦', '百尺竿头', '相信你一定能',
  '相信你一定可以', '一定能够取得', '绽放光彩', '不负韶华',
];

const GENERIC_ENDINGS = [
  '如有任何问题，欢迎随时联系', '欢迎随时联系', '让我们一起为孩子的成长努力',
  '感谢家长一直以来的支持', '感谢您的配合', '期待你的精彩表现', '继续加油吧',
];

const EMPTY_ADJECTIVES = [
  '表现优秀', '表现出色', '进步很大', '进步明显', '态度认真', '非常努力',
  '学习踏实', '品学兼优', '团结同学', '尊敬师长', '活泼开朗', '聪明伶俐',
];

function cjkBigrams(text: string): Set<string> {
  const clean = String(text || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
  if (clean.length === 0) return new Set();
  if (clean.length < 2) return new Set([clean]);
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    out.add(clean.slice(i, i + 2));
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export function lintStudentComment(
  students: readonly CommentStudent[],
  targetName: string,
  comment: string,
  options?: { minLen?: number; maxLen?: number; simThreshold?: number },
): CommentLintResult {
  const minLen = options?.minLen ?? 70;
  const maxLen = options?.maxLen ?? 165;
  const simThreshold = options?.simThreshold ?? 0.42;
  const text = String(comment || '');
  const len = text.replace(/\s+/g, '').length;
  const errors: string[] = [];
  const warnings: string[] = [];
  const similarTo: { name: string; similarity: number }[] = [];

  if (len === 0) {
    warnings.push('尚未撰写');
    return { name: targetName, length: 0, errors, warnings, similarTo };
  }

  for (const word of HARSH_REDLINES) {
    if (text.includes(word)) errors.push(`含标签化措辞「${word}」`);
  }
  for (const other of students) {
    const oname = String(other.name || '').trim();
    if (oname.length >= 2 && oname !== targetName && text.includes(oname)) {
      errors.push(`疑似串名：出现「${oname}」`);
    }
  }

  if (len < minLen) warnings.push(`偏短（${len} 字，建议 ${minLen}–${maxLen} 字）`);
  if (len > maxLen) warnings.push(`偏长（${len} 字，建议 ${minLen}–${maxLen} 字）`);

  const hitCliche = CLICHE_ENCOURAGE.filter((w) => text.includes(w));
  if (hitCliche.length > 0) warnings.push(`套话：${hitCliche.slice(0, 2).join('、')}`);

  const hitEnd = GENERIC_ENDINGS.filter((w) => text.includes(w));
  if (hitEnd.length > 0) warnings.push(`万能结尾：${hitEnd[0]}`);

  const hitAdj = EMPTY_ADJECTIVES.filter((w) => text.includes(w));
  if (hitAdj.length >= 2) warnings.push(`空泛形容偏多：${hitAdj.slice(0, 3).join('、')}`);

  const myGrams = cjkBigrams(text);
  for (const other of students) {
    const oname = String(other.name || '').trim();
    if (!oname || oname === targetName) continue;
    const otext = String(other.comment || '').trim();
    if (otext.replace(/\s+/g, '').length < 20) continue;
    const sim = jaccard(myGrams, cjkBigrams(otext));
    if (sim >= simThreshold) {
      similarTo.push({ name: oname, similarity: round2(sim) });
    }
  }
  similarTo.sort((a, b) => b.similarity - a.similarity);
  if (similarTo.length > 0) {
    warnings.push(`与 ${similarTo[0].name} 相似度 ${Math.round(similarTo[0].similarity * 100)}%`);
  }

  return { name: targetName, length: len, errors, warnings, similarTo: similarTo.slice(0, 5) };
}

// ---------------------------------------------------------------------------
// 5. PARENT MEETING ZERO-NAME TELEPROMPTER HELPERS
// ---------------------------------------------------------------------------

export function getMeetingSnapshotStaleness(
  snapshotAsOf: string | null | undefined,
  nowMs = Date.now(),
): { snapshotAsOf: string | null; ageDays: number | null; isStale: boolean } {
  const raw = typeof snapshotAsOf === 'string' ? snapshotAsOf.trim() : '';
  if (!raw) return { snapshotAsOf: null, ageDays: null, isStale: false };
  const parsed = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  if (!Number.isFinite(parsed)) return { snapshotAsOf: raw, ageDays: null, isStale: false };
  const ageDays = Math.floor((nowMs - parsed) / (24 * 60 * 60 * 1000));
  return { snapshotAsOf: raw, ageDays, isStale: ageDays > 14 };
}

export function buildMeetingTeleprompterSections(data: ParentMeetingState): TeleprompterSection[] {
  const cls = data.className || '本班';
  const subj = data.subject || '学科';
  const snap = data.snapshotAsOf ? `（统计截至 ${data.snapshotAsOf}）` : '';

  const overviewLines: string[] = [
    `各位家长好，今天先用几分钟把${cls}${subj}这一阶段的整体情况同步给大家${snap}。`,
    `本次汇报只看全班整体数据，不点名、不排个人名次。`,
  ];
  if (data.validHw || data.submitRate != null || data.avgScore != null) {
    const parts: string[] = [];
    if (typeof data.validHw === 'number' && data.validHw > 0) parts.push(`统计有效作业 ${data.validHw} 份`);
    if (typeof data.submitRate === 'number') parts.push(`平均提交率 ${data.submitRate}%`);
    if (typeof data.avgScore === 'number') parts.push(`阶段均分 ${data.avgScore} 分`);
    if (parts.length > 0) overviewLines.push(`整体来看：${parts.join('，')}。`);
  }

  const weakLines: string[] = [];
  const weaks = (data.weakTopics ?? []).slice(0, 4);
  if (weaks.length > 0) {
    weakLines.push('和年级整体相比，目前失分较集中的知识点主要有：');
    for (const w of weaks) {
      const gradeTxt = typeof w.gradeRate === 'number' ? `（年级 ${w.gradeRate}%）` : '';
      weakLines.push(`· ${w.name}：本班得分率 ${w.rate}%${gradeTxt}`);
    }
    weakLines.push('后面两周课上会围绕这几块做集中讲评和分层巩固。');
  } else {
    weakLines.push('当前暂无明显落后年级的单项知识点。');
  }

  const hotspotLines: string[] = [];
  const hots = (data.hotspots ?? []).slice(0, 4);
  if (hots.length > 0) {
    hotspotLines.push('平时作业里反复出错最多的几类题：');
    for (const h of hots) {
      hotspotLines.push(`· ${h.topic}：累计错题 ${h.wrongItems} 题次（人均 ${h.perStudent}）`);
    }
  } else {
    hotspotLines.push('暂无高频错题统计。');
  }

  const homeLines: string[] = [
    '在家配合不需要家长自己讲难题，盯好三件小事就够了：',
    '1. 每天按时独立完成并提交作业，先把提交率稳住；',
    '2. 错题本只抄改真正不会的题，周末回头遮住答案重做一遍；',
    '3. 如需了解孩子个人具体情况，会后一对一单独沟通。',
  ];

  return [
    { id: 'overview', heading: '一、整体概况', minutes: '约 2 分钟', lines: overviewLines },
    { id: 'weak', heading: '二、薄弱知识点', minutes: '约 3 分钟', lines: weakLines },
    { id: 'hotspot', heading: '三、作业高频错点', minutes: '约 2 分钟', lines: hotspotLines },
    { id: 'home', heading: '四、家校配合建议', minutes: '约 2 分钟', lines: homeLines },
  ];
}
