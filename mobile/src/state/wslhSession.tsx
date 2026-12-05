import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';

import {
  clearWslhCredentials,
  configureWslhAuthBridge,
  readWslhCredentials,
  saveWslhCredentials,
  wslhApi,
  type WslhAuthClassOption,
  type WslhAuthContext,
  type WslhPublicSession,
  type WslhSessionProfile,
} from '@/api/wslh';
import { useSession } from './session';

const REFRESH_THRESHOLD_MS = 48 * 60 * 60 * 1000;
const APNS_HEX_TOKEN_RE = /^(?:[a-f0-9]{2}){32,100}$/i;

interface WslhSessionContextValue {
  linked: boolean;
  restoring: boolean;
  profile: WslhSessionProfile | null;
  authContext: WslhAuthContext | null;
  activeClassId: string;
  activeClassName: string;
  classes: WslhAuthClassOption[];
  isSubjectTeacher: boolean;
  error: string | null;
  getSessionToken: () => string | null;
  completeLogin: (params: {
    session: WslhPublicSession;
    sessionToken: string;
    sessionExpiresAt: number;
  }) => Promise<void>;
  selectClass: (classId: string) => Promise<void>;
  refreshAuthContext: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const WslhSessionContext = createContext<WslhSessionContextValue | null>(null);

export function WslhSessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const edupiUserId = session?.user.id ?? null;
  const prevEdupiUserIdRef = useRef<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const registeredPushTokenRef = useRef<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [profile, setProfile] = useState<WslhSessionProfile | null>(null);
  const [authContext, setAuthContext] = useState<WslhAuthContext | null>(null);
  const [error, setError] = useState<string | null>(null);

  const syncPushToken = useCallback(async (classId: string, sessionToken: string) => {
    if (Platform.OS !== 'ios' || !Device.isDevice || !classId) return;
    try {
      const perm = await Notifications.getPermissionsAsync();
      if (perm.status !== 'granted') return;
      const devicePush = await Notifications.getDevicePushTokenAsync();
      const rawToken = typeof devicePush?.data === 'string' ? devicePush.data.trim() : '';
      if (!APNS_HEX_TOKEN_RE.test(rawToken)) return;
      await wslhApi.push.register(rawToken, classId, sessionToken);
      registeredPushTokenRef.current = rawToken;
    } catch {
      // Best-effort APNs pre-wiring; never block session hydration
    }
  }, []);

  const clearLocal = useCallback(
    async (targetUserId?: string | null) => {
      const uid = targetUserId !== undefined ? targetUserId : edupiUserId;
      tokenRef.current = null;
      registeredPushTokenRef.current = null;
      setLinked(false);
      setProfile(null);
      setAuthContext(null);
      setError(null);
      await clearWslhCredentials(uid).catch(() => {});
      queryClient.removeQueries({ queryKey: ['wslh'] });
    },
    [edupiUserId, queryClient],
  );

  const hydrateAuthContext = useCallback(
    async (token: string) => {
      try {
        const ctx = await wslhApi.getAuthContext(token);
        setAuthContext(ctx);
        if (ctx) {
          const nextProfile: WslhSessionProfile = {
            teacherName: ctx.teacherName || '班主任',
            className: ctx.className || '',
            classId: ctx.classId || '',
            classIds: Array.isArray(ctx.classIds) ? ctx.classIds : [],
            role: ctx.role || 'head_teacher',
          };
          setProfile(nextProfile);
          if (ctx.classId) {
            void syncPushToken(ctx.classId, token);
          }
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : '班务上下文加载失败');
      }
    },
    [syncPushToken],
  );

  useEffect(() => {
    configureWslhAuthBridge({
      getToken: () => tokenRef.current,
      onTokenRotated: async (nextToken, nextExpiresAt, nextSession) => {
        tokenRef.current = nextToken;
        const nextProf = nextSession?.profile ?? profile;
        await saveWslhCredentials(
          {
            sessionToken: nextToken,
            sessionExpiresAt: nextExpiresAt,
            profile: nextProf ?? null,
          },
          edupiUserId,
        );
        if (nextProf) setProfile(nextProf);
      },
      onUnauthorized: () => {
        void clearLocal();
      },
    });
  }, [clearLocal, edupiUserId, profile]);

