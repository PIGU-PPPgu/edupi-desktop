// EduPi M89: Agent-Driven Proactive Reminder Engine (Silence-by-Default)
// Replaces hardcoded candidate spam loops, daily-date dedupe rollovers, and stale student echo chambers
// with a genuine LLM Agent check-in backed by deterministic anti-spam safety guardrails.

import {
  evaluateL4SafetyGate,
  loadSubconsciousState,
  sanitizeSensitiveLabeling,
  type AdminDb,
} from "./l4-perception.ts";
import {
  computeClassLongitudinalTrends,
  extractFreshProactiveTrendSignals,
  type ProactiveTrendSignal,
} from "./class-trends-and-brief.ts";
import {
  appendCollapsedDecisionLog,
  resolvePeriodStartMinutes,
} from "./notification-governor.ts";
import {
  applyTempScheduleOverrides,
  extractTimetableSlotsFromEducationRows,
  loadTempScheduleOverridesFromDb,
  type TempScheduleOverrideItem,
} from "./temp-schedule-override.ts";

export const PROACTIVE_AGENT_STATE_MEMORY_ID = "proactive-agent-state-v1";
export const PROACTIVE_DAILY_MAX_NOTIFICATIONS = 2;
export const PROACTIVE_MIN_INTERVAL_MS = 4 * 3_600_000; // >= 4h between non-safety notifications
export const PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS = 7;
export const PROACTIVE_DEFAULT_ENTITY_COOLDOWN_DAYS = 5;
export const PROACTIVE_DISMISS_MUTE_DAYS = 30;
// M121: Real-world anti-fatigue & anti-echo guardrails (zero mechanical nagging!)
export const PROACTIVE_ENTITY_SAME_DAY_SPACING_HOURS = 12;
export const PROACTIVE_DISMISS_ENTITY_HARD_QUIET_DAYS = 7;
export const PROACTIVE_DOMAIN_FATIGUE_THRESHOLD = 3;
export const PROACTIVE_DOMAIN_FATIGUE_COOLDOWN_DAYS = 14;
export const PROACTIVE_FRESH_STUDENT_EVENT_DAYS = 7;
export const PROACTIVE_FRESH_SIGNAL_HOURS = 48;

export type ProactiveDomain =
  | "safety"
  | "g1_prep"
  | "g2_followup"
  | "g3_admin"
  | "g4_reflection"
  | "g5_parent";

export interface BeijingTimeParts {
  isoDate: string;
  weekday: number; // 1=Mon .. 7=Sun
  hour: number;
  minute: number;
  isQuietHours: boolean; // 21:30 - 07:30 CST
  isWeekend: boolean;
  nowIso: string;
  nowMs: number;
}

export interface TopicCooldownEntry {
  topic_key: string;
  entity_keys: string[];
  evidence_fingerprint: string;
  last_notified_at: string;
  cooldown_until: string;
  ignored_streak: number;
  muted_until: string | null;
  last_title: string;
  work_case_id?: string | null;
  reminder_id?: string | null;
  dedupe_key?: string | null;
  domain?: ProactiveDomain | null;
}

export interface EntityCooldownEntry {
  entity_key: string;
  evidence_fingerprint: string;
  last_notified_at: string;
  cooldown_until: string;
  muted_until: string | null;
  dismissed_at?: string | null;
}

export interface DomainFatigueEntry {
  domain: ProactiveDomain;
  dismissed_streak: number;
  last_dismissed_at: string | null;
  muted_until: string | null;
}

export interface MutedEntityRule {
  target: string;
  reason: string;
  muted_at: string;
  expires_at: string | null; // null = permanent until teacher unmutes
}

export interface ProactiveDecisionLogEntry {
  at: string;
  decision: "stay_silent" | "notify" | "blocked_by_guardrail";
  topic_key?: string | null;
  title?: string | null;
  reason: string;
}

export interface ProactiveAgentState {
  version: 1;
  last_checkin_at: string | null;
  last_notified_at: string | null;
  daily_date: string;
  notified_today_count: number;
  topic_cooldowns: Record<string, TopicCooldownEntry>;
  entity_cooldowns: Record<string, EntityCooldownEntry>;
  domain_fatigue: Record<string, DomainFatigueEntry>;
  muted_entities: MutedEntityRule[];
  teacher_rules: string[];
  recent_decisions: ProactiveDecisionLogEntry[];
}

export interface ProactiveLlmConfig {
  provider: string;
  baseUrl: string;
  modelId: string;
  fallbackModelId?: string | null;
  apiKey: string;
  source?: "workspace" | "server_default";
}

export interface ProactivePolicyLike {
  enabled: boolean;
  temperatureThreshold: number;
  dailyModelBudget: number;
  usedModelCallsToday: number;
  quietHoursEnabled: boolean;
  domains: {
    g1_prep: boolean;
    g2_followup: boolean;
    g3_admin: boolean;
    g4_reflection: boolean;
    g5_parent: boolean;
  };
}

export interface SnapshotItem {
  id: string;
  kind: "safety" | "inbox_signal" | "task" | "calendar" | "class" | "student_event" | "trend_signal";
  topic_key: string;
  domain: ProactiveDomain;
  title: string;
  summary: string;
  time_hint: string;
  entity_keys: string[];
  evidence_ids: string[];
  evidence_fingerprint: string;
  observed_or_updated_at: string;
  task_id?: string | null;
}

export interface ProactiveFactSnapshot {
  beijing_time: string;
  iso_date: string;
  weekday: number;
  is_weekend: boolean;
  is_quiet_hours: boolean;
  fresh_items: SnapshotItem[];
  stale_student_events_omitted: number;
  stale_tasks_omitted: number;
  recent_notifications_14d: Array<{
    reminder_id: string;
    title: string;
    created_at: string;
    acknowledged: boolean;
    dedupe_key: string;
  }>;
  active_cooldown_topics: Array<{
    topic_key: string;
    last_title: string;
    last_notified_at: string;
    cooldown_until: string;
    muted_until: string | null;
  }>;
  muted_entities: MutedEntityRule[];
  teacher_rules: string[];
  has_novel_uncooled_signal: boolean;
  novel_items: SnapshotItem[];
}

export interface AgentProactiveNotificationSpec {
  topic_key: string;
  domain: ProactiveDomain;
  title: string;
  body: string;
  question: string;
  why_now: string;
  entity_keys: string[];
  evidence_ids: string[];
  cooldown_days: number;
  task_id?: string | null;
}

export interface AgentProactiveDecision {
  decision: "stay_silent" | "notify";
  reason: string;
  notification: AgentProactiveNotificationSpec | null;
}

export interface SafetyNetVerdict {
  allow: boolean;
  blockReason: string | null;
  dedupeKey: string | null;
  evidenceFingerprint: string | null;
  cooldownDays: number;
  isSafety: boolean;
}

export function stableProactiveHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function getProactiveBeijingParts(nowMs = Date.now()): BeijingTimeParts {
  const bj = new Date(nowMs + 8 * 3_600_000);
  const isoDate = bj.toISOString().slice(0, 10);
  const jsDay = bj.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  const hour = bj.getUTCHours();
  const minute = bj.getUTCMinutes();
  const mins = hour * 60 + minute;
  // Strict quiet window: 21:30 - 07:30 CST (prevents midnight / 00:25 / early-morning buzzes)
  const isQuietHours = mins >= 21 * 60 + 30 || mins < 7 * 60 + 30;
  const isWeekend = weekday === 6 || weekday === 7;
  return {
    isoDate,
    weekday,
    hour,
    minute,
    isQuietHours,
    isWeekend,
    nowIso: new Date(nowMs).toISOString(),
    nowMs,
  };
}

export function isProactiveQuietWindow(
  bj: BeijingTimeParts,
  options?: { quietHoursEnabled?: boolean; allowWeekend?: boolean; isSafety?: boolean },
): { quiet: boolean; reason: string | null } {
  if (options?.isSafety === true) {
    return { quiet: false, reason: null };
  }
  if (options?.quietHoursEnabled !== false && bj.isQuietHours) {
    return { quiet: true, reason: "night_quiet_hours_2130_0730" };
  }
  if (options?.allowWeekend !== true && bj.isWeekend) {
    return { quiet: true, reason: "weekend_quiet" };
  }
  return { quiet: false, reason: null };
}

/**
 * Distinguishes explicit teacher-requested / chat-scheduled alarms (which MUST fire at
 * the teacher's requested timestamp) from background proactive reminders (which MUST
 * obey quiet hours and anti-spam rules).
 */
export function isExplicitUserScheduledReminder(dedupeKey: string | null | undefined): boolean {
  const key = String(dedupeKey || "").trim().toLowerCase();
  if (!key) return true;
  if (
    key.startsWith("l4-v2:") ||
    key.startsWith("l4-hw-followup:") ||
    key.startsWith("zhixue_hw:") ||
    key.startsWith("agent-proactive:") ||
    key.startsWith("l5-") ||
    key.startsWith("proactive:") ||
    key.startsWith("auto:")
  ) {
    return false;
  }
  return true;
}

export function defaultProactiveAgentState(todayIso = getProactiveBeijingParts().isoDate): ProactiveAgentState {
  return {
    version: 1,
    last_checkin_at: null,
    last_notified_at: null,
    daily_date: todayIso,
    notified_today_count: 0,
    topic_cooldowns: {},
    entity_cooldowns: {},
    domain_fatigue: {},
    muted_entities: [],
    teacher_rules: [],
    recent_decisions: [],
  };
}

