// M101 (#9): This-Week Temporary Schedule Overrides (Auto-Reset Next Monday, Zero DB Migrations)
// Stores temporary swaps, substitutions, cancellations, and exam holds in `edupi.memories`
// (`memory_id = "temp-schedule-overrides-v1"`, internal kind `"temp_schedule_overrides"`),
// NEVER mutating the permanent `edupi.education_inputs` weekly timetable.

export const TEMP_SCHEDULE_OVERRIDES_MEMORY_ID = "temp-schedule-overrides-v1";
export const TEMP_SCHEDULE_OVERRIDES_KIND = "temp_schedule_overrides";

export type TempScheduleOverrideKind = "swap" | "substitute" | "cancel" | "exam";

export interface TempScheduleOverrideItem {
  override_id: string;
  week_start: string; // Beijing Monday YYYY-MM-DD
  kind: TempScheduleOverrideKind;
  day_of_week: number; // 1..7
  period: number; // 1..12
  target_day_of_week?: number | null;
  target_period?: number | null;
  subject?: string | null;
  class_name?: string | null;
  note?: string | null;
  created_at: string;
}

export interface BaseTimetableSlotLike {
  input_id: string;
  day_of_week: number;
  period: number;
  subject: string;
  class_name: string;
  notes?: string | null;
}

export interface EffectiveTimetableSlot extends BaseTimetableSlotLike {
  override_badge?: string | null;
  override_kind?: TempScheduleOverrideKind | null;
  override_id?: string | null;
  is_cancelled?: boolean;
}

export interface AppliedTempScheduleResult {
  week_start: string;
  next_reset_date: string;
  active_overrides: TempScheduleOverrideItem[];
  expired_ignored_count: number;
  slots: EffectiveTimetableSlot[];
  teaching_slots: EffectiveTimetableSlot[];
  summary_line: string;
}

const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

const SUBJECT_KEYWORDS = [
  "数学",
  "语文",
  "英语",
  "物理",
  "化学",
  "生物",
  "历史",
  "地理",
  "道法",
  "道德与法治",
  "政治",
  "科学",
  "信息",
  "体育",
  "音乐",
  "美术",
  "班会",
  "自习",
  "早读",
  "阅读",
];

function getBeijingDateParts(nowMs = Date.now()): {
  isoDate: string;
  weekday: number;
  bjDateMs: number;
} {
  const bj = new Date(nowMs + 8 * 3600_000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, "0");
  const d = String(bj.getUTCDate()).padStart(2, "0");
  const jsDay = bj.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  return { isoDate: `${y}-${m}-${d}`, weekday, bjDateMs: Date.UTC(y, bj.getUTCMonth(), bj.getUTCDate()) };
}

function formatUtcIsoDate(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getBeijingWeekStartIso(nowMs = Date.now()): string {
  const { weekday, bjDateMs } = getBeijingDateParts(nowMs);
  return formatUtcIsoDate(bjDateMs - (weekday - 1) * 86400_000);
}

export function getNextBeijingMondayIso(nowMs = Date.now()): string {
  const { weekday, bjDateMs } = getBeijingDateParts(nowMs);
  return formatUtcIsoDate(bjDateMs + (8 - weekday) * 86400_000);
}

export function formatWeekdayZh(day: number): string {
  return WEEKDAY_LABELS[day] || `周${day}`;
}

function parseChineseNum(raw: string): number | null {
  const s = raw.trim();
  if (/^\d+$/.test(s)) {
    const n = Number.parseInt(s, 10);
    return n >= 1 && n <= 12 ? n : null;
  }
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
    十一: 11,
    十二: 12,
  };
  return map[s] ?? null;
}

function parseDayToken(raw: string, todayWeekday: number): number | null {
  const s = raw.trim();
  if (s === "今天" || s === "今日") return todayWeekday;
  if (s === "明天" || s === "明日") return todayWeekday === 7 ? 1 : todayWeekday + 1;
  if (s === "后天") return ((todayWeekday + 1) % 7) + 1;
  const m = /(?:星期|礼拜|周)([一二三四五六日天1-7])/u.exec(s);
  if (!m) return null;
  const ch = m[1];
  if (ch === "一" || ch === "1") return 1;
  if (ch === "二" || ch === "2") return 2;
  if (ch === "三" || ch === "3") return 3;
  if (ch === "四" || ch === "4") return 4;
  if (ch === "五" || ch === "5") return 5;
  if (ch === "六" || ch === "6") return 6;
  if (ch === "日" || ch === "天" || ch === "7") return 7;
  return null;
}

