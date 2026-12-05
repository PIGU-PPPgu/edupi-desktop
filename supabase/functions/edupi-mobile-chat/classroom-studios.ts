// Classroom Studios Backend Engine (M72.5)
// Supports 5 standardized classroom studio contracts:
//   - points         (points_state.json v1)       -- redeem deducts ONLY balance, NEVER total
//   - duty           (duty_schedule.json v1)      -- toggle done + swap slots + fairness recompute
//   - seating        (seating_plan.json v2)       -- Seat Studio v2 formula + lock check + true swap
//   - comments       (evidence_cards.json v1)     -- redline / cross-name / 2-gram Jaccard lint
//   - parent_meeting (meeting_summary_data.json)  -- strict zero-name hard gate + stale warning
//
// Zero external dependencies; safe in Deno Edge Runtime and Node.js tests.

export type ClassroomStudioKind =
  | "points"
  | "duty"
  | "seating"
  | "comments"
  | "parent_meeting";

export const VALID_STUDIO_KINDS: readonly ClassroomStudioKind[] = [
  "points",
  "duty",
  "seating",
  "comments",
  "parent_meeting",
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
      if (i < 4 && st.slot && st.slot !== DESIRED_SLOTS[i]) penalty += 6.0;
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
    const groups: Array<Array<number | null>> = Array.from({ length: groupCount }, () => [null, null, null, null]);
    names.forEach((_, i) => {
      groups[Math.floor(i / 4)][i % 4] = i;
    });
    const baseState: Record<string, unknown> = {
      version: 2,
      generatedAt: today,
      className,
      theme: "light",
      podiumPos: "bottom",
      colsPerRow: 4,
      groupCount,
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
      groups,
      lockedNames: [],
      avoidPairs: [],
      buddyPairs: [],
    };
    baseState.initialMetrics = computeSeatingMetrics(baseState);
    return baseState;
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
