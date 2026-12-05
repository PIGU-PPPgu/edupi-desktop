import * as SecureStore from 'expo-secure-store';

import { largeSecureStore } from '../secureStorage';
import type { WslhSessionProfile } from './types';

const LEGACY_TOKEN_KEY = 'edupi.wslh.sessionToken';
const LEGACY_EXPIRES_KEY = 'edupi.wslh.sessionExpiresAt';
const LEGACY_PROFILE_KEY = 'edupi.wslh.profile';
const LEGACY_OWNER_KEY = 'edupi.wslh.legacyOwnerUserId';

function safeKeySegment(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
}

function scopedKeys(userId?: string | null) {
  const clean = typeof userId === 'string' && userId.trim() ? safeKeySegment(userId.trim()) : '';
  if (!clean) {
    return {
      tokenKey: LEGACY_TOKEN_KEY,
      expiresKey: LEGACY_EXPIRES_KEY,
      profileKey: LEGACY_PROFILE_KEY,
    };
  }
  const pfx = `edupi.wslh.u.${clean}`;
  return {
    tokenKey: `${pfx}.sessionToken`,
    expiresKey: `${pfx}.sessionExpiresAt`,
    profileKey: `${pfx}.profile`,
  };
}

export interface StoredWslhCredentials {
  sessionToken: string;
  sessionExpiresAt: number;
  profile: WslhSessionProfile | null;
}

function parseProfile(raw: string | null): WslhSessionProfile | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as WslhSessionProfile;
  } catch {
    return null;
  }
}

/**
 * Security boundary (Red Line 4 + M79 account isolation):
 * Wslh sessionToken is stored strictly in iOS Keychain via expo-secure-store,
 * scoped by the active EduPi userId so switching accounts on a shared device
 * never inherits another teacher's live Wslh session.
 */
export async function readWslhCredentials(
  ownerUserId?: string | null,
): Promise<StoredWslhCredentials | null> {
  if (!ownerUserId || !ownerUserId.trim()) return null;
  const keys = scopedKeys(ownerUserId);
  const [token, rawExp, rawProfile] = await Promise.all([
    largeSecureStore.getItem(keys.tokenKey),
    SecureStore.getItemAsync(keys.expiresKey),
    largeSecureStore.getItem(keys.profileKey),
  ]);
  if (token && token.trim()) {
    const expiresAt = rawExp ? Number(rawExp) : 0;
    return {
      sessionToken: token.trim(),
      sessionExpiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
      profile: parseProfile(rawProfile),
    };
  }

  // One-time seamless migration for already-signed-in single-user devices
  const [legacyToken, legacyExp, legacyProfile, legacyOwner] = await Promise.all([
    largeSecureStore.getItem(LEGACY_TOKEN_KEY),
    SecureStore.getItemAsync(LEGACY_EXPIRES_KEY),
    largeSecureStore.getItem(LEGACY_PROFILE_KEY),
    SecureStore.getItemAsync(LEGACY_OWNER_KEY),
  ]);
  if (!legacyToken || !legacyToken.trim()) return null;
  if (legacyOwner && legacyOwner !== ownerUserId.trim()) {
    return null;
  }
  const expiresAt = legacyExp ? Number(legacyExp) : 0;
  const migrated: StoredWslhCredentials = {
    sessionToken: legacyToken.trim(),
    sessionExpiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
    profile: parseProfile(legacyProfile),
  };
  await saveWslhCredentials(migrated, ownerUserId).catch(() => {});
  await Promise.all([
    largeSecureStore.removeItem(LEGACY_TOKEN_KEY).catch(() => {}),
    SecureStore.deleteItemAsync(LEGACY_EXPIRES_KEY).catch(() => {}),
    largeSecureStore.removeItem(LEGACY_PROFILE_KEY).catch(() => {}),
    SecureStore.setItemAsync(LEGACY_OWNER_KEY, ownerUserId.trim()).catch(() => {}),
  ]);
  return migrated;
}

export async function saveWslhCredentials(
  creds: StoredWslhCredentials,
  ownerUserId?: string | null,
): Promise<void> {
  if (!ownerUserId || !ownerUserId.trim()) return;
  const keys = scopedKeys(ownerUserId);
  await Promise.all([
    largeSecureStore.setItem(keys.tokenKey, creds.sessionToken),
    SecureStore.setItemAsync(keys.expiresKey, String(Math.round(creds.sessionExpiresAt || 0))),
    creds.profile
      ? largeSecureStore.setItem(keys.profileKey, JSON.stringify(creds.profile))
      : largeSecureStore.removeItem(keys.profileKey),
  ]);
}

export async function clearWslhCredentials(ownerUserId?: string | null): Promise<void> {
  const ops: Promise<unknown>[] = [
    largeSecureStore.removeItem(LEGACY_TOKEN_KEY).catch(() => {}),
    SecureStore.deleteItemAsync(LEGACY_EXPIRES_KEY).catch(() => {}),
    largeSecureStore.removeItem(LEGACY_PROFILE_KEY).catch(() => {}),
    SecureStore.deleteItemAsync(LEGACY_OWNER_KEY).catch(() => {}),
  ];
  if (ownerUserId && ownerUserId.trim()) {
    const keys = scopedKeys(ownerUserId);
    ops.push(
      largeSecureStore.removeItem(keys.tokenKey).catch(() => {}),
      SecureStore.deleteItemAsync(keys.expiresKey).catch(() => {}),
      largeSecureStore.removeItem(keys.profileKey).catch(() => {}),
    );
  }
  await Promise.all(ops);
}
