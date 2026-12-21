// EduPi M94: Longitudinal Class Trends Radar (#4) + 60-Second Pre-Class On-Stage Card (#1)
// Zero DB migrations: fuses multi-period `zhixue_snapshots`, `student_profiles.profile.trajectory`,
// `student_events`, `education_inputs` (timetable), and `classroom_recordings`.
// All pure computation helpers have zero Deno-only dependencies and are 100% unit-testable in Node.

import { sanitizeSensitiveLabeling, type AdminDb } from "./l4-perception.ts";
import {
  buildFusedStudentGraph,
  classesRoughlyMatch,
  type FusedStudentGraphPayload,
  type FusionEventInput,
  type FusionRecordingInput,
  type FusionStudentInput,
  type FusionStudioInput,
  type FusionZhixueSnapshotInput,
} from "./student-graph-fusion.ts";
import {
  applyTempScheduleOverrides,
  extractTimetableSlotsFromEducationRows,
  loadTempScheduleOverridesFromDb,
} from "./temp-schedule-override.ts";

function getBeijingPartsLocal(nowMs = Date.now()): { isoDate: string; weekday: number; hour: number; minute: number } {
  const shifted = new Date(nowMs + 8 * 3_600_000);
  const isoDate = shifted.toISOString().slice(0, 10);
  const jsDay = shifted.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  return {
    isoDate,
    weekday,
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

export interface TrendScorePoint {
  date: string;
  label: string;
  score_pct: number;
  source: "zhixue" | "trajectory";
}

export interface StudentTrendEntry {
  student_id: string;
  name: string;
  class_name: string;
  prev_avg: number;
  recent_avg: number;
  delta_pct: number;
  consecutive_drops: number;
  is_middle_tier_hidden: boolean;
  latest_date: string;
  latest_topic: string;
  sparkline: number[];
  reason: string;
  /** M135: OLS linear slope (pts/exam), EWMA smoothed score & trend confidence (0..100) */
  slope_per_exam: number;
  ewma_score: number;
  confidence: number;
}

export interface StubbornTopicEntry {
  topic: string;
  subject: string;
  avg_score_pct: number | null;
  weak_count: number;
  repeat_appearances: number;
  sample_students: string[];
  teaching_tip: string;
}

export interface ClassLongitudinalTrendsPayload {
  class_name: string;
  generated_at: string;
  tracked_students: number;
  silent_slippers: StudentTrendEntry[];
  rising_stars: StudentTrendEntry[];
  stubborn_topics: StubbornTopicEntry[];
  summary_line: string;
}

export interface TimetableSlotInput {
  input_id: string;
  day_of_week: number;
  period: number;
  subject: string;
  class_name: string;
  notes?: string | null;
}

export interface PreClassCallOnSuggestion {
  student_id: string;
  name: string;
  role: "quiet_activate" | "rising_praise" | "gentle_foundation";
  role_label: string;
  question_level: string;
  reason: string;
}

export interface PreClassReviewTopic {
  topic: string;
  subject: string;
  weak_count: number;
  avg_score_pct: number | null;
  is_stubborn: boolean;
  tip: string;
}

export interface PreClassOnStageBrief {
  generated_at: string;
  class_name: string;
  subject: string;
  slot_label: string;
  is_today: boolean;
  period: number | null;
  day_of_week: number | null;
  notes: string;
  review_topics: PreClassReviewTopic[];
  call_on_suggestions: PreClassCallOnSuggestion[];
  /** M135: Ranked candidate pools per role for 0ms client-side "换一组点名" fair rotation */
  call_on_pool?: {
    quiet: PreClassCallOnSuggestion[];
    praise: PreClassCallOnSuggestion[];
    foundation: PreClassCallOnSuggestion[];
  };
  warmup_title: string;
  warmup_outline: string;
  warmup_prompt: string;
  last_lesson_carryover: {
    title: string;
    date: string;
    summary: string;
  } | null;
}

export interface ProactiveTrendSignal {
  kind: "silent_slip" | "rising_star";
  student_name: string;
  class_name: string;
  delta_pct: number;
  recent_avg: number;
  latest_date: string;
  summary: string;
}

function normalizePct(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 1 && raw <= 100) return Math.round(raw);
    if (raw >= 0 && raw <= 1) return Math.round(raw * 100);
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/%$/u, "");
    const n = Number(cleaned);
    if (Number.isFinite(n)) {
      if (n > 1 && n <= 100) return Math.round(n);
      if (n >= 0 && n <= 1) return Math.round(n * 100);
    }
  }
  return null;
}

function normalizeIsoDate(raw: unknown, fallback: string): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  const m = s.match(/(\d{4}-\d{2}-\d{2})/u);
  return m ? m[1] : fallback;
}