export function normalizeProactiveAgentState(
  raw: unknown,
  todayIso = getProactiveBeijingParts().isoDate,
  nowMs = Date.now(),
): ProactiveAgentState {
  const base = defaultProactiveAgentState(todayIso);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const sameDay = obj.daily_date === todayIso;
  const rawTopicMap =
    obj.topic_cooldowns && typeof obj.topic_cooldowns === "object" && !Array.isArray(obj.topic_cooldowns)
      ? (obj.topic_cooldowns as Record<string, unknown>)
      : {};
  const topicCooldowns: Record<string, TopicCooldownEntry> = {};
  const pruneBeforeMs = nowMs - 45 * 86_400_000;
  for (const [k, v] of Object.entries(rawTopicMap).slice(0, 120)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as Record<string, unknown>;
    const lastAt = typeof rec.last_notified_at === "string" ? rec.last_notified_at : "";
    const cooldownUntil = typeof rec.cooldown_until === "string" ? rec.cooldown_until : "";
    const mutedUntil = typeof rec.muted_until === "string" ? rec.muted_until : null;
    const latestTs = Math.max(
      Date.parse(lastAt) || 0,
      Date.parse(cooldownUntil) || 0,
      mutedUntil ? Date.parse(mutedUntil) || 0 : 0,
    );
    if (latestTs > 0 && latestTs < pruneBeforeMs) continue;
    const topicKey = String(rec.topic_key || k).trim().slice(0, 140);
    if (!topicKey) continue;
    topicCooldowns[topicKey] = {
      topic_key: topicKey,
      entity_keys: Array.isArray(rec.entity_keys)
        ? rec.entity_keys.map((x) => String(x).trim()).filter(Boolean).slice(0, 8)
        : [],
      evidence_fingerprint: String(rec.evidence_fingerprint || "").slice(0, 80),
      last_notified_at: lastAt,
      cooldown_until: cooldownUntil,
      ignored_streak: Math.max(0, Math.min(20, Number(rec.ignored_streak || 0))),
      muted_until: mutedUntil,
      last_title: String(rec.last_title || "").slice(0, 140),
      work_case_id: typeof rec.work_case_id === "string" ? rec.work_case_id : null,
      reminder_id: typeof rec.reminder_id === "string" ? rec.reminder_id : null,
      dedupe_key: typeof rec.dedupe_key === "string" ? rec.dedupe_key : null,
      domain:
        rec.domain === "safety" ||
        rec.domain === "g1_prep" ||
        rec.domain === "g2_followup" ||
        rec.domain === "g3_admin" ||
        rec.domain === "g4_reflection" ||
        rec.domain === "g5_parent"
          ? rec.domain
          : null,
    };
  }

  const rawEntityMap =
    obj.entity_cooldowns && typeof obj.entity_cooldowns === "object" && !Array.isArray(obj.entity_cooldowns)
      ? (obj.entity_cooldowns as Record<string, unknown>)
      : {};
  const entityCooldowns: Record<string, EntityCooldownEntry> = {};
  for (const [k, v] of Object.entries(rawEntityMap).slice(0, 120)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as Record<string, unknown>;
    const entityKey = String(rec.entity_key || k).trim().slice(0, 80);
    if (!entityKey) continue;
    const lastAt = typeof rec.last_notified_at === "string" ? rec.last_notified_at : "";
    const cooldownUntil = typeof rec.cooldown_until === "string" ? rec.cooldown_until : "";
    const mutedUntil = typeof rec.muted_until === "string" ? rec.muted_until : null;
    const dismissedAt = typeof rec.dismissed_at === "string" ? rec.dismissed_at : null;
    const latestTs = Math.max(
      Date.parse(lastAt) || 0,
      Date.parse(cooldownUntil) || 0,
      mutedUntil ? Date.parse(mutedUntil) || 0 : 0,
      dismissedAt ? Date.parse(dismissedAt) || 0 : 0,
    );
    if (latestTs > 0 && latestTs < pruneBeforeMs) continue;
    entityCooldowns[entityKey] = {
      entity_key: entityKey,
      evidence_fingerprint: String(rec.evidence_fingerprint || "").slice(0, 80),
      last_notified_at: lastAt,
      cooldown_until: cooldownUntil,
      muted_until: mutedUntil,
      dismissed_at: dismissedAt,
    };
  }

  const rawFatigueMap =
    obj.domain_fatigue && typeof obj.domain_fatigue === "object" && !Array.isArray(obj.domain_fatigue)
      ? (obj.domain_fatigue as Record<string, unknown>)
      : {};
  const domainFatigue: Record<string, DomainFatigueEntry> = {};
  for (const [k, v] of Object.entries(rawFatigueMap).slice(0, 12)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as Record<string, unknown>;
    const dom = String(rec.domain || k);
    if (
      dom !== "g1_prep" &&
      dom !== "g2_followup" &&
      dom !== "g3_admin" &&
      dom !== "g4_reflection" &&
      dom !== "g5_parent"
    ) {
      continue;
    }
    const mutedUntil = typeof rec.muted_until === "string" ? rec.muted_until : null;
    const lastDismissedAt = typeof rec.last_dismissed_at === "string" ? rec.last_dismissed_at : null;
    const streak = Math.max(0, Math.min(20, Math.round(Number(rec.dismissed_streak || 0))));
    if (streak === 0 && (!mutedUntil || (Date.parse(mutedUntil) || 0) <= nowMs)) continue;
    domainFatigue[dom] = {
      domain: dom,
      dismissed_streak: streak,
      last_dismissed_at: lastDismissedAt,
      muted_until: mutedUntil && (Date.parse(mutedUntil) || 0) > nowMs ? mutedUntil : null,
    };
  }

  const mutedEntities: MutedEntityRule[] = [];
  if (Array.isArray(obj.muted_entities)) {
    for (const item of obj.muted_entities.slice(0, 60)) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const target = String(rec.target || "").trim().slice(0, 80);
      if (!target) continue;
      const exp = typeof rec.expires_at === "string" ? rec.expires_at : null;
      if (exp && Number.isFinite(Date.parse(exp)) && Date.parse(exp) <= nowMs) continue;
      mutedEntities.push({
        target,
        reason: String(rec.reason || "老师设置免打扰").slice(0, 140),
        muted_at: typeof rec.muted_at === "string" ? rec.muted_at : new Date(nowMs).toISOString(),
        expires_at: exp,
      });
    }
  }

  const teacherRules = Array.isArray(obj.teacher_rules)
    ? obj.teacher_rules.map((x) => String(x).trim().slice(0, 180)).filter(Boolean).slice(0, 12)
    : [];

  const recentDecisions: ProactiveDecisionLogEntry[] = [];
  if (Array.isArray(obj.recent_decisions)) {
    for (const item of obj.recent_decisions.slice(0, 20)) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const dec =
        rec.decision === "notify" || rec.decision === "blocked_by_guardrail"
          ? rec.decision
          : "stay_silent";
      recentDecisions.push({
        at: typeof rec.at === "string" ? rec.at : new Date(nowMs).toISOString(),
        decision: dec,
        topic_key: typeof rec.topic_key === "string" ? rec.topic_key : null,
        title: typeof rec.title === "string" ? rec.title : null,
        reason: String(rec.reason || "").slice(0, 180),
      });
    }
  }

  return {
    version: 1,
    last_checkin_at: typeof obj.last_checkin_at === "string" ? obj.last_checkin_at : null,
    last_notified_at: typeof obj.last_notified_at === "string" ? obj.last_notified_at : null,
    daily_date: todayIso,
    notified_today_count:
      sameDay && typeof obj.notified_today_count === "number" && Number.isFinite(obj.notified_today_count)
        ? Math.max(0, Math.round(obj.notified_today_count))
        : 0,
    topic_cooldowns: topicCooldowns,
    entity_cooldowns: entityCooldowns,
    domain_fatigue: domainFatigue,
    muted_entities: mutedEntities,
    teacher_rules: teacherRules,
    recent_decisions: recentDecisions,
  };
}

export async function readProactiveAgentState(
  adminDb: AdminDb,
  workspaceId: string,
  nowMs = Date.now(),
): Promise<ProactiveAgentState> {
  const { isoDate } = getProactiveBeijingParts(nowMs);
  const { data } = await adminDb
    .from("memories")
    .select("memory")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", PROACTIVE_AGENT_STATE_MEMORY_ID)
    .is("deleted_at", null)
    .maybeSingle();
  return normalizeProactiveAgentState(data?.memory?.state ?? data?.memory, isoDate, nowMs);
}

export async function saveProactiveAgentState(
  adminDb: AdminDb,
  workspaceId: string,
  state: ProactiveAgentState,
  nowMs = Date.now(),
): Promise<ProactiveAgentState> {
  const bj = getProactiveBeijingParts(nowMs);
  const normalized = normalizeProactiveAgentState(state, bj.isoDate, nowMs);
  await adminDb.from("memories").upsert(
    {
      workspace_id: workspaceId,
      memory_id: PROACTIVE_AGENT_STATE_MEMORY_ID,
      category: "preferences",
      content: `[主动提醒状态] 今日已提醒 ${normalized.notified_today_count} 次 · 冷却话题 ${Object.keys(normalized.topic_cooldowns).length} 个 · 免打扰规则 ${normalized.teacher_rules.length + normalized.muted_entities.length} 条`,
      state: "active",
      memory: { kind: "proactive_agent_state", state: normalized },
      revision: 1,
      external_send: false,
      updated_at: bj.nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );
  return normalized;
}

function normalizeEntityKey(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

export function isEntityMutedByRules(
  candidateTexts: string[],
  mutedEntities: MutedEntityRule[],
  nowMs: number,
): MutedEntityRule | null {
  if (mutedEntities.length === 0) return null;
  const haystacks = candidateTexts
    .map((s) => String(s || "").trim().toLowerCase())
    .filter(Boolean);
  if (haystacks.length === 0) return null;
  for (const rule of mutedEntities) {
    if (rule.expires_at && Number.isFinite(Date.parse(rule.expires_at)) && Date.parse(rule.expires_at) <= nowMs) {
      continue;
    }
    const needle = rule.target.trim().toLowerCase();
    if (!needle) continue;
    if (haystacks.some((h) => h.includes(needle))) {
      return rule;
    }
  }
  return null;
}

export function computeAdaptiveCooldownDays(baseDays: number, ignoredOrDismissedStreak: number): number {
  const safeBase = Math.max(1, Math.min(30, Math.round(baseDays || PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS)));
  const streak = Math.max(0, Math.round(ignoredOrDismissedStreak || 0));
  if (streak <= 0) return safeBase;
  return Math.min(30, safeBase * Math.pow(2, Math.min(4, streak - 1)));
}

export function formatProactiveReminderBody(body: string, whyNow?: string | null): string {
  const cleanBody = String(body || "").trim();
  const cleanWhy = String(whyNow || "").trim();
  if (!cleanWhy || cleanBody.includes("【此刻提醒】") || cleanBody.includes(cleanWhy)) {
    return cleanBody.slice(0, 380);
  }
  return `${cleanBody}\n【此刻提醒】${cleanWhy}`.slice(0, 380);
}

export function isItemCooledOrMuted(
  item: SnapshotItem,
  state: ProactiveAgentState,
  nowMs: number,
): { suppressed: boolean; reason: string | null } {
  if (item.kind === "safety") return { suppressed: false, reason: null };

  // M121: Domain-level fatigue cooldown (teacher dismissed >= 3 consecutive alerts in this domain)
  const domFatigue = state.domain_fatigue?.[item.domain];
  if (domFatigue?.muted_until) {
    const domMuteTs = Date.parse(domFatigue.muted_until);
    if (Number.isFinite(domMuteTs) && domMuteTs > nowMs) {
      return { suppressed: true, reason: `domain_fatigue_cooldown:${item.domain}` };
    }
  }

  const muted = isEntityMutedByRules(
    [item.topic_key, item.title, item.summary, ...item.entity_keys],
    state.muted_entities,
    nowMs,
  );
  if (muted) {
    return { suppressed: true, reason: `muted_entity:${muted.target}` };
  }

  const topicEntry = state.topic_cooldowns[item.topic_key];
  if (topicEntry) {
    const sameEvidence = topicEntry.evidence_fingerprint === item.evidence_fingerprint;
    const mutedTs = topicEntry.muted_until ? Date.parse(topicEntry.muted_until) : 0;
    if (Number.isFinite(mutedTs) && mutedTs > nowMs && sameEvidence) {
      return { suppressed: true, reason: "topic_muted_no_new_evidence" };
    }
    const coolTs = Date.parse(topicEntry.cooldown_until);
    if (Number.isFinite(coolTs) && coolTs > nowMs && sameEvidence) {
      return { suppressed: true, reason: "topic_cooldown_no_new_evidence" };
    }
  }

  for (const rawEntity of item.entity_keys) {
    const ek = normalizeEntityKey(rawEntity);
    if (!ek) continue;
    const entEntry = state.entity_cooldowns[ek];
    if (!entEntry) continue;
    // M121: Unconditional 7-day hard quiet buffer after explicit dismissal of this entity
    if (entEntry.dismissed_at) {
      const dismissedTs = Date.parse(entEntry.dismissed_at);
      if (
        Number.isFinite(dismissedTs) &&
        nowMs - dismissedTs < PROACTIVE_DISMISS_ENTITY_HARD_QUIET_DAYS * 86_400_000
      ) {
        return { suppressed: true, reason: `entity_dismiss_hard_quiet:${rawEntity}` };
      }
    }
    // M121: Same-half-day anti-double-ping spacing (12h) for the same student/entity
    if (entEntry.last_notified_at) {
      const lastNotifTs = Date.parse(entEntry.last_notified_at);
      if (
        Number.isFinite(lastNotifTs) &&
        nowMs - lastNotifTs >= 0 &&
        nowMs - lastNotifTs < PROACTIVE_ENTITY_SAME_DAY_SPACING_HOURS * 3_600_000
      ) {
        return { suppressed: true, reason: `entity_same_day_spacing:${rawEntity}` };
      }
    }
    const sameEvidence = entEntry.evidence_fingerprint === item.evidence_fingerprint;
    const mutedTs = entEntry.muted_until ? Date.parse(entEntry.muted_until) : 0;
    if (Number.isFinite(mutedTs) && mutedTs > nowMs && sameEvidence) {
      return { suppressed: true, reason: `entity_muted:${rawEntity}` };
    }
    const coolTs = Date.parse(entEntry.cooldown_until);
    if (Number.isFinite(coolTs) && coolTs > nowMs && sameEvidence) {
      return { suppressed: true, reason: `entity_cooldown:${rawEntity}` };
    }
  }

  return { suppressed: false, reason: null };
}

function parseIsoDateMs(dateStr: string, hourCst = 18): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dateStr || "").trim());
  if (!m) return null;
  const hh = String(hourCst).padStart(2, "0");
  const ms = Date.parse(`${m[1]}T${hh}:00:00+08:00`);
  return Number.isFinite(ms) ? ms : null;
}

