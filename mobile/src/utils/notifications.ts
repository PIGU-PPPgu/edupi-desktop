import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  type L4OpportunityRecord,
  type L4PolicyConfig,
  recordServerReminder,
  registerMobilePushToken,
} from '@/api/chat';
import { type MobileTask } from '@/api/types';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';

export async function ensureNotificationSetup(
  workspaceId: string | null,
  options: { prompt?: boolean } = {},
): Promise<NotificationPermissionState> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted' && options.prompt) {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== 'granted') {
      return finalStatus === 'denied' ? 'denied' : 'undetermined';
    }

    if (workspaceId) {
      // Register native APNs/FCM device push token when available on physical devices.
      try {
        const nativeToken = await Notifications.getDevicePushTokenAsync();
        if (nativeToken?.data && typeof nativeToken.data === 'string') {
          await registerMobilePushToken(workspaceId, {
            deviceToken: nativeToken.data,
            platform: Platform.OS === 'android' ? 'android' : 'ios',
            tokenType: Platform.OS === 'android' ? 'fcm' : 'apns',
          });
        }
      } catch {
        // Simulator does not issue APNs tokens; local notifications & in-app reminders still work.
      }
    }

    return 'granted';
  } catch {
    return 'denied';
  }
}

const scheduledDedupeKeys = new Set<string>();

/**
 * Schedules a deduplicated local notification for a task reminder.
 * If OS permission is denied or scheduling fails, still records the deduplicated
 * reminder on the server so the teacher can act on it in-app without loss.
 */
export async function scheduleTaskReminder(params: {
  workspaceId: string;
  task: MobileTask;
  delaySeconds?: number;
}): Promise<{ deliveredLocally: boolean; deduplicated: boolean }> {
  const { workspaceId, task, delaySeconds = 5 } = params;
  const dedupeKey = `task-rem:${workspaceId}:${task.task_id}:v${task.revision}`;

  if (scheduledDedupeKeys.has(dedupeKey)) {
    return { deliveredLocally: false, deduplicated: true };
  }
  scheduledDedupeKeys.add(dedupeKey);

  // Deduplicate server-side too so repeated triggers never fan out duplicate alerts
  const serverRes = await recordServerReminder(workspaceId, {
    taskId: task.task_id,
    title: `待办提醒：${task.title}`,
    body: task.note?.trim() || '点击返回对应事项并继续 AI 协作处理。',
    dueAt: task.due_date ? `${task.due_date}T09:00:00Z` : null,
    dedupeKey,
  }).catch(() => ({ ok: false, deduplicated: false }));

  if (serverRes.deduplicated) {
    return { deliveredLocally: false, deduplicated: true };
  }

  try {
    const permission = await ensureNotificationSetup(workspaceId, { prompt: true });
    if (permission !== 'granted') {
      return { deliveredLocally: false, deduplicated: false };
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `待办提醒：${task.title}`,
        body: task.note?.trim() || '点击打开该事项并继续与小派协作。',
        data: {
          kind: 'task_reminder',
          taskId: task.task_id,
          taskTitle: task.title,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, delaySeconds),
      },
    });
    return { deliveredLocally: true, deduplicated: false };
  } catch {
    return { deliveredLocally: false, deduplicated: false };
  }
}

const L4_MORNING_ATTENDANCE_ID = 'edupi-l4-am-attendance';
const L4_AFTERNOON_WRAPUP_ID = 'edupi-l4-pm-wrapup';
const L4_DYNAMIC_PREFIX = 'edupi-l4-dyn-';

function isLocalQuietTime(date: Date): boolean {
  const h = date.getHours();
  const m = date.getMinutes();
  return h > 21 || (h === 21 && m >= 30) || h < 7;
}

/**
 * Dynamically schedules up to 6 upcoming L4 nextWakeupAt local notifications
 * within the next 24 hours, cancelling stale dynamic entries cleanly.
 * Respects quiet hours (21:30–07:00) except for `safety` domain alerts.
 */