interface DayPeriodHit {
  day: number;
  period: number;
  index: number;
}

function extractDayPeriodPairs(text: string, todayWeekday: number): DayPeriodHit[] {
  const hits: DayPeriodHit[] = [];
  const re =
    /(今天|今日|明天|明日|后天|(?:星期|礼拜|周)[一二三四五六日天1-7])\s*(?:上午|下午|晚上)?\s*(?:第\s*([一二三四五六七八九十两1-9]|1[0-2])\s*节|([1-9]|1[0-2])\s*节|(早读)|(晚自习))/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const day = parseDayToken(m[1], todayWeekday);
    if (!day) continue;
    let period: number | null = null;
    if (m[2]) period = parseChineseNum(m[2]);
    else if (m[3]) period = parseChineseNum(m[3]);
    else if (m[4]) period = 1;
    else if (m[5]) period = 9;
    if (period && period >= 1 && period <= 12) {
      hits.push({ day, period, index: m.index });
    }
  }
  return hits;
}

function extractClassName(text: string): string | null {
  const m =
    /((?:初|高)[一二三]\s*\(?\d{1,2}\)?\s*班|[七八九一二三四五六]年级\s*\(?\d{1,2}\)?\s*班|\d{3}\s*班?|\d{1,2}\s*班)/u.exec(
      text,
    );
  if (!m) return null;
  const raw = m[1].replace(/\s+/g, "");
  return /^\d{3}$/.test(raw) ? `${raw}班` : raw;
}

function extractSubject(text: string): string | null {
  for (const subj of SUBJECT_KEYWORDS) {
    if (text.includes(subj)) return subj;
  }
  return null;
}

function parseWeekdayAny(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const n = Math.trunc(raw);
    return n >= 1 && n <= 7 ? n : 1;
  }
  const s = String(raw || "").trim().toLowerCase();
  if (/^[1-7]$/u.test(s)) return Number.parseInt(s, 10);
  if (s.includes("一") || s.startsWith("mon")) return 1;
  if (s.includes("二") || s.startsWith("tue")) return 2;
  if (s.includes("三") || s.startsWith("wed")) return 3;
  if (s.includes("四") || s.startsWith("thu")) return 4;
  if (s.includes("五") || s.startsWith("fri")) return 5;
  if (s.includes("六") || s.startsWith("sat")) return 6;
  if (s.includes("日") || s.includes("天") || s.startsWith("sun")) return 7;
  return 1;
}

/**
 * Expands BOTH flat `payload.{day_of_week,period,subject,class_name}` rows AND
 * mobile-saved nested `payload.slots[]` rows (written via `apply_core_command`).
 */
export function extractTimetableSlotsFromEducationRows(
  rows: ReadonlyArray<{ input_id?: unknown; payload?: unknown }>,
): BaseTimetableSlotLike[] {
  const out: BaseTimetableSlotLike[] = [];
  for (const row of rows || []) {
    const inputId = String(row.input_id || "").trim();
    if (!inputId) continue;
    const p =
      row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
        ? (row.payload as Record<string, unknown>)
        : {};
    const nestedSlots = Array.isArray(p.slots) ? (p.slots as Array<Record<string, unknown>>) : null;
    if (nestedSlots && nestedSlots.length > 0) {
      nestedSlots.forEach((slot, idx) => {
        if (!slot || typeof slot !== "object") return;
        const periodNum = Number(slot.period ?? slot.lesson_no ?? 1);
        out.push({
          input_id: nestedSlots.length === 1 ? inputId : `${inputId}#${idx}`,
          day_of_week: parseWeekdayAny(slot.day_of_week ?? slot.day ?? slot.weekday),
          period: Number.isFinite(periodNum) && periodNum >= 1 ? Math.trunc(periodNum) : 1,
          subject: String(slot.subject || "").trim(),
          class_name: String(slot.class_name || "").trim(),
          notes: typeof slot.notes === "string" ? slot.notes : null,
        });
      });
      continue;
    }
    const periodNum = Number(p.period ?? p.lesson_no ?? 1);
    out.push({
      input_id: inputId,
      day_of_week: parseWeekdayAny(p.day_of_week ?? p.day ?? p.weekday),
      period: Number.isFinite(periodNum) && periodNum >= 1 ? Math.trunc(periodNum) : 1,
      subject: String(p.subject || "").trim(),
      class_name: String(p.class_name || "").trim(),
      notes: typeof p.notes === "string" ? p.notes : null,
    });
  }
  return out;
}

