// Classroom Studios Backend Engine (M72.5)
// Supports 5 standardized classroom studio contracts:
//   - points         (points_state.json v1)       -- redeem deducts ONLY balance, NEVER total
//   - duty           (duty_schedule.json v1)      -- toggle done + swap slots + fairness recompute
//   - seating        (seating_plan.json v2)       -- Seat Studio v2 formula + lock check + true swap
//   - comments       (evidence_cards.json v1)     -- redline / cross-name / 2-gram Jaccard lint
//   - parent_meeting (meeting_summary_data.json)  -- strict zero-name hard gate + stale warning
//   - mentor_pair    (mentor_pair.json v1)         -- per-group mentor/apprentice role + check-in log
//
// Zero external dependencies; safe in Deno Edge Runtime and Node.js tests.

export type ClassroomStudioKind =
  | "points"
  | "duty"
  | "seating"
  | "comments"
  | "parent_meeting"
  | "mentor_pair";

export const VALID_STUDIO_KINDS: readonly ClassroomStudioKind[] = [
  "points",
  "duty",
  "seating",
  "comments",
  "parent_meeting",
  "mentor_pair",
];

export interface ClassroomStudioRow {
  workspace_id: string;
  studio_id: string;
  class_name: string;
  kind: ClassroomStudioKind;
  schema_version: number;
  revision: number;
  source: string;
  snapshot_as_of: string | null;
  state_json: Record<string, unknown>;
  updated_by: string | null;
  created_at?: string;
  updated_at?: string;
}

export class StudioLogicError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "StudioLogicError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isStudioKind(raw: unknown): raw is ClassroomStudioKind {
  return typeof raw === "string" && (VALID_STUDIO_KINDS as readonly string[]).includes(raw);
}

export function makeStudioId(className: string, kind: ClassroomStudioKind): string {
  const clean = String(className || "default")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 48);
  return `studio:${clean}:${kind}`;
}

function nowIsoLocal(): string {
  return new Date().toISOString();
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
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

function cloneJson<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

// ---------------------------------------------------------------------------
// 1. ZERO-NAME PRIVACY GATE (Parent Meeting)
// ---------------------------------------------------------------------------

export function checkZeroNameLeak(
  payload: unknown,
  knownStudentNames: readonly string[],
): { ok: boolean; leakedCount: number } {
  const serialized = JSON.stringify(payload ?? {});
  let leakedCount = 0;
  const seen = new Set<string>();
  for (const rawName of knownStudentNames) {
    const name = String(rawName || "").trim();
    if (name.length < 2 || seen.has(name)) continue;
    seen.add(name);
    if (serialized.includes(name)) {
      leakedCount += 1;
    }
  }
  return { ok: leakedCount === 0, leakedCount };
}

export function computeSnapshotStaleness(snapshotAsOf: string | null | undefined, nowMs = Date.now()): {
  snapshotAsOf: string | null;
  ageDays: number | null;
  isStale: boolean;
} {
  const raw = typeof snapshotAsOf === "string" ? snapshotAsOf.trim() : "";
  if (!raw) return { snapshotAsOf: null, ageDays: null, isStale: false };
  const parsed = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  if (!Number.isFinite(parsed)) return { snapshotAsOf: raw, ageDays: null, isStale: false };
  const ageDays = Math.floor((nowMs - parsed) / (24 * 60 * 60 * 1000));
  return { snapshotAsOf: raw, ageDays, isStale: ageDays > 14 };
}

// ---------------------------------------------------------------------------
// 2. POINTS STUDIO (points_state.json v1)
//    INVARIANT: redeeming a reward deducts ONLY `balance`, NEVER `total`.
// ---------------------------------------------------------------------------

interface PointsStudent {
  name: string;
  group: string;
  total: number;
  balance: number;
}

interface PointsReward {
  id: string;
  name: string;
  cost: number;
  desc?: string;
}

interface PointsLog {
  id?: string;
  time: string;
  target: string;
  targets?: string[];
  delta: number;
  reason: string;
  kind: "student" | "group" | "redeem" | string;
}

export function mutatePointsState(
  rawState: Record<string, unknown>,
  params: {
    scope: "student" | "group";
    target: string;
    targets?: string[];
    delta: number;
    reason: string;
  },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as PointsStudent[]) : [];
  const logs = Array.isArray(state.logs) ? (state.logs as PointsLog[]) : [];

  const delta = Math.round(Number(params.delta));
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100) {
    throw new StudioLogicError(400, "invalid_delta", "积分变动值须为 -100 到 100 之间的非零整数");
  }
  const reason = String(params.reason || (delta > 0 ? "课堂表现加分" : "纪律提醒扣分")).trim().slice(0, 80);
  const scope = params.scope === "group" ? "group" : "student";
  const target = String(params.target || "").trim();

  const affectedNames: string[] = [];
  if (scope === "group") {
    if (!target) throw new StudioLogicError(400, "missing_target", "请指定要调整积分的小组");
    for (const s of students) {
      if (String(s.group || "").trim() === target) {
        s.total = Number(s.total || 0) + delta;
        s.balance = Number(s.balance || 0) + delta;
        affectedNames.push(s.name);
      }
    }
    if (affectedNames.length === 0) {
      throw new StudioLogicError(404, "group_not_found", "未找到对应小组成员");
    }
  } else {
    const requested = Array.isArray(params.targets) && params.targets.length > 0
      ? params.targets.map((x) => String(x || "").trim()).filter(Boolean)
      : target
        ? [target]
        : [];
    if (requested.length === 0) {
      throw new StudioLogicError(400, "missing_target", "请指定至少一名学生");
    }
    const reqSet = new Set(requested);
    for (const s of students) {
      if (reqSet.has(String(s.name || "").trim())) {
        s.total = Number(s.total || 0) + delta;
        s.balance = Number(s.balance || 0) + delta;
        affectedNames.push(s.name);
      }
    }
    if (affectedNames.length === 0) {
      throw new StudioLogicError(404, "student_not_found", "未在积分名册中找到该学生");
    }
  }

  const labelTarget = scope === "group"
    ? target
    : affectedNames.length === 1
      ? affectedNames[0]
      : `${affectedNames[0]} 等 ${affectedNames.length} 人`;

  const entry: PointsLog = {
    id: `plog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    time: nowIsoLocal(),
    target: labelTarget,
    targets: affectedNames,
    delta,
    reason,
    kind: scope,
  };
  logs.unshift(entry);
  state.students = students;
  state.logs = logs.slice(0, 300);
  return state;
}

export function redeemPointsReward(
  rawState: Record<string, unknown>,
  params: {
    studentName: string;
    rewardId?: string;
    rewardName?: string;
    cost?: number;
  },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as PointsStudent[]) : [];
  const rewards = Array.isArray(state.rewards) ? (state.rewards as PointsReward[]) : [];
  const logs = Array.isArray(state.logs) ? (state.logs as PointsLog[]) : [];

  const studentName = String(params.studentName || "").trim();
  const student = students.find((s) => String(s.name || "").trim() === studentName);
  if (!student) {
    throw new StudioLogicError(404, "student_not_found", "未在积分名册中找到该学生");
  }

  let rewardName = String(params.rewardName || "").trim();
  let cost = Number(params.cost);
  if (params.rewardId) {
    const rw = rewards.find((r) => String(r.id) === String(params.rewardId));
    if (!rw) throw new StudioLogicError(404, "reward_not_found", "未找到对应奖品");
    rewardName = rw.name;
    cost = Number(rw.cost);
  }
  cost = Math.round(cost);
  if (!Number.isFinite(cost) || cost <= 0 || cost > 10000) {
    throw new StudioLogicError(400, "invalid_cost", "兑换分值必须为正整数");
  }
  if (!rewardName) rewardName = "奖品兑换";

  const curBalance = Number(student.balance || 0);
  if (curBalance < cost) {
    throw new StudioLogicError(400, "insufficient_balance", `可用余额不足（当前 ${curBalance}，需要 ${cost}）`);
  }

  // HARD INVARIANT: redeem deducts ONLY balance, NEVER total!
  student.balance = curBalance - cost;

  logs.unshift({
    id: `plog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    time: nowIsoLocal(),
    target: student.name,
    targets: [student.name],
    delta: -cost,
    reason: `兑换：${rewardName.slice(0, 48)}`,
    kind: "redeem",
  });
  state.students = students;
  state.logs = logs.slice(0, 300);
  return state;
}