function isNonTeachingSlot(slot: Record<string, unknown>, memoriesText: string): boolean {
  const subject = String(slot.subject || "");
  const notes = String(slot.notes || "");
  const className = String(slot.class_name || "");
  if (/看班|自习|值班|眼保健操|午休|班会/u.test(`${subject} ${notes}`)) return true;
  if (className && memoriesText.includes(className) && /不需要为.{0,12}准备教案|看一节自习/u.test(memoriesText)) {
    return true;
  }
  return false;
}

function nextClassOccurrenceTodayMs(period: number, bj: BeijingTimeParts, explicitStartTime?: string | null): number {
  const startMinutes = resolvePeriodStartMinutes(period, explicitStartTime);
  const startHour = Math.floor(startMinutes / 60);
  const startMin = startMinutes % 60;
  const targetBjMidnight = Date.UTC(
    Number(bj.isoDate.slice(0, 4)),
    Number(bj.isoDate.slice(5, 7)) - 1,
    Number(bj.isoDate.slice(8, 10)),
    startHour,
    startMin,
    0,
  );
  return targetBjMidnight - 8 * 3_600_000;
}

/**
 * Pure Read-Only Workspace Fact Snapshot Builder.
 * Strictly filters out stale student records (> 7d) and stale overdue tasks so the Agent
 * ONLY reasons over genuinely fresh signals + recent notification history.
 */