function makeOverrideId(
  weekStart: string,
  kind: TempScheduleOverrideKind,
  day: number,
  period: number,
  targetDay?: number | null,
  targetPeriod?: number | null,
): string {
  if (kind === "swap" && targetDay && targetPeriod) {
    // Canonical symmetric ordering so swapping A<->B and B<->A produce the SAME override_id
    const aFirst = day < targetDay || (day === targetDay && period <= targetPeriod);
    const d1 = aFirst ? day : targetDay;
    const p1 = aFirst ? period : targetPeriod;
    const d2 = aFirst ? targetDay : day;
    const p2 = aFirst ? targetPeriod : period;
    return `tso-${weekStart}-swap-d${d1}p${p1}-d${d2}p${p2}`;
  }
  const tail = targetDay && targetPeriod ? `-d${targetDay}p${targetPeriod}` : "";
  return `tso-${weekStart}-${kind}-d${day}p${period}${tail}`;
}

export function describeTempOverride(item: TempScheduleOverrideItem): string {
  const src = `${formatWeekdayZh(item.day_of_week)}第${item.period}节`;
  if (item.kind === "swap" && item.target_day_of_week && item.target_period) {
    const dst = `${formatWeekdayZh(item.target_day_of_week)}第${item.target_period}节`;
    return `${src} ↔ ${dst} 本周对调${item.note ? `（${item.note}）` : ""}`;
  }
  if (item.kind === "substitute") {
    const detail = [item.class_name, item.subject].filter(Boolean).join(" ");
    return `${src} 临时代课${detail ? `：${detail}` : ""}${item.note ? `（${item.note}）` : ""}`;
  }
  if (item.kind === "exam") {
    return `${src} 考试停课${item.note ? `（${item.note}）` : ""}`;
  }
  return `${src} 临时停课${item.note ? `（${item.note}）` : ""}`;
}