export function undoPointsLastLog(
  rawState: Record<string, unknown>,
  logId?: string,
): { state: Record<string, unknown>; undone: PointsLog } {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as PointsStudent[]) : [];
  const logs = Array.isArray(state.logs) ? (state.logs as PointsLog[]) : [];

  if (logs.length === 0) {
    throw new StudioLogicError(400, "empty_logs", "暂无可撤销的积分流水");
  }
  const idx = logId ? logs.findIndex((l) => l.id === logId) : 0;
  if (idx < 0) {
    throw new StudioLogicError(404, "log_not_found", "未找到要撤销的流水记录");
  }
  const [entry] = logs.splice(idx, 1);
  const delta = Number(entry.delta || 0);

  if (entry.kind === "redeem") {
    const names = Array.isArray(entry.targets) && entry.targets.length > 0 ? entry.targets : [entry.target];
    const restore = Math.abs(delta);
    for (const s of students) {
      if (names.includes(s.name)) {
        // Restore ONLY balance (total was never deducted)
        s.balance = Number(s.balance || 0) + restore;
      }
    }
  } else if (entry.kind === "group") {
    const nameSet = Array.isArray(entry.targets) && entry.targets.length > 0 ? new Set(entry.targets) : null;
    for (const s of students) {
      if (nameSet ? nameSet.has(s.name) : String(s.group || "").trim() === String(entry.target || "").trim()) {
        s.total = Number(s.total || 0) - delta;
        s.balance = Number(s.balance || 0) - delta;
      }
    }
  } else {
    const names = Array.isArray(entry.targets) && entry.targets.length > 0 ? entry.targets : [entry.target];
    const nameSet = new Set(names);
    for (const s of students) {
      if (nameSet.has(s.name)) {
        s.total = Number(s.total || 0) - delta;
        s.balance = Number(s.balance || 0) - delta;
      }
    }
  }

  state.students = students;
  state.logs = logs;
  return { state, undone: entry };
}

// ---------------------------------------------------------------------------
// 3. DUTY STUDIO (duty_schedule.json v1)
// ---------------------------------------------------------------------------

interface DutySlot {
  week: number;
  dayIndex: number;
  date: string;
  weekday: string;
  isHeavy: boolean;
  unit: string;
  assignments: Array<{ role: string; name: string }>;
  done: boolean;
  note: string;
}

export function recomputeDutyFairness(state: Record<string, unknown>): Record<string, unknown> {
  const units = Array.isArray(state.units) ? state.units.map((u) => String(u)) : [];
  const slots = Array.isArray(state.slots) ? (state.slots as DutySlot[]) : [];
  const prevTotal = (state.prevTotal && typeof state.prevTotal === "object"
    ? state.prevTotal
    : {}) as Record<string, number>;
  const prevFriday = (state.prevFriday && typeof state.prevFriday === "object"
    ? state.prevFriday
    : {}) as Record<string, number>;

  const totalCounts: Record<string, number> = {};
  const fridayCounts: Record<string, number> = {};
  for (const u of units) {
    totalCounts[u] = Number(prevTotal[u] || 0);
    fridayCounts[u] = Number(prevFriday[u] || 0);
  }
  for (const sl of slots) {
    const u = String(sl.unit || "");
    if (!u) continue;
    totalCounts[u] = (totalCounts[u] ?? Number(prevTotal[u] || 0)) + 1;
    const isFri = Boolean(sl.isHeavy) || sl.weekday === "周五" || Number(sl.dayIndex) === 4;
    if (isFri) {
      fridayCounts[u] = (fridayCounts[u] ?? Number(prevFriday[u] || 0)) + 1;
    } else if (!(u in fridayCounts)) {
      fridayCounts[u] = Number(prevFriday[u] || 0);
    }
  }
  const tVals = Object.values(totalCounts);
  const fVals = Object.values(fridayCounts);
  const maxSpread = tVals.length >= 2 ? Math.max(...tVals) - Math.min(...tVals) : 0;
  const fridaySpread = fVals.length >= 2 ? Math.max(...fVals) - Math.min(...fVals) : 0;

  state.fairness = { totalCounts, fridayCounts, maxSpread, fridaySpread };
  return state;
}

export function toggleDutySlot(
  rawState: Record<string, unknown>,
  params: { slotIndex: number; done?: boolean; note?: string },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const slots = Array.isArray(state.slots) ? (state.slots as DutySlot[]) : [];
  const idx = Math.trunc(Number(params.slotIndex));
  if (!Number.isInteger(idx) || idx < 0 || idx >= slots.length) {
    throw new StudioLogicError(400, "invalid_slot", "值日日期序号超出范围");
  }
  const sl = slots[idx];
  sl.done = typeof params.done === "boolean" ? params.done : !Boolean(sl.done);
  if (typeof params.note === "string") {
    sl.note = params.note.trim().slice(0, 140);
  }
  state.slots = slots;
  return state;
}

export function swapDutySlots(
  rawState: Record<string, unknown>,
  params: { indexA: number; indexB: number; reason?: string },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const slots = Array.isArray(state.slots) ? (state.slots as DutySlot[]) : [];
  const a = Math.trunc(Number(params.indexA));
  const b = Math.trunc(Number(params.indexB));
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= slots.length || b >= slots.length) {
    throw new StudioLogicError(400, "invalid_slot", "互换的值日日期序号超出范围");
  }
  if (a === b) {
    throw new StudioLogicError(400, "same_slot", "请选择两个不同的值日日期进行调班");
  }
  const tmpUnit = slots[a].unit;
  const tmpAssign = slots[a].assignments;
  slots[a].unit = slots[b].unit;
  slots[a].assignments = slots[b].assignments;
  slots[b].unit = tmpUnit;
  slots[b].assignments = tmpAssign;
  const tag = String(params.reason || "").trim().slice(0, 60);
  if (tag) {
    slots[a].note = tag;
    slots[b].note = tag;
  }
  state.slots = slots;
  return recomputeDutyFairness(state);
}

// ---------------------------------------------------------------------------
// 4. SEATING STUDIO (seating_plan.json v2) — Exact Seat Studio v2 formula
// ---------------------------------------------------------------------------

const DESIRED_SLOTS = [1, 4, 2, 3];

interface SeatStudent {
  name: string;
  talkative?: number;
  selfControl?: number;
  leadership?: number;
  emotionStable?: number;
  frontPriority?: boolean;
  frontReason?: string;
  slot?: number;
  biasDir?: string;
}

interface SeatPairRule {
  a: string;
  b: string;
  active?: boolean;
  source?: string;
  reason?: string;
}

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

  const ba = a.biasDir || "均衡";
  const bb = b.biasDir || "均衡";
  if (ba !== "均衡" && bb !== "均衡") {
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

export function computeSeatingMetrics(state: Record<string, unknown>): {
  penalty: number;
  balanceScore: number;
  avoidViolations: number;
  frontMissed: number;
  balanceSD: Record<string, number>;
} {
  const students = Array.isArray(state.students) ? (state.students as SeatStudent[]) : [];
  const groups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];
  const cols = Math.max(1, Number(state.colsPerRow || 4));
  const avoidPairs = Array.isArray(state.avoidPairs) ? (state.avoidPairs as SeatPairRule[]) : [];
  const buddyPairs = Array.isArray(state.buddyPairs) ? (state.buddyPairs as SeatPairRule[]) : [];

  const avoidSet = new Set<string>();
  for (const r of avoidPairs) {
    if (r && r.active !== false && r.a && r.b && r.a !== r.b) avoidSet.add(pairKey(r.a, r.b));
  }
  const buddySet = new Set<string>();
  for (const r of buddyPairs) {
    if (r && r.active !== false && r.a && r.b && r.a !== r.b) buddySet.add(pairKey(r.a, r.b));
  }

  let penalty = 0;
  let avoidCount = 0;
  let frontCount = 0;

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
        frontCount += 1;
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
        if (avoidSet.has(k)) {
          const sameDesk = Math.floor(i / 2) === Math.floor(j / 2);
          penalty += sameDesk ? 60.0 : 40.0;
          avoidCount += 1;
        }
        if (buddySet.has(k)) {
          penalty -= 4.0;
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
      avoidViolations: 0,
      frontMissed: 0,
      balanceSD: {},
    };
  }

  const balanceSD: Record<string, number> = {};
  if (nonEmpty.length >= 2) {
    for (const attr of ["selfControl", "talkative", "emotionStable"] as const) {
      const means = nonEmpty.map(
        (g) => g.reduce((acc, si) => acc + Number(students[si][attr] ?? 0.5), 0) / g.length,
      );
      const pv = pvariance(means);
      penalty += 10.0 * pv;
      balanceSD[attr] = round4(Math.sqrt(pv));
    }
  }

  const pairCnt = Math.max(1, nonEmpty.reduce((acc, g) => acc + Math.max(1, g.length - 1), 0));
  const adjPen = penalty - avoidCount * 40.0 - frontCount * 18.0;
  const balanceScore = round1(
    clamp(82.0 - (adjPen / pairCnt) * 12.0 - avoidCount * 15.0 - frontCount * 6.0, 0, 99.5),
  );

  return {
    penalty: round2(penalty),
    balanceScore,
    avoidViolations: avoidCount,
    frontMissed: frontCount,
    balanceSD,
  };
}