export function buildProactiveFactSnapshot(params: {
  nowMs: number;
  state: ProactiveAgentState;
  policy: ProactivePolicyLike;
  tasks: Array<{ task_id: string; title?: string; stage?: string; due_date?: string | null; note?: string | null; updated_at?: string | null }>;
  educationInputs: Array<{ input_id: string; input_kind?: string; payload?: Record<string, unknown> }>;
  studentEvents: Array<{ event_id: string; kind?: string; student_labels?: string[]; topic?: string | null; summary?: string | null; observed_on?: string | null; recorded_at?: string | null; updated_at?: string | null }>;
  inboxSignals: Array<{ signal_id: string; source_kind?: string; title?: string | null; summary?: string | null; due_date?: string | null; due_time?: string | null; deadline_at?: string | null; status?: string | null; created_at?: string | null; updated_at?: string | null }>;
  safetySignals: Array<{ memory_id: string; content: string; student_names: string[]; evidence_ids: string[]; last_seen_at: string }>;
  recentReminders: Array<{ reminder_id: string; title?: string | null; created_at?: string | null; acknowledged_at?: string | null; dedupe_key?: string | null }>;
  workCases: Array<{ work_case_id: string; current_state?: string; work_case?: Record<string, unknown> }>;
  trendSignals?: ProactiveTrendSignal[];
  memoriesText?: string;
  tempScheduleOverrides?: TempScheduleOverrideItem[];
}): ProactiveFactSnapshot {
  const { nowMs, state, policy } = params;
  const bj = getProactiveBeijingParts(nowMs);
  const memoriesText = params.memoriesText || "";
  const freshItems: SnapshotItem[] = [];
  let staleStudentEventsOmitted = 0;
  let staleTasksOmitted = 0;

  // Build set of closed / dismissed work case keys & task IDs
  const closedCaseKeys = new Set<string>();
  const closedTaskIds = new Set<string>();
  for (const wc of params.workCases) {
    const st = String(wc.current_state || "");
    if (["dismissed", "accepted", "resolved"].includes(st)) {
      const ck = typeof wc.work_case?.case_key === "string" ? wc.work_case.case_key : "";
      if (ck) closedCaseKeys.add(ck);
      const tid = typeof wc.work_case?.task_id === "string" ? wc.work_case.task_id : "";
      if (tid) closedTaskIds.add(tid);
    }
  }

  // 1. Safety signals (last 12 hours only)
  for (const sig of params.safetySignals) {
    const seenMs = Date.parse(sig.last_seen_at || bj.nowIso);
    const ageHours = (nowMs - seenMs) / 3_600_000;
    if (!Number.isFinite(ageHours) || ageHours > 12) continue;
    const topicKey = `safety:${sig.memory_id}`;
    if (closedCaseKeys.has(topicKey)) continue;
    freshItems.push({
      id: sig.memory_id,
      kind: "safety",
      topic_key: topicKey,
      domain: "safety",
      title: `安全关注${sig.student_names.length > 0 ? ` · ${sig.student_names.join("、")}` : ""}`,
      summary: sanitizeSensitiveLabeling(sig.content).slice(0, 140),
      time_hint: "近12小时安全信号",
      entity_keys: sig.student_names,
      evidence_ids: [sig.memory_id, ...sig.evidence_ids].slice(0, 6),
      evidence_fingerprint: stableProactiveHash(`${topicKey}|${sig.last_seen_at}|${sig.content}`),
      observed_or_updated_at: sig.last_seen_at,
    });
  }

  // 2. Fresh unhandled DingTalk / Desktop folder signals (last 48 hours only)
  if (policy.domains.g3_admin) {
    for (const sig of params.inboxSignals) {
      if (sig.status && sig.status !== "pending") continue;
      const tsStr = String(sig.updated_at || sig.created_at || "");
      const tsMs = Date.parse(tsStr);
      if (Number.isFinite(tsMs) && nowMs - tsMs > PROACTIVE_FRESH_SIGNAL_HOURS * 3_600_000) {
        continue;
      }
      const topicKey = `signal:${sig.signal_id}`;
      if (closedCaseKeys.has(topicKey)) continue;
      const dueHint = sig.deadline_at || [sig.due_date, sig.due_time].filter(Boolean).join(" ").trim() || null;
      freshItems.push({
        id: sig.signal_id,
        kind: "inbox_signal",
        topic_key: topicKey,
        domain: "g3_admin",
        title: String(sig.title || "新外部同步事项").slice(0, 80),
        summary: String(sig.summary || sig.title || "").slice(0, 140),
        time_hint: dueHint ? `截止 ${String(dueHint).slice(0, 16)}` : "48小时内新同步",
        entity_keys: [sig.signal_id],
        evidence_ids: [sig.signal_id],
        evidence_fingerprint: stableProactiveHash(`${topicKey}|${tsStr}|${dueHint || ""}`),
        observed_or_updated_at: tsStr || bj.nowIso,
      });
    }
  }

  // 3. Active near-term tasks ONLY (due in [-24h, +120h] OR newly updated in last 48h)
  if (policy.domains.g3_admin) {
    for (const t of params.tasks) {
      if (t.stage === "done" || closedTaskIds.has(t.task_id)) continue;
      const caseKeyLegacy = `g3_admin:task:${t.task_id}`;
      const topicKey = `task:${t.task_id}`;
      if (closedCaseKeys.has(caseKeyLegacy) || closedCaseKeys.has(topicKey)) continue;

      const dueMs = t.due_date ? parseIsoDateMs(t.due_date, 18) : null;
      const updatedMs = t.updated_at ? Date.parse(t.updated_at) : NaN;
      const isRecentlyUpdated = Number.isFinite(updatedMs) && nowMs - updatedMs <= 48 * 3_600_000;
      const hoursUntilDue = dueMs !== null ? (dueMs - nowMs) / 3_600_000 : null;
      const isNearDue = hoursUntilDue !== null && hoursUntilDue >= -24 && hoursUntilDue <= 120;

      if (!isNearDue && !isRecentlyUpdated) {
        staleTasksOmitted += 1;
        continue;
      }
      const timeHint =
        hoursUntilDue === null
          ? "近期更新任务"
          : hoursUntilDue <= 0
            ? `已到截止（${t.due_date}）`
            : hoursUntilDue <= 24
              ? `24小时内截止（${t.due_date}）`
              : `${Math.ceil(hoursUntilDue / 24)}天后截止（${t.due_date}）`;

      freshItems.push({
        id: t.task_id,
        kind: "task",
        topic_key: topicKey,
        domain: "g3_admin",
        title: String(t.title || "待办任务").slice(0, 80),
        summary: String(t.note || t.title || "").slice(0, 140),
        time_hint: timeHint,
        entity_keys: [t.task_id],
        evidence_ids: [t.task_id],
        evidence_fingerprint: stableProactiveHash(
          `${topicKey}|${t.due_date || ""}|${t.stage || ""}|${t.updated_at || ""}|${String(t.note || "").slice(0, 60)}`,
        ),
        observed_or_updated_at: String(t.updated_at || bj.nowIso),
        task_id: t.task_id,
      });
    }
  }

  // 4. Upcoming calendar items (next 5 days ONLY)
  if (policy.domains.g3_admin) {
    for (const inp of params.educationInputs) {
      if (inp.input_kind !== "calendar") continue;
      const payload = inp.payload || {};
      const dateStr = String(payload.date || "").slice(0, 10);
      const evMs = parseIsoDateMs(dateStr, 9);
      if (evMs === null) continue;
      const hoursUntil = (evMs - nowMs) / 3_600_000;
      if (hoursUntil < -6 || hoursUntil > 120) continue;
      const topicKey = `cal:${inp.input_id}:${dateStr}`;
      if (closedCaseKeys.has(topicKey)) continue;
      const name = String(payload.name || "校历事项").slice(0, 80);
      const notes = String(payload.notes || "").slice(0, 120);
      freshItems.push({
        id: inp.input_id,
        kind: "calendar",
        topic_key: topicKey,
        domain: "g3_admin",
        title: name,
        summary: notes || `${dateStr} 校历节点`,
        time_hint: hoursUntil <= 24 ? `即将到来（${dateStr}）` : `${Math.ceil(hoursUntil / 24)}天后（${dateStr}）`,
        entity_keys: [name],
        evidence_ids: [inp.input_id],
        evidence_fingerprint: stableProactiveHash(`${topicKey}|${name}|${notes}`),
        observed_or_updated_at: dateStr,
      });
    }
  }

  // 5. Today's upcoming real teaching class (only within next 4 hours, skips supervision/self-study,
  //    and M130 honors this-week temporary schedule overrides so cancelled/swapped slots never nag)
  if (policy.domains.g1_prep && !bj.isWeekend) {
    const baseTimetableSlots = extractTimetableSlotsFromEducationRows(params.educationInputs);
    const appliedSchedule = applyTempScheduleOverrides(
      baseTimetableSlots,
      params.tempScheduleOverrides || [],
      nowMs,
    );
    const todaySlots = appliedSchedule.teaching_slots
      .map((slot) => ({
        id: String(slot.input_id),
        overrideBadge: slot.override_badge || null,
        payload: {
          day_of_week: slot.day_of_week,
          period: slot.period,
          subject: slot.subject,
          class_name: slot.class_name,
          notes: slot.notes || "",
        } as Record<string, unknown>,
      }))
      .filter((s) => Number(s.payload.day_of_week) === bj.weekday && !isNonTeachingSlot(s.payload, memoriesText))
      .map((s) => {
        const period = Number(s.payload.period) || 1;
        const startMs = nextClassOccurrenceTodayMs(period, bj);
        return { ...s, period, startMs, hoursUntil: (startMs - nowMs) / 3_600_000 };
      })
      .filter((s) => s.hoursUntil > 0.25 && s.hoursUntil <= 4)
      .sort((a, b) => a.startMs - b.startMs);

    const nextSlot = todaySlots[0];
    if (nextSlot) {
      const subject = String(nextSlot.payload.subject || "课程");
      const className = String(nextSlot.payload.class_name || "");
      const topicKey = `class:${bj.isoDate}:${nextSlot.id}:p${nextSlot.period}`;
      if (!closedCaseKeys.has(topicKey)) {
        const badgePrefix = nextSlot.overrideBadge ? `[${nextSlot.overrideBadge}] ` : "";
        freshItems.push({
          id: nextSlot.id,
          kind: "class",
          topic_key: topicKey,
          domain: "g1_prep",
          title: `${badgePrefix}今日第${nextSlot.period}节 ${className} ${subject}`.trim(),
          summary: String(nextSlot.payload.notes || "即将上课"),
          time_hint: `约 ${Math.max(1, Math.round(nextSlot.hoursUntil))} 小时后上课`,
          entity_keys: className ? [className] : [],
          evidence_ids: [nextSlot.id],
          evidence_fingerprint: stableProactiveHash(
            `${topicKey}|${subject}|${className}|${String(nextSlot.payload.notes || "")}`,
          ),
          observed_or_updated_at: bj.isoDate,
        });
      }
    }
  }

  // 6. Fresh student events ONLY (observed within last 7 days! Stale records are NEVER recycled!)
  if (policy.domains.g2_followup) {
    const cutoffMs = nowMs - PROACTIVE_FRESH_STUDENT_EVENT_DAYS * 86_400_000;
    const byStudent = new Map<string, { eventIds: string[]; summaries: string[]; latestDate: string }>();

    for (const ev of params.studentEvents) {
      const obsMs = ev.observed_on
        ? parseIsoDateMs(ev.observed_on, 12)
        : (ev.recorded_at || ev.updated_at)
          ? Date.parse(String(ev.recorded_at || ev.updated_at))
          : null;
      if (obsMs === null || !Number.isFinite(obsMs) || obsMs < cutoffMs) {
        staleStudentEventsOmitted += 1;
        continue;
      }
      const labels = Array.isArray(ev.student_labels) ? ev.student_labels.map((s) => String(s).trim()).filter(Boolean) : [];
      const summary = sanitizeSensitiveLabeling(String(ev.summary || ev.topic || "")).slice(0, 100);
      if (!summary || labels.length === 0) continue;
      for (const stu of labels.slice(0, 3)) {
        const cur = byStudent.get(stu) || { eventIds: [], summaries: [], latestDate: "" };
        cur.eventIds.push(String(ev.event_id));
        if (cur.summaries.length < 3) cur.summaries.push(summary);
        const dateStr = String(ev.observed_on || ev.recorded_at || ev.updated_at || "").slice(0, 10);
        if (dateStr > cur.latestDate) cur.latestDate = dateStr;
        byStudent.set(stu, cur);
      }
    }

    for (const [stuName, info] of Array.from(byStudent.entries()).slice(0, 6)) {
      const topicKey = `student_recent:${stableProactiveHash(stuName).slice(0, 10)}`;
      const evIds = Array.from(new Set(info.eventIds)).sort();
      freshItems.push({
        id: evIds[0] || topicKey,
        kind: "student_event",
        topic_key: topicKey,
        domain: "g2_followup",
        title: `近7天学生记录 · ${stuName}`,
        summary: info.summaries.join("；").slice(0, 150),
        time_hint: `最近记录 ${info.latestDate || bj.isoDate}（共${evIds.length}条）`,
        entity_keys: [stuName],
        evidence_ids: evIds.slice(0, 6),
        // Fingerprint depends strictly on actual fresh event IDs — NEVER on calendar date!
        evidence_fingerprint: stableProactiveHash(`${stuName}|${evIds.join(",")}`),
        observed_or_updated_at: info.latestDate || bj.isoDate,
      });
    }

    // 6.5 M94 Fresh Longitudinal Trend Signals (real multi-exam silent slip or rising star within 7 days)
    for (const ts of (params.trendSignals || []).slice(0, 4)) {
      const obsMs = parseIsoDateMs(ts.latest_date, 12);
      if (obsMs !== null && obsMs < cutoffMs) continue;
      const topicKey = `trend_${ts.kind}:${stableProactiveHash(ts.student_name).slice(0, 10)}`;
      if (closedCaseKeys.has(topicKey)) continue;
      freshItems.push({
        id: `${topicKey}:${ts.latest_date}`,
        kind: "trend_signal",
        topic_key: topicKey,
        domain: "g2_followup",
        title:
          ts.kind === "silent_slip"
            ? `成绩隐形滑坡预警 · ${ts.student_name}`
            : `近期进步黑马 · ${ts.student_name}`,
        summary: sanitizeSensitiveLabeling(ts.summary).slice(0, 140),
        time_hint: `最新测验 ${ts.latest_date}（${ts.delta_pct >= 0 ? `+${ts.delta_pct}%` : `${ts.delta_pct}%`}）`,
        entity_keys: [ts.student_name, ...(ts.class_name ? [ts.class_name] : [])],
        evidence_ids: [`trend:${ts.student_name}:${ts.latest_date}`],
        evidence_fingerprint: stableProactiveHash(
          `${ts.kind}|${ts.student_name}|${ts.latest_date}|${ts.delta_pct}|${ts.recent_avg}`,
        ),
        observed_or_updated_at: ts.latest_date,
      });
    }
  }

  const novelItems = freshItems.filter((item) => !isItemCooledOrMuted(item, state, nowMs).suppressed);

  const recentNotifications = params.recentReminders.slice(0, 15).map((r) => ({
    reminder_id: String(r.reminder_id || ""),
    title: String(r.title || "").slice(0, 90),
    created_at: String(r.created_at || ""),
    acknowledged: Boolean(r.acknowledged_at),
    dedupe_key: String(r.dedupe_key || ""),
  }));

  const activeCooldownTopics = Object.values(state.topic_cooldowns)
    .filter((c) => {
      const coolTs = Date.parse(c.cooldown_until) || 0;
      const muteTs = c.muted_until ? Date.parse(c.muted_until) || 0 : 0;
      return coolTs > nowMs || muteTs > nowMs;
    })
    .slice(0, 15)
    .map((c) => ({
      topic_key: c.topic_key,
      last_title: c.last_title,
      last_notified_at: c.last_notified_at,
      cooldown_until: c.cooldown_until,
      muted_until: c.muted_until,
    }));

  return {
    beijing_time: `${bj.isoDate} 周${bj.weekday} ${String(bj.hour).padStart(2, "0")}:${String(bj.minute).padStart(2, "0")}`,
    iso_date: bj.isoDate,
    weekday: bj.weekday,
    is_weekend: bj.isWeekend,
    is_quiet_hours: bj.isQuietHours,
    fresh_items: freshItems,
    stale_student_events_omitted: staleStudentEventsOmitted,
    stale_tasks_omitted: staleTasksOmitted,
    recent_notifications_14d: recentNotifications,
    active_cooldown_topics: activeCooldownTopics,
    muted_entities: state.muted_entities,
    teacher_rules: state.teacher_rules,
    has_novel_uncooled_signal: novelItems.length > 0,
    novel_items: novelItems,
  };
}