export function parseNaturalTempScheduleOverride(
  text: string,
  nowMs = Date.now(),
): {
  ok: boolean;
  item?: TempScheduleOverrideItem;
  summary?: string;
  error?: string;
} {
  const clean = String(text || "").trim();
  if (!clean) {
    return { ok: false, error: "请输入本周临时调课、代课或停课说明" };
  }
  const { weekday } = getBeijingDateParts(nowMs);
  const weekStart = getBeijingWeekStartIso(nowMs);
  const createdAt = new Date(nowMs).toISOString();

  // Guard cross-week relative day ("明天" on Sunday / "后天" on Saturday-Sunday belongs to next week)
  if (
    (weekday === 7 && /明天|明日|后天/u.test(clean)) ||
    (weekday === 6 && /后天/u.test(clean))
  ) {
    return {
      ok: false,
      error: "提到的相对日期已跨入下周；「本周临时调课」仅作用于当前周，请下周一再设置或直接写明本周星期几",
    };
  }

  const hits = extractDayPeriodPairs(clean, weekday);

  if (hits.length === 0) {
    return {
      ok: false,
      error: "未识别到具体星期与节次，请写明例如「周三第2节和周五第4节对调」或「明天第3节帮代702班数学」",
    };
  }

  const isSwap = /对调|调换|互换|调到|换到|换课/u.test(clean);
  if (isSwap && hits.length >= 2) {
    const a = hits[0];
    const b = hits[1];
    if (a.day === b.day && a.period === b.period) {
      return { ok: false, error: "对调的两节课不能是同一天的同一节" };
    }
    const item: TempScheduleOverrideItem = {
      override_id: makeOverrideId(weekStart, "swap", a.day, a.period, b.day, b.period),
      week_start: weekStart,
      kind: "swap",
      day_of_week: a.day,
      period: a.period,
      target_day_of_week: b.day,
      target_period: b.period,
      note: clean.slice(0, 60),
      created_at: createdAt,
    };
    return { ok: true, item, summary: describeTempOverride(item) };
  }

  const first = hits[0];
  const isExam = /考试|期中|期末|月考|测验|监考|模考|联考/u.test(clean);
  const isCancel = /停课|取消|不上|放假|运动会|秋游|春游|教研|开会|活动/u.test(clean);
  const isSub = /代课|帮代|顶课|加课|临时上|改为|改成|换成/u.test(clean);

  const className = extractClassName(clean);
  const subject = extractSubject(clean);

  let kind: TempScheduleOverrideKind = "substitute";
  if (isExam && !isSub) {
    kind = "exam";
  } else if (isCancel && !isSub) {
    kind = "cancel";
  } else if (isSub || className || subject) {
    kind = "substitute";
  } else {
    kind = "cancel";
  }

  const item: TempScheduleOverrideItem = {
    override_id: makeOverrideId(weekStart, kind, first.day, first.period),
    week_start: weekStart,
    kind,
    day_of_week: first.day,
    period: first.period,
    subject: kind === "substitute" ? subject || "代课" : null,
    class_name: kind === "substitute" ? className || "" : null,
    note: clean.slice(0, 60),
    created_at: createdAt,
  };
  return { ok: true, item, summary: describeTempOverride(item) };
}

export function normalizeOverrideRecord(
  raw: unknown,
  fallbackWeekStart: string,
): TempScheduleOverrideItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kindRaw = String(o.kind || "").trim();
  if (!["swap", "substitute", "cancel", "exam"].includes(kindRaw)) return null;
  const kind = kindRaw as TempScheduleOverrideKind;
  const day = Number(o.day_of_week);
  const period = Number(o.period);
  if (!Number.isInteger(day) || day < 1 || day > 7) return null;
  if (!Number.isInteger(period) || period < 1 || period > 12) return null;
  const weekStart =
    typeof o.week_start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.week_start.trim())
      ? o.week_start.trim()
      : fallbackWeekStart;
  const targetDay = o.target_day_of_week != null ? Number(o.target_day_of_week) : null;
  const targetPeriod = o.target_period != null ? Number(o.target_period) : null;
  if (kind === "swap") {
    if (
      !targetDay ||
      !Number.isInteger(targetDay) ||
      targetDay < 1 ||
      targetDay > 7 ||
      !targetPeriod ||
      !Number.isInteger(targetPeriod) ||
      targetPeriod < 1 ||
      targetPeriod > 12 ||
      (day === targetDay && period === targetPeriod)
    ) {
      return null;
    }
  }
  const overrideId =
    typeof o.override_id === "string" && o.override_id.trim()
      ? o.override_id.trim()
      : makeOverrideId(weekStart, kind, day, period, targetDay, targetPeriod);
  return {
    override_id: overrideId,
    week_start: weekStart,
    kind,
    day_of_week: day,
    period,
    target_day_of_week: kind === "swap" ? targetDay : null,
    target_period: kind === "swap" ? targetPeriod : null,
    subject: typeof o.subject === "string" && o.subject.trim() ? o.subject.trim().slice(0, 24) : null,
    class_name:
      typeof o.class_name === "string" && o.class_name.trim() ? o.class_name.trim().slice(0, 24) : null,
    note: typeof o.note === "string" && o.note.trim() ? o.note.trim().slice(0, 80) : null,
    created_at:
      typeof o.created_at === "string" && o.created_at.trim()
        ? o.created_at.trim()
        : new Date().toISOString(),
  };
}