export function swapSeatingPositions(
  rawState: Record<string, unknown>,
  params: {
    srcGi: number;
    srcPos: number;
    dstGi: number;
    dstPos: number;
    forceLocked?: boolean;
  },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as SeatStudent[]) : [];
  const groups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];
  const locked = new Set(Array.isArray(state.lockedNames) ? state.lockedNames.map((n) => String(n)) : []);

  const { srcGi, srcPos, dstGi, dstPos } = params;
  if (
    !Number.isInteger(srcGi) || !Number.isInteger(srcPos) ||
    !Number.isInteger(dstGi) || !Number.isInteger(dstPos) ||
    srcGi < 0 || dstGi < 0 || srcGi >= groups.length || dstGi >= groups.length ||
    srcPos < 0 || dstPos < 0 || srcPos >= groups[srcGi].length || dstPos >= groups[dstGi].length
  ) {
    throw new StudioLogicError(400, "invalid_seat", "座位坐标超出范围");
  }
  if (srcGi === dstGi && srcPos === dstPos) {
    throw new StudioLogicError(400, "same_seat", "请选择两个不同座位进行交换");
  }

  const sAIdx = groups[srcGi][srcPos];
  const sBIdx = groups[dstGi][dstPos];
  if (!params.forceLocked) {
    const lockedHit: string[] = [];
    if (sAIdx !== null && sAIdx !== undefined && students[sAIdx] && locked.has(students[sAIdx].name)) {
      lockedHit.push(students[sAIdx].name);
    }
    if (sBIdx !== null && sBIdx !== undefined && students[sBIdx] && locked.has(students[sBIdx].name)) {
      lockedHit.push(students[sBIdx].name);
    }
    if (lockedHit.length > 0) {
      throw new StudioLogicError(409, "seat_locked", "所选座位已锁定，请先解锁后再交换");
    }
  }

  groups[srcGi][srcPos] = sBIdx ?? null;
  groups[dstGi][dstPos] = sAIdx ?? null;
  state.groups = groups;
  state.initialMetrics = computeSeatingMetrics(state);
  return state;
}

const ALLOWED_SEAT_GROUP_SIZES = new Set([1, 2, 4, 5, 6, 8]);

export function reconfigureSeatingLayout(
  rawState: Record<string, unknown>,
  params: {
    layoutMode?: "group" | "desk";
    colsPerRow?: number;
    groupSize?: number;
    groupCount?: number;
    podiumPos?: "top" | "bottom";
    mode?: "preserve" | "balanced" | "clear";
    markConfirmed?: boolean;
  },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as SeatStudent[]) : [];
  const oldGroups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];

  const layoutMode: "group" | "desk" = params.layoutMode === "desk" ? "desk" : "group";
  const colsRaw = Number(params.colsPerRow ?? state.colsPerRow ?? 4);
  const colsPerRow = Number.isFinite(colsRaw) ? Math.max(2, Math.min(6, Math.round(colsRaw))) : 4;

  const fallbackSize = layoutMode === "desk" ? 2 : 4;
  const reqSize = Math.round(Number(params.groupSize ?? state.groupSize ?? fallbackSize));
  const groupSize = ALLOWED_SEAT_GROUP_SIZES.has(reqSize) ? reqSize : fallbackSize;

  const mode: "preserve" | "balanced" | "clear" =
    params.mode === "clear" || params.mode === "balanced" ? params.mode : "preserve";

  const minGroupsForRoster = Math.max(1, Math.ceil(students.length / groupSize));
  const reqCount = Math.round(Number(params.groupCount ?? 0));
  const baseCount = Number.isFinite(reqCount) && reqCount >= 1 ? Math.min(80, reqCount) : minGroupsForRoster;
  const groupCount = mode === "clear" ? Math.max(1, baseCount) : Math.max(baseCount, minGroupsForRoster);

  const nextGroups: Array<Array<number | null>> = Array.from({ length: groupCount }, () =>
    Array.from({ length: groupSize }, () => null),
  );

  if (mode === "preserve") {
    const ordered: number[] = [];
    const seen = new Set<number>();
    for (const g of oldGroups) {
      if (!Array.isArray(g)) continue;
      for (const si of g) {
        if (typeof si === "number" && Number.isInteger(si) && si >= 0 && si < students.length && !seen.has(si)) {
          seen.add(si);
          ordered.push(si);
        }
      }
    }
    for (let i = 0; i < students.length; i += 1) {
      if (!seen.has(i)) ordered.push(i);
    }
    for (let k = 0; k < ordered.length; k += 1) {
      const gi = Math.floor(k / groupSize);
      const pos = k % groupSize;
      if (gi < nextGroups.length) nextGroups[gi][pos] = ordered[k];
    }
  } else if (mode === "balanced") {
    const allIdx = students.map((_, i) => i);
    const front = allIdx.filter((i) => Boolean(students[i]?.frontPriority));
    const rest = allIdx.filter((i) => !students[i]?.frontPriority);
    const rankScore = (i: number): number => {
      const st = students[i] as Record<string, unknown> | undefined;
      const tot = Number(st?.total ?? 0);
      if (tot > 0) return tot;
      return Number(st?.selfControl ?? 0.5) * 100 - Number(st?.talkative ?? 0.5) * 20;
    };
    rest.sort((a, b) => rankScore(b) - rankScore(a));
    front.sort((a, b) => rankScore(b) - rankScore(a));

    const firstRowGroups = Math.min(colsPerRow, groupCount);
    let fCursor = 0;
    for (const si of front) {
      let placed = false;
      for (let attempt = 0; attempt < groupCount; attempt += 1) {
        const gi = attempt < firstRowGroups ? (fCursor + attempt) % firstRowGroups : attempt;
        const pos = nextGroups[gi].indexOf(null);
        if (pos >= 0) {
          nextGroups[gi][pos] = si;
          fCursor = (gi + 1) % Math.max(1, firstRowGroups);
          placed = true;
          break;
        }
      }
      if (!placed) rest.unshift(si);
    }

    // Snake draft remaining students across groups for balanced strength/self-control
    let round = 0;
    let rIdx = 0;
    while (rIdx < rest.length) {
      const order = Array.from({ length: groupCount }, (_, i) => (round % 2 === 0 ? i : groupCount - 1 - i));
      let placedAny = false;
      for (const gi of order) {
        if (rIdx >= rest.length) break;
        const pos = nextGroups[gi].indexOf(null);
        if (pos >= 0) {
          nextGroups[gi][pos] = rest[rIdx];
          rIdx += 1;
          placedAny = true;
        }
      }
      if (!placedAny) break;
      round += 1;
    }
  }

  state.layoutMode = layoutMode;
  state.colsPerRow = colsPerRow;
  state.groupSize = groupSize;
  state.groupCount = groupCount;
  state.groupSizes = nextGroups.map((g) => g.length);
  if (params.podiumPos === "top" || params.podiumPos === "bottom") {
    state.podiumPos = params.podiumPos;
  } else if (state.podiumPos !== "top" && state.podiumPos !== "bottom") {
    state.podiumPos = "bottom";
  }
  state.groups = nextGroups;
  state.configured = true;
  state.confirmed = params.markConfirmed !== false;
  state.confirmedAt = state.confirmed ? nowIsoLocal() : null;
  if (mode === "clear") state.source = "manual_layout";
  else if (mode === "balanced") state.source = "auto_balanced";
  else if (!state.source || state.source === "unconfigured") state.source = "manual_layout";
  state.initialMetrics = computeSeatingMetrics(state);
  return state;
}

export function confirmSeatingState(
  rawState: Record<string, unknown>,
  params: { confirmed: boolean },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  state.confirmed = Boolean(params.confirmed);
  state.confirmedAt = state.confirmed ? nowIsoLocal() : null;
  if (Array.isArray(state.groups) && state.groups.length > 0) {
    state.configured = true;
  }
  return state;
}

export function assignSeatStudent(
  rawState: Record<string, unknown>,
  params: { studentIndex: number; dstGi: number; dstPos: number },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as SeatStudent[]) : [];
  const groups = Array.isArray(state.groups) ? (state.groups as Array<Array<number | null>>) : [];
  const si = Math.trunc(Number(params.studentIndex));
  if (!Number.isInteger(si) || si < 0 || si >= students.length) {
    throw new StudioLogicError(400, "invalid_student", "学生序号超出范围");
  }
  // Remove student from any prior seat
  for (let gi = 0; gi < groups.length; gi += 1) {
    for (let pos = 0; pos < groups[gi].length; pos += 1) {
      if (groups[gi][pos] === si) groups[gi][pos] = null;
    }
  }
  const dstGi = Math.trunc(Number(params.dstGi));
  const dstPos = Math.trunc(Number(params.dstPos));
  if (dstGi >= 0 && dstPos >= 0) {
    if (dstGi >= groups.length || dstPos >= groups[dstGi].length) {
      throw new StudioLogicError(400, "invalid_seat", "目标座位坐标超出范围");
    }
    groups[dstGi][dstPos] = si;
  }
  state.groups = groups;
  state.configured = groups.length > 0;
  state.initialMetrics = computeSeatingMetrics(state);
  return state;
}

