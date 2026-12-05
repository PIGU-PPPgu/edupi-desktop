// Pure, deterministic notification planning algorithm for EduPi iOS System Notifications.
// Combines L4 dynamic next_wakeup_at opportunities, upcoming teacher timetable classes,
// due-soon tasks, and unacknowledged server reminders while respecting quiet hours (21:30–07:00),
// teacher class role, deduplication, and iOS 64-notification budget.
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
  data: Record<string, string | undefined>;
}

const PERIOD_START_HM: Record<number, [number, number]> = {
  1: [8, 0],
  2: [8, 50],
  3: [10, 0],
  4: [10, 50],
  5: [14, 0],
  6: [14, 55],
  7: [15, 50],
  8: [16, 45],
};

export function resolveNotificationSoundValue(
  mode: NotificationSoundMode,
): string | false {
  if (mode === 'silent') return false;
  if (mode === 'default') return 'default';
  return EDUPI_CUSTOM_SOUND_FILE;
}

export function isLocalQuietTime(date: Date): boolean {
  const h = date.getHours();
  const m = date.getMinutes();
  return h > 21 || (h === 21 && m >= 30) || h < 7;
}

/**
 * If a non-safety alert falls inside quiet hours (21:30–07:00), shifts it smoothly
 * to 07:15 the next morning instead of silently dropping it.
 */
export function shiftOutOfQuietHours(fireMs: number, quietEnabled: boolean, isSafety: boolean): number {
  if (!quietEnabled || isSafety) return fireMs;
  const d = new Date(fireMs);
  if (!isLocalQuietTime(d)) return fireMs;
  const shifted = new Date(d);
  if (d.getHours() >= 21) {
    shifted.setDate(shifted.getDate() + 1);
  }
  shifted.setHours(7, 15, 0, 0);
  return shifted.getTime();
}

function parseStartTimeHm(slot: MobileTimetableItem): [number, number] | null {
  const noteTime = /\b(\d{1,2}):(\d{2})\b/.exec(slot.notes || '');
  if (noteTime) {
    const h = Number.parseInt(noteTime[1], 10);
    const min = Number.parseInt(noteTime[2], 10);
    if (h >= 6 && h <= 22 && min >= 0 && min <= 59) return [h, min];
  }
  if (typeof slot.period === 'number' && PERIOD_START_HM[slot.period]) {
    return PERIOD_START_HM[slot.period];
  }
  return null;
}

function normalizeWeekday(day: unknown): number | null {
  if (typeof day === 'number' && day >= 1 && day <= 7) return day;
  if (typeof day === 'string') {
    const map: Record<string, number> = {
      '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
      周一: 1, 周二: 2, 周三: 3, 周四: 4, 周五: 5, 周六: 6, 周日: 7,
      星期一: 1, 星期二: 2, 星期三: 3, 星期四: 4, 星期五: 5, 星期六: 6, 星期日: 7,
      mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7,
    };
    return map[day.trim().toLowerCase()] ?? map[day.trim()] ?? null;
  }
  return null;
}

