import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  type L4OpportunityRecord,
  type L4PolicyConfig,
  type ReminderRecord,
  recordServerReminder,
  registerMobilePushToken,
} from '@/api/chat';
import { type MobileTask, type MobileTimetableItem } from '@/api/types';

import {
  type NotificationSoundMode,
  planUpcomingSystemNotifications,
  resolveNotificationSoundValue,
} from './notificationScheduler';

const AUTO_PROMPT_STORAGE_KEY = 'edupi_ios_notif_prompted_v2';
const L4_MORNING_ATTENDANCE_ID = 'edupi-l4-am-attendance';
const L4_AFTERNOON_WRAPUP_ID = 'edupi-l4-pm-wrapup';
const L4_MANAGED_PREFIXES = [
  'edupi-l4-dyn-',
  'edupi-l4-rem-',
  'edupi-l4-cls-',
  'edupi-l4-task-',
] as const;

let activeSoundMode: NotificationSoundMode = 'edupi';
let lastRegisteredApnsToken: string | null = null;
let lastApnsError: string | null = null;

export function setActiveNotificationSoundMode(mode: NotificationSoundMode) {
  activeSoundMode = mode;
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: activeSoundMode !== 'silent',
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';

export interface NotificationDiagnostics {
  permissionStatus: NotificationPermissionState;
  soundMode: NotificationSoundMode;
  apnsRegistered: boolean;
  apnsTokenPreview: string | null;
  apnsError: string | null;
  scheduledCount: number;
  nextFireTitle: string | null;
  nextFireAtLabel: string | null;
}

function normalizePermStatus(
  settings: Notifications.NotificationPermissionsStatus,
): NotificationPermissionState {
  if (settings.granted || settings.status === 'granted') return 'granted';
  // iOS UNAuthorizationStatus.provisional === 3, .authorized === 2
  if (settings.ios?.status === 2 || settings.ios?.status === 3) return 'granted';
  if (settings.status === 'denied' || settings.canAskAgain === false) return 'denied';
  return 'undetermined';
}

function resolveContentSound(mode: NotificationSoundMode): string | boolean {
  const val = resolveNotificationSoundValue(mode);
  return val === false ? false : val;
}

export const URGENT_CALL_CATEGORY_ID = 'EDUPI_INCOMING_CALL';
export const URGENT_CALL_ACTION_ANSWER = 'ANSWER_CALL';
export const URGENT_CALL_ACTION_SNOOZE = 'SNOOZE_10M';

let urgentCallCategoryRegistered = false;

async function ensureUrgentCallCategory(): Promise<void> {
  if (urgentCallCategoryRegistered) return;
  try {
    await Notifications.setNotificationCategoryAsync(URGENT_CALL_CATEGORY_ID, [
      {
        identifier: URGENT_CALL_ACTION_ANSWER,
        buttonTitle: '接听小派',
        options: { opensAppToForeground: true },
      },
      {
        identifier: URGENT_CALL_ACTION_SNOOZE,
        buttonTitle: '10分钟后再呼',
        options: { opensAppToForeground: false },
      },
    ]);
    urgentCallCategoryRegistered = true;
  } catch {
    // Non-fatal in simulators or restricted environments
  }
}

async function ensureAndroidChannel(soundMode: NotificationSoundMode): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('edupi-default', {
      name: 'EduPi 主动教学提醒',
      importance: 4, // AndroidImportance.HIGH
      sound: soundMode === 'silent' ? null : soundMode === 'edupi' ? 'edupi-chime.wav' : 'default',
      enableVibrate: soundMode !== 'silent',
    });
    await Notifications.setNotificationChannelAsync('edupi-urgent-call', {
      name: '小派紧急语音来电',
      importance: 5, // AndroidImportance.MAX
      sound: 'edupi-ringtone.wav',
      enableVibrate: true,
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Ensures iOS/Android system notification authorization is requested and registers the
 * real native APNs device token with WorkClaw when granted.
 * Calling `requestPermissionsAsync` on first login registers EduPi into `iOS 设置 → 通知`.
 */
export async function ensureNotificationSetup(
  workspaceId: string | null,
  options: { prompt?: boolean; autoPromptOnce?: boolean } = {},
): Promise<NotificationPermissionState> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = normalizePermStatus(existing);

    let shouldPrompt = Boolean(options.prompt);
    if (!shouldPrompt && options.autoPromptOnce && status === 'undetermined') {
      const promptedBefore = await SecureStore.getItemAsync(AUTO_PROMPT_STORAGE_KEY).catch(() => null);
      if (!promptedBefore) {
        shouldPrompt = true;
        await SecureStore.setItemAsync(AUTO_PROMPT_STORAGE_KEY, '1').catch(() => {});
      }
    }

    if (status !== 'granted' && shouldPrompt) {
      const requested = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
          provideAppNotificationSettings: false,
        },
      });
      status = normalizePermStatus(requested);
    }

    if (status !== 'granted') {
      return status;
    }

    await Promise.all([
      ensureAndroidChannel(activeSoundMode),
      ensureUrgentCallCategory(),
    ]);

    if (workspaceId) {
      // Register native APNs device push token on physical devices (requires aps-environment entitlement)
      try {
        const nativeToken = await Notifications.getDevicePushTokenAsync();
        if (nativeToken?.data && typeof nativeToken.data === 'string') {
          const clean = nativeToken.data.trim();
          lastRegisteredApnsToken = clean;
          lastApnsError = null;
          await registerMobilePushToken(workspaceId, {
            deviceToken: clean,
            platform: Platform.OS === 'android' ? 'android' : 'ios',
            tokenType: Platform.OS === 'android' ? 'fcm' : 'apns',
          });
        }
      } catch (err) {
        lastApnsError = err instanceof Error ? err.message.slice(0, 120) : '当前环境无法获取 APNs 令牌';
      }
    }

    return 'granted';
  } catch {
    return 'denied';
  }
}