export interface SeatingGraphSwapRecord {
  student_a: string;
  group_a_label: string;
  student_b: string;
  group_b_label: string;
  reason: string;
}

export interface SeatingGraphMetricsSnapshot {
  balance_score: number;
  avoid_violations: number;
  front_missed: number;
  academic_sd: number;
  buddy_together: number;
}

export interface GraphSeatingOptimizationResult {
  next_state: Record<string, unknown>;
  swaps: SeatingGraphSwapRecord[];
  before_metrics: SeatingGraphMetricsSnapshot;
  after_metrics: SeatingGraphMetricsSnapshot;
  locked_preserved: number;
  improved: boolean;
}

/**
 * M95 (#5): Graph-Driven Smart Seating Optimizer.
 * Strictly preserves `lockedNames` and `frontPriority` row-0 constraints,
 * resolves `avoidPairs` (merged from seating + fused graph), rewards `buddyPairs`,
 * and balances group-level academic score standard deviation.
 */
export function optimizeSeatingFromFusedGraph(
  rawState: Record<string, unknown>,
  graphSignals: {
    scoreByName: Record<string, number>;
    extraAvoidPairs?: Array<{ a: string; b: string }>;
    extraBuddyPairs?: Array<{ a: string; b: string }>;
    maxSwaps?: number;
  },
): GraphSeatingOptimizationResult {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as SeatStudent[]) : [];
  const groups = Array.isArray(state.groups)
    ? (state.groups as Array<Array<number | null>>).map((g) => [...(g || [])])
    : [];
  const cols = Math.max(1, Number(state.colsPerRow || 4));
  const layoutUnit = state.layoutMode === "desk" ? "桌" : "组";
  const lockedSet = new Set(
    Array.isArray(state.lockedNames)
      ? state.lockedNames.map((n) => String(n || "").trim()).filter(Boolean)
      : [],
  );

  const avoidSet = new Set<string>();
  const rawAvoid = Array.isArray(state.avoidPairs) ? (state.avoidPairs as SeatPairRule[]) : [];
  for (const r of rawAvoid) {
    if (r && r.active !== false && r.a && r.b && r.a !== r.b) avoidSet.add(pairKey(r.a, r.b));
  }
  for (const r of graphSignals.extraAvoidPairs || []) {
    if (r && r.a && r.b && r.a !== r.b) avoidSet.add(pairKey(r.a, r.b));
  }

  const buddySet = new Set<string>();
  const rawBuddy = Array.isArray(state.buddyPairs) ? (state.buddyPairs as SeatPairRule[]) : [];
  for (const r of rawBuddy) {
    if (r && r.active !== false && r.a && r.b && r.a !== r.b) buddySet.add(pairKey(r.a, r.b));
  }
  for (const r of graphSignals.extraBuddyPairs || []) {
    if (r && r.a && r.b && r.a !== r.b) buddySet.add(pairKey(r.a, r.b));
  }

  const scoreVals = Object.values(graphSignals.scoreByName || {})
    .filter((v) => typeof v === "number" && Number.isFinite(v))
    .map((v) => (v <= 1 ? v * 100 : v));
  const defaultScore =
    scoreVals.length > 0
      ? scoreVals.reduce((a, b) => a + b, 0) / scoreVals.length
      : 75;
  const scoreForIndex = (si: number): number => {
    const nm = students[si]?.name?.trim() || "";
    const raw = nm ? graphSignals.scoreByName[nm] : undefined;
    if (typeof raw !== "number" || !Number.isFinite(raw)) return defaultScore;
    return raw <= 1 ? raw * 100 : raw;
  };

  const evaluateLayout = (curGroups: Array<Array<number | null>>) => {
    const tempState = { ...state, groups: curGroups };
    const base = computeSeatingMetrics(tempState);
    let avoidCount = 0;
    let adjacentAvoidCount = 0;
    let buddyCount = 0;
    let frontMissed = 0;
    let frontDistancePenalty = 0;
    let mentoringComplementBonus = 0;
    const groupScoreMeans: number[] = [];
    const groupPresentNames: string[][] = [];

    for (let gi = 0; gi < curGroups.length; gi += 1) {
      const g = curGroups[gi] || [];
      const rowNo = Math.floor(gi / cols);
      const present: number[] = [];
      const names: string[] = [];
      for (const si of g) {
        if (si !== null && si !== undefined && students[si]) {
          present.push(si);
          names.push(students[si].name);
          if (students[si].frontPriority && rowNo > 0) {
            frontMissed += 1;
            // M136: Row-distance gradient — row 1 is strongly preferred over back rows if row 0 is full
            frontDistancePenalty += 50 + (rowNo - 1) * 14;
          }
        }
      }
      groupPresentNames.push(names);
      if (present.length > 0) {
        const scores = present.map((si) => scoreForIndex(si));
        const mean = scores.reduce((acc, v) => acc + v, 0) / present.length;
        groupScoreMeans.push(mean);
        // M136: Reward healthy peer-mentoring spread (10..28 pts) within a group
        if (scores.length >= 2) {
          const spread = Math.max(...scores) - Math.min(...scores);
          if (spread >= 10 && spread <= 28) mentoringComplementBonus += 2.2;
        }
      }
      for (let i = 0; i < present.length; i += 1) {
        for (let j = i + 1; j < present.length; j += 1) {
          const k = pairKey(students[present[i]].name, students[present[j]].name);
          if (avoidSet.has(k)) avoidCount += 1;
          if (buddySet.has(k)) buddyCount += 1;
        }
      }
    }

    // M136: Same-row adjacent-group buffer so talkative avoid_pairs aren't seated 30cm across an aisle
    if (avoidSet.size > 0) {
      for (let gi = 0; gi < curGroups.length - 1; gi += 1) {
        const rowA = Math.floor(gi / cols);
        const rowB = Math.floor((gi + 1) / cols);
        if (rowA !== rowB) continue;
        const namesA = groupPresentNames[gi];
        const namesB = groupPresentNames[gi + 1];
        for (const na of namesA) {
          for (const nb of namesB) {
            if (avoidSet.has(pairKey(na, nb))) adjacentAvoidCount += 1;
          }
        }
      }
    }

    const academicSd =
      groupScoreMeans.length >= 2 ? round2(Math.sqrt(pvariance(groupScoreMeans))) : 0;
    const objective =
      base.penalty +
      avoidCount * 85 +
      adjacentAvoidCount * 12 +
      frontDistancePenalty -
      buddyCount * 6 -
      mentoringComplementBonus +
      academicSd * 2.5;

    return {
      objective,
      snapshot: {
        balance_score: base.balanceScore,
        avoid_violations: avoidCount,
        front_missed: frontMissed,
        academic_sd: academicSd,
        buddy_together: buddyCount,
      } satisfies SeatingGraphMetricsSnapshot,
    };
  };

  const beforeEval = evaluateLayout(groups);
  const maxSwaps = Math.max(1, Math.min(12, Math.round(graphSignals.maxSwaps ?? 8)));
  const swaps: SeatingGraphSwapRecord[] = [];
  let curEval = beforeEval;

  // Collect all unlocked occupied seat coordinates
  const getMovableCoords = () => {
    const coords: Array<{ gi: number; pos: number; si: number; rowNo: number }> = [];
    for (let gi = 0; gi < groups.length; gi += 1) {
      const g = groups[gi] || [];
      const rowNo = Math.floor(gi / cols);
      for (let pos = 0; pos < g.length; pos += 1) {
        const si = g[pos];
        if (si === null || si === undefined || !students[si]) continue;
        if (lockedSet.has(students[si].name)) continue;
        coords.push({ gi, pos, si, rowNo });
      }
    }
    return coords;
  };

  for (let round = 0; round < maxSwaps; round += 1) {
    const coords = getMovableCoords();
    let bestDelta = 0.25;
    let bestMove: {
      a: (typeof coords)[number];
      b: (typeof coords)[number];
      nextEval: ReturnType<typeof evaluateLayout>;
    } | null = null;

    for (let i = 0; i < coords.length; i += 1) {
      const a = coords[i];
      const stuA = students[a.si];
      for (let j = i + 1; j < coords.length; j += 1) {
        const b = coords[j];
        if (a.gi === b.gi) continue;
        const stuB = students[b.si];
        // Hard guard: never move a frontPriority student out of row 0
        if (stuA.frontPriority && b.rowNo > 0) continue;
        if (stuB.frontPriority && a.rowNo > 0) continue;

        // Trial swap
        groups[a.gi][a.pos] = b.si;
        groups[b.gi][b.pos] = a.si;
        const trialEval = evaluateLayout(groups);
        // Revert immediately
        groups[a.gi][a.pos] = a.si;
        groups[b.gi][b.pos] = b.si;

        // Hard guard: never worsen avoid violations or front-row misses
        if (trialEval.snapshot.avoid_violations > curEval.snapshot.avoid_violations) continue;
        if (trialEval.snapshot.front_missed > curEval.snapshot.front_missed) continue;

        const gain = curEval.objective - trialEval.objective;
        if (gain > bestDelta) {
          bestDelta = gain;
          bestMove = { a, b, nextEval: trialEval };
        }
      }
    }

    if (!bestMove) break;

    const { a, b, nextEval } = bestMove;
    groups[a.gi][a.pos] = b.si;
    groups[b.gi][b.pos] = a.si;

    const reasons: string[] = [];
    if (nextEval.snapshot.avoid_violations < curEval.snapshot.avoid_violations) {
      reasons.push("消除冲突避让组合");
    }
    if (nextEval.snapshot.buddy_together > curEval.snapshot.buddy_together) {
      reasons.push("拉近互助搭档");
    }
    if (nextEval.snapshot.academic_sd < curEval.snapshot.academic_sd) {
      reasons.push(
        `小组学情均分标准差 ${curEval.snapshot.academic_sd}→${nextEval.snapshot.academic_sd}`,
      );
    }
    if (reasons.length === 0) reasons.push("提升整体小组均衡度");

    swaps.push({
      student_a: students[a.si].name,
      group_a_label: `第 ${a.gi + 1} ${layoutUnit}`,
      student_b: students[b.si].name,
      group_b_label: `第 ${b.gi + 1} ${layoutUnit}`,
      reason: reasons.join("；"),
    });
    curEval = nextEval;
  }

  state.groups = groups;
  state.configured = groups.length > 0;
  if (swaps.length > 0) {
    state.source = "graph_smart_seating";
  }
  state.initialMetrics = computeSeatingMetrics(state);

  return {
    next_state: state,
    swaps,
    before_metrics: beforeEval.snapshot,
    after_metrics: curEval.snapshot,
    locked_preserved: lockedSet.size,
    improved: swaps.length > 0,
  };
}

