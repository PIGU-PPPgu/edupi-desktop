// EduPi M89 Local Notification Planner (Zero Hardcoded Spam)
// All proactive teaching reminders are driven by the Cloud Proactive Agent over APNs.
// This local planner ONLY schedules:
//   1) Explicit critical safety alerts (bypasses quiet hours with timeSensitive)
//   2) Explicit teacher-scheduled reminders (ai-rem-* / task-rem:* / manual alarms) when APNs
//      is not active, preventing duplicate buzzing when server APNs already delivers them.
// Hardcoded 08:10/17:20 daily alarms, 2-hour L4 wakeup loops, static timetable -15m boilerplate,
// and static 08:30 task templates are permanently removed.
// Zero React Native imports so every branch is 100% unit-testable in Node.

import type {
  L4OpportunityRecord,
  L4PolicyConfig,
  MobileTask,
  MobileTimetableItem,
  ReminderRecord,
} from '@/api';

export type NotificationSoundMode = 'edupi' | 'default' | 'silent';

export const EDUPI_CUSTOM_SOUND_FILE = 'edupi-chime.wav';

export interface PlannedLocalNotification {
  identifier: string;
  title: string;
  body: string;
  fireAtMs: number;
  interruptionLevel: 'active' | 'timeSensitive';
  categoryIdentifier?: string;
  data: Record<string, string | undefined>;
}

export function resolveNotificationSoundValue(
  mode: NotificationSoundMode,
): string | false {
  if (mode === 'silent') return false;
  if (mode === 'default') return 'default';
  return EDUPI_CUSTOM_SOUND_FILE;
}

export function isLocalQuietTime(date: Date): boolean {
  const mins = date.getHours() * 60 + date.getMinutes();
  // Strict quiet window: 21:30 – 07:30 local time
  return mins >= 21 * 60 + 30 || mins < 7 * 60 + 30;
}

/**
 * If a non-safety alert falls inside quiet hours (21:30–07:30), shifts it smoothly
 * to 07:35 the next morning instead of buzzing overnight.
 */
export function shiftOutOfQuietHours(fireMs: number, quietEnabled: boolean, isSafety: boolean): number {
  if (!quietEnabled || isSafety) return fireMs;
  const d = new Date(fireMs);
  if (!isLocalQuietTime(d)) return fireMs;
  const shifted = new Date(d);
  if (d.getHours() >= 21) {
    shifted.setDate(shifted.getDate() + 1);
  }
  shifted.setHours(7, 35, 0, 0);
  return shifted.getTime();
}

export function isExplicitTeacherReminderRecord(rem: ReminderRecord): boolean {
  const id = String(rem.reminder_id || '').toLowerCase();
  const dedupe = String((rem as { dedupe_key?: string | null }).dedupe_key || '').toLowerCase();
  if (
    id.startsWith('rem-l4-') ||
    id.startsWith('rem-ag-') ||
    dedupe.startsWith('l4-v2:') ||
    dedupe.startsWith('agent-proactive:') ||
    dedupe.startsWith('l5-')
  ) {
    return false;
  }
  return true;
}

export function planUpcomingSystemNotifications(params: {
  nowMs: number;
  enabled: boolean;
  localAlertsEnabled: boolean;
  quietHoursEnabled: boolean;
  canTeachSubject: boolean;
  apnsActive?: boolean;
  opportunities: L4OpportunityRecord[];
  policy?: L4PolicyConfig | null;
  timetable: MobileTimetableItem[];
  tasks: MobileTask[];
  reminders: ReminderRecord[];
  extraNotifications?: readonly PlannedLocalNotification[];
  maxTotal?: number;
}): PlannedLocalNotification[] {
  const effectiveEnabled = params.enabled && (params.policy ? params.policy.enabled : true);
  if (!effectiveEnabled || !params.localAlertsEnabled) return [];

  const quietEnabled = params.policy ? params.policy.quietHoursEnabled : params.quietHoursEnabled;
  const nowMs = params.nowMs;
  const minFireMs = nowMs + 20_000; // at least 20s in the future so iOS accepts DATE trigger cleanly
  const horizonMs = nowMs + 48 * 3_600_000;
  const hasExtras = Array.isArray(params.extraNotifications) && params.extraNotifications.length > 0;
  const maxTotal = params.maxTotal ?? (hasExtras ? 20 : 12);

  const out: PlannedLocalNotification[] = [];
  const seenIds = new Set<string>();

  const pushItem = (item: PlannedLocalNotification) => {
    if (seenIds.has(item.identifier)) return;
    if (!Number.isFinite(item.fireAtMs) || item.fireAtMs < minFireMs || item.fireAtMs > horizonMs) {
      return;
    }
    seenIds.add(item.identifier);
    out.push(item);
  };

  // 1. Critical safety alerts ONLY (non-safety proactive nudges are owned exclusively by Cloud Agent APNs)
  for (const opp of params.opportunities) {
    if (opp.domain !== 'safety' || !opp.next_wakeup_at) continue;
    const rawTs = Date.parse(opp.next_wakeup_at);
    if (!Number.isFinite(rawTs)) continue;
    const candidateMs = rawTs < minFireMs && rawTs >= nowMs - 2 * 3_600_000 ? nowMs + 45_000 : rawTs;
    const fireAtMs = shiftOutOfQuietHours(candidateMs, quietEnabled, true);
    pushItem({
      identifier: `edupi-l4-dyn-${opp.work_case_id}`,
      title: opp.title,
      body: (opp.partner_summary || opp.summary || '请尽快核实该安全事项。').slice(0, 160),
      fireAtMs,
      interruptionLevel: 'timeSensitive',
      data: {
        kind: 'l4_opportunity',
        workCaseId: opp.work_case_id,
        artifactId: opp.artifact_id || undefined,
        route: '/(tabs)',
      },
    });
  }

  // 2. Explicit teacher-scheduled reminders (offline local fallback only when APNs isn't active)
  if (!params.apnsActive) {
    for (const rem of params.reminders) {
      if (rem.acknowledged_at || !rem.due_at) continue;
      if (!isExplicitTeacherReminderRecord(rem)) continue;
      const rawTs = Date.parse(rem.due_at);
      if (!Number.isFinite(rawTs)) continue;
      const fireAtMs = shiftOutOfQuietHours(rawTs, quietEnabled, false);
      pushItem({
        identifier: `edupi-l4-rem-${rem.reminder_id}`,
        title: rem.title || 'EduPi 定时提醒',
        body: (rem.body || '点击返回对应事项继续处理。').slice(0, 160),
        fireAtMs,
        interruptionLevel: 'active',
        data: {
          kind: 'server_reminder',
          taskId: rem.task_id || undefined,
          sessionId: rem.session_id || undefined,
          route: '/(tabs)',
        },
      });
    }
  }

  // 3. Opt-in pre-planned real school bell schedule class-start alerts (M152)
  if (Array.isArray(params.extraNotifications)) {
    for (const alert of params.extraNotifications) {
      pushItem(alert);
    }
  }

  return out.sort((a, b) => a.fireAtMs - b.fireAtMs).slice(0, maxTotal);
}
