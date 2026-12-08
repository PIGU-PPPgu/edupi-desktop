import * as Device from 'expo-device';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { registerMobilePushToken } from '@/api/chat';
import { clearWslhCredentials } from '@/api/wslh/storage';
import { clearOfflineHomeroomQueue } from '@/state/offlineQueue';
import { resetCachedDismissedPulseIds } from '@/state/proactivePulse';
import { clearAllOfflineOutboxData } from '@/utils/offlineOutbox';
import {
  clearPersistedQueryCache,
  resetEduPiWidgetSnapshot,
  setPersistedQueryCacheUserId,
} from '@/utils/queryCachePersist';

const UNSCOPED_PREF_KEYS = [
  'edupi_teacher_class_roles_v1',
  'edupi_l4_proactive_prefs_v1',
  'edupi_l4_dismissed_pulse_ids_v1',
  'edupi_l5_dismissed_clips_v1',
  'edupi_weekly_digest_dismissed_week_v1',
  'edupi_zhixue_reauth_dismissed_week_v1',
  'edupi_bot_avatar_pref_v2',
] as const;

const PREVIEW_CACHE_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|mp3|m4a|wav|caf|aac|zip|txt|csv|html)$/i;

/**
 * Best-effort deactivation of the physical device push token BEFORE Supabase JWT is revoked,
 * preventing Teacher A's reminders / morning briefs from pushing to Teacher B on a shared phone.
 */
export async function unregisterDevicePushTokensBestEffort(workspaceId: string | null): Promise<void> {
  if (!workspaceId || !Device.isDevice) return;
  const platform: 'ios' | 'android' = Platform.OS === 'android' ? 'android' : 'ios';
  const task = (async () => {
    try {
      const perm = await Notifications.getPermissionsAsync();
      if (perm.status !== 'granted') return;
      const devPush = await Notifications.getDevicePushTokenAsync().catch(() => null);
      const rawDev = typeof devPush?.data === 'string' ? devPush.data.trim() : '';
      if (rawDev) {
        await registerMobilePushToken(workspaceId, {
          deviceToken: rawDev,
          platform,
          tokenType: platform === 'ios' ? 'apns' : 'fcm',
          enabled: false,
        }).catch(() => {});
      }
      const expoPush = await Notifications.getExpoPushTokenAsync().catch(() => null);
      const rawExpo = typeof expoPush?.data === 'string' ? expoPush.data.trim() : '';
      if (rawExpo) {
        await registerMobilePushToken(workspaceId, {
          deviceToken: rawExpo,
          platform,
          tokenType: 'expo',
          enabled: false,
        }).catch(() => {});
      }
    } catch {
      // Never block sign-out when offline or unavailable
    }
  })();

  await Promise.race([
    task,
    new Promise<void>((resolve) => setTimeout(resolve, 1800)),
  ]);
}

function purgeCachedPreviewFilesBestEffort(): void {
  try {
    const cacheRoot = new Directory(Paths.cache);
    if (!cacheRoot.exists) return;
    const entries = cacheRoot.list();
    for (const entry of entries) {
      try {
        const name = entry.name || '';
        if (entry instanceof File) {
          if (PREVIEW_CACHE_EXT_RE.test(name) || name.startsWith('edupi')) {
            entry.delete();
          }
        } else if (entry instanceof Directory) {
          if (name.startsWith('edupi') || name === 'DocumentPicker' || name === 'ImagePicker' || name === 'AV') {
            entry.delete();
          }
        }
      } catch {
        // Skip locked OS cache entries silently
      }
    }
  } catch {
    // Best-effort only
  }
}

/**
 * M79: Comprehensive same-device logout / account-switch wipe.
 * Clears persisted query cache, Wslh Keychain session tokens, offline queues & media,
 * iOS Widget snapshot, unscoped teacher preferences, and cached preview/audio files.
 */
export async function clearDeviceSessionData(options?: { userId?: string | null }): Promise<void> {
  setPersistedQueryCacheUserId(null);
  clearPersistedQueryCache();
  resetEduPiWidgetSnapshot();
  resetCachedDismissedPulseIds();
  clearAllOfflineOutboxData();
  purgeCachedPreviewFilesBestEffort();

  await Promise.all([
    clearWslhCredentials(options?.userId).catch(() => {}),
    clearOfflineHomeroomQueue().catch(() => {}),
    ...UNSCOPED_PREF_KEYS.map((key) => SecureStore.deleteItemAsync(key).catch(() => {})),
  ]);
}