// ---------------------------------------------------------------------------
// 5. COMMENTS STUDIO (evidence_cards.json v1) — Exact Comment Studio v2 lint
// ---------------------------------------------------------------------------

const HARSH_REDLINES = [
  "笨", "懒惰", "无可救药", "差生", "学渣", "拖后腿", "屡教不改",
  "脑子不灵", "没救", "讨厌", "丢人", "活该", "倒数第一", "垫底",
];

const CLICHE_ENCOURAGE = [
  "希望孩子越来越好", "相信在老师和家长的共同努力下", "共同努力", "取得更大的进步",
  "未来可期", "再接再厉", "更上一层楼", "前程似锦", "百尺竿头", "相信你一定能",
  "相信你一定可以", "一定能够取得", "绽放光彩", "不负韶华",
];

const GENERIC_ENDINGS = [
  "如有任何问题，欢迎随时联系", "欢迎随时联系", "让我们一起为孩子的成长努力",
  "感谢家长一直以来的支持", "感谢您的配合", "期待你的精彩表现", "继续加油吧",
];

const EMPTY_ADJECTIVES = [
  "表现优秀", "表现出色", "进步很大", "进步明显", "态度认真", "非常努力",
  "学习踏实", "品学兼优", "团结同学", "尊敬师长", "活泼开朗", "聪明伶俐",
];

function cjkBigrams(text: string): Set<string> {
  const clean = String(text || "").replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "");
  if (clean.length === 0) return new Set();
  if (clean.length < 2) return new Set([clean]);
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    out.add(clean.slice(i, i + 2));
  }
  return out;
}

function jaccardSet(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) if (b.has(item)) inter += 1;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export interface CommentLintItem {
  name: string;
  length: number;
  errors: string[];
  warnings: string[];
  similarTo: Array<{ name: string; similarity: number }>;
}

interface CommentStudentRecord {
  name: string;
  comment?: string;
  approved?: boolean;
  richness?: string;
}

export function lintSingleStudentComment(
  students: readonly CommentStudentRecord[],
  targetName: string,
  comment: string,
  options?: { minLen?: number; maxLen?: number; simThreshold?: number },
): CommentLintItem {
  const minLen = options?.minLen ?? 70;
  const maxLen = options?.maxLen ?? 165;
  const simThreshold = options?.simThreshold ?? 0.42;
  const text = String(comment || "");
  const len = text.replace(/\s+/g, "").length;
  const errors: string[] = [];
  const warnings: string[] = [];
  const similarTo: Array<{ name: string; similarity: number }> = [];

  if (len === 0) {
    warnings.push("尚未撰写评语");
    return { name: targetName, length: 0, errors, warnings, similarTo };
  }

  // Hard rule 1: harsh labeling words
  for (const word of HARSH_REDLINES) {
    if (text.includes(word)) {
      errors.push(`包含标签化措辞「${word}」`);
    }
  }

  // Hard rule 2: cross-student name leak
  for (const other of students) {
    const oname = String(other.name || "").trim();
    if (oname.length >= 2 && oname !== targetName && text.includes(oname)) {
      errors.push(`疑似写错姓名：出现同学「${oname}」`);
    }
  }

  // Soft rules: length + cliches + generic endings + empty adjectives
  if (len < minLen) warnings.push(`偏短（${len} 字，建议 ${minLen}–${maxLen} 字）`);
  if (len > maxLen) warnings.push(`偏长（${len} 字，建议 ${minLen}–${maxLen} 字）`);

  const hitCliches = CLICHE_ENCOURAGE.filter((w) => text.includes(w));
  if (hitCliches.length > 0) warnings.push(`套话提醒：${hitCliches.slice(0, 2).join("、")}`);

  const hitEnd = GENERIC_ENDINGS.filter((w) => text.includes(w));
  if (hitEnd.length > 0) warnings.push(`万能结尾：${hitEnd[0]}`);

  const hitAdj = EMPTY_ADJECTIVES.filter((w) => text.includes(w));
  if (hitAdj.length >= 2) warnings.push(`空泛形容偏多：${hitAdj.slice(0, 3).join("、")}`);

  // Class-wide 2-gram Jaccard similarity
  const myGrams = cjkBigrams(text);
  for (const other of students) {
    const oname = String(other.name || "").trim();
    if (!oname || oname === targetName) continue;
    const otext = String(other.comment || "").trim();
    if (otext.replace(/\s+/g, "").length < 20) continue;
    const sim = jaccardSet(myGrams, cjkBigrams(otext));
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

export function saveStudentCommentState(
  rawState: Record<string, unknown>,
  params: { studentName: string; comment?: string; approved?: boolean },
): { state: Record<string, unknown>; lint: CommentLintItem } {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students) ? (state.students as CommentStudentRecord[]) : [];
  const targetName = String(params.studentName || "").trim();
  const student = students.find((s) => String(s.name || "").trim() === targetName);
  if (!student) {
    throw new StudioLogicError(404, "student_not_found", "未在评语名册中找到该学生");
  }

  const nextComment = typeof params.comment === "string"
    ? params.comment.trim().slice(0, 1000)
    : String(student.comment || "");
  const lint = lintSingleStudentComment(students, targetName, nextComment);

  const wantApproved = typeof params.approved === "boolean" ? params.approved : Boolean(student.approved);
  if (wantApproved && lint.errors.length > 0) {
    throw new StudioLogicError(
      422,
      "comment_lint_blocked",
      `存在必改项，暂不能定稿：${lint.errors[0]}`,
      { lint },
    );
  }
  if (wantApproved && lint.length === 0) {
    throw new StudioLogicError(422, "comment_empty", "评语为空，无法标记已定稿");
  }

  student.comment = nextComment;
  student.approved = wantApproved;
  state.students = students;
  return { state, lint };
}

export function applyAiGeneratedCommentDraft(
  rawState: Record<string, unknown>,
  params: { studentName: string; comment: string; force?: boolean; lowEvidence?: boolean },
): { state: Record<string, unknown>; lint: CommentLintItem | null; skippedApproved: boolean } {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students)
    ? (state.students as Array<CommentStudentRecord & Record<string, unknown>>)
    : [];
  const targetName = String(params.studentName || "").trim();
  const student = students.find((s) => String(s.name || "").trim() === targetName);
  if (!student) {
    throw new StudioLogicError(404, "student_not_found", `未在评语名册中找到 ${targetName}`);
  }
  if (student.approved === true && params.force !== true) {
    return { state, lint: null, skippedApproved: true };
  }
  const cleanComment = String(params.comment || "").trim().slice(0, 1000);
  if (!cleanComment) {
    throw new StudioLogicError(400, "empty_ai_comment", "AI 生成评语为空");
  }
  student.comment = cleanComment;
  student.approved = false;
  student.aiGeneratedAt = nowIsoLocal();
  if (typeof params.lowEvidence === "boolean") {
    student.lowEvidence = params.lowEvidence;
  }
  const lint = lintSingleStudentComment(students, targetName, cleanComment);
  state.students = students;
  return { state, lint, skippedApproved: false };
}

