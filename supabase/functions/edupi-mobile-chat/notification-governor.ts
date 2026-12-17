// M127 (P4): Unified Central Notification Governor & Single Canonical School Bell Schedule
// Ensures EVERY background push channel (Cloud Proactive Agent, L5 Morning Desk, Zhixue Homework Chains,
// Chat File Completion, Due Reminders) goes through ONE central gate respecting quiet hours (21:30-07:30 CST),
// weekends, foreground suppression, and daily anti-fatigue caps.

// ============================================================================
// 1. Single Canonical School Bell Schedule (shared across Cloud & Mobile)
// ============================================================================

export const CANONICAL_PERIOD_START_MINUTES: Readonly<Record<number, number>> = {
  1: 8 * 60,       // 08:00
  2: 8 * 60 + 55,  // 08:55
  3: 10 * 60,      // 10:00
  4: 10 * 60 + 55, // 10:55
  5: 14 * 60,      // 14:00
  6: 14 * 60 + 55, // 14:55
  7: 15 * 60 + 50, // 15:50
  8: 16 * 60 + 45, // 16:45
  9: 17 * 60 + 40, // 17:40
  10: 18 * 60 + 35, // 18:35
};

export function resolvePeriodStartMinutes(period: number, explicitStartTime?: string | null): number {
  if (typeof explicitStartTime === "string") {
    const m = explicitStartTime.trim().match(/^(\d{1,2}):(\d{2})/);
    if (m) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return hh * 60 + mm;
      }
    }
  }
  const p = Math.max(1, Math.min(10, Math.round(Number(period) || 1)));
  return CANONICAL_PERIOD_START_MINUTES[p] ?? (8 * 60);
}

export function formatPeriodClockHHMM(period: number, explicitStartTime?: string | null): string {
  const totalMin = resolvePeriodStartMinutes(period, explicitStartTime);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

// ============================================================================
// 2. Unified Central Push Governor
// ============================================================================

export type PushGovernorChannel =
  | "proactive_agent"
  | "l5_morning_desk"
  | "zhixue_homework_chain"
  | "chat_file_generated"
  | "voice_background_done"
  | "classroom_recording"
  | "due_reminder_background"
  | "explicit_user_reminder"
  | "urgent_call"
  | "safety";

export interface PushGovernorDecision {
  allow: boolean;
  reason: string;
}

export function getGovernorBeijingClock(nowMs = Date.now()): {
  isoDate: string;
  hour: number;
  minute: number;
  minutesOfDay: number;
  dayOfWeek: number; // 1=Mon .. 7=Sun
  isWeekend: boolean;
  isNightQuietHours: boolean;
} {
  const shifted = new Date(nowMs + 8 * 3_600_000);
  const isoDate = shifted.toISOString().slice(0, 10);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const minutesOfDay = hour * 60 + minute;
  const jsDay = shifted.getUTCDay(); // 0=Sun..6=Sat
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;
  const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;
  // Hard night quiet hours: 21:30 .. 07:30 Beijing time
  const isNightQuietHours = minutesOfDay >= 21 * 60 + 30 || minutesOfDay < 7 * 60 + 30;
  return { isoDate, hour, minute, minutesOfDay, dayOfWeek, isWeekend, isNightQuietHours };
}

export function evaluateCentralPushGovernor(params: {
  channel: PushGovernorChannel;
  nowMs?: number;
  allowWeekend?: boolean;
  quietHoursEnabled?: boolean;
  dailyNotifiedCount?: number;
  dailyPushCap?: number;
  turnElapsedMs?: number;
}): PushGovernorDecision {
  const { channel } = params;
  // Explicit teacher alarms, urgent calls, and safety alerts ALWAYS bypass quiet/cap gates
  if (channel === "explicit_user_reminder" || channel === "urgent_call" || channel === "safety") {
    return { allow: true, reason: "explicit_or_safety_bypass" };
  }

  // Interactive chat file completion: DO NOT pop an APNs banner while teacher is actively watching chat (<45s)
  if (channel === "chat_file_generated") {
    const elapsed = Number(params.turnElapsedMs ?? 0);
    if (elapsed > 0 && elapsed < 45_000) {
      return { allow: false, reason: "foreground_chat_active_suppressed" };
    }
    return { allow: true, reason: "long_chat_task_completed" };
  }

  // User-initiated background voice dispatch or long recording completion: always notify when finished
  if (channel === "voice_background_done" || channel === "classroom_recording") {
    return { allow: true, reason: "user_initiated_background_completion" };
  }

  // Background proactive channels (proactive_agent, l5_morning_desk, zhixue_homework_chain, due_reminder_background)
  const clock = getGovernorBeijingClock(params.nowMs);
  if (params.quietHoursEnabled !== false && clock.isNightQuietHours) {
    return { allow: false, reason: "night_quiet_hours_2130_0730" };
  }
  if (params.allowWeekend !== true && clock.isWeekend) {
    return { allow: false, reason: "weekend_quiet" };
  }

  const cap = typeof params.dailyPushCap === "number" && params.dailyPushCap > 0 ? params.dailyPushCap : 4;
  const sentToday = Math.max(0, Number(params.dailyNotifiedCount ?? 0));
  if (
    (channel === "proactive_agent" || channel === "zhixue_homework_chain") &&
    sentToday >= cap
  ) {
    return { allow: false, reason: "global_daily_proactive_cap_reached" };
  }

  return { allow: true, reason: "governor_approved" };
}

// ============================================================================
// 3. Anti-Flood Decision Log Deduplicator (preserves daytime decisions!)
// ============================================================================

export interface DecisionLogItemLike {
  at: string;
  decision: string;
  reason: string;
  title?: string;
}

const COLLAPSIBLE_QUIET_REASONS = new Set([
  "night_quiet_hours_2130_0730",
  "weekend_quiet",
  "no_fresh_novel_signals",
]);

export function appendCollapsedDecisionLog<T extends DecisionLogItemLike>(
  existing: readonly T[],
  nextEntry: T,
  maxEntries = 20,
): T[] {
  const head = existing[0];
  if (
    head &&
    head.decision === "stay_silent" &&
    nextEntry.decision === "stay_silent" &&
    head.reason === nextEntry.reason &&
    COLLAPSIBLE_QUIET_REASONS.has(nextEntry.reason)
  ) {
    // Update the timestamp of the top quiet entry in place instead of flooding all 20 slots overnight
    return [{ ...head, at: nextEntry.at }, ...existing.slice(1)].slice(0, maxEntries);
  }
  return [nextEntry, ...existing].slice(0, maxEntries);
}