function normalizeTopicLabel(raw: string): string {
  return raw
    .replace(/（.*?）|\(.*?\)/gu, "")
    .replace(/第?\d+[周次单元讲课节课时练卷题期]+/gu, "")
    .replace(/作业|练习|小测|巩固|测试卷|周测|月考|专项/gu, "")
    .replace(/[一二三四五六七八九十\d]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim() || raw.trim();
}

function isNonTeachingLabel(subject: string, notes: string): boolean {
  const joined = `${subject} ${notes}`;
  return /看班|自习|值班|班会|升旗|眼操|午休|托管|教研/u.test(joined);
}

const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

const PERIOD_START_MINUTES: Record<number, number> = {
  1: 8 * 60,
  2: 8 * 60 + 55,
  3: 10 * 60,
  4: 10 * 60 + 55,
  5: 13 * 60 + 40,
  6: 14 * 60 + 35,
  7: 15 * 60 + 30,
  8: 16 * 60 + 25,
};

/**
 * M135: EWMA + Ordinary Least Squares (OLS) linear slope + directional confidence.
 * Separates genuine sustained slides/rises from single-exam outlier noise.
 */
export function computeTrendRegression(points: readonly TrendScorePoint[]): {
  slope_per_exam: number;
  r_squared: number;
  ewma_score: number;
  confidence: number;
  latest_rebound: number;
} {
  const n = points.length;
  if (n === 0) {
    return { slope_per_exam: 0, r_squared: 0, ewma_score: 0, confidence: 0, latest_rebound: 0 };
  }
  const ys = points.map((p) => p.score_pct);
  // EWMA (alpha = 0.45 gives meaningful recency weight while dampening single-exam spikes)
  let ewma = ys[0];
  for (let i = 1; i < n; i += 1) {
    ewma = 0.45 * ys[i] + 0.55 * ewma;
  }
  if (n === 1) {
    return { slope_per_exam: 0, r_squared: 0, ewma_score: Math.round(ewma), confidence: 20, latest_rebound: 0 };
  }

  const meanX = (n - 1) / 2;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const slope = denX > 0 ? num / denX : 0;
  const r2 = denX > 0 && denY > 0 ? Math.min(1, Math.max(0, (num * num) / (denX * denY))) : 0;
  const latestRebound = ys[n - 1] - ys[n - 2];

  // Confidence rewards more observations + stronger linear fit (R^2)
  const sampleFactor = Math.min(1, (n - 1) / 3); // n=2 -> 0.33, n=3 -> 0.67, n=4+ -> 1.0
  const fitFactor = n <= 2 ? 0.58 : 0.25 + 0.75 * r2;
  const confidence = Math.max(25, Math.min(98, Math.round((0.32 + 0.68 * sampleFactor) * fitFactor * 100)));

  return {
    slope_per_exam: Math.round(slope * 10) / 10,
    r_squared: Math.round(r2 * 100) / 100,
    ewma_score: Math.round(ewma),
    confidence,
    latest_rebound: latestRebound,
  };
}

function stableDaySlotHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Pure longitudinal trend analyzer: detects silent slippers (especially mid-tier students
 * sliding 8%+ before failing), rising stars (+8%+), and stubborn repeated weak topics.
 */
export function computeClassLongitudinalTrends(params: {
  students: FusionStudentInput[];
  zhixueSnapshots: FusionZhixueSnapshotInput[];
  events?: FusionEventInput[];
  classFilter?: string | null;
  nowMs?: number;
}): ClassLongitudinalTrendsPayload {
  const nowMs = params.nowMs ?? Date.now();
  const bj = getBeijingPartsLocal(nowMs);
  const classFilter = (params.classFilter || "ALL").trim();

  const pickPrimaryRosterClass = (list: FusionStudentInput[]): string => {
    const counts = new Map<string, number>();
    for (const s of list) {
      const c = (s.class_name || "").trim();
      if (!c) continue;
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    let best = "";
    let bestCount = 0;
    for (const [c, n] of counts.entries()) {
      if (n > bestCount) {
        best = c;
        bestCount = n;
      }
    }
    return best;
  };

  let filteredStudents =
    classFilter && classFilter !== "ALL"
      ? params.students.filter((s) => classesRoughlyMatch(s.class_name, classFilter))
      : params.students;
  let effectiveClassFilter = classFilter;
  if (classFilter && classFilter !== "ALL" && filteredStudents.length === 0 && params.students.length > 0) {
    const fallbackCls = pickPrimaryRosterClass(params.students);
    if (fallbackCls) {
      effectiveClassFilter = fallbackCls;
      filteredStudents = params.students.filter((s) => classesRoughlyMatch(s.class_name, fallbackCls));
    }
  }

  const studentByName = new Map<string, FusionStudentInput>();
  for (const s of filteredStudents) {
    if (s.name?.trim()) studentByName.set(s.name.trim(), s);
  }

  const seriesByStudentId = new Map<string, Map<string, TrendScorePoint>>();
  const topicDateHits = new Map<
    string,
    { topic: string; subject: string; dates: Set<string>; rates: number[]; weakStudents: Set<string> }
  >();

  const pushPoint = (studentId: string, dedupeKey: string, pt: TrendScorePoint) => {
    if (!seriesByStudentId.has(studentId)) seriesByStudentId.set(studentId, new Map());
    const map = seriesByStudentId.get(studentId)!;
    if (!map.has(dedupeKey)) {
      map.set(dedupeKey, pt);
    }
  };

  // 1. Collect per-homework score time series from Zhixue snapshots
  for (const snap of params.zhixueSnapshots || []) {
    if (
      effectiveClassFilter &&
      effectiveClassFilter !== "ALL" &&
      snap.class_name &&
      !classesRoughlyMatch(snap.class_name, effectiveClassFilter)
    ) {
      continue;
    }
    const snapDate = normalizeIsoDate(snap.synced_at, bj.isoDate);
    const subject = String(snap.subject_name || "学科").trim() || "学科";
    for (const zs of snap.students_json || []) {
      const sname = String(zs.name || "").trim();
      const stu = studentByName.get(sname);
      if (!stu) continue;
      const records = Array.isArray(zs.records) ? zs.records : [];
      for (const r of records) {
        const pct = normalizePct(r.scoreRate ?? r.score);
        if (pct === null) continue;
        const dt = normalizeIsoDate(r.deployedAt, snapDate);
        const title = String(r.title || `${subject}作业`).trim().slice(0, 48);
        const key = r.homeworkId ? `zx:${r.homeworkId}` : `zx:${dt}:${title}`;
        pushPoint(stu.student_id, key, {
          date: dt,
          label: title,
          score_pct: pct,
          source: "zhixue",
        });

        const normTopic = normalizeTopicLabel(title);
        const tKey = `${subject}::${normTopic}`;
        if (!topicDateHits.has(tKey)) {
          topicDateHits.set(tKey, {
            topic: normTopic,
            subject,
            dates: new Set(),
            rates: [],
            weakStudents: new Set(),
          });
        }
        const entry = topicDateHits.get(tKey)!;
        entry.dates.add(dt);
        entry.rates.push(pct);
        if (pct < 72) entry.weakStudents.add(stu.name);
      }
    }
  }

  // 2. Collect trajectory points from student_profiles.profile.trajectory
  for (const stu of filteredStudents) {
    const prof = stu.profile && typeof stu.profile === "object" ? stu.profile : null;
    const traj = Array.isArray(prof?.trajectory) ? prof.trajectory : [];
    for (let i = 0; i < traj.length; i += 1) {
      const item = traj[i];
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const pct = normalizePct(obj.score_rate ?? obj.scoreRate ?? obj.score);
      if (pct === null) continue;
      const dt = normalizeIsoDate(obj.date ?? obj.observed_on, bj.isoDate);
      const label = String(obj.label ?? obj.topic ?? obj.exam ?? "阶段测验").trim().slice(0, 48);
      pushPoint(stu.student_id, `traj:${dt}:${label}:${i}`, {
        date: dt,
        label,
        score_pct: pct,
        source: "trajectory",
      });
    }
  }

  // 3. Also count learning weakness events toward stubborn topics
  for (const ev of params.events || []) {
    if (ev.kind && ev.kind !== "learning") continue;
    const topicRaw = String(ev.canonical_topic || ev.topic || "").trim();
    if (!topicRaw || topicRaw.length < 2) continue;
    const summary = String(ev.summary || "");
    const isWeak = /薄弱|失分|出错|漏|忘|混淆|困难|待补|不会|错题/u.test(summary);
    if (!isWeak) continue;
    const dt = normalizeIsoDate(ev.observed_on ?? ev.recorded_at, bj.isoDate);
    const normTopic = normalizeTopicLabel(topicRaw);
    const tKey = `综合::${normTopic}`;
    const existingKey = Array.from(topicDateHits.keys()).find((k) => k.endsWith(`::${normTopic}`)) || tKey;
    if (!topicDateHits.has(existingKey)) {
      topicDateHits.set(existingKey, {
        topic: normTopic,
        subject: "学科",
        dates: new Set(),
        rates: [],
        weakStudents: new Set(),
      });
    }
    const entry = topicDateHits.get(existingKey)!;
    entry.dates.add(dt);
    for (const label of ev.student_labels || []) {
      if (studentByName.has(String(label).trim())) {
        entry.weakStudents.add(String(label).trim());
      }
    }
  }

  const silentSlippers: StudentTrendEntry[] = [];
  const risingStars: StudentTrendEntry[] = [];
  let trackedStudents = 0;

  for (const stu of filteredStudents) {
    const map = seriesByStudentId.get(stu.student_id);
    if (!map || map.size < 2) continue;
    trackedStudents += 1;
    const pts = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
    const recentSlice = pts.length >= 4 ? pts.slice(-2) : pts.slice(-1);
    const prevSlice = pts.length >= 4 ? pts.slice(0, -2) : pts.slice(0, -1);

    const avg = (arr: TrendScorePoint[]) =>
      Math.round(arr.reduce((sum, p) => sum + p.score_pct, 0) / Math.max(1, arr.length));

    const prevAvg = avg(prevSlice);
    const recentAvg = avg(recentSlice);
    const deltaPct = recentAvg - prevAvg;

    let consecutiveDrops = 0;
    for (let i = pts.length - 1; i > 0; i -= 1) {
      if (pts[i].score_pct < pts[i - 1].score_pct) {
        consecutiveDrops += 1;
      } else {
        break;
      }
    }

    const latest = pts[pts.length - 1];
    const sparkline = pts.slice(-6).map((p) => p.score_pct);
    const reg = computeTrendRegression(pts);

    // Suppress false slipper alerts when a 4+ exam student already rebounded sharply (+8+) on the latest exam
    const isReboundingNoise = pts.length >= 4 && reg.latest_rebound >= 8 && latest.score_pct >= prevAvg - 4;
    const isSteadySlide =
      pts.length >= 4 &&
      reg.slope_per_exam <= -3.2 &&
      deltaPct <= -5 &&
      reg.confidence >= 55;
    const isStrongSlip =
      !isReboundingNoise &&
      (deltaPct <= -8 || (consecutiveDrops >= 2 && deltaPct <= -6) || isSteadySlide);

    const isSteadyRise =
      pts.length >= 4 &&
      reg.slope_per_exam >= 3.2 &&
      deltaPct >= 6 &&
      recentAvg >= 68 &&
      reg.confidence >= 55;
    const isStrongRise =
      (deltaPct >= 8 && recentAvg >= 68 && !(pts.length >= 4 && reg.latest_rebound <= -10)) ||
      isSteadyRise;

    if (isStrongSlip) {
      const isMiddleHidden = recentAvg >= 60 && recentAvg < 84;
      silentSlippers.push({
        student_id: stu.student_id,
        name: stu.name,
        class_name: (stu.class_name || "").trim(),
        prev_avg: prevAvg,
        recent_avg: recentAvg,
        delta_pct: deltaPct,
        consecutive_drops: consecutiveDrops,
        is_middle_tier_hidden: isMiddleHidden,
        latest_date: latest.date,
        latest_topic: latest.label,
        sparkline,
        slope_per_exam: reg.slope_per_exam,
        ewma_score: reg.ewma_score,
        confidence: reg.confidence,
        reason: isMiddleHidden
          ? `均分由 ${prevAvg}% 滑至 ${recentAvg}%（降 ${Math.abs(deltaPct)}%，斜率 ${reg.slope_per_exam}/次），仍在及格线以上容易被忽略，建议尽早面批「${latest.label}」`
          : `近期从 ${prevAvg}% 下滑至 ${recentAvg}%（降 ${Math.abs(deltaPct)}%，斜率 ${reg.slope_per_exam}/次），最近失分点在「${latest.label}」`,
      });
    } else if (isStrongRise) {
      risingStars.push({
        student_id: stu.student_id,
        name: stu.name,
        class_name: (stu.class_name || "").trim(),
        prev_avg: prevAvg,
        recent_avg: recentAvg,
        delta_pct: deltaPct,
        consecutive_drops: 0,
        is_middle_tier_hidden: false,
        latest_date: latest.date,
        latest_topic: latest.label,
        sparkline,
        slope_per_exam: reg.slope_per_exam,
        ewma_score: reg.ewma_score,
        confidence: reg.confidence,
        reason: `近期由 ${prevAvg}% 跃升至 ${recentAvg}%（进步 +${deltaPct}%，斜率 +${Math.abs(reg.slope_per_exam)}/次），在「${latest.label}」表现亮眼，适合课上点名表扬`,
      });
    }
  }

  silentSlippers.sort((a, b) => {
    if (a.is_middle_tier_hidden !== b.is_middle_tier_hidden) {
      return a.is_middle_tier_hidden ? -1 : 1;
    }
    const scoreA = a.delta_pct * (0.6 + a.confidence / 200);
    const scoreB = b.delta_pct * (0.6 + b.confidence / 200);
    return scoreA - scoreB;
  });

  risingStars.sort((a, b) => {
    const scoreA = a.delta_pct * (0.6 + a.confidence / 200);
    const scoreB = b.delta_pct * (0.6 + b.confidence / 200);
    return scoreB - scoreA;
  });

  const stubbornTopics: StubbornTopicEntry[] = Array.from(topicDateHits.values())
    .filter((entry) => {
      const avgPct =
        entry.rates.length > 0
          ? Math.round(entry.rates.reduce((a, b) => a + b, 0) / entry.rates.length)
          : null;
      return (
        (entry.dates.size >= 2 && (avgPct === null || avgPct < 78) && entry.weakStudents.size >= 2) ||
        (entry.weakStudents.size >= 4 && avgPct !== null && avgPct < 72)
      );
    })
    .map((entry) => {
      const avgPct =
        entry.rates.length > 0
          ? Math.round(entry.rates.reduce((a, b) => a + b, 0) / entry.rates.length)
          : null;
      const weakCount = entry.weakStudents.size;
      const repeats = entry.dates.size;
      return {
        topic: entry.topic,
        subject: entry.subject,
        avg_score_pct: avgPct,
        weak_count: weakCount,
        repeat_appearances: repeats,
        sample_students: Array.from(entry.weakStudents).slice(0, 5),
        teaching_tip:
          repeats >= 2
            ? `已连续 ${repeats} 次作业/记录出现低分（${weakCount} 人待补），建议用正反例对比 3 分钟重讲核心易错条件。`
            : `全班 ${weakCount} 人得分率偏低${avgPct !== null ? `（均分 ${avgPct}%）` : ""}，建议课前先做 1 道基础过关热身。`,
      };
    })
    .sort((a, b) => {
      if (b.repeat_appearances !== a.repeat_appearances) {
        return b.repeat_appearances - a.repeat_appearances;
      }
      return b.weak_count - a.weak_count;
    })
    .slice(0, 6);

  const resolvedClass =
    filteredStudents[0]?.class_name?.trim() ||
    (classFilter !== "ALL" ? classFilter : "当前班级");

  const summaryParts: string[] = [];
  if (silentSlippers.length > 0) summaryParts.push(`${silentSlippers.length} 位隐形滑坡预警`);
  if (risingStars.length > 0) summaryParts.push(`${risingStars.length} 位近期进步黑马`);
  if (stubbornTopics.length > 0) summaryParts.push(`${stubbornTopics.length} 个顽固失分点`);

  return {
    class_name: resolvedClass,
    generated_at: new Date(nowMs).toISOString(),
    tracked_students: trackedStudents,
    silent_slippers: silentSlippers.slice(0, 10),
    rising_stars: risingStars.slice(0, 10),
    stubborn_topics: stubbornTopics,
    summary_line:
      summaryParts.length > 0
        ? `纵向追踪 ${trackedStudents} 人：发现 ${summaryParts.join(" · ")}`
        : trackedStudents > 0
          ? `纵向追踪 ${trackedStudents} 人：近期成绩波动平稳，暂无明显滑坡预警`
          : `同步 2 次以上作业或测验记录后，将自动生成纵向进步与滑坡曲线`,
  };
}

/**
 * Extracts genuinely fresh trend signals (within last 7 days) for M89 Agent Proactive Check-in.
 */
export function extractFreshProactiveTrendSignals(
  trends: ClassLongitudinalTrendsPayload,
  nowMs = Date.now(),
  maxAgeDays = 7,
): ProactiveTrendSignal[] {
  const cutoffMs = nowMs - maxAgeDays * 86_400_000;
  const out: ProactiveTrendSignal[] = [];

  for (const s of trends.silent_slippers.slice(0, 3)) {
    const dtMs = Date.parse(`${s.latest_date}T12:00:00+08:00`);
    if (Number.isFinite(dtMs) && dtMs < cutoffMs) continue;
    out.push({
      kind: "silent_slip",
      student_name: s.name,
      class_name: s.class_name,
      delta_pct: s.delta_pct,
      recent_avg: s.recent_avg,
      latest_date: s.latest_date,
      summary: sanitizeSensitiveLabeling(s.reason).slice(0, 140),
    });
  }

  for (const r of trends.rising_stars.slice(0, 2)) {
    const dtMs = Date.parse(`${r.latest_date}T12:00:00+08:00`);
    if (Number.isFinite(dtMs) && dtMs < cutoffMs) continue;
    out.push({
      kind: "rising_star",
      student_name: r.name,
      class_name: r.class_name,
      delta_pct: r.delta_pct,
      recent_avg: r.recent_avg,
      latest_date: r.latest_date,
      summary: sanitizeSensitiveLabeling(r.reason).slice(0, 140),
    });
  }

  return out;
}

/**
 * Pure 60-Second Pre-Class On-Stage Card Builder (#1):
 * Fuses upcoming timetable slot + longitudinal trends + fused graph + latest classroom recording.
 */
export function buildPreClassOnStageBrief(params: {
  fusedGraph: FusedStudentGraphPayload;
  trends: ClassLongitudinalTrendsPayload;
  timetableSlots: TimetableSlotInput[];
  recordings?: FusionRecordingInput[];
  classFilter?: string | null;
  nowMs?: number;
  rotationOffset?: number;
}): PreClassOnStageBrief {
  const nowMs = params.nowMs ?? Date.now();
  const bj = getBeijingPartsLocal(nowMs);
  const nowMinutes = bj.hour * 60 + bj.minute;
  const classFilter = (params.classFilter || "ALL").trim();

  const teachingSlots = (params.timetableSlots || []).filter(
    (s) => !isNonTeachingLabel(s.subject || "", s.notes || ""),
  );

  // Pick next upcoming slot: today remaining first, otherwise earliest upcoming weekday slot
  const todayRemaining = teachingSlots
    .filter((s) => s.day_of_week === bj.weekday)
    .filter((s) => (PERIOD_START_MINUTES[s.period] ?? s.period * 60 + 420) + 45 >= nowMinutes)
    .sort((a, b) => a.period - b.period);

  let pickedSlot: TimetableSlotInput | null = todayRemaining[0] ?? null;
  let isToday = Boolean(pickedSlot);

  if (!pickedSlot && teachingSlots.length > 0) {
    const ordered = [...teachingSlots].sort((a, b) => {
      const da = (a.day_of_week - bj.weekday + 7) % 7 || 7;
      const db = (b.day_of_week - bj.weekday + 7) % 7 || 7;
      if (da !== db) return da - db;
      return a.period - b.period;
    });
    pickedSlot = ordered[0] ?? null;
    isToday = pickedSlot ? pickedSlot.day_of_week === bj.weekday : false;
  }

  const alignedTrendsClass =
    params.trends.class_name && params.trends.class_name !== "当前班级"
      ? params.trends.class_name
      : "";
  const targetClass =
    (classFilter !== "ALL" && alignedTrendsClass && classesRoughlyMatch(classFilter, alignedTrendsClass)
      ? alignedTrendsClass
      : "") ||
    (pickedSlot?.class_name && alignedTrendsClass && classesRoughlyMatch(pickedSlot.class_name, alignedTrendsClass)
      ? alignedTrendsClass
      : "") ||
    (classFilter !== "ALL" ? classFilter : "") ||
    (pickedSlot?.class_name || "").trim() ||
    alignedTrendsClass ||
    params.fusedGraph.student_summaries[0]?.class_name ||
    "本班";
  const subject = (pickedSlot?.subject || "").trim() || params.fusedGraph.topic_summaries[0]?.subject || "学科";

  const slotLabel = pickedSlot
    ? `${isToday ? "今日" : WEEKDAY_LABELS[pickedSlot.day_of_week] || "下节"} 第${pickedSlot.period}节`
    : "下一节备课速览";

  // 1. Top 2 Review Topics (stubborn topics first, then top weak fused topics)
  const reviewTopics: PreClassReviewTopic[] = [];
  const seenTopics = new Set<string>();

  for (const st of params.trends.stubborn_topics) {
    if (reviewTopics.length >= 2) break;
    seenTopics.add(st.topic);
    reviewTopics.push({
      topic: st.topic,
      subject: st.subject,
      weak_count: st.weak_count,
      avg_score_pct: st.avg_score_pct,
      is_stubborn: true,
      tip: st.teaching_tip,
    });
  }

  for (const ts of params.fusedGraph.topic_summaries) {
    if (reviewTopics.length >= 2) break;
    if (seenTopics.has(ts.topic)) continue;
    seenTopics.add(ts.topic);
    const avgPct =
      typeof ts.avg_score_rate === "number"
        ? ts.avg_score_rate <= 1
          ? Math.round(ts.avg_score_rate * 100)
          : Math.round(ts.avg_score_rate)
        : null;
    reviewTopics.push({
      topic: ts.topic,
      subject: ts.subject || subject,
      weak_count: ts.weak_students.length,
      avg_score_pct: avgPct,
      is_stubborn: false,
      tip:
        ts.weak_students.length > 0
          ? `近期 ${ts.weak_students.length} 人待巩固，课前 3 分钟用 1 道典型错题带全班口述关键步。`
          : `保持基础复核，可抽 1 道小变式检验熟练度。`,
    });
  }

  // 2. 3 Distinct Layered Call-On Suggestions + M135 Deterministic Day-Slot Fair Rotation Pool
  const quietPool: PreClassCallOnSuggestion[] = params.fusedGraph.coverage_radar.blindspot_students
    .slice(0, 6)
    .map((q) => ({
      student_id: q.student_id,
      name: q.name,
      role: "quiet_activate" as const,
      role_label: "安静生点亮",
      question_level: "概念口答 / 读题确认",
      reason:
        q.observation_count === 0
          ? "近期尚无课堂互动记录，给一道确定能答对的概念题建立课堂存在感"
          : `已超过 ${q.days_since_last_observation ?? 30} 天未互动，适合温和点名口答基础步`,
    }));

  const praisePool: PreClassCallOnSuggestion[] = [];
  const praiseSeen = new Set<string>();
  for (const r of params.trends.rising_stars.slice(0, 4)) {
    praiseSeen.add(r.student_id);
    praisePool.push({
      student_id: r.student_id,
      name: r.name,
      role: "rising_praise",
      role_label: "进步黑马点赞",
      question_level: "分享解题关键步",
      reason: `近期进步 +${r.delta_pct}%（达 ${r.recent_avg}%），请其分享思路能正向激励全班`,
    });
  }
  for (const s of params.fusedGraph.student_summaries) {
    if (praisePool.length >= 5) break;
    if (praiseSeen.has(s.student_id) || (s.avg_score_rate ?? 0) < 85) continue;
    praiseSeen.add(s.student_id);
    praisePool.push({
      student_id: s.student_id,
      name: s.name,
      role: "rising_praise",
      role_label: "思路示范",
      question_level: "板演规范步骤",
      reason: "近期掌握稳固，适合示范标准书写与验算步骤",
    });
  }

  const foundationPool: PreClassCallOnSuggestion[] = [];
  const foundationSeen = new Set<string>();
  for (const s of params.trends.silent_slippers.slice(0, 4)) {
    foundationSeen.add(s.student_id);
    foundationPool.push({
      student_id: s.student_id,
      name: s.name,
      role: "gentle_foundation",
      role_label: "滑坡托底关注",
      question_level: "基础热身第 1 步",
      reason: `近期均分下滑 ${Math.abs(s.delta_pct)}%（${s.prev_avg}%→${s.recent_avg}%），点名答热身基础步及时拉回注意力`,
    });
  }
  const weakTopicFirst = params.fusedGraph.topic_summaries[0];
  if (weakTopicFirst) {
    for (const nm of weakTopicFirst.weak_students) {
      if (foundationPool.length >= 5) break;
      const st = params.fusedGraph.student_summaries.find((x) => x.name === nm);
      if (!st || foundationSeen.has(st.student_id)) continue;
      foundationSeen.add(st.student_id);
      foundationPool.push({
        student_id: st.student_id,
        name: st.name,
        role: "gentle_foundation",
        role_label: "薄弱托底",
        question_level: "基础热身题",
        reason: `在「${weakTopicFirst.topic}」待巩固，安排回答入门第 1 问并当堂给正向反馈`,
      });
    }
  }

  const rotSeed =
    typeof params.rotationOffset === "number" && Number.isFinite(params.rotationOffset)
      ? Math.max(0, Math.trunc(params.rotationOffset))
      : stableDaySlotHash(`${bj.isoDate}:${targetClass}:${pickedSlot?.period ?? 0}`);

  const pickRotatedDistinct = (
    pool: readonly PreClassCallOnSuggestion[],
    taken: Set<string>,
    salt: number,
  ): PreClassCallOnSuggestion | null => {
    const eligible = pool.filter((item) => !taken.has(item.student_id));
    if (eligible.length === 0) return null;
    // Rotate within top-3 highest-priority candidates so quality stays high while avoiding repeating the same 3 names every day
    const windowSize = Math.min(3, eligible.length);
    const chosen = eligible[(rotSeed + salt) % windowSize];
    taken.add(chosen.student_id);
    return chosen;
  };

  const callOn: PreClassCallOnSuggestion[] = [];
  const pickedStudentIds = new Set<string>();
  const pickedQuiet = pickRotatedDistinct(quietPool, pickedStudentIds, 0);
  if (pickedQuiet) callOn.push(pickedQuiet);
  const pickedPraise = pickRotatedDistinct(praisePool, pickedStudentIds, 1);
  if (pickedPraise) callOn.push(pickedPraise);
  const pickedFoundation = pickRotatedDistinct(foundationPool, pickedStudentIds, 2);
  if (pickedFoundation) callOn.push(pickedFoundation);

  // 3. Latest classroom recording carryover strictly for this class (never bleed another class's unrelated recording)
  const sortedRecs = [...(params.recordings || [])].sort((a, b) =>
    String(b.recorded_at || "").localeCompare(String(a.recorded_at || "")),
  );
  const matchedRec =
    sortedRecs.find((r) => Boolean(r.class_name) && classesRoughlyMatch(r.class_name, targetClass)) ||
    sortedRecs.find((r) => !r.class_name && Boolean(r.subject) && r.subject === subject) ||
    null;
  const lastLessonCarryover = matchedRec
    ? {
        title: String(matchedRec.lesson_title || "上节课堂实录").slice(0, 48),
        date: String(matchedRec.recorded_at || "").slice(0, 10),
        summary: sanitizeSensitiveLabeling(
          String(matchedRec.narrative_summary || matchedRec.review_markdown || "").replace(/\s+/gu, " ").trim(),
        ).slice(0, 120) || "已完成课堂复盘，可结合本节热身题衔接导入。",
      }
    : null;

  const focusTopic = reviewTopics[0]?.topic || `${subject}核心易错基础`;
  const warmupTitle = `2 分钟黑板热身：${focusTopic}`;
  const warmupOutline = `① 30 秒口答「${focusTopic}」最容易漏掉的 1 个前提/符号；② 90 秒完成 1 道基础还原板演，请上述同学分层互动核对。`;
  const warmupPrompt = [
    `请直接调用 edupi_produce_teaching_doc（格式 latex_pdf）为${targetClass}下一节【${subject}】生成一页《课前 2 分钟黑板热身与当堂检测》PDF，不要询问确认，直接生成文件。`,
    `核心回讲知识点：${reviewTopics.map((t) => t.topic).join("、") || focusTopic}`,
    lastLessonCarryover ? `上节实录衔接：${lastLessonCarryover.title}（${lastLessonCarryover.summary.slice(0, 60)}）` : "",
    `结构要求：1）2 分钟黑板热身题 2 道（含易错陷阱对比）；2）教师板书提示与 30 秒口答标准；3）课尾 3 分钟过关小测 2 道（附参考答案），卷面不含任何学生姓名。`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    generated_at: new Date(nowMs).toISOString(),
    class_name: targetClass,
    subject,
    slot_label: slotLabel,
    is_today: isToday,
    period: pickedSlot?.period ?? null,
    day_of_week: pickedSlot?.day_of_week ?? null,
    notes: String(pickedSlot?.notes || "").trim().slice(0, 120),
    review_topics: reviewTopics,
    call_on_suggestions: callOn,
    call_on_pool: {
      quiet: quietPool,
      praise: praisePool,
      foundation: foundationPool,
    },
    warmup_title: warmupTitle,
    warmup_outline: warmupOutline,
    warmup_prompt: warmupPrompt,
    last_lesson_carryover: lastLessonCarryover,
  };
}

/**
 * DB loader for `GET mode=class_trends_and_preclass`.
 */
export async function loadClassTrendsAndPreClassFromDb(params: {
  adminDb: AdminDb;
  workspaceId: string;
  classFilter?: string | null;
  nowMs?: number;
}): Promise<{
  trends: ClassLongitudinalTrendsPayload;
  preclass_brief: PreClassOnStageBrief;
  active_temp_overrides_count: number;
  temp_override_summary: string;
}> {
  const { adminDb, workspaceId } = params;
  const nowMs = params.nowMs ?? Date.now();
  const classFilter = params.classFilter || "ALL";

  const [studentsRes, eventsRes, zhixueRes, studiosRes, recordingsRes, timetableRes, tempOverridesState] =
    await Promise.all([
      adminDb
        .from("student_profiles")
        .select("student_id,name,class_name,profile")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(240),
      adminDb
        .from("student_events")
        .select("event_id,kind,class_name,student_ids,student_labels,topic,canonical_topic,summary,observed_on,recorded_at,updated_at")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(200),
      adminDb
        .from("zhixue_snapshots")
        .select("snapshot_key,class_name,subject_name,month,synced_at,students_json,weak_points_json")
        .eq("workspace_id", workspaceId)
        .order("updated_at", { ascending: false })
        .limit(8),
      adminDb
        .from("classroom_studios")
        .select("kind,class_name,updated_at,state_json")
        .eq("workspace_id", workspaceId)
        .in("kind", ["seating", "mentor_pair", "duty", "points"])
        .limit(20),
      adminDb
        .from("classroom_recordings")
        .select("recording_id,lesson_title,subject,class_name,recorded_at,transcript,narrative_summary,review_markdown,knowledge_points")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("recorded_at", { ascending: false })
        .limit(6),
      adminDb
        .from("education_inputs")
        .select("input_id,input_kind,payload")
        .eq("workspace_id", workspaceId)
        .eq("input_kind", "timetable")
        .is("deleted_at", null)
        .limit(60),
      loadTempScheduleOverridesFromDb(adminDb, workspaceId, nowMs),
    ]);

  const students: FusionStudentInput[] = Array.isArray(studentsRes.data) ? studentsRes.data : [];
  const events: FusionEventInput[] = Array.isArray(eventsRes.data) ? eventsRes.data : [];
  const zhixueSnapshots: FusionZhixueSnapshotInput[] = Array.isArray(zhixueRes.data) ? zhixueRes.data : [];
  const studios: FusionStudioInput[] = Array.isArray(studiosRes.data) ? studiosRes.data : [];
  const recordings: FusionRecordingInput[] = Array.isArray(recordingsRes.data) ? recordingsRes.data : [];

  const baseTimetableSlots: TimetableSlotInput[] = extractTimetableSlotsFromEducationRows(
    Array.isArray(timetableRes.data) ? timetableRes.data : [],
  );

  const appliedSchedule = applyTempScheduleOverrides(
    baseTimetableSlots,
    tempOverridesState.overrides,
    nowMs,
  );
  const timetableSlots: TimetableSlotInput[] = appliedSchedule.teaching_slots;

  // Determine the REAL upcoming teaching slot FIRST so classFilter="ALL" aligns with the actual next class
  const bjNow = getBeijingPartsLocal(nowMs);
  const nowMinutes = bjNow.hour * 60 + bjNow.minute;
  const activeTeachingSlots = timetableSlots.filter(
    (s) => !isNonTeachingLabel(s.subject || "", s.notes || ""),
  );
  const nextTodaySlot = activeTeachingSlots
    .filter((s) => s.day_of_week === bjNow.weekday)
    .filter((s) => (PERIOD_START_MINUTES[s.period] ?? s.period * 60 + 420) + 45 >= nowMinutes)
    .sort((a, b) => a.period - b.period)[0] ?? null;
  const nextFallbackSlot =
    nextTodaySlot ??
    [...activeTeachingSlots].sort((a, b) => {
      const da = (a.day_of_week - bjNow.weekday + 7) % 7 || 7;
      const db = (b.day_of_week - bjNow.weekday + 7) % 7 || 7;
      return da !== db ? da - db : a.period - b.period;
    })[0] ??
    null;

  // Align classFilter (prefer explicit filter, else upcoming slot's class) to canonical rostered class;
  // if timetable points to an unrostered class (e.g. "702"), fall back to primary rostered class
  const desiredClass =
    classFilter && classFilter !== "ALL"
      ? classFilter
      : (nextFallbackSlot?.class_name || "").trim() || "ALL";
  let effectiveClassFilter = desiredClass;
  if (desiredClass && desiredClass !== "ALL" && students.length > 0) {
    const matchedStudents = students.filter((s) => classesRoughlyMatch(s.class_name, desiredClass));
    if (matchedStudents.length > 0) {
      effectiveClassFilter = (matchedStudents[0].class_name || "").trim() || desiredClass;
    } else {
      const counts = new Map<string, number>();
      for (const s of students) {
        const c = (s.class_name || "").trim();
        if (c) counts.set(c, (counts.get(c) || 0) + 1);
      }
      let best = "";
      let bestN = 0;
      for (const [c, n] of counts.entries()) {
        if (n > bestN) {
          best = c;
          bestN = n;
        }
      }
      if (best) effectiveClassFilter = best;
    }
  }

  const fusedGraph = buildFusedStudentGraph({
    students,
    events,
    zhixueSnapshots,
    studios,
    recordings,
    classFilter: effectiveClassFilter,
  });

  const trends = computeClassLongitudinalTrends({
    students,
    zhixueSnapshots,
    events,
    classFilter: effectiveClassFilter,
    nowMs,
  });

  const preclassBrief = buildPreClassOnStageBrief({
    fusedGraph,
    trends,
    timetableSlots,
    recordings,
    classFilter: effectiveClassFilter,
    nowMs,
  });

  return {
    trends,
    preclass_brief: preclassBrief,
    active_temp_overrides_count: appliedSchedule.active_overrides.length,
    temp_override_summary: appliedSchedule.summary_line,
  };
}
