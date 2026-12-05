import { type Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  createCloudWorkspace,
  fetchWorkspaces,
  getSavedWorkspaceId,
  getSupabaseClient,
  setSavedWorkspaceId,
  signInWithPassword,
  signOutAccount,
  type WorkspaceRecord,
} from '@/api';
import {
  clearDeviceSessionData,
  unregisterDevicePushTokensBestEffort,
} from '@/utils/deviceSessionCleanup';
import {
  clearPersistedQueryCache,
  getHydratedQueryCacheUserId,
  setPersistedQueryCacheUserId,
} from '@/utils/queryCachePersist';

export type AuthPhase = 'restoring' | 'unauthenticated' | 'ready';

interface SessionContextValue {
  phase: AuthPhase;
  session: Session | null;
  accountLabel: string;
  workspaces: WorkspaceRecord[];
  workspaceId: string | null;
  activeWorkspace: WorkspaceRecord | null;
  workspaceLoading: boolean;
  workspaceError: string | null;
  signIn: (account: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  reloadWorkspaces: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function resolveAccountLabel(session: Session | null): string {
  if (!session?.user) return '';
  const email = session.user.email || '';
  if (email.endsWith('@edupi.local')) {
    return email.slice(0, -'@edupi.local'.length);
  }
  return email || session.user.id.slice(0, 8);
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<AuthPhase>('restoring');
  const [session, setSession] = useState<Session | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const epochRef = useRef(0);

  const loadWorkspacesForSession = useCallback(async (activeSession: Session, epoch: number) => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const list = await fetchWorkspaces();
      if (epochRef.current !== epoch) return;

      let chosenId: string | null = null;
      const savedId = await getSavedWorkspaceId(activeSession.user.id);
      if (epochRef.current !== epoch) return;

      if (savedId && list.some((ws) => ws.id === savedId)) {
        chosenId = savedId;
      } else if (list.length > 0) {
        chosenId = list[0].id;
      } else {
        chosenId = await createCloudWorkspace();
        if (epochRef.current !== epoch) return;
        const refreshedList = await fetchWorkspaces();
        if (epochRef.current !== epoch) return;
        setWorkspaces(refreshedList);
        setWorkspaceId(chosenId);
        await setSavedWorkspaceId(activeSession.user.id, chosenId);
        setPhase('ready');
        return;
      }

      setWorkspaces(list);
      setWorkspaceId(chosenId);
      await setSavedWorkspaceId(activeSession.user.id, chosenId);
      setPhase('ready');
    } catch (error) {
      if (epochRef.current !== epoch) return;
      const message = error instanceof Error ? error.message : '无法获取工作区列表。';
      setWorkspaceError(message);
      setPhase('ready');
    } finally {
      if (epochRef.current === epoch) {
        setWorkspaceLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const supabase = getSupabaseClient();

    const bootstrap = async () => {
      const epoch = ++epochRef.current;
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted || epochRef.current !== epoch) return;
        const current = data.session;
        setSession(current);
        if (!current) {
          setWorkspaces([]);
          setWorkspaceId(null);
          setPhase('unauthenticated');
          return;
        }
        const hydratedOwner = getHydratedQueryCacheUserId();
        if (hydratedOwner && hydratedOwner !== current.user.id) {
          clearPersistedQueryCache();
          queryClient.clear();
        }
        setPersistedQueryCacheUserId(current.user.id);
        await loadWorkspacesForSession(current, epoch);
      } catch {
        if (!mounted || epochRef.current !== epoch) return;
        setSession(null);
        setPersistedQueryCacheUserId(null);
        setPhase('unauthenticated');
      }
    };

    void bootstrap();

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !nextSession) {
        epochRef.current += 1;
        setSession((prev) => {
          void clearDeviceSessionData({ userId: prev?.user.id ?? null });
          return null;
        });
        setWorkspaces([]);
        setWorkspaceId(null);
        setWorkspaceError(null);
        queryClient.clear();
        setPhase('unauthenticated');
        return;
      }
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setPersistedQueryCacheUserId(nextSession.user.id);
        setSession(nextSession);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadWorkspacesForSession, queryClient]);

  const signIn = useCallback(
    async (account: string, password: string) => {
      const epoch = ++epochRef.current;
      const prevUserId = session?.user.id ?? getHydratedQueryCacheUserId();
      const nextSession = await signInWithPassword(account, password);
      if (epochRef.current !== epoch) return;
      if (prevUserId && prevUserId !== nextSession.user.id) {
        await clearDeviceSessionData({ userId: prevUserId }).catch(() => {});
      } else {
        clearPersistedQueryCache();
      }
      queryClient.clear();
      setPersistedQueryCacheUserId(nextSession.user.id);
      setSession(nextSession);
      await loadWorkspacesForSession(nextSession, epoch);
    },
    [loadWorkspacesForSession, queryClient, session?.user.id],
  );

  const signOut = useCallback(async () => {
    const userId = session?.user.id ?? null;
    const activeWsId = workspaceId;
    epochRef.current += 1;
    // Deactivate device push token while JWT is still valid (capped at 1.8s)
    await unregisterDevicePushTokensBestEffort(activeWsId).catch(() => {});
    await signOutAccount();
    if (userId) {
      await setSavedWorkspaceId(userId, null).catch(() => {});
    }
    await clearDeviceSessionData({ userId }).catch(() => {});
    queryClient.clear();
    setSession(null);
    setWorkspaces([]);
    setWorkspaceId(null);
    setWorkspaceError(null);
    setPhase('unauthenticated');
  }, [queryClient, session, workspaceId]);

  const selectWorkspace = useCallback(
    async (nextWorkspaceId: string) => {
      if (!session || nextWorkspaceId === workspaceId) return;
      setWorkspaceId(nextWorkspaceId);
      await setSavedWorkspaceId(session.user.id, nextWorkspaceId);
      await queryClient.invalidateQueries();
    },
    [queryClient, session, workspaceId],
  );

  const reloadWorkspaces = useCallback(async () => {
    if (!session) return;
    const epoch = epochRef.current;
    await loadWorkspacesForSession(session, epoch);
  }, [loadWorkspacesForSession, session]);

  const activeWorkspace = useMemo(
    () => workspaces.find((ws) => ws.id === workspaceId) ?? null,
    [workspaceId, workspaces],
  );

  const accountLabel = useMemo(() => resolveAccountLabel(session), [session]);

  const value = useMemo<SessionContextValue>(
    () => ({
      phase,
      session,
      accountLabel,
      workspaces,
      workspaceId,
      activeWorkspace,
      workspaceLoading,
      workspaceError,
      signIn,
      signOut,
      selectWorkspace,
      reloadWorkspaces,
    }),
    [
      accountLabel,
      activeWorkspace,
      phase,
      reloadWorkspaces,
      selectWorkspace,
      session,
      signIn,
      signOut,
      workspaceError,
      workspaceId,
      workspaceLoading,
      workspaces,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return ctx;
}
