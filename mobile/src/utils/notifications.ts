import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { recordServerReminder, registerMobilePushToken } from '@/api/chat';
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