function formatTriggerPreview(req: Notifications.NotificationRequest): string | null {
  const trigger = req.trigger as
    | {
        type?: string;
        value?: number;
        dateComponents?: { hour?: number; minute?: number; month?: number; day?: number };
        hour?: number;
        minute?: number;
      }
    | null
    | undefined;
  if (!trigger) return null;
  if (typeof trigger.value === 'number' && trigger.value > 1_000_000_000) {
    const ms = trigger.value > 1e12 ? trigger.value : trigger.value * 1000;
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const h = trigger.dateComponents?.hour ?? trigger.hour;
  const m = trigger.dateComponents?.minute ?? trigger.minute;
  if (typeof h === 'number' && typeof m === 'number') {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `每日 ${pad(h)}:${pad(m)}`;
  }
  return null;
}

export async function getNotificationDiagnostics(
  soundMode: NotificationSoundMode = activeSoundMode,
): Promise<NotificationDiagnostics> {
  try {
    const [perm, scheduled] = await Promise.all([
      Notifications.getPermissionsAsync(),
      Notifications.getAllScheduledNotificationsAsync(),
    ]);
    const permissionStatus = normalizePermStatus(perm);
    const first = scheduled[0] ?? null;
    const preview = lastRegisteredApnsToken
      ? `${lastRegisteredApnsToken.slice(0, 6)}…${lastRegisteredApnsToken.slice(-4)}`
      : null;

    return {
      permissionStatus,
      soundMode,
      apnsRegistered: Boolean(lastRegisteredApnsToken),
      apnsTokenPreview: preview,
      apnsError: lastApnsError,
      scheduledCount: scheduled.length,
      nextFireTitle: first?.content?.title ?? null,
      nextFireAtLabel: first ? formatTriggerPreview(first) : null,
    };
  } catch {
    return {
      permissionStatus: 'undetermined',
      soundMode,
      apnsRegistered: false,
      apnsTokenPreview: null,
      apnsError: null,
      scheduledCount: 0,
      nextFireTitle: null,
      nextFireAtLabel: null,
    };
  }
}

/**
 * Fires a real iOS system notification in 3 seconds with the selected sound
 * so the teacher can immediately verify system banner, lock screen, and audio chime.
 */
export async function sendTestSystemNotification(
  workspaceId: string | null,
  soundMode: NotificationSoundMode = activeSoundMode,
): Promise<{ ok: boolean; permissionStatus: NotificationPermissionState; error?: string }> {
  activeSoundMode = soundMode;
  const permissionStatus = await ensureNotificationSetup(workspaceId, { prompt: true });
  if (permissionStatus !== 'granted') {
    return { ok: false, permissionStatus, error: '系统通知权限未开启' };
  }
  try {
    const soundLabel =
      soundMode === 'edupi' ? '小派清音' : soundMode === 'default' ? '系统默认提示音' : '静音横幅';
    await Notifications.scheduleNotificationAsync({
      identifier: `edupi-test-${Date.now()}`,
      content: {
        title: 'EduPi 系统通知链路已打通',
        body: `当前提示音：${soundLabel}。点击可直达小派教学工作台。`,
        sound: resolveContentSound(soundMode),
        interruptionLevel: 'timeSensitive',
        data: {
          kind: 'system_test',
          route: '/(tabs)',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
      },
    });
    return { ok: true, permissionStatus: 'granted' };
  } catch (err) {
    return {
      ok: false,
      permissionStatus,
      error: err instanceof Error ? err.message : '测试通知排程失败',
    };
  }
}

const scheduledDedupeKeys = new Set<string>();

/**
 * Schedules a deduplicated local notification for a task reminder with configured sound.
 */
export async function scheduleTaskReminder(params: {
  workspaceId: string;
  task: MobileTask;
  delaySeconds?: number;
  soundMode?: NotificationSoundMode;
}): Promise<{ deliveredLocally: boolean; deduplicated: boolean }> {
  const { workspaceId, task, delaySeconds = 5, soundMode = activeSoundMode } = params;
  const dedupeKey = `task-rem:${workspaceId}:${task.task_id}:v${task.revision}`;

  if (scheduledDedupeKeys.has(dedupeKey)) {
    return { deliveredLocally: false, deduplicated: true };
  }
  scheduledDedupeKeys.add(dedupeKey);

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
        sound: resolveContentSound(soundMode),
        interruptionLevel: 'active',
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

/**
 * Unified OS notification synchronizer:
 * 1) Daily recurring 08:10 homeroom attendance + 17:20 end-of-day wrap-up
 * 2) Dynamic 48h schedule: L4 nextWakeupAt + unacked server reminders + upcoming classes (15m prior) + due tasks
 * All alerts explicitly attach the chosen iOS sound (`edupi-chime.wav` / `default` / silent).
 */
export async function syncAllSystemNotifications(params: {
  enabled: boolean;
  localAlertsEnabled: boolean;
  quietHoursEnabled: boolean;
  soundMode: NotificationSoundMode;
  attendanceDutyEnabled: boolean;
  riskFollowupEnabled: boolean;
  wslhLinked: boolean;
  canManageHomeroom: boolean;
  canTeachSubject: boolean;
  className?: string;
  opportunities: L4OpportunityRecord[];
  policy?: L4PolicyConfig | null;
  timetable: MobileTimetableItem[];
  tasks: MobileTask[];
  reminders: ReminderRecord[];
}): Promise<NotificationDiagnostics> {
  activeSoundMode = params.soundMode;

  try {
    const existingPerm = await Notifications.getPermissionsAsync();
    if (normalizePermStatus(existingPerm) !== 'granted') {
      return getNotificationDiagnostics(params.soundMode);
    }

    await ensureAndroidChannel(params.soundMode);

    // Clear previously managed EduPi scheduled requests (leave active 3s test alerts untouched)
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const toCancel = scheduled.filter(
      (item) =>
        item.identifier === L4_MORNING_ATTENDANCE_ID ||
        item.identifier === L4_AFTERNOON_WRAPUP_ID ||
        L4_MANAGED_PREFIXES.some((prefix) => item.identifier.startsWith(prefix)),
    );
    await Promise.all(
      toCancel.map((item) =>
        Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {}),
      ),
    );

    const effectiveEnabled = params.enabled && (params.policy ? params.policy.enabled : true);
    if (!effectiveEnabled || !params.localAlertsEnabled) {
      return getNotificationDiagnostics(params.soundMode);
    }

    const soundVal = resolveContentSound(params.soundMode);
    const label = params.className ? `（${params.className}）` : '';

    // 1. Daily role-aware rhythm alerts (with explicit sound!)
    if (params.wslhLinked && params.attendanceDutyEnabled && params.canManageHomeroom) {
      await Notifications.scheduleNotificationAsync({
        identifier: L4_MORNING_ATTENDANCE_ID,
        content: {
          title: `早读考勤提醒${label}`,
          body: '点此 10 秒完成今日上午考勤点名，并核对值日生安排。',
          sound: soundVal,
          interruptionLevel: 'active',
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
          title: params.canManageHomeroom
            ? `放学前班务与学情整理${label}`
            : `今日教学与学情整理${label}`,
          body: params.canManageHomeroom
            ? '小派已整理今日待跟进事项、未确认通知与明日课前准备建议。'
            : '小派已整理今日学情观察、作业跟进与下节课备课草案。',
          sound: soundVal,
          interruptionLevel: 'active',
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

    // 2. Algorithmic 48h dynamic alerts (L4 wakeups + server reminders + upcoming classes + due tasks)
    const planned = planUpcomingSystemNotifications({
      nowMs: Date.now(),
      enabled: params.enabled,
      localAlertsEnabled: params.localAlertsEnabled,
      quietHoursEnabled: params.quietHoursEnabled,
      canTeachSubject: params.canTeachSubject,
      opportunities: params.opportunities,
      policy: params.policy,
      timetable: params.timetable,
      tasks: params.tasks,
      reminders: params.reminders,
      maxTotal: 18,
    });

    for (const item of planned) {
      await Notifications.scheduleNotificationAsync({
        identifier: item.identifier,
        content: {
          title: item.title,
          body: item.body,
          sound: soundVal,
          interruptionLevel: item.interruptionLevel,
          data: item.data,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(item.fireAtMs),
        },
      });
    }
  } catch {
    // Non-fatal in simulators or restricted environments
  }

  return getNotificationDiagnostics(params.soundMode);
}