export interface ClassCommentDuplicatePair {
  student_a: string;
  student_b: string;
  similarity_pct: number;
}

export interface ClassCommentsAuditReport {
  class_name: string;
  total_students: number;
  drafted_count: number;
  approved_count: number;
  empty_count: number;
  hard_error_count: number;
  cross_name_error_count: number;
  redline_error_count: number;
  cliche_warning_count: number;
  pass_rate_pct: number;
  hard_error_students: Array<{ name: string; errors: string[] }>;
  duplicate_pairs: ClassCommentDuplicatePair[];
  per_student: CommentLintItem[];
}

/**
 * M96 (#7): Enriches Comments Studio student evidence directly from the fused knowledge & relationship graph.
 */
export function injectFusedGraphEvidenceIntoComments(
  rawState: Record<string, unknown>,
  graph: {
    student_summaries?: Array<{
      student_id: string;
      name: string;
      class_name?: string;
      avg_score_rate?: number | null;
      traits?: string[];
    }>;
    knowledge_items?: Array<{
      student_name: string;
      subject?: string;
      topic: string;
      mastery: string;
      score_rate?: number | null;
    }>;
    relationship_edges?: Array<{
      student_a_name: string;
      student_b_name: string;
      relation_label: string;
      tone: string;
    }>;
  },
): {
  state: Record<string, unknown>;
  enriched_students: number;
  added_bullets: number;
} {
  const state = cloneJson(rawState);
  const students = Array.isArray(state.students)
    ? (state.students as Array<CommentStudentRecord & Record<string, unknown>>)
    : [];
  const byName = new Map<string, CommentStudentRecord & Record<string, unknown>>();
  for (const s of students) {
    const nm = String(s.name || "").trim();
    if (nm) byName.set(nm, s);
  }

  for (const gs of graph.student_summaries || []) {
    const nm = String(gs.name || "").trim();
    if (!nm) continue;
    if (!byName.has(nm)) {
      const created: CommentStudentRecord & Record<string, unknown> = {
        name: nm,
        comment: "",
        approved: false,
        richness: "偏少",
        evidence: {
          traits: [],
          events: [],
          trajectory: [],
          errorPatterns: [],
          insights: [],
          parentNotes: [],
        },
      };
      students.push(created);
      byName.set(nm, created);
    }
  }

  const solidByStu = new Map<string, string[]>();
  const weakByStu = new Map<string, string[]>();
  for (const k of graph.knowledge_items || []) {
    const nm = String(k.student_name || "").trim();
    if (!nm || !k.topic) continue;
    if (k.mastery === "solid") {
      const arr = solidByStu.get(nm) || [];
      if (!arr.includes(k.topic)) arr.push(k.topic);
      solidByStu.set(nm, arr);
    } else if (k.mastery === "weak") {
      const arr = weakByStu.get(nm) || [];
      if (!arr.includes(k.topic)) arr.push(k.topic);
      weakByStu.set(nm, arr);
    }
  }

  // Keep peer-support bullets anonymized (never embed another student's name into evidence,
  // so AI comment generation cannot accidentally copy another name and cause a cross-name leak).
  const supportByStu = new Map<string, string[]>();
  for (const e of graph.relationship_edges || []) {
    if (e.tone !== "supportive") continue;
    const label = String(e.relation_label || "学习互助").trim();
    if (e.student_a_name) {
      const aArr = supportByStu.get(e.student_a_name) || [];
      if (aArr.length < 2 && !aArr.includes(label)) aArr.push(label);
      supportByStu.set(e.student_a_name, aArr);
    }
    if (e.student_b_name) {
      const bArr = supportByStu.get(e.student_b_name) || [];
      if (bArr.length < 2 && !bArr.includes(label)) bArr.push(label);
      supportByStu.set(e.student_b_name, bArr);
    }
  }

  const normalizeStrList = (raw: unknown): string[] =>
    Array.isArray(raw)
      ? raw.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean)
      : [];

  let enrichedStudents = 0;
  let addedBullets = 0;

  for (const gs of graph.student_summaries || []) {
    const nm = String(gs.name || "").trim();
    const row = byName.get(nm);
    if (!row) continue;

    const rawEv = row.evidence;
    const evObj: Record<string, string[]> =
      rawEv && typeof rawEv === "object" && !Array.isArray(rawEv)
        ? {
            traits: normalizeStrList((rawEv as Record<string, unknown>).traits),
            events: normalizeStrList((rawEv as Record<string, unknown>).events),
            trajectory: normalizeStrList((rawEv as Record<string, unknown>).trajectory),
            errorPatterns: normalizeStrList((rawEv as Record<string, unknown>).errorPatterns),
            insights: normalizeStrList((rawEv as Record<string, unknown>).insights),
            parentNotes: normalizeStrList((rawEv as Record<string, unknown>).parentNotes),
          }
        : {
            traits: [],
            events: normalizeStrList(rawEv),
            trajectory: [],
            errorPatterns: [],
            insights: [],
            parentNotes: [],
          };

    let addedForStudent = 0;
    const upsertTaggedLine = (bucket: keyof typeof evObj, tagPrefix: string, line: string, cap = 20) => {
      const clean = line.trim();
      if (!clean) return;
      const exactIdx = evObj[bucket].findIndex((ex) => ex === clean);
      if (exactIdx >= 0) return;
      // Replace stale line carrying the same fused-graph tag prefix so updated weak/solid topics always refresh!
      const tagIdx = evObj[bucket].findIndex((ex) => ex.startsWith(tagPrefix));
      if (tagIdx >= 0) {
        evObj[bucket][tagIdx] = clean;
        addedForStudent += 1;
        return;
      }
      evObj[bucket].unshift(clean);
      evObj[bucket] = evObj[bucket].slice(0, cap);
      addedForStudent += 1;
    };

    const solids = solidByStu.get(nm) || [];
    if (solids.length > 0) {
      upsertTaggedLine("insights", "[融合图谱·优势]", `[融合图谱·优势] 在「${solids.slice(0, 2).join("、")}」掌握扎实稳固`);
    }
    const weaks = weakByStu.get(nm) || [];
    if (weaks.length > 0) {
      upsertTaggedLine("errorPatterns", "[融合图谱·待巩固]", `[融合图谱·待巩固] 下阶段可在「${weaks.slice(0, 2).join("、")}」加强步骤复盘`);
    }
    const supports = supportByStu.get(nm) || [];
    if (supports.length > 0) {
      upsertTaggedLine("events", "[融合图谱·互助]", `[融合图谱·互助] 积极与同伴开展${supports[0]}互助`);
    }
    const traits = Array.isArray(gs.traits) ? gs.traits.filter(Boolean).slice(0, 3) : [];
    for (const tr of traits) {
      const cleanTr = String(tr || "").trim();
      if (cleanTr && !evObj.traits.includes(cleanTr)) {
        evObj.traits.push(cleanTr);
        evObj.traits = evObj.traits.slice(0, 16);
        addedForStudent += 1;
      }
    }

    if (addedForStudent > 0) {
      row.evidence = evObj;
      const totalFacts =
        evObj.traits.length +
        evObj.events.length +
        evObj.trajectory.length +
        evObj.errorPatterns.length +
        evObj.insights.length +
        evObj.parentNotes.length;
      row.richness = totalFacts >= 4 ? "充足" : totalFacts >= 2 ? "适中" : "偏少";
      enrichedStudents += 1;
      addedBullets += addedForStudent;
    }
  }

  state.students = students;
  return { state, enriched_students: enrichedStudents, added_bullets: addedBullets };
}

/**
 * M96 (#7): Class-wide pairwise duplicate detection + cross-name leak + redline audit report.
 */