export function parseAgentProactiveDecision(rawText: string): AgentProactiveDecision {
  const cleaned = String(rawText || "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/u);
  if (!match) {
    return { decision: "stay_silent", reason: "invalid_llm_output_stay_silent", notification: null };
  }
  try {
    const obj = JSON.parse(match[0]) as Record<string, unknown>;
    const decision = obj.decision === "notify" ? "notify" : "stay_silent";
    const reason = String(obj.reason || (decision === "stay_silent" ? "无需打扰" : "有新变化值得提醒")).slice(0, 180);
    if (decision !== "notify" || !obj.notification || typeof obj.notification !== "object") {
      return { decision: "stay_silent", reason, notification: null };
    }
    const n = obj.notification as Record<string, unknown>;
    const title = sanitizeSensitiveLabeling(String(n.title || "").trim()).slice(0, 60);
    const body = sanitizeSensitiveLabeling(String(n.body || "").trim()).slice(0, 180);
    const topicKey = String(n.topic_key || "").trim().slice(0, 120);
    if (!title || !body || !topicKey) {
      return { decision: "stay_silent", reason: "incomplete_notification_payload", notification: null };
    }
    const rawDomain = String(n.domain || "g3_admin");
    const domain: ProactiveDomain =
      rawDomain === "safety" ||
      rawDomain === "g1_prep" ||
      rawDomain === "g2_followup" ||
      rawDomain === "g3_admin" ||
      rawDomain === "g4_reflection" ||
      rawDomain === "g5_parent"
        ? rawDomain
        : "g3_admin";
    const rawCooldown = Number(n.cooldown_days);
    const cooldownDays = Number.isFinite(rawCooldown)
      ? Math.max(1, Math.min(30, Math.round(rawCooldown)))
      : PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS;

    return {
      decision: "notify",
      reason,
      notification: {
        topic_key: topicKey,
        domain,
        title,
        body,
        question: sanitizeSensitiveLabeling(String(n.question || "现在处理这件事吗？").trim()).slice(0, 72),
        why_now: String(n.why_now || reason).trim().slice(0, 120),
        entity_keys: Array.isArray(n.entity_keys)
          ? n.entity_keys.map((x) => String(x).trim()).filter(Boolean).slice(0, 6)
          : [],
        evidence_ids: Array.isArray(n.evidence_ids)
          ? n.evidence_ids.map((x) => String(x).trim()).filter(Boolean).slice(0, 8)
          : [],
        cooldown_days: cooldownDays,
        task_id: typeof n.task_id === "string" && n.task_id.trim() ? n.task_id.trim() : null,
      },
    };
  } catch {
    return { decision: "stay_silent", reason: "json_parse_failed_stay_silent", notification: null };
  }
}

/**
 * Hard Anti-Spam Safety Net UNDER the Agent's decision.
 * Never generates notifications itself — only blocks duplicates, quiet-hour buzzes,
 * muted topics/students, and excessive daily frequency.
 */
export function evaluateProactiveSafetyNet(params: {
  decision: AgentProactiveDecision;
  state: ProactiveAgentState;
  snapshot: ProactiveFactSnapshot;
  bj: BeijingTimeParts;
  policy: ProactivePolicyLike;
  forceBypassQuiet?: boolean;
}): SafetyNetVerdict {
  const { decision, state, snapshot, bj, policy } = params;
  if (decision.decision !== "notify" || !decision.notification) {
    return {
      allow: false,
      blockReason: "agent_chose_stay_silent",
      dedupeKey: null,
      evidenceFingerprint: null,
      cooldownDays: PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS,
      isSafety: false,
    };
  }

  const notif = decision.notification;
  const isSafety = notif.domain === "safety";

  // 1. Safety / anti-labeling / zero-external-send gate
  const safety = evaluateL4SafetyGate({
    text: `${notif.title} ${notif.body}`,
    audience: notif.domain === "g5_parent" ? "parent" : "teacher_internal",
    externalSend: false,
    teacherConfirmed: false,
  });
  if (safety.decision === "veto") {
    return {
      allow: false,
      blockReason: `safety_veto:${safety.reasonCodes.join(",")}`,
      dedupeKey: null,
      evidenceFingerprint: null,
      cooldownDays: notif.cooldown_days,
      isSafety,
    };
  }

  // 2. Quiet hours & weekend enforcement (21:30–07:30 CST & Sat/Sun)
  const allowWeekend = state.teacher_rules.some((r) => /周末也要提醒|周末可以提醒/u.test(r));
  if (!params.forceBypassQuiet) {
    const quietCheck = isProactiveQuietWindow(bj, {
      quietHoursEnabled: policy.quietHoursEnabled,
      allowWeekend,
      isSafety,
    });
    if (quietCheck.quiet) {
      return {
        allow: false,
        blockReason: quietCheck.reason,
        dedupeKey: null,
        evidenceFingerprint: null,
        cooldownDays: notif.cooldown_days,
        isSafety,
      };
    }
  }

  // 3. Daily frequency cap & minimum interval (non-safety)
  if (!isSafety) {
    if (state.daily_date === bj.isoDate && state.notified_today_count >= PROACTIVE_DAILY_MAX_NOTIFICATIONS) {
      return {
        allow: false,
        blockReason: "daily_notification_cap_reached",
        dedupeKey: null,
        evidenceFingerprint: null,
        cooldownDays: notif.cooldown_days,
        isSafety,
      };
    }
    if (state.last_notified_at) {
      const lastMs = Date.parse(state.last_notified_at);
      if (Number.isFinite(lastMs) && bj.nowMs - lastMs < PROACTIVE_MIN_INTERVAL_MS) {
        return {
          allow: false,
          blockReason: "min_interval_4h_not_elapsed",
          dedupeKey: null,
          evidenceFingerprint: null,
          cooldownDays: notif.cooldown_days,
          isSafety,
        };
      }
    }
  }

  // 4. Match against real snapshot evidence so Agent cannot hallucinate or recycle stale records
  const matchedSnapItems = snapshot.fresh_items.filter(
    (item) =>
      item.topic_key === notif.topic_key ||
      notif.evidence_ids.some((eid) => item.id === eid || item.evidence_ids.includes(eid)),
  );
  if (matchedSnapItems.length === 0 && !isSafety) {
    return {
      allow: false,
      blockReason: "no_verified_fresh_evidence_in_snapshot",
      dedupeKey: null,
      evidenceFingerprint: null,
      cooldownDays: notif.cooldown_days,
      isSafety,
    };
  }

  // Merge entity keys from matched snapshot items so renaming entities cannot bypass mutes/cooldowns
  const mergedEntities = Array.from(
    new Set([
      ...notif.entity_keys,
      ...matchedSnapItems.flatMap((i) => i.entity_keys),
    ]),
  ).filter(Boolean);

  // 5. Teacher muted entities / topics check
  const mutedHit = isEntityMutedByRules(
    [notif.topic_key, notif.title, notif.body, ...mergedEntities],
    state.muted_entities,
    bj.nowMs,
  );
  if (mutedHit && !isSafety) {
    return {
      allow: false,
      blockReason: `muted_by_teacher:${mutedHit.target}`,
      dedupeKey: null,
      evidenceFingerprint: null,
      cooldownDays: notif.cooldown_days,
      isSafety,
    };
  }

  // Compute immutable evidence fingerprint (ZERO calendar-date component; single item reuses exact fingerprint!)
  const evidenceFingerprint =
    matchedSnapItems.length === 1
      ? matchedSnapItems[0].evidence_fingerprint
      : matchedSnapItems.length > 1
        ? stableProactiveHash(
            matchedSnapItems
              .map((i) => i.evidence_fingerprint)
              .sort()
              .join("|"),
          )
        : stableProactiveHash(`${notif.topic_key}|${notif.evidence_ids.sort().join(",")}`);

  // 6. Topic cooldown & ignore-mute check
  const priorTopic = state.topic_cooldowns[notif.topic_key];
  if (priorTopic && !isSafety) {
    const sameEvidence = priorTopic.evidence_fingerprint === evidenceFingerprint;
    const mutedTs = priorTopic.muted_until ? Date.parse(priorTopic.muted_until) : 0;
    if (Number.isFinite(mutedTs) && mutedTs > bj.nowMs && sameEvidence) {
      return {
        allow: false,
        blockReason: "topic_muted_after_dismiss_or_ignores",
        dedupeKey: null,
        evidenceFingerprint,
        cooldownDays: notif.cooldown_days,
        isSafety,
      };
    }
    const coolTs = Date.parse(priorTopic.cooldown_until);
    if (Number.isFinite(coolTs) && coolTs > bj.nowMs && sameEvidence) {
      return {
        allow: false,
        blockReason: "topic_in_cooldown_no_new_evidence",
        dedupeKey: null,
        evidenceFingerprint,
        cooldownDays: notif.cooldown_days,
        isSafety,
      };
    }
  }

  // 7. Entity-level & domain-fatigue cooldown check (prevents nagging the same few students or fatigued domains!)
  if (!isSafety) {
    const domFatigue = state.domain_fatigue?.[notif.domain];
    if (domFatigue?.muted_until) {
      const domMuteTs = Date.parse(domFatigue.muted_until);
      if (Number.isFinite(domMuteTs) && domMuteTs > bj.nowMs) {
        return {
          allow: false,
          blockReason: `domain_fatigue_cooldown:${notif.domain}`,
          dedupeKey: null,
          evidenceFingerprint,
          cooldownDays: notif.cooldown_days,
          isSafety,
        };
      }
    }
    for (const rawEntity of mergedEntities) {
      const ek = normalizeEntityKey(rawEntity);
      if (!ek) continue;
      const entEntry = state.entity_cooldowns[ek];
      if (!entEntry) continue;
      if (entEntry.dismissed_at) {
        const dismissedTs = Date.parse(entEntry.dismissed_at);
        if (
          Number.isFinite(dismissedTs) &&
          bj.nowMs - dismissedTs < PROACTIVE_DISMISS_ENTITY_HARD_QUIET_DAYS * 86_400_000
        ) {
          return {
            allow: false,
            blockReason: `entity_dismiss_hard_quiet:${rawEntity}`,
            dedupeKey: null,
            evidenceFingerprint,
            cooldownDays: notif.cooldown_days,
            isSafety,
          };
        }
      }
      if (entEntry.last_notified_at) {
        const lastNotifTs = Date.parse(entEntry.last_notified_at);
        if (
          Number.isFinite(lastNotifTs) &&
          bj.nowMs - lastNotifTs >= 0 &&
          bj.nowMs - lastNotifTs < PROACTIVE_ENTITY_SAME_DAY_SPACING_HOURS * 3_600_000
        ) {
          return {
            allow: false,
            blockReason: `entity_same_day_spacing:${rawEntity}`,
            dedupeKey: null,
            evidenceFingerprint,
            cooldownDays: notif.cooldown_days,
            isSafety,
          };
        }
      }
      const sameEvidence = entEntry.evidence_fingerprint === evidenceFingerprint;
      const mutedTs = entEntry.muted_until ? Date.parse(entEntry.muted_until) : 0;
      if (Number.isFinite(mutedTs) && mutedTs > bj.nowMs && sameEvidence) {
        return {
          allow: false,
          blockReason: `entity_muted:${rawEntity}`,
          dedupeKey: null,
          evidenceFingerprint,
          cooldownDays: notif.cooldown_days,
          isSafety,
        };
      }
      const coolTs = Date.parse(entEntry.cooldown_until);
      if (Number.isFinite(coolTs) && coolTs > bj.nowMs && sameEvidence) {
        return {
          allow: false,
          blockReason: `entity_in_cooldown:${rawEntity}`,
          dedupeKey: null,
          evidenceFingerprint,
          cooldownDays: notif.cooldown_days,
          isSafety,
        };
      }
    }
  }

  // Dedupe key is bound strictly to (topic_key + evidenceFingerprint) — NEVER bj.isoDate!
  const dedupeKey = `agent-proactive:${stableProactiveHash(`${notif.topic_key}|${evidenceFingerprint}`)}`;

  return {
    allow: true,
    blockReason: null,
    dedupeKey,
    evidenceFingerprint,
    cooldownDays: Math.max(1, Math.min(30, notif.cooldown_days || PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS)),
    isSafety,
  };
}

async function callProactiveAgentLlm(
  cloudCfg: ProactiveLlmConfig,
  prompt: string,
  timeoutMs = 22_000,
): Promise<{ ok: boolean; text: string }> {
  const models =
    cloudCfg.modelId === "group/coding-free" && cloudCfg.fallbackModelId && cloudCfg.fallbackModelId !== cloudCfg.modelId
      ? [cloudCfg.fallbackModelId, cloudCfg.modelId]
      : [
          cloudCfg.modelId,
          ...(cloudCfg.fallbackModelId && cloudCfg.fallbackModelId !== cloudCfg.modelId
            ? [cloudCfg.fallbackModelId]
            : []),
        ];

  for (const model of models) {
    try {
      const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/g, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "EduPi-Proactive-Agent/1.0",
          Authorization: `Bearer ${cloudCfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "你是老师身边的靠谱教学搭档「小派」。你自主决定此刻是否值得打扰老师。默认保持安静（stay_silent），只在有真正新增且不提醒会误事的变化时才通知。只输出合法 JSON。",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0.2,
          max_tokens: 550,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) continue;
      const parsed = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = parsed.choices?.[0]?.message?.content?.trim() || "";
      if (content) return { ok: true, text: content };
    } catch {
      // Try next fallback model; if all fail, caller stays silent!
    }
  }
  return { ok: false, text: "" };
}

export function buildProactiveAgentPrompt(snapshot: ProactiveFactSnapshot, temperatureThreshold: number): string {
  const restraintHint =
    temperatureThreshold >= 0.7
      ? "老师偏爱极简安静：除非非常紧迫或刚出现重要新变化，否则一律保持安静。"
      : temperatureThreshold <= 0.35
        ? "老师允许适度提醒，但依然严禁重复提醒旧事或同一批学生。"
        : "老师偏爱克制、有分寸的提醒：宁缺毋滥，没有真正新变化就保持安静。";

  const payload = {
    beijing_time: snapshot.beijing_time,
    restraint: restraintHint,
    teacher_rules: snapshot.teacher_rules,
    muted_entities: snapshot.muted_entities.map((m) => `${m.target}（${m.reason}）`),
    recent_notifications_14d: snapshot.recent_notifications_14d.slice(0, 10),
    active_cooldowns: snapshot.active_cooldown_topics.slice(0, 10),
    fresh_uncooled_candidates: snapshot.novel_items.slice(0, 8).map((item) => ({
      topic_key: item.topic_key,
      kind: item.kind,
      domain: item.domain,
      title: item.title,
      summary: item.summary,
      time_hint: item.time_hint,
      entity_keys: item.entity_keys,
      evidence_ids: item.evidence_ids,
      task_id: item.task_id || null,
    })),
    omitted_stale_counts: {
      stale_student_events_over_7d: snapshot.stale_student_events_omitted,
      stale_tasks: snapshot.stale_tasks_omitted,
    },
  };

  return [
    `现在是北京时间 ${snapshot.beijing_time}。请作为小派自主决定：此刻是否需要向老师手机发 1 条主动推送提醒？`,
    `【核心铁律】`,
    `1. 默认选择 "stay_silent"！90% 以上的巡检都应该保持安静。绝不要为了显得勤快而找话说。`,
    `2. 严禁炒冷饭、严禁反复提示同一批少数学生！如果某个学生/任务在 recent_notifications_14d 或 active_cooldowns 里最近提过、或者没有任何真正紧迫的新动作，必须选 "stay_silent"。`,
    `3. 严禁违反 teacher_rules 或触碰 muted_entities。`,
    `4. 只有当 fresh_uncooled_candidates 里确实存在「真正新增、此刻不说老师可能会错过窗口或吃亏」的事项时，才选 "notify"，且一次最多只选最值得的 1 条。`,
    `5. 如果选择 "notify"：title ≤ 16 字直奔主题；body 18–48 字像办公室同事顺口说一句，不准用「维度/信号/机制/闭环/赋能」等黑话；严禁给学生贴负面标签或宣称已发给家长；cooldown_days 合理设在 3–14 天。`,
    `【当前工作区实时事实快照】`,
    JSON.stringify(payload, null, 2),
    `严格只输出以下 JSON：`,
    `{"decision":"stay_silent"|"notify","reason":"一句话说明判断理由","notification":null|{"topic_key":"原样使用快照中的topic_key","domain":"safety|g1_prep|g2_followup|g3_admin|g5_parent","title":"16字内","body":"18-48字同事口吻","question":"8-18字顺口问句","why_now":"为何此刻值得说","entity_keys":["相关学生或对象"],"evidence_ids":["真实evidence_id"],"cooldown_days":7,"task_id":null}}`,
  ].join("\n\n");
}

/**
 * Full Cloud Agent-Driven Proactive Check-in Loop.
 * Replaces deterministic spam scoring: collects fresh delta facts, asks the LLM Agent
 * whether to stay silent (default) or send one high-signal nudge, validates through
 * anti-spam safety net, and delivers at most ONE deduplicated APNs notification.
 */
export async function runAgentProactiveCheckinForWorkspace(params: {
  adminDb: AdminDb;
  workspaceId: string;
  cloudCfg: ProactiveLlmConfig | null;
  policy: ProactivePolicyLike;
  forceEvaluate?: boolean;
  sendPushFn?: (title: string, body: string, data?: Record<string, unknown>) => Promise<number>;
  nowMs?: number;
}) {
  const { adminDb, workspaceId, cloudCfg, policy } = params;
  const nowMs = params.nowMs ?? Date.now();
  const bj = getProactiveBeijingParts(nowMs);
  const state = await readProactiveAgentState(adminDb, workspaceId, nowMs);

  // Sync ignored streaks from recent unacknowledged agent reminders (> 24h old, never opened)
  const fourteenDaysAgoIso = new Date(nowMs - 14 * 86_400_000).toISOString();
  const [
    tasksRes,
    inputsRes,
    eventsRes,
    inboxRes,
    remindersRes,
    workCasesRes,
    memoriesRes,
    subState,
    studentsRes,
    zhixueRes,
    tempOverridesState,
  ] = await Promise.all([
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("stage", "done")
      .limit(50),
    adminDb
      .from("education_inputs")
      .select("input_id,input_kind,payload")
      .eq("workspace_id", workspaceId)
      .in("input_kind", ["timetable", "calendar"])
      .is("deleted_at", null)
      .limit(80),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_labels,topic,summary,observed_on,recorded_at,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(40),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id,source_kind,title,summary,due_date,due_time,status,created_at,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("reminder_notifications")
      .select("reminder_id,title,created_at,acknowledged_at,dedupe_key")
      .eq("workspace_id", workspaceId)
      .gte("created_at", fourteenDaysAgoIso)
      .order("created_at", { ascending: false })
      .limit(25),
    adminDb
      .from("work_cases")
      .select("work_case_id,current_state,work_case")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .like("work_case_id", "l4-opp-%")
      .limit(80),
    adminDb
      .from("memories")
      .select("content")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .limit(50),
    loadSubconsciousState(adminDb, workspaceId),
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(200),
    adminDb
      .from("zhixue_snapshots")
      .select("snapshot_key,class_name,subject_name,month,synced_at,students_json,weak_points_json")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false })
      .limit(6),
    loadTempScheduleOverridesFromDb(adminDb, workspaceId, nowMs),
  ]);

  const recentReminders = Array.isArray(remindersRes.data) ? remindersRes.data : [];
  const safetySignals = subState.signals.filter((s) => s.signal_type === "safety_alert");
  const memoriesText = (Array.isArray(memoriesRes.data) ? memoriesRes.data : [])
    .map((m: { content?: string }) => String(m.content || ""))
    .join("\n");

  // Auto-mute topics whose previous reminder went unacknowledged for > 24h twice
  for (const tc of Object.values(state.topic_cooldowns)) {
    const matchingUnacked = recentReminders.filter(
      (r: { dedupe_key?: string; acknowledged_at?: string | null; created_at?: string }) =>
        !r.acknowledged_at &&
        String(r.dedupe_key || "").startsWith("agent-proactive:") &&
        tc.last_title &&
        String((r as { title?: string }).title || "").includes(tc.last_title.slice(0, 12)) &&
        nowMs - (Date.parse(String(r.created_at || "")) || nowMs) >= 24 * 3_600_000,
    );
    if (matchingUnacked.length >= 2 && !tc.muted_until) {
      tc.ignored_streak = Math.max(tc.ignored_streak, matchingUnacked.length);
      tc.muted_until = new Date(nowMs + PROACTIVE_DISMISS_MUTE_DAYS * 86_400_000).toISOString();
    }
  }

  const trendSignals = extractFreshProactiveTrendSignals(
    computeClassLongitudinalTrends({
      students: Array.isArray(studentsRes.data) ? studentsRes.data : [],
      zhixueSnapshots: Array.isArray(zhixueRes.data) ? zhixueRes.data : [],
      events: Array.isArray(eventsRes.data) ? eventsRes.data : [],
      nowMs,
    }),
    nowMs,
    PROACTIVE_FRESH_STUDENT_EVENT_DAYS,
  );

  const snapshot = buildProactiveFactSnapshot({
    nowMs,
    state,
    policy,
    tasks: Array.isArray(tasksRes.data) ? tasksRes.data : [],
    educationInputs: Array.isArray(inputsRes.data) ? inputsRes.data : [],
    studentEvents: Array.isArray(eventsRes.data) ? eventsRes.data : [],
    inboxSignals: Array.isArray(inboxRes.data) ? inboxRes.data : [],
    safetySignals,
    recentReminders,
    workCases: Array.isArray(workCasesRes.data) ? workCasesRes.data : [],
    trendSignals,
    memoriesText,
    tempScheduleOverrides: tempOverridesState.overrides,
  });

  const appendDecisionLog = (entry: ProactiveDecisionLogEntry) => {
    state.last_checkin_at = bj.nowIso;
    state.recent_decisions = appendCollapsedDecisionLog(state.recent_decisions, entry, 20);
  };

  // Fast-path #1: Quiet hours / weekend (unless there's a live safety alert or explicit manual test)
  const hasSafetyItem = snapshot.novel_items.some((i) => i.kind === "safety");
  const allowWeekend = state.teacher_rules.some((r) => /周末也要提醒|周末可以提醒/u.test(r));
  const quietWindow = isProactiveQuietWindow(bj, {
    quietHoursEnabled: policy.quietHoursEnabled,
    allowWeekend,
    isSafety: hasSafetyItem,
  });
  if (quietWindow.quiet && !params.forceEvaluate) {
    appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: quietWindow.reason || "quiet_window" });
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      reason: quietWindow.reason,
      evaluated: snapshot.fresh_items.length,
      novel_candidates: snapshot.novel_items.length,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      model_called: false,
      opportunities: [],
    };
  }

  // Fast-path #2: Nothing genuinely new & uncooled -> 0 LLM calls, 0 pushes!
  if (!snapshot.has_novel_uncooled_signal) {
    appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: "no_novel_uncooled_signals" });
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      reason: "no_novel_uncooled_signals",
      evaluated: snapshot.fresh_items.length,
      novel_candidates: 0,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      model_called: false,
      opportunities: [],
    };
  }

  // Fast-path #3: Daily cap or 4h interval already reached (and no safety item)
  if (!hasSafetyItem && !params.forceEvaluate) {
    if (state.daily_date === bj.isoDate && state.notified_today_count >= PROACTIVE_DAILY_MAX_NOTIFICATIONS) {
      appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: "daily_cap_reached" });
      await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
      return {
        workspace_id: workspaceId,
        mode: "agent_proactive_v1",
        decision: "stay_silent" as const,
        reason: "daily_cap_reached",
        evaluated: snapshot.fresh_items.length,
        novel_candidates: snapshot.novel_items.length,
        surfaced: 0,
        created_reminders: 0,
        prep_draft_created: false,
        pushed_devices: 0,
        model_called: false,
        opportunities: [],
      };
    }
    if (state.last_notified_at && bj.nowMs - Date.parse(state.last_notified_at) < PROACTIVE_MIN_INTERVAL_MS) {
      appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: "min_interval_4h_active" });
      await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
      return {
        workspace_id: workspaceId,
        mode: "agent_proactive_v1",
        decision: "stay_silent" as const,
        reason: "min_interval_4h_active",
        evaluated: snapshot.fresh_items.length,
        novel_candidates: snapshot.novel_items.length,
        surfaced: 0,
        created_reminders: 0,
        prep_draft_created: false,
        pushed_devices: 0,
        model_called: false,
        opportunities: [],
      };
    }
  }

  // Fast-path #4: No LLM or budget exhausted -> STAY SILENT (NEVER fall back to hardcoded spam!)
  const remainingBudget = Math.max(0, policy.dailyModelBudget - policy.usedModelCallsToday);
  if (!cloudCfg || !cloudCfg.apiKey || remainingBudget <= 0) {
    appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: "llm_unavailable_or_budget_exhausted" });
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      reason: "llm_unavailable_or_budget_exhausted",
      evaluated: snapshot.fresh_items.length,
      novel_candidates: snapshot.novel_items.length,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      model_called: false,
      opportunities: [],
    };
  }

  // Ask the LLM Agent directly whether it wants to notify or stay silent!
  const prompt = buildProactiveAgentPrompt(snapshot, policy.temperatureThreshold);
  const llmRes = await callProactiveAgentLlm(cloudCfg, prompt);
  policy.usedModelCallsToday += 1;

  if (!llmRes.ok) {
    appendDecisionLog({ at: bj.nowIso, decision: "stay_silent", reason: "llm_call_failed_stay_silent" });
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      reason: "llm_call_failed_stay_silent",
      evaluated: snapshot.fresh_items.length,
      novel_candidates: snapshot.novel_items.length,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      model_called: true,
      opportunities: [],
    };
  }

  const decision = parseAgentProactiveDecision(llmRes.text);
  const verdict = evaluateProactiveSafetyNet({
    decision,
    state,
    snapshot,
    bj,
    policy,
    forceBypassQuiet: params.forceEvaluate === true,
  });

  if (!verdict.allow || !decision.notification || !verdict.dedupeKey || !verdict.evidenceFingerprint) {
    const isGuardBlock = decision.decision === "notify";
    appendDecisionLog({
      at: bj.nowIso,
      decision: isGuardBlock ? "blocked_by_guardrail" : "stay_silent",
      topic_key: decision.notification?.topic_key || null,
      title: decision.notification?.title || null,
      reason: isGuardBlock ? `${verdict.blockReason || "blocked"} (${decision.reason})` : decision.reason,
    });
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      reason: isGuardBlock ? verdict.blockReason : decision.reason,
      evaluated: snapshot.fresh_items.length,
      novel_candidates: snapshot.novel_items.length,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      model_called: true,
      opportunities: [],
    };
  }

  // Agent decided to notify & passed every anti-spam guardrail!
  const notif = decision.notification;
  const workCaseId = `l4-opp-${stableProactiveHash(notif.topic_key)}`;
  const reminderId = `rem-ag-${stableProactiveHash(verdict.dedupeKey).slice(0, 12)}`;
  const matchedSnap = snapshot.fresh_items.find((i) => i.topic_key === notif.topic_key);
  const mergedEntities = Array.from(
    new Set([...notif.entity_keys, ...(matchedSnap?.entity_keys || [])]),
  ).filter(Boolean);

  // Persist work_case for Mobile Home / Cockpit display (no synthetic 2h next_wakeup_at spam!)
  const oppRecord = {
    work_case_id: workCaseId,
    case_key: notif.topic_key,
    domain: notif.domain,
    deliverable_type: null,
    output_format: "markdown",
    needs_style_interview: false,
    file_card: null,
    title: notif.title,
    summary: notif.body,
    partner_summary: notif.body,
    question: notif.question,
    action: verdict.isSafety ? "escalate" : "ask",
    state: verdict.isSafety ? "escalated" : "ask",
    priority: {
      urgency: verdict.isSafety ? 100 : 75,
      impact: 70,
      evidenceQuality: Math.min(100, Math.max(40, notif.evidence_ids.length * 30)),
      risk: verdict.isSafety ? 100 : 65,
      interruptionCost: 15,
      computeCost: 10,
      score: verdict.isSafety ? 96 : 74,
    },
    llm_urgency: verdict.isSafety ? 100 : 78,
    llm_reason: notif.why_now || decision.reason,
    evidence_ids: notif.evidence_ids,
    student_names: mergedEntities.filter((e) => !e.startsWith("task-") && !e.startsWith("sig-")),
    artifact_id: null,
    task_id: notif.task_id || matchedSnap?.task_id || null,
    next_wakeup_at: null,
    snooze_until: null,
    fingerprint: `sha256:${verdict.evidenceFingerprint}`,
    requires_teacher_review: true,
    external_send: false,
    updated_at: bj.nowIso,
  };

  await adminDb.from("work_cases").upsert(
    {
      workspace_id: workspaceId,
      work_case_id: workCaseId,
      task_id: oppRecord.task_id,
      current_state: oppRecord.state,
      revision: 1,
      work_case: oppRecord,
      external_send: false,
      deleted_at: null,
      updated_at: bj.nowIso,
    },
    { onConflict: "workspace_id,work_case_id" },
  );

  // Insert deduplicated reminder notification (immutable fingerprint key — NEVER daily-date rollover!)
  // M121: Embed clear "【此刻提醒】" timing rationale so the teacher immediately sees why this nudge mattered now.
  const enrichedBody = formatProactiveReminderBody(notif.body, notif.why_now || decision.reason);
  const { data: insRem } = await adminDb
    .from("reminder_notifications")
    .upsert(
      {
        workspace_id: workspaceId,
        reminder_id: reminderId,
        task_id: oppRecord.task_id,
        title: notif.title.slice(0, 180),
        body: enrichedBody,
        due_at: null, // Immediate Agent push — never re-triggered by due_reminders cron!
        dedupe_key: verdict.dedupeKey,
      },
      { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
    )
    .select("reminder_id")
    .maybeSingle();

  let createdReminders = 0;
  let pushedDevices = 0;
  if (insRem?.reminder_id) {
    createdReminders = 1;
    if (params.sendPushFn) {
      pushedDevices = await params.sendPushFn(notif.title, notif.body, {
        source: "edupi_agent_proactive",
        work_case_id: workCaseId,
        reminder_id: reminderId,
        topic_key: notif.topic_key,
      });
      if (pushedDevices > 0) {
        await adminDb
          .from("reminder_notifications")
          .update({ delivered_at: bj.nowIso })
          .eq("workspace_id", workspaceId)
          .eq("reminder_id", reminderId);
      }
    }
  }

  // Record cooldowns at BOTH topic level and entity level so neither re-fires without brand-new evidence
  const topicCooldownUntil = new Date(nowMs + verdict.cooldownDays * 86_400_000).toISOString();
  const entityCooldownUntil = new Date(
    nowMs + Math.min(verdict.cooldownDays, PROACTIVE_DEFAULT_ENTITY_COOLDOWN_DAYS) * 86_400_000,
  ).toISOString();

  state.topic_cooldowns[notif.topic_key] = {
    topic_key: notif.topic_key,
    entity_keys: mergedEntities,
    evidence_fingerprint: verdict.evidenceFingerprint,
    last_notified_at: bj.nowIso,
    cooldown_until: topicCooldownUntil,
    ignored_streak: 0,
    muted_until: null,
    last_title: notif.title,
    work_case_id: workCaseId,
    reminder_id: reminderId,
    dedupe_key: verdict.dedupeKey,
    domain: notif.domain,
  };
  for (const rawEntity of mergedEntities) {
    const ek = normalizeEntityKey(rawEntity);
    if (!ek) continue;
    const prevEnt = state.entity_cooldowns[ek];
    state.entity_cooldowns[ek] = {
      entity_key: rawEntity,
      evidence_fingerprint: verdict.evidenceFingerprint,
      last_notified_at: bj.nowIso,
      cooldown_until: entityCooldownUntil,
      muted_until: null,
      dismissed_at: prevEnt?.dismissed_at || null,
    };
  }
  state.last_notified_at = bj.nowIso;
  state.daily_date = bj.isoDate;
  state.notified_today_count = (state.daily_date === bj.isoDate ? state.notified_today_count : 0) + 1;
  appendDecisionLog({
    at: bj.nowIso,
    decision: "notify",
    topic_key: notif.topic_key,
    title: notif.title,
    reason: notif.why_now || decision.reason,
  });
  await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);

  return {
    workspace_id: workspaceId,
    mode: "agent_proactive_v1",
    decision: "notify" as const,
    reason: notif.why_now || decision.reason,
    evaluated: snapshot.fresh_items.length,
    novel_candidates: snapshot.novel_items.length,
    surfaced: 1,
    created_reminders: createdReminders,
    prep_draft_created: false,
    pushed_devices: pushedDevices,
    model_called: true,
    opportunities: [oppRecord],
  };
}

/**
 * Updates proactive state when the teacher acknowledges, dismisses, accepts, or snoozes
 * a notification or work_case, ensuring closed items NEVER resurface.
 */
export async function recordProactiveFeedbackOutcome(params: {
  adminDb: AdminDb;
  workspaceId: string;
  topicKey?: string | null;
  workCaseId?: string | null;
  reminderId?: string | null;
  dedupeKey?: string | null;
  title?: string | null;
  domain?: ProactiveDomain | null;
  entityKeys?: string[];
  outcome: "acknowledged" | "dismissed" | "accepted" | "resolved" | "snoozed";
  snoozeHours?: number;
  nowMs?: number;
}): Promise<{ matchedTopicKey: string | null; matchedWorkCaseId: string | null; domainMuted: boolean }> {
  const { adminDb, workspaceId, outcome } = params;
  const nowMs = params.nowMs ?? Date.now();
  const bj = getProactiveBeijingParts(nowMs);
  const state = await readProactiveAgentState(adminDb, workspaceId, nowMs);

  const normalizedTitle = String(params.title || "").trim();
  const matchedKey =
    (params.topicKey && state.topic_cooldowns[params.topicKey] ? params.topicKey : null) ||
    (params.workCaseId
      ? Object.keys(state.topic_cooldowns).find((k) => state.topic_cooldowns[k]?.work_case_id === params.workCaseId) ||
        null
      : null) ||
    (params.reminderId
      ? Object.keys(state.topic_cooldowns).find((k) => state.topic_cooldowns[k]?.reminder_id === params.reminderId) ||
        null
      : null) ||
    (params.dedupeKey
      ? Object.keys(state.topic_cooldowns).find((k) => state.topic_cooldowns[k]?.dedupe_key === params.dedupeKey) ||
        null
      : null) ||
    (normalizedTitle
      ? Object.keys(state.topic_cooldowns).find(
          (k) => state.topic_cooldowns[k]?.last_title && state.topic_cooldowns[k].last_title === normalizedTitle,
        ) || null
      : null) ||
    params.topicKey ||
    null;

  let matchedWorkCaseId: string | null = params.workCaseId || null;
  let domainMuted = false;

  if (matchedKey) {
    const prev = state.topic_cooldowns[matchedKey];
    matchedWorkCaseId = prev?.work_case_id || matchedWorkCaseId;
    const nextStreak = outcome === "dismissed" ? (prev?.ignored_streak || 0) + 1 : 0;
    const effectiveDomain = params.domain || prev?.domain || null;
    const baseCooldownDays =
      outcome === "dismissed"
        ? Math.max(PROACTIVE_DISMISS_MUTE_DAYS, computeAdaptiveCooldownDays(PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS, nextStreak))
        : PROACTIVE_DEFAULT_TOPIC_COOLDOWN_DAYS;
    const nextUntil =
      outcome === "snoozed"
        ? new Date(nowMs + Math.max(1, Number(params.snoozeHours || 4)) * 3_600_000).toISOString()
        : new Date(nowMs + baseCooldownDays * 86_400_000).toISOString();

    state.topic_cooldowns[matchedKey] = {
      topic_key: matchedKey,
      entity_keys: prev?.entity_keys || params.entityKeys || [],
      evidence_fingerprint: prev?.evidence_fingerprint || "",
      last_notified_at: prev?.last_notified_at || bj.nowIso,
      cooldown_until: nextUntil,
      ignored_streak: nextStreak,
      muted_until: outcome === "dismissed" ? nextUntil : prev?.muted_until || null,
      last_title: prev?.last_title || normalizedTitle,
      work_case_id: matchedWorkCaseId,
      reminder_id: prev?.reminder_id || params.reminderId || null,
      dedupe_key: prev?.dedupe_key || params.dedupeKey || null,
      domain: effectiveDomain,
    };

    if (outcome === "dismissed") {
      for (const rawEntity of state.topic_cooldowns[matchedKey].entity_keys) {
        const ek = normalizeEntityKey(rawEntity);
        if (!ek) continue;
        const prevEnt = state.entity_cooldowns[ek];
        state.entity_cooldowns[ek] = {
          entity_key: rawEntity,
          evidence_fingerprint: prevEnt?.evidence_fingerprint || state.topic_cooldowns[matchedKey].evidence_fingerprint,
          last_notified_at: prevEnt?.last_notified_at || bj.nowIso,
          cooldown_until: nextUntil,
          muted_until: nextUntil,
          dismissed_at: bj.nowIso,
        };
      }
      // M121: Domain-level fatigue tracking — 3 consecutive dismissals auto-cool this domain for 14d
      if (effectiveDomain && effectiveDomain !== "safety") {
        const prevDom = state.domain_fatigue[effectiveDomain];
        const domStreak = (prevDom?.dismissed_streak || 0) + 1;
        const domMuteUntil =
          domStreak >= PROACTIVE_DOMAIN_FATIGUE_THRESHOLD
            ? new Date(nowMs + PROACTIVE_DOMAIN_FATIGUE_COOLDOWN_DAYS * 86_400_000).toISOString()
            : prevDom?.muted_until || null;
        domainMuted = Boolean(domMuteUntil && Date.parse(domMuteUntil) > nowMs);
        state.domain_fatigue[effectiveDomain] = {
          domain: effectiveDomain,
          dismissed_streak: domStreak,
          last_dismissed_at: bj.nowIso,
          muted_until: domMuteUntil,
        };
      }
    } else if (
      (outcome === "acknowledged" || outcome === "accepted" || outcome === "resolved") &&
      effectiveDomain &&
      state.domain_fatigue[effectiveDomain]
    ) {
      // Positive engagement resets domain fatigue streak cleanly
      delete state.domain_fatigue[effectiveDomain];
    }

    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
  }

  return { matchedTopicKey: matchedKey, matchedWorkCaseId, domainMuted };
}

/**
 * Lets the teacher govern proactive behavior directly via Chat ("别再老提醒 XX" / "只在我有新任务时提醒").
 */
export async function updateProactiveTeacherPreferences(params: {
  adminDb: AdminDb;
  workspaceId: string;
  op: "list" | "add_rule" | "remove_rule" | "mute_entity" | "unmute_entity" | "reset_domain_fatigue";
  rule?: string;
  target?: string;
  reason?: string;
  days?: number | null;
  nowMs?: number;
}) {
  const { adminDb, workspaceId, op } = params;
  const nowMs = params.nowMs ?? Date.now();
  const bj = getProactiveBeijingParts(nowMs);
  const state = await readProactiveAgentState(adminDb, workspaceId, nowMs);

  if (op === "list") {
    return {
      ok: true,
      teacher_rules: state.teacher_rules,
      muted_entities: state.muted_entities,
      notified_today_count: state.notified_today_count,
      recent_decisions: state.recent_decisions.slice(0, 6),
    };
  }

  if (op === "add_rule") {
    const cleanRule = String(params.rule || "").trim().slice(0, 180);
    if (!cleanRule) return { ok: false, error: "缺少提醒偏好规则内容" };
    state.teacher_rules = [cleanRule, ...state.teacher_rules.filter((r) => r !== cleanRule)].slice(0, 12);
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return { ok: true, teacher_rules: state.teacher_rules, muted_entities: state.muted_entities };
  }

  if (op === "remove_rule") {
    const needle = String(params.rule || params.target || "").trim().toLowerCase();
    if (!needle) return { ok: false, error: "缺少要移除的规则关键词" };
    // Exact match first so removing "作业" does NOT accidentally delete "作业订正"
    const hasExact = state.teacher_rules.some((r) => r.trim().toLowerCase() === needle);
    state.teacher_rules = hasExact
      ? state.teacher_rules.filter((r) => r.trim().toLowerCase() !== needle)
      : state.teacher_rules.filter((r) => !r.toLowerCase().includes(needle));
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return { ok: true, teacher_rules: state.teacher_rules, muted_entities: state.muted_entities };
  }

  if (op === "mute_entity") {
    const target = String(params.target || "").trim().slice(0, 80);
    if (!target) return { ok: false, error: "缺少要免打扰的对象（学生姓名或事项关键词）" };
    const days = typeof params.days === "number" && Number.isFinite(params.days) && params.days > 0
      ? Math.min(365, Math.round(params.days))
      : null;
    const expiresAt = days ? new Date(nowMs + days * 86_400_000).toISOString() : null;
    state.muted_entities = [
      {
        target,
        reason: String(params.reason || "老师要求不再重复提醒").slice(0, 140),
        muted_at: bj.nowIso,
        expires_at: expiresAt,
      },
      ...state.muted_entities.filter((m) => m.target.toLowerCase() !== target.toLowerCase()),
    ].slice(0, 40);
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return { ok: true, muted: target, expires_at: expiresAt, muted_entities: state.muted_entities };
  }

  if (op === "unmute_entity") {
    const needle = String(params.target || "").trim().toLowerCase();
    if (!needle) return { ok: false, error: "缺少要恢复提醒的对象关键词" };
    const hasExact = state.muted_entities.some((m) => m.target.trim().toLowerCase() === needle);
    state.muted_entities = hasExact
      ? state.muted_entities.filter((m) => m.target.trim().toLowerCase() !== needle)
      : state.muted_entities.filter((m) => !m.target.toLowerCase().includes(needle));
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return { ok: true, muted_entities: state.muted_entities };
  }

  if (op === "reset_domain_fatigue") {
    const dom = String(params.target || "").trim();
    if (dom && state.domain_fatigue[dom]) {
      delete state.domain_fatigue[dom];
    } else if (!dom) {
      state.domain_fatigue = {};
    }
    await saveProactiveAgentState(adminDb, workspaceId, state, nowMs);
    return {
      ok: true,
      teacher_rules: state.teacher_rules,
      muted_entities: state.muted_entities,
      fatigued_domains: Object.values(state.domain_fatigue),
    };
  }

  return { ok: false, error: "不支持的主动提醒偏好操作" };
}