  useEffect(() => {
    const prevUid = prevEdupiUserIdRef.current;
    prevEdupiUserIdRef.current = edupiUserId;

    // Synchronously invalidate prior tokenRef so no outgoing request uses a stale teacher's token
    const switchedOrSignedOut = Boolean(prevUid && prevUid !== edupiUserId);
    const staleToken = switchedOrSignedOut ? tokenRef.current : null;
    const stalePush = switchedOrSignedOut ? registeredPushTokenRef.current : null;
    if (switchedOrSignedOut || !edupiUserId) {
      tokenRef.current = null;
      registeredPushTokenRef.current = null;
    }

    let active = true;
    void (async () => {
      if (switchedOrSignedOut && prevUid) {
        queryClient.removeQueries({ queryKey: ['wslh'] });
        if (staleToken) {
          void wslhApi.push.unregister(stalePush || undefined, staleToken).catch(() => {});
        }
        await clearWslhCredentials(prevUid).catch(() => {});
        if (!active) return;
        setLinked(false);
        setProfile(null);
        setAuthContext(null);
        setError(null);
      }

      if (!edupiUserId) {
        await Promise.resolve();
        if (!active) return;
        setLinked(false);
        setProfile(null);
        setAuthContext(null);
        setError(null);
        setRestoring(false);
        return;
      }

      try {
        const stored = await readWslhCredentials(edupiUserId);
        if (!active) return;
        if (!stored?.sessionToken) {
          setLinked(false);
          setProfile(null);
          setAuthContext(null);
          setRestoring(false);
          return;
        }
        tokenRef.current = stored.sessionToken;
        setProfile(stored.profile);
        setLinked(true);

        const now = Date.now();
        const shouldRefresh =
          stored.sessionExpiresAt > 0 && stored.sessionExpiresAt - now < REFRESH_THRESHOLD_MS;

        if (shouldRefresh) {
          try {
            const refreshed = await wslhApi.refreshSession(stored.sessionToken);
            if (!active) return;
            tokenRef.current = refreshed.sessionToken;
            setProfile(refreshed.session.profile);
            await saveWslhCredentials(
              {
                sessionToken: refreshed.sessionToken,
                sessionExpiresAt: refreshed.sessionExpiresAt,
                profile: refreshed.session.profile,
              },
              edupiUserId,
            );
          } catch {
            // Fall through to verify existing token with /api/desktop/session
          }
        }

        const currentToken = tokenRef.current;
        if (!currentToken) {
          if (active) setRestoring(false);
          return;
        }

        const sessionRes = await wslhApi.getSession(currentToken);
        if (!active) return;
        if (!sessionRes.authenticated) {
          await clearLocal(edupiUserId);
          setRestoring(false);
          return;
        }
        if (sessionRes.profile) {
          setProfile(sessionRes.profile);
        }
        await hydrateAuthContext(currentToken);
      } catch {
        // Transient offline start keeps cached profile & retries on demand
      } finally {
        if (active) setRestoring(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [clearLocal, edupiUserId, hydrateAuthContext, queryClient]);

  const completeLogin = useCallback(
    async (params: {
      session: WslhPublicSession;
      sessionToken: string;
      sessionExpiresAt: number;
    }) => {
      tokenRef.current = params.sessionToken;
      setProfile(params.session.profile);
      setLinked(true);
      setError(null);
      await saveWslhCredentials(
        {
          sessionToken: params.sessionToken,
          sessionExpiresAt: params.sessionExpiresAt,
          profile: params.session.profile,
        },
        edupiUserId,
      );
      await hydrateAuthContext(params.sessionToken);
      await queryClient.invalidateQueries({ queryKey: ['wslh'] });
    },
    [edupiUserId, hydrateAuthContext, queryClient],
  );

  const selectClass = useCallback(
    async (classId: string) => {
      if (!tokenRef.current) return;
      await wslhApi.selectClass(classId);
      const latestToken = tokenRef.current;
      if (latestToken) {
        await hydrateAuthContext(latestToken);
      }
      await queryClient.invalidateQueries({ queryKey: ['wslh'] });
    },
    [hydrateAuthContext, queryClient],
  );

  const refreshAuthContext = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    await hydrateAuthContext(token);
  }, [hydrateAuthContext]);

  const disconnect = useCallback(async () => {
    const token = tokenRef.current;
    const pushToken = registeredPushTokenRef.current;
    if (token) {
      await wslhApi.push.unregister(pushToken || undefined, token).catch(() => {});
      await wslhApi.logout(token).catch(() => {});
    }
    await clearLocal();
  }, [clearLocal]);

  const activeClassId = authContext?.classId || profile?.classId || '';
  const activeClassName = authContext?.className || profile?.className || '';

  const classes = useMemo<WslhAuthClassOption[]>(() => {
    if (Array.isArray(authContext?.classes) && authContext.classes.length > 0) {
      return authContext.classes;
    }
    const ids = authContext?.classIds || profile?.classIds || [];
    return ids.map((id) => ({
      classId: id,
      className: id === activeClassId && activeClassName ? activeClassName : id,
    }));
  }, [activeClassId, activeClassName, authContext?.classIds, authContext?.classes, profile?.classIds]);

  const isSubjectTeacher = useMemo(() => {
    if (!authContext) return false;
    if (authContext.role === 'subject_teacher') return true;
    return Boolean(
      (authContext.subjectMemberships || []).some(
        (m) => m.classId === activeClassId && m.status !== 'inactive',
      ),
    );
  }, [activeClassId, authContext]);

  const getSessionToken = useCallback(() => tokenRef.current, []);

  const value = useMemo<WslhSessionContextValue>(
    () => ({
      linked,
      restoring,
      profile,
      authContext,
      activeClassId,
      activeClassName,
      classes,
      isSubjectTeacher,
      error,
      getSessionToken,
      completeLogin,
      selectClass,
      refreshAuthContext,
      disconnect,
    }),
    [
      activeClassId,
      activeClassName,
      authContext,
      classes,
      completeLogin,
      disconnect,
      error,
      getSessionToken,
      isSubjectTeacher,
      linked,
      profile,
      refreshAuthContext,
      restoring,
      selectClass,
    ],
  );

  return <WslhSessionContext.Provider value={value}>{children}</WslhSessionContext.Provider>;
}

export function useWslhSession(): WslhSessionContextValue {
  const ctx = useContext(WslhSessionContext);
  if (!ctx) throw new Error('useWslhSession must be used inside WslhSessionProvider');
  return ctx;
}