export function auditAllClassComments(
  rawState: Record<string, unknown>,
  options?: { minLen?: number; maxLen?: number; simThreshold?: number },
): ClassCommentsAuditReport {
  const className = String(rawState.className || "本班");
  const students = Array.isArray(rawState.students)
    ? (rawState.students as CommentStudentRecord[])
    : [];
  const perStudent: CommentLintItem[] = [];
  const hardErrorStudents: Array<{ name: string; errors: string[] }> = [];
  const dupPairMap = new Map<string, ClassCommentDuplicatePair>();

  let draftedCount = 0;
  let approvedCount = 0;
  let emptyCount = 0;
  let crossNameCount = 0;
  let redlineCount = 0;
  let clicheCount = 0;
  let cleanDraftedCount = 0;

  for (const stu of students) {
    const nm = String(stu.name || "").trim();
    if (!nm) continue;
    const text = String(stu.comment || "").trim();
    const lint = lintSingleStudentComment(students, nm, text, options);
    perStudent.push(lint);

    if (lint.length === 0) {
      emptyCount += 1;
      continue;
    }
    draftedCount += 1;
    if (stu.approved) approvedCount += 1;

    if (lint.errors.length > 0) {
      hardErrorStudents.push({ name: nm, errors: lint.errors });
      if (lint.errors.some((e) => e.includes("写错姓名"))) crossNameCount += 1;
      if (lint.errors.some((e) => e.includes("标签化"))) redlineCount += 1;
    }
    if (lint.warnings.some((w) => w.includes("套话") || w.includes("万能结尾"))) {
      clicheCount += 1;
    }
    for (const sim of lint.similarTo) {
      const k = pairKey(nm, sim.name);
      const pct = Math.round(sim.similarity * 100);
      const existing = dupPairMap.get(k);
      if (!existing || pct > existing.similarity_pct) {
        dupPairMap.set(k, {
          student_a: nm < sim.name ? nm : sim.name,
          student_b: nm < sim.name ? sim.name : nm,
          similarity_pct: pct,
        });
      }
    }
    if (lint.errors.length === 0 && lint.similarTo.length === 0) {
      cleanDraftedCount += 1;
    }
  }

  const duplicatePairs = Array.from(dupPairMap.values())
    .sort((a, b) => b.similarity_pct - a.similarity_pct)
    .slice(0, 30);

  return {
    class_name: className,
    total_students: perStudent.length,
    drafted_count: draftedCount,
    approved_count: approvedCount,
    empty_count: emptyCount,
    hard_error_count: hardErrorStudents.length,
    cross_name_error_count: crossNameCount,
    redline_error_count: redlineCount,
    cliche_warning_count: clicheCount,
    pass_rate_pct: draftedCount > 0 ? Math.round((cleanDraftedCount / draftedCount) * 100) : 100,
    hard_error_students: hardErrorStudents,
    duplicate_pairs: duplicatePairs,
    per_student: perStudent,
  };
}