export function planUpcomingSystemNotifications(params: {
  nowMs: number;
  enabled: boolean;
  localAlertsEnabled: boolean;
  quietHoursEnabled: boolean;
  canTeachSubject: boolean;
  opportunities: L4OpportunityRecord[];
  policy?: L4PolicyConfig | null;
  timetable: MobileTimetableItem[];
  tasks: MobileTask[];
  reminders: ReminderRecord[];
  maxTotal?: number;
}): PlannedLocalNotification[] {
  const effectiveEnabled = params.enabled && (params.policy ? params.policy.enabled : true);
  if (!effectiveEnabled || !params.localAlertsEnabled) return [];

  const quietEnabled = params.policy ? params.policy.quietHoursEnabled : params.quietHoursEnabled;
  const nowMs = params.nowMs;
  const minFireMs = nowMs + 30_000; // at least 30s in the future so iOS accepts DATE trigger cleanly
  const horizonMs = nowMs + 48 * 3_600_000;
  const maxTotal = params.maxTotal ?? 18;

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

  // 1. L4 Dynamic Wakeup Opportunities (next 48h, with quiet-hour shift instead of silent drop)
  for (const opp of params.opportunities) {
    if (!opp.next_wakeup_at) continue;
    const rawTs = Date.parse(opp.next_wakeup_at);
    if (!Number.isFinite(rawTs)) continue;
    const isSafety = opp.domain === 'safety';
    const candidateMs = rawTs < minFireMs && rawTs >= nowMs - 2 * 3_600_000 ? nowMs + 45_000 : rawTs;
    const fireAtMs = shiftOutOfQuietHours(candidateMs, quietEnabled, isSafety);
    pushItem({
      identifier: `edupi-l4-dyn-${opp.work_case_id}`,
      title: opp.state === 'act_draft_ready' ? `已备草稿 · ${opp.title}` : opp.title,
      body: (opp.partner_summary || opp.summary || '点击进入小派查看详情并确认处理。').slice(0, 160),
      fireAtMs,
      interruptionLevel: isSafety ? 'timeSensitive' : 'active',
      data: {
        kind: 'l4_opportunity',
        workCaseId: opp.work_case_id,
        artifactId: opp.artifact_id || undefined,
        route: '/(tabs)',
      },
    });
  }

  // 2. Unacknowledged Server Reminders (scheduled from AI chat, tasks, or hourly cloud scan)
  for (const rem of params.reminders) {
    if (rem.acknowledged_at || !rem.due_at) continue;
    const rawTs = Date.parse(rem.due_at);
    if (!Number.isFinite(rawTs)) continue;
    const fireAtMs = shiftOutOfQuietHours(rawTs, quietEnabled, false);
    pushItem({
      identifier: `edupi-l4-rem-${rem.reminder_id}`,
      title: rem.title || 'EduPi 教学提醒',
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

  // 3. Upcoming Timetable Classes (15 min before class start, next 48h, only when teaching subject)
  if (params.canTeachSubject && params.timetable.length > 0) {
    const baseDate = new Date(nowMs);
    for (let dayOffset = 0; dayOffset <= 2; dayOffset += 1) {
      const targetDay = new Date(baseDate);
      targetDay.setDate(baseDate.getDate() + dayOffset);
      const jsDay = targetDay.getDay();
      const isoWeekday = jsDay === 0 ? 7 : jsDay;

      for (const slot of params.timetable) {
        const slotWd = normalizeWeekday(slot.day_of_week);
        if (slotWd !== isoWeekday) continue;
        // Skip pure supervision / study slots from subject-lesson prep alerts
        const labelText = `${slot.subject || ''} ${slot.notes || ''}`;
        if (/自习|看班|午休|班会/u.test(labelText)) continue;

        const hm = parseStartTimeHm(slot);
        if (!hm) continue;
        const startDate = new Date(targetDay);
        startDate.setHours(hm[0], hm[1], 0, 0);
        const fireMs = startDate.getTime() - 15 * 60_000;
        const shiftedMs = shiftOutOfQuietHours(fireMs, quietEnabled, false);
        const subjectLabel = (slot.subject || '课程').trim();
        const clsLabel = (slot.class_name || '').trim();
        const dateKey = `${startDate.getFullYear()}${String(startDate.getMonth() + 1).padStart(2, '0')}${String(startDate.getDate()).padStart(2, '0')}`;
        pushItem({
          identifier: `edupi-l4-cls-${dateKey}-${slot.period || hm[0]}-${clsLabel || 'c'}`,
          title: `15 分钟后上课 · ${subjectLabel}${clsLabel ? `（${clsLabel}）` : ''}`,
          body: slot.notes?.trim()
            ? `教学备注：${slot.notes.trim().slice(0, 120)}`
            : '点击快速查看本节备课草案、学生易错点与课堂重点。',
          fireAtMs: shiftedMs,
          interruptionLevel: 'active',
          data: {
            kind: 'class_prep',
            route: '/(tabs)',
          },
        });
      }
    }
  }

  // 4. Active Tasks due today or tomorrow (08:30 morning nudge)
  for (const task of params.tasks) {
    if (task.stage === 'done' || !task.due_date) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(task.due_date.trim());
    if (!m) continue;
    const dueMorning = new Date(
      Number.parseInt(m[1], 10),
      Number.parseInt(m[2], 10) - 1,
      Number.parseInt(m[3], 10),
      8,
      30,
      0,
      0,
    );
    const fireAtMs = shiftOutOfQuietHours(dueMorning.getTime(), quietEnabled, false);
    pushItem({
      identifier: `edupi-l4-task-${task.task_id}`,
      title: `今日截止任务 · ${task.title}`,
      body: (task.note?.trim() || '点击打开任务并继续与小派协作推进。').slice(0, 150),
      fireAtMs,
      interruptionLevel: 'active',
      data: {
        kind: 'task_due',
        taskId: task.task_id,
        taskTitle: task.title,
      },
    });
  }

  // Sort earliest first and trim cleanly within iOS budget
  return out.sort((a, b) => a.fireAtMs - b.fireAtMs).slice(0, maxTotal);
}