export function applyTempScheduleOverrides(
  baseSlots: BaseTimetableSlotLike[],
  overrides: TempScheduleOverrideItem[],
  nowMs = Date.now(),
): AppliedTempScheduleResult {
  const weekStart = getBeijingWeekStartIso(nowMs);
  const nextResetDate = getNextBeijingMondayIso(nowMs);

  const activeOverrides: TempScheduleOverrideItem[] = [];
  let expiredIgnored = 0;
  for (const ov of overrides) {
    if (ov.week_start === weekStart) {
      activeOverrides.push(ov);
    } else {
      expiredIgnored += 1;
    }
  }

  const working: EffectiveTimetableSlot[] = baseSlots.map((slot) => ({
    input_id: slot.input_id,
    day_of_week: slot.day_of_week,
    period: slot.period,
    subject: slot.subject,
    class_name: slot.class_name,
    notes: slot.notes ?? null,
    override_badge: null,
    override_kind: null,
    override_id: null,
    is_cancelled: false,
  }));

  for (const ov of activeOverrides) {
    if (ov.kind === "swap" && ov.target_day_of_week && ov.target_period) {
      const idxA = working.findIndex(
        (s) => s.day_of_week === ov.day_of_week && s.period === ov.period,
      );
      const idxB = working.findIndex(
        (s) => s.day_of_week === ov.target_day_of_week && s.period === ov.target_period,
      );
      if (idxA >= 0 && idxB >= 0) {
        const slotA = working[idxA];
        const slotB = working[idxB];
        working[idxA] = {
          ...slotA,
          day_of_week: ov.target_day_of_week,
          period: ov.target_period,
          override_badge: slotA.is_cancelled ? slotA.override_badge : "本周对调",
          override_kind: slotA.is_cancelled ? slotA.override_kind : "swap",
          override_id: ov.override_id,
        };
        working[idxB] = {
          ...slotB,
          day_of_week: ov.day_of_week,
          period: ov.period,
          override_badge: slotB.is_cancelled ? slotB.override_badge : "本周对调",
          override_kind: slotB.is_cancelled ? slotB.override_kind : "swap",
          override_id: ov.override_id,
        };
      } else if (idxA >= 0) {
        working[idxA] = {
          ...working[idxA],
          day_of_week: ov.target_day_of_week,
          period: ov.target_period,
          override_badge: working[idxA].is_cancelled ? working[idxA].override_badge : "本周调至",
          override_kind: working[idxA].is_cancelled ? working[idxA].override_kind : "swap",
          override_id: ov.override_id,
        };
      } else if (idxB >= 0) {
        working[idxB] = {
          ...working[idxB],
          day_of_week: ov.day_of_week,
          period: ov.period,
          override_badge: working[idxB].is_cancelled ? working[idxB].override_badge : "本周调至",
          override_kind: working[idxB].is_cancelled ? working[idxB].override_kind : "swap",
          override_id: ov.override_id,
        };
      }
      continue;
    }

    if (ov.kind === "substitute") {
      const idx = working.findIndex((s) => s.day_of_week === ov.day_of_week && s.period === ov.period);
      const subSubject = ov.subject || (idx >= 0 ? working[idx].subject : "代课");
      const subClass = ov.class_name || (idx >= 0 ? working[idx].class_name : "");
      if (idx >= 0) {
        working[idx] = {
          ...working[idx],
          subject: subSubject,
          class_name: subClass,
          notes: ov.note || working[idx].notes,
          override_badge: "本周代课",
          override_kind: "substitute",
          override_id: ov.override_id,
          is_cancelled: false,
        };
      } else {
        working.push({
          input_id: `temp-sub-${ov.override_id}`,
          day_of_week: ov.day_of_week,
          period: ov.period,
          subject: subSubject,
          class_name: subClass,
          notes: ov.note || null,
          override_badge: "本周代课",
          override_kind: "substitute",
          override_id: ov.override_id,
          is_cancelled: false,
        });
      }
      continue;
    }

    if (ov.kind === "cancel" || ov.kind === "exam") {
      const badge = ov.kind === "exam" ? "本周考试" : "本周停课";
      const idx = working.findIndex((s) => s.day_of_week === ov.day_of_week && s.period === ov.period);
      if (idx >= 0) {
        working[idx] = {
          ...working[idx],
          notes: ov.note || working[idx].notes,
          override_badge: badge,
          override_kind: ov.kind,
          override_id: ov.override_id,
          is_cancelled: true,
        };
      } else {
        working.push({
          input_id: `temp-${ov.kind}-${ov.override_id}`,
          day_of_week: ov.day_of_week,
          period: ov.period,
          subject: ov.kind === "exam" ? "考试安排" : "临时停课",
          class_name: ov.class_name || "",
          notes: ov.note || null,
          override_badge: badge,
          override_kind: ov.kind,
          override_id: ov.override_id,
          is_cancelled: true,
        });
      }
    }
  }

  working.sort((a, b) => a.day_of_week - b.day_of_week || a.period - b.period);
  const teachingSlots = working.filter((s) => !s.is_cancelled);

  const summaryLine =
    activeOverrides.length > 0
      ? `本周临时调课 ${activeOverrides.length} 项生效（下周一 ${nextResetDate} 自动恢复原课表）：${activeOverrides
          .slice(0, 2)
          .map(describeTempOverride)
          .join("；")}`
      : `本周按正常周课表执行（随时可记临时调课/代课，下周一 ${nextResetDate} 自动复原）`;

  return {
    week_start: weekStart,
    next_reset_date: nextResetDate,
    active_overrides: activeOverrides,
    expired_ignored_count: expiredIgnored,
    slots: working,
    teaching_slots: teachingSlots,
    summary_line: summaryLine,
  };
}