function escapeCsvCell(raw: string): string {
  const s = String(raw || "").replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
  const safe = /^[=+\-@\t]/u.test(s) ? `'${s}` : s;
  if (/[",\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

/**
 * M96 (#7): Generates standard academic-system CSV with RFC-4180 escaping & CSV injection protection.
 */
export function buildCommentsAcademicCsv(
  rawState: Record<string, unknown>,
  options?: { approvedOnly?: boolean },
): string {
  const className = String(rawState.className || "本班");
  const students = Array.isArray(rawState.students)
    ? (rawState.students as CommentStudentRecord[])
    : [];
  const header = "班级,姓名,状态,字数,评语正文";
  const lines = [header];
  for (const stu of students) {
    const nm = String(stu.name || "").trim();
    if (!nm) continue;
    const text = String(stu.comment || "").trim();
    if (options?.approvedOnly && !stu.approved) continue;
    const charLen = text.replace(/\s+/gu, "").length;
    const status = stu.approved ? "已定稿" : charLen > 0 ? "待定稿" : "未起草";
    lines.push(
      [
        escapeCsvCell(className),
        escapeCsvCell(nm),
        escapeCsvCell(status),
        String(charLen),
        escapeCsvCell(text),
      ].join(","),
    );
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 5B. MENTOR-APPRENTICE STUDIO (mentor_pair v1) — Sandbox-optional customization
// ---------------------------------------------------------------------------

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
  actor: "mentor" | "apprentice" | "both";
  actorName: string;
  partnerName?: string;
  topic?: string;
  delta?: number;
  pointsLogId?: string;
}

export function syncMentorGroupsFromSeating(
  rawMentorState: Record<string, unknown>,
  seatingState: Record<string, unknown>,
): Record<string, unknown> {
  const state = cloneJson(rawMentorState || {});
  const students = Array.isArray(seatingState.students) ? (seatingState.students as SeatStudent[]) : [];
  const seatGroups = Array.isArray(seatingState.groups)
    ? (seatingState.groups as Array<Array<number | null>>)
    : [];

  const prevPairs = Array.isArray(state.pairs) ? (state.pairs as MentorPairGroup[]) : [];
  const prevMentors = new Set<string>();
  for (const p of prevPairs) {
    if (Array.isArray(p.mentors)) {
      for (const m of p.mentors) prevMentors.add(String(m || "").trim());
    }
  }

  const nextPairs: MentorPairGroup[] = [];
  for (let gi = 0; gi < seatGroups.length; gi += 1) {
    const g = seatGroups[gi] || [];
    const members: string[] = [];
    for (const si of g) {
      if (typeof si === "number" && students[si]?.name) {
        const n = String(students[si].name).trim();
        if (n && !members.includes(n)) members.push(n);
      }
    }
    if (members.length === 0) continue;
    const mentors = members.filter((n) => prevMentors.has(n));
    const apprentices = members.filter((n) => !prevMentors.has(n));
    nextPairs.push({
      groupIndex: gi,
      groupLabel: `第 ${gi + 1} 组`,
      members,
      mentors,
      apprentices,
    });
  }

  state.version = 1;
  state.className = String(state.className || seatingState.className || "");
  state.syncedFromSeatingAt = nowIsoLocal();
  state.pairs = nextPairs;
  if (!Array.isArray(state.logs)) state.logs = [];
  return state;
}

export function setMentorGroupRoles(
  rawState: Record<string, unknown>,
  params: { groupIndex: number; mentors: string[]; apprentices?: string[] },
): Record<string, unknown> {
  const state = cloneJson(rawState);
  const pairs = Array.isArray(state.pairs) ? (state.pairs as MentorPairGroup[]) : [];
  const target = pairs.find((p) => Number(p.groupIndex) === Math.trunc(Number(params.groupIndex)));
  if (!target) {
    throw new StudioLogicError(404, "group_not_found", "未找到对应小组，请先从座位表同步小组");
  }
  const memberSet = new Set(Array.isArray(target.members) ? target.members : []);
  const mentors = Array.from(
    new Set(
      (Array.isArray(params.mentors) ? params.mentors : [])
        .map((n) => String(n || "").trim())
        .filter((n) => n && (memberSet.size === 0 || memberSet.has(n))),
    ),
  );
  const mentorSet = new Set(mentors);
  const baseMembers = Array.from(new Set([...(target.members || []), ...mentors, ...(params.apprentices || [])]))
    .map((n) => String(n || "").trim())
    .filter(Boolean);
  target.members = baseMembers;
  target.mentors = mentors;
  target.apprentices = baseMembers.filter((n) => !mentorSet.has(n));
  state.pairs = pairs;
  return state;
}

export function recordMentorCheckin(
  rawState: Record<string, unknown>,
  params: {
    groupIndex: number;
    rubricId: string;
    label: string;
    actor?: "mentor" | "apprentice" | "both";
    actorName: string;
    partnerName?: string;
    topic?: string;
    delta?: number;
    pointsLogId?: string;
  },
): { state: Record<string, unknown>; entry: MentorCheckinLog } {
  const state = cloneJson(rawState);
  const pairs = Array.isArray(state.pairs) ? (state.pairs as MentorPairGroup[]) : [];
  const logs = Array.isArray(state.logs) ? (state.logs as MentorCheckinLog[]) : [];

  const gi = Math.trunc(Number(params.groupIndex));
  const grp = pairs.find((p) => Number(p.groupIndex) === gi);
  const actorName = String(params.actorName || "").trim().slice(0, 40);
  if (!actorName) {
    throw new StudioLogicError(400, "missing_actor", "请选择记录对象（师傅或徒弟）");
  }
  const label = String(params.label || "").trim().slice(0, 32);
  const rubricId = String(params.rubricId || "custom").trim().slice(0, 32);
  if (!label) {
    throw new StudioLogicError(400, "missing_label", "请指定记录维度");
  }
  const now = nowIsoLocal();
  const entry: MentorCheckinLog = {
    id: `mlog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: now.slice(0, 10),
    time: now,
    groupIndex: gi,
    groupLabel: grp?.groupLabel || `第 ${gi + 1} 组`,
    rubricId,
    label,
    actor: params.actor === "mentor" || params.actor === "apprentice" ? params.actor : "both",
    actorName,
    ...(params.partnerName && String(params.partnerName).trim()
      ? { partnerName: String(params.partnerName).trim().slice(0, 40) }
      : {}),
    ...(params.topic && String(params.topic).trim()
      ? { topic: String(params.topic).trim().slice(0, 120) }
      : {}),
    ...(typeof params.delta === "number" && Number.isFinite(params.delta)
      ? { delta: Math.round(params.delta) }
      : {}),
    ...(params.pointsLogId ? { pointsLogId: String(params.pointsLogId).slice(0, 80) } : {}),
  };
  logs.unshift(entry);
  state.logs = logs.slice(0, 600);
  return { state, entry };
}

export function undoMentorCheckin(
  rawState: Record<string, unknown>,
  logId?: string,
): { state: Record<string, unknown>; undone: MentorCheckinLog } {
  const state = cloneJson(rawState);
  const logs = Array.isArray(state.logs) ? (state.logs as MentorCheckinLog[]) : [];
  if (logs.length === 0) {
    throw new StudioLogicError(400, "empty_logs", "暂无可撤销的师徒记录");
  }
  const idx = logId ? logs.findIndex((l) => l.id === logId) : 0;
  if (idx < 0) {
    throw new StudioLogicError(404, "log_not_found", "未找到该条师徒记录");
  }
  const [undone] = logs.splice(idx, 1);
  state.logs = logs;
  return { state, undone };
}

export function appendMentorEvidenceToComments(
  rawCommentsState: Record<string, unknown>,
  rawMentorState: Record<string, unknown>,
): { state: Record<string, unknown>; appendedCount: number; touchedStudents: number } {
  const commentsState = cloneJson(rawCommentsState);
  const students = Array.isArray(commentsState.students)
    ? (commentsState.students as Array<Record<string, unknown>>)
    : [];
  const logs = Array.isArray(rawMentorState.logs) ? (rawMentorState.logs as MentorCheckinLog[]) : [];

  const byStudent = new Map<string, Map<string, { count: number; topics: string[] }>>();
  const addStat = (name: string, label: string, topic?: string) => {
    const clean = String(name || "").trim();
    if (!clean) return;
    if (!byStudent.has(clean)) byStudent.set(clean, new Map());
    const m = byStudent.get(clean)!;
    const prev = m.get(label) || { count: 0, topics: [] };
    prev.count += 1;
    if (topic && prev.topics.length < 3 && !prev.topics.includes(topic)) {
      prev.topics.push(topic);
    }
    m.set(label, prev);
  };
  for (const log of logs) {
    addStat(log.actorName, log.label, log.topic);
    if (log.partnerName && log.partnerName !== log.actorName) {
      addStat(log.partnerName, `结对参与·${log.label}`, log.topic);
    }
  }

  let appendedCount = 0;
  let touchedStudents = 0;
  for (const st of students) {
    const name = String(st.name || "").trim();
    const statMap = byStudent.get(name);
    if (!statMap || statMap.size === 0) continue;
    const parts: string[] = [];
    for (const [label, info] of statMap.entries()) {
      const topicHint = info.topics.length > 0 ? `（如：${info.topics.slice(0, 2).join("、")}）` : "";
      parts.push(`${label} ${info.count} 次${topicHint}`);
    }
    const bullet = `[师徒记录] ${parts.join("；")}`;
    const ev = (st.evidence && typeof st.evidence === "object" && !Array.isArray(st.evidence)
      ? st.evidence
      : {}) as Record<string, unknown>;
    const events = Array.isArray(ev.events) ? ev.events.map((x) => String(x)) : [];
    const filtered = events.filter((e) => !e.startsWith("[师徒记录] "));
    if (!events.includes(bullet)) {
      filtered.unshift(bullet);
      ev.events = filtered.slice(0, 40);
      st.evidence = ev;
      if (st.richness === "偏少" && filtered.length >= 2) {
        st.richness = "适中";
      }
      appendedCount += 1;
      touchedStudents += 1;
    }
  }
  commentsState.students = students;
  return { state: commentsState, appendedCount, touchedStudents };
}

// ---------------------------------------------------------------------------
// 6. ROSTER BOOTSTRAP (for classes without imported local JSON)
// ---------------------------------------------------------------------------

export function buildDefaultStudioFromRoster(
  className: string,
  kind: ClassroomStudioKind,
  rosterNames: readonly string[],
): Record<string, unknown> {
  const today = new Date().toISOString().slice(0, 10);
  const names = rosterNames.map((n) => String(n || "").trim()).filter(Boolean);
  const groupCount = Math.max(1, Math.ceil(names.length / 4));
  const units = Array.from({ length: groupCount }, (_, i) => `第 ${i + 1} 组`);

  if (kind === "points") {
    return {
      version: 1,
      generatedAt: today,
      className,
      source: "edupi_roster",
      theme: "light",
      students: names.map((name, i) => ({
        name,
        group: `第 ${Math.floor(i / 4) + 1} 组`,
        total: 0,
        balance: 0,
      })),
      rules: [
        { id: "hw_a", label: "作业优秀", delta: 2, scope: "both" },
        { id: "cls_q", label: "主动发言", delta: 1, scope: "student" },
        { id: "help", label: "互助讲题", delta: 2, scope: "student" },
        { id: "grp_top", label: "小组协作优秀", delta: 2, scope: "group" },
        { id: "duty_ok", label: "值日认真", delta: 1, scope: "both" },
        { id: "late_hw", label: "作业缺交", delta: -1, scope: "student" },
        { id: "talk", label: "课堂提醒", delta: -1, scope: "both" },
      ],
      rewards: [
        { id: "r1", name: "免抄写一次", cost: 10, desc: "仅扣可用余额，不影响荣誉分" },
        { id: "r2", name: "表扬信一张", cost: 15, desc: "阶段成长记录" },
        { id: "r3", name: "优先选座券", cost: 25, desc: "下轮排座优先参考" },
      ],
      logs: [],
    };
  }

  if (kind === "duty") {
    const weekdays = ["周一", "周二", "周三", "周四", "周五"];
    const roles = ["黑板", "扫地", "拖地", "讲台与垃圾"];
    const slots: DutySlot[] = [];
    const base = new Date(`${today}T00:00:00Z`);
    for (let i = 0; i < 10; i += 1) {
      const d = new Date(base.getTime() + i * 86400000);
      const dayIdx = i % 5;
      const gi = i % groupCount;
      const members = names.slice(gi * 4, gi * 4 + 4);
      slots.push({
        week: Math.floor(i / 5) + 1,
        dayIndex: dayIdx,
        date: d.toISOString().slice(0, 10),
        weekday: weekdays[dayIdx],
        isHeavy: dayIdx === 4,
        unit: units[gi],
        assignments: members.map((m, mi) => ({ role: roles[mi % roles.length], name: m })),
        done: false,
        note: "",
      });
    }
    return recomputeDutyFairness({
      version: 1,
      generatedAt: today,
      className,
      mode: "group",
      source: "edupi_roster",
      startDate: today,
      weeks: 2,
      daysPerWeek: 5,
      units,
      prevTotal: {},
      prevFriday: {},
      slots,
      theme: "light",
    });
  }

  if (kind === "seating") {
    // Do NOT silently assign students to seats before the teacher chooses layout (cols/rows/group size).
    const baseState: Record<string, unknown> = {
      version: 2,
      generatedAt: today,
      className,
      source: "unconfigured",
      configured: false,
      confirmed: false,
      layoutMode: "group",
      theme: "light",
      podiumPos: "bottom",
      colsPerRow: 4,
      groupSize: 4,
      groupCount: 0,
      groupSizes: [],
      groupCapacityMode: "balanced",
      students: names.map((name, i) => ({
        name,
        gender: "",
        className,
        scores: {},
        talkative: 0.5,
        selfControl: 0.55,
        leadership: 0.45,
        emotionStable: 0.65,
        frontPriority: false,
        frontReason: "",
        note: "",
        dimSource: "default",
        slot: (i % 4) + 1,
        biasDir: "均衡",
        total: 0,
        rank: i + 1,
      })),
      groups: [],
      lockedNames: [],
      avoidPairs: [],
      buddyPairs: [],
    };
    baseState.initialMetrics = computeSeatingMetrics(baseState);
    return baseState;
  }

  if (kind === "mentor_pair") {
    const pairs: MentorPairGroup[] = [];
    for (let gi = 0; gi < groupCount; gi += 1) {
      const members = names.slice(gi * 4, gi * 4 + 4);
      if (members.length === 0) continue;
      pairs.push({
        groupIndex: gi,
        groupLabel: `第 ${gi + 1} 组`,
        members,
        mentors: [],
        apprentices: [...members],
      });
    }
    return {
      version: 1,
      generatedAt: today,
      className,
      source: "edupi_roster",
      syncedFromSeatingAt: null,
      pairs,
      logs: [],
    };
  }

  if (kind === "comments") {
    return {
      version: 1,
      generatedAt: today,
      className,
      term: "当前学期",
      students: names.map((name) => ({
        name,
        className,
        strengths: [],
        improvements: [],
        progress: "",
        comment: "",
        approved: false,
        evidence: {
          traits: [],
          events: [],
          trajectory: [],
          errorPatterns: [],
          insights: [],
          parentNotes: [],
        },
        richness: "偏少",
        source: "edupi_roster",
      })),
    };
  }

  return {
    className,
    subject: "",
    period: "当前阶段",
    studentCount: names.length,
    avgScore: null,
    submitRate: null,
    validHw: 0,
    bands: [],
    weakTopics: [],
    hotspots: [],
    gapQuestions: [],
    snapshotAsOf: today,
    sources: ["edupi_roster"],
  };
}
