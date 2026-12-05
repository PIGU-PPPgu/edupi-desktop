import * as SecureStore from 'expo-secure-store';

import { largeSecureStore } from '../secureStorage';
import type { WslhSessionProfile } from './types';

const TOKEN_KEY = 'edupi.wslh.sessionToken';
const EXPIRES_KEY = 'edupi.wslh.sessionExpiresAt';
const PROFILE_KEY = 'edupi.wslh.profile';

export interface StoredWslhCredentials {
  sessionToken: string;
  sessionExpiresAt: number;
  profile: WslhSessionProfile | null;
}

/**
 * Security boundary (Red Line 4):
 * Wslh sessionToken is stored strictly in iOS Keychain via expo-secure-store.
 * Never written to AsyncStorage, logs, or Supabase.
 */
export async function readWslhCredentials(): Promise<StoredWslhCredentials | null> {
  const [token, rawExp, rawProfile] = await Promise.all([
    largeSecureStore.getItem(TOKEN_KEY),
    SecureStore.getItemAsync(EXPIRES_KEY),
    largeSecureStore.getItem(PROFILE_KEY),
  ]);
  if (!token || !token.trim()) return null;
  const expiresAt = rawExp ? Number(rawExp) : 0;
  let profile: WslhSessionProfile | null = null;
  if (rawProfile) {
    try {
      profile = JSON.parse(rawProfile) as WslhSessionProfile;
    } catch {
      profile = null;
    }
  }
  return {
    sessionToken: token.trim(),
    sessionExpiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
    profile,
  };
}

export async function saveWslhCredentials(creds: StoredWslhCredentials): Promise<void> {
  await Promise.all([
    largeSecureStore.setItem(TOKEN_KEY, creds.sessionToken),
    SecureStore.setItemAsync(EXPIRES_KEY, String(Math.round(creds.sessionExpiresAt || 0))),
    creds.profile
      ? largeSecureStore.setItem(PROFILE_KEY, JSON.stringify(creds.profile))
      : largeSecureStore.removeItem(PROFILE_KEY),
  ]);
}

export async function clearWslhCredentials(): Promise<void> {
  await Promise.all([
    largeSecureStore.removeItem(TOKEN_KEY),
    SecureStore.deleteItemAsync(EXPIRES_KEY),
    largeSecureStore.removeItem(PROFILE_KEY),
  ]);
}