interface AdminDb {
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
}

export async function loadTempScheduleOverridesFromDb(
  adminDb: AdminDb,
  workspaceId: string,
  nowMs = Date.now(),
): Promise<{
  week_start: string;
  next_reset_date: string;
  overrides: TempScheduleOverrideItem[];
}> {
  const weekStart = getBeijingWeekStartIso(nowMs);
  const nextResetDate = getNextBeijingMondayIso(nowMs);
  const { data } = await adminDb
    .from("memories")
    .select("memory")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", TEMP_SCHEDULE_OVERRIDES_MEMORY_ID)
    .eq("state", "active")
    .is("deleted_at", null)
    .maybeSingle();

  const mem =
    data && typeof data === "object" && (data as Record<string, unknown>).memory
      ? ((data as Record<string, unknown>).memory as Record<string, unknown>)
      : null;
  const rawList = Array.isArray(mem?.overrides) ? mem!.overrides : [];
  const normalized: TempScheduleOverrideItem[] = [];
  for (const item of rawList) {
    const parsed = normalizeOverrideRecord(item, weekStart);
    if (parsed && parsed.week_start === weekStart) {
      normalized.push(parsed);
    }
  }
  return {
    week_start: weekStart,
    next_reset_date: nextResetDate,
    overrides: normalized,
  };
}

export async function saveTempScheduleOverridesToDb(
  adminDb: AdminDb,
  workspaceId: string,
  overrides: TempScheduleOverrideItem[],
  nowMs = Date.now(),
): Promise<TempScheduleOverrideItem[]> {
  const weekStart = getBeijingWeekStartIso(nowMs);
  const deduped = new Map<string, TempScheduleOverrideItem>();
  for (const item of overrides) {
    if (item.week_start === weekStart) {
      deduped.set(item.override_id, item);
    }
  }
  const active = Array.from(deduped.values()).slice(-24);
  const nowIso = new Date(nowMs).toISOString();
  const payload = {
    kind: TEMP_SCHEDULE_OVERRIDES_KIND,
    week_start: weekStart,
    updated_at: nowIso,
    overrides: active,
  };

  const { error } = await adminDb
    .from("memories")
    .upsert(
      {
        workspace_id: workspaceId,
        memory_id: TEMP_SCHEDULE_OVERRIDES_MEMORY_ID,
        category: "teaching",
        state: "active",
        content: `本周临时调课覆写（${weekStart} 起，共 ${active.length} 项）`,
        memory: payload,
        deleted_at: null,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id,memory_id" },
    );
  if (error) {
    throw new Error(`保存本周临时调课失败：${error.message}`);
  }

  return active;
}