export async function syncDynamicL4WakeupNotifications(params: {
  enabled: boolean;
  localAlertsEnabled: boolean;
  opportunities: L4OpportunityRecord[];
  policy?: L4PolicyConfig | null;
}): Promise<void> {
  try {
    const existingPerm = await Notifications.getPermissionsAsync();
    if (existingPerm.status !== 'granted') return;

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((item) => item.identifier.startsWith(L4_DYNAMIC_PREFIX))
        .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {})),
    );

    const effectiveEnabled = params.enabled && (params.policy ? params.policy.enabled : true);
    if (!effectiveEnabled || !params.localAlertsEnabled) return;

    const quietEnabled = params.policy ? params.policy.quietHoursEnabled : true;
    const nowMs = Date.now();
    const minMs = nowMs + 60_000;
    const maxMs = nowMs + 24 * 3_600_000;

    const candidates = params.opportunities
      .filter((opp) => {
        if (!opp.next_wakeup_at) return false;
        const ts = Date.parse(opp.next_wakeup_at);
        if (!Number.isFinite(ts) || ts < minMs || ts > maxMs) return false;
        if (quietEnabled && opp.domain !== 'safety' && isLocalQuietTime(new Date(ts))) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(a.next_wakeup_at!) - Date.parse(b.next_wakeup_at!))
      .slice(0, 6);

    for (const opp of candidates) {
      const fireDate = new Date(Date.parse(opp.next_wakeup_at!));
      await Notifications.scheduleNotificationAsync({
        identifier: `${L4_DYNAMIC_PREFIX}${opp.work_case_id}`,
        content: {
          title: opp.state === 'act_draft_ready' ? `已备草稿 · ${opp.title}` : opp.title,
          body: opp.partner_summary || opp.summary,
          data: {
            kind: 'l4_opportunity',
            workCaseId: opp.work_case_id,
            artifactId: opp.artifact_id || undefined,
            route: '/(tabs)',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireDate,
        },
      });
    }
  } catch {
    // Non-fatal in simulators or restricted environments
  }
}

/**
 * Schedules deterministic, deduplicated L4 proactive daily reminders on-device
 * (08:10 morning attendance check + 17:20 end-of-day duty/risk wrap-up).
 * Never prompts unsolicited permission dialogs; runs only when notification
 * permission is already granted and respects user domain toggles.
 */
export async function syncProactiveLocalNotifications(params: {
  enabled: boolean;
  localAlertsEnabled: boolean;
  attendanceDutyEnabled: boolean;
  riskFollowupEnabled: boolean;
  wslhLinked: boolean;
  canManageHomeroom?: boolean;
  className?: string;
}): Promise<void> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status !== 'granted') return;

    await Notifications.cancelScheduledNotificationAsync(L4_MORNING_ATTENDANCE_ID).catch(() => {});
    await Notifications.cancelScheduledNotificationAsync(L4_AFTERNOON_WRAPUP_ID).catch(() => {});

    if (!params.enabled || !params.localAlertsEnabled) return;

    const label = params.className ? `（${params.className}）` : '';
    const isHomeroom = params.canManageHomeroom !== false;

    if (params.wslhLinked && params.attendanceDutyEnabled && isHomeroom) {
      await Notifications.scheduleNotificationAsync({
        identifier: L4_MORNING_ATTENDANCE_ID,
        content: {
          title: `早读考勤提醒${label}`,
          body: '点此 10 秒完成今日上午考勤点名，并核对值日生安排。',
          data: {
            kind: 'l4_homeroom',
            route: '/(tabs)/homeroom',
            action: 'attendance',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: 8,
          minute: 10,
        },
      });
    }

    if (params.riskFollowupEnabled) {
      await Notifications.scheduleNotificationAsync({
        identifier: L4_AFTERNOON_WRAPUP_ID,
        content: {
          title: isHomeroom ? `放学前班务与学情收口${label}` : `今日教学与学情收口${label}`,
          body: isHomeroom
            ? '小派已整理今日待跟进事项、未确认通知与明日课前准备建议。'
            : '小派已整理今日学情观察、作业跟进与下节课备课草案。',
          data: {
            kind: 'l4_wrapup',
            route: '/(tabs)',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: 17,
          minute: 20,
        },
      });
    }
  } catch {
    // Non-fatal in simulators or restricted environments
  }
}
