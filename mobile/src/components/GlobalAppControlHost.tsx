// Global Full-App Control Host (M60)
// Mounted once at RootNavigator (`_layout.tsx`) so BOTH Text Chat and Full-Duplex Voice
// can open/close ANY sheet or modal, navigate to ANY route (or go back), switch workspace/class,
// trigger demos, refresh React Query caches, and surface instant undo feedback from ANY screen.

import { useQueryClient } from '@tanstack/react-query';
import { type Href, usePathname, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  endAiLiveActivity,
  getLiveActivityStatus,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  claimDeviceMcpCall,
  completeDeviceMcpCall,
  getSupabaseClient,
  triggerUrgentCall,
} from '@/api';
import { executeDeviceMcpRequestDirect } from '@/utils/questionBankDirect';
import { makeUniqueRealtimeTopic, safeRemoveRealtimeChannel } from '@/utils/realtimeChannel';
import { AccountSheet } from '@/components/AccountSheet';
import { CalendarImportSheet } from '@/components/CalendarImportSheet';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import { ClassRoleSheet } from '@/components/ClassRoleSheet';
import { ClassroomStandardsSheet } from '@/components/ClassroomStandardsSheet';
import { CoreCapabilitiesSheet } from '@/components/CoreCapabilitiesSheet';
import { GlobalSearchSheet } from '@/components/GlobalSearchSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { HomeroomCustomizeSheet } from '@/components/HomeroomCustomizeSheet';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { OnboardingWelcomeModal } from '@/components/OnboardingGuide';
import { ProactiveDeliveryPolicySheet } from '@/components/ProactiveDeliveryPolicySheet';
import { QuickSnapSheet, type QuickSnapScene } from '@/components/QuickSnapSheet';
import { RealtimeCallModal } from '@/components/RealtimeCallModal';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { UrgentCallSettingsSheet } from '@/components/UrgentCallSettingsSheet';
import { emitLocalUrgentCall } from '@/components/UrgentIncomingCallHost';
import { ReleaseChangelogSheet } from '@/components/WhatsNewModal';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import {
  broadcastCloseLocalSheets,
  hydrateExecutedAppActions,
  registerAppControlRuntime,
  registerInAppBrowserHandler,
  type AppNavTarget,
  type AppSheetTarget,
} from '@/state/appControl';
import { useResolvedClassRole } from '@/state/classRole';
import {
  queryKeys,
  useAiModelConfigQuery,
  useChatSessionsQuery,
  useDashboardData,
  useL4CockpitQuery,
  useSaveL4PolicyMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWorkspaceUiConfig, workspaceUiConfigQueryKey } from '@/state/workspaceUiConfig';
import { useWslhSession } from '@/state/wslhSession';
import { triggerSuccessHaptic, useToast } from '@/ui';

function resolveRouteForTarget(
  target: AppNavTarget,
  params?: Record<string, string>,
): Href {
  switch (target) {
    case 'home':
      return '/(tabs)' as Href;
    case 'classes':
      return '/(tabs)/classes' as Href;
    case 'homeroom':
      return '/(tabs)/homeroom' as Href;
    case 'tasks':
      return '/(tabs)/tasks' as Href;
    case 'workbench':
      return '/(tabs)/workbench' as Href;
    case 'chat':
      return {
        pathname: '/chat',
        params: params ?? {},
      } as unknown as Href;
    case 'classroom_live':
      return {
        pathname: '/classroom-live',
        params: params ?? {},
      } as unknown as Href;
    case 'schedule':
      return '/schedule' as Href;
    case 'settings':
      return '/settings' as Href;
    case 'zhixue':
      return '/zhixue' as Href;
    case 'question_bank':
      return '/question-bank' as Href;
    case 'templates':
      return '/templates' as Href;
    case 'classroom_studio':
      return {
        pathname: '/classroom-studio',
        params: params ?? {},
      } as unknown as Href;
    case 'mentor_pair':
      return {
        pathname: '/classroom-studio',
        params: { ...(params ?? {}), tab: 'mentor' },
      } as unknown as Href;
    case 'homework_action':
      return {
        pathname: '/homework-action',
        params: params ?? {},
      } as unknown as Href;
    case 'cloud_space':
      return {
        pathname: '/cloud-space',
        params: params ?? {},
      } as unknown as Href;
    case 'student': {
      const sid = (params?.studentId || params?.id || '').trim();
      if (sid) {
        return `/student/${encodeURIComponent(sid)}` as Href;
      }
      return '/(tabs)/classes' as Href;
    }
  }
}

let activeDeviceMcpDrainTrigger: (() => void) | null = null;

export function triggerDeviceMcpBridgeDrain(): void {
  try {
    activeDeviceMcpDrainTrigger?.();
  } catch {
    // ignore
  }
}

export function GlobalAppControlHost() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { workspaceId, workspaces, selectWorkspace } = useSession();
  const uiCfg = useWorkspaceUiConfig();
  const wslh = useWslhSession();
  const { students, timetable, upcomingCalendar } = useDashboardData();

  const [activeSheet, setActiveSheet] = useState<AppSheetTarget | null>(null);
  const [sheetParams, setSheetParams] = useState<Record<string, string>>({});

  const needAiOrPolicy =
    activeSheet === 'delivery_policy' || activeSheet === 'onboarding';
  const l4CockpitQuery = useL4CockpitQuery(activeSheet === 'delivery_policy');
  const saveL4PolicyMutation = useSaveL4PolicyMutation();
  const aiConfigQuery = useAiModelConfigQuery(needAiOrPolicy);
  const sessionsQuery = useChatSessionsQuery(activeSheet === 'onboarding');

  const classRole = useResolvedClassRole({
    linked: wslh.linked,
    classId: wslh.activeClassId,
    className: wslh.activeClassName,
    isSubjectTeacher: wslh.isSubjectTeacher,
    timetable,
  });

  const stateRef = useRef({
    pathname,
    activeSheet,
    workspaceId,
    workspaces,
    wslh,
  });
  useEffect(() => {
    stateRef.current = {
      pathname,
      activeSheet,
      workspaceId,
      workspaces,
      wslh,
    };
  }, [activeSheet, pathname, workspaceId, workspaces, wslh]);

  const sheetTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const browserPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void hydrateExecutedAppActions();
    const unregBrowser = registerInAppBrowserHandler((url, title) => {
      if (sheetTransitionTimerRef.current) {
        clearTimeout(sheetTransitionTimerRef.current);
        sheetTransitionTimerRef.current = null;
      }
      if (browserPushTimerRef.current) {
        clearTimeout(browserPushTimerRef.current);
        browserPushTimerRef.current = null;
      }
      const fromChat = stateRef.current.pathname.includes('/chat') ? '1' : '0';
      setActiveSheet(null);
      broadcastCloseLocalSheets('all');
      browserPushTimerRef.current = setTimeout(() => {
        browserPushTimerRef.current = null;
        if (!mountedRef.current) return;
        router.push({
          pathname: '/in-app-browser',
          params: {
            url,
            title: title || '',
            fromChat,
          },
        } as unknown as Href);
      }, 120);
    });
    return () => {
      mountedRef.current = false;
      unregBrowser();
      if (sheetTransitionTimerRef.current) {
        clearTimeout(sheetTransitionTimerRef.current);
        sheetTransitionTimerRef.current = null;
      }
      if (browserPushTimerRef.current) {
        clearTimeout(browserPushTimerRef.current);
        browserPushTimerRef.current = null;
      }
    };
  }, [router]);

  const closeActiveSheet = useCallback((sheet?: AppSheetTarget | 'current' | 'all') => {
    if (sheetTransitionTimerRef.current) {
      clearTimeout(sheetTransitionTimerRef.current);
      sheetTransitionTimerRef.current = null;
    }
    setActiveSheet((prev) => {
      if (!prev) return null;
      if (!sheet || sheet === 'all' || sheet === 'current' || prev === sheet) {
        return null;
      }
      return prev;
    });
  }, []);

  const openSheet = useCallback((sheet: AppSheetTarget, params?: Record<string, string>) => {
    if (sheetTransitionTimerRef.current) {
      clearTimeout(sheetTransitionTimerRef.current);
      sheetTransitionTimerRef.current = null;
    }
    // Dismiss any screen-local modals before presenting a global sheet so iOS never stacks Modals
    broadcastCloseLocalSheets('all');
    const prevSheet = stateRef.current.activeSheet;
    if (prevSheet && prevSheet !== sheet) {
      setActiveSheet(null);
      sheetTransitionTimerRef.current = setTimeout(() => {
        sheetTransitionTimerRef.current = null;
        setSheetParams(params ?? {});
        setActiveSheet(sheet);
      }, 340);
      return;
    }
    setSheetParams(params ?? {});
    setActiveSheet(sheet);
  }, []);

  const navigateToTarget = useCallback(
    (target: AppNavTarget, params?: Record<string, string>) => {
      // Dismiss any global modal first so navigation is cleanly visible
      setActiveSheet((prev) => (prev === 'realtime_call' ? prev : null));
      const href = resolveRouteForTarget(target, params);
      if (
        target === 'home' ||
        target === 'classes' ||
        target === 'homeroom' ||
        target === 'tasks' ||
        target === 'workbench'
      ) {
        router.navigate(href);
      } else {
        router.push(href);
      }
    },
    [router],
  );

  const goBack = useCallback(() => {
    if (stateRef.current.activeSheet) {
      setActiveSheet(null);
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.navigate('/(tabs)' as Href);
    }
  }, [router]);

  const switchWorkspace = useCallback(
    async (nextWorkspaceId: string): Promise<boolean> => {
      const clean = nextWorkspaceId.trim();
      if (!clean) return false;
      const lower = clean.toLowerCase();
      const target = stateRef.current.workspaces.find(
        (w) => w.id === clean || w.id.toLowerCase().startsWith(lower),
      );
      if (!target) return false;
      await selectWorkspace(target.id);
      return true;
    },
    [selectWorkspace],
  );

  const switchWslhClass = useCallback(async (classIdOrName: string): Promise<boolean> => {
    const q = classIdOrName.trim().toLowerCase();
    if (!q || !stateRef.current.wslh.linked) return false;
    const match = stateRef.current.wslh.classes.find(
      (c) =>
        c.classId.toLowerCase() === q ||
        c.className.toLowerCase() === q ||
        c.className.toLowerCase().includes(q),
    );
    if (!match) return false;
    await stateRef.current.wslh.selectClass(match.classId);
    return true;
  }, []);

  const triggerDemo = useCallback(
    async (demo: 'live_activity' | 'urgent_call_instant'): Promise<boolean> => {
      if (demo === 'live_activity') {
        const st = getLiveActivityStatus();
        if (!st.ok || st.enabled === false) {
          showToast('请先在 iPhone「设置 → EduPi → 实时活动」开启权限', 'warning');
          return false;
        }
        const demoId = `agent-island-${Date.now()}`;
        const res = startOrUpdateAiLiveActivity({
          sessionId: demoId,
          activityKind: 'ai_task',
          status: 'running',
          taskTitle: '小派正在后台处理教学任务',
          stepText: '灵动岛演示已开启（上滑回桌面或锁屏可查看）',
          runnerLabel: '云端',
          progress: 0.62,
        });
        if (!res.ok) {
          showToast(`灵动岛启动受限：${res.error || '请在真机测试'}`, 'warning');
          return false;
        }
        triggerSuccessHaptic();
        setTimeout(() => {
          endAiLiveActivity({
            sessionId: demoId,
            status: 'completed',
            taskTitle: '小派后台任务演示完成',
            stepText: '实际任务会在灵动岛实时同步进度',
            dismissAfterSeconds: 10,
          });
        }, 9000);
        return true;
      }

      if (demo === 'urgent_call_instant') {
        const wsId = stateRef.current.workspaceId;
        if (!wsId) return false;
        const res = await triggerUrgentCall(wsId, {
          title: '小派即时紧急来电演示',
          briefing:
            '老师您好，这是按您的指令立刻拨通的小派语音来电演示。您现在可以直接开口和我交代接下来的安排。',
          urgency: 'urgent',
          category: 'manual',
          delaySeconds: 0,
        });
        setActiveSheet(null);
        setTimeout(() => {
          emitLocalUrgentCall(res.call);
        }, 280);
        return true;
      }
      return false;
    },
    [showToast],
  );

  const invalidateQueries = useCallback(
    (scopes?: string[]) => {
      const wsId = stateRef.current.workspaceId;
      if (!scopes || scopes.length === 0 || scopes.includes('all')) {
        void queryClient.invalidateQueries();
        return;
      }
      for (const sc of scopes) {
        if (sc === 'harness' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.harness(wsId) });
        } else if (sc === 'l4' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.l4Cockpit(wsId) });
        } else if (sc === 'standards' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(wsId) });
        } else if (sc === 'recordings' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.classroomRecordings(wsId) });
        } else if (sc === 'connectors' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.connectors(wsId) });
        } else if (sc === 'reminders' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.reminders(wsId) });
        } else if ((sc === 'tasks' || sc === 'schedule' || sc === 'students') && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(wsId) });
        } else if (sc === 'ai_config' && wsId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.aiModelConfig(wsId) });
        } else if (sc === 'workspace_ui_config' && wsId) {
          void queryClient.invalidateQueries({ queryKey: workspaceUiConfigQueryKey(wsId) });
        } else if (sc === 'classroom_studios' && wsId) {
          void queryClient.invalidateQueries({ queryKey: ['classroom-studios', wsId] });
        } else {
          void queryClient.invalidateQueries();
        }
      }
    },
    [queryClient],
  );

  const runtime = useMemo(
    () => ({
      navigate: navigateToTarget,
      goBack,
      openSheet,
      closeSheet: closeActiveSheet,
      switchWorkspace,
      switchWslhClass,
      triggerDemo,
      invalidateQueries,
      getNavAndWorkspaceState: () => ({
        currentRoute: stateRef.current.pathname || '/',
        openSheet: stateRef.current.activeSheet,
        workspaceId: stateRef.current.workspaceId,
        workspaces: stateRef.current.workspaces.map((w) => ({ id: w.id, mode: w.mode })),
        wslhLinked: stateRef.current.wslh.linked,
        wslhActiveClassId: stateRef.current.wslh.activeClassId,
        wslhActiveClassName: stateRef.current.wslh.activeClassName,
        wslhClasses: stateRef.current.wslh.classes.map((c) => ({
          classId: c.classId,
          className: c.className,
        })),
      }),
      showActionToast: (summary: string) => {
        showToast(summary, 'success');
      },
    }),
    [
      closeActiveSheet,
      goBack,
      invalidateQueries,
      navigateToTarget,
      openSheet,
      showToast,
      switchWorkspace,
      switchWslhClass,
      triggerDemo,
    ],
  );

  useEffect(() => registerAppControlRuntime(runtime), [runtime]);

  // M61: On-Device Mainland-IP Question Bank MCP Bridge (21cnjy & region-blocked providers)
  // Executes cloud-queued `question_bank_mcp_call` tasks directly from the teacher's iPhone
  // with zero overhead while idle: woken instantaneously by chat_messages Realtime updates
  // (+ short burst checks during streaming turns and AppState resume).
  const mcpDrainingRef = useRef(false);
  const mcpBurstTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const drainPendingDeviceMcpCalls = useCallback(async () => {
    const wsId = stateRef.current.workspaceId;
    if (!wsId || mcpDrainingRef.current) return;
    mcpDrainingRef.current = true;
    try {
      const runtimeId = `ios-device-${wsId.slice(0, 8)}`;
      for (let loops = 0; loops < 4; loops += 1) {
        const res = await claimDeviceMcpCall(wsId, runtimeId);
        const claimed = res?.claimed;
        if (!claimed?.request_id) break;
        try {
          const exec = await executeDeviceMcpRequestDirect(claimed);
          await completeDeviceMcpCall(wsId, {
            requestId: claimed.request_id,
            ok: true,
            responseJson: exec.responseJson,
            refreshedOAuth: exec.refreshedOAuth,
          });
        } catch (execErr) {
          await completeDeviceMcpCall(wsId, {
            requestId: claimed.request_id,
            ok: false,
            errorMessage: execErr instanceof Error ? execErr.message : '本机执行题库 MCP 失败',
          }).catch(() => {});
        }
      }
    } catch {
      // Non-fatal: transient network hiccup or auth not ready
    } finally {
      mcpDrainingRef.current = false;
    }
  }, []);

  const seenMcpStreamingIdsRef = useRef<Set<string>>(new Set());
  const lastMcpBurstAtRef = useRef(0);

  const scheduleMcpDrainBurst = useCallback(
    (mode: 'urgent' | 'gentle' = 'urgent') => {
      const now = Date.now();
      if (mode === 'urgent' && now - lastMcpBurstAtRef.current < 1500 && mcpBurstTimersRef.current.length > 0) {
        return;
      }
      lastMcpBurstAtRef.current = now;
      for (const t of mcpBurstTimersRef.current) clearTimeout(t);
      mcpBurstTimersRef.current = [];
      const delays =
        mode === 'urgent'
          ? [0, 700, 2000, 4200, 7500, 12000, 18000]
          : [1800, 6000, 13000];
      for (const ms of delays) {
        const id = setTimeout(() => {
          void drainPendingDeviceMcpCalls();
        }, ms);
        mcpBurstTimersRef.current.push(id);
      }
    },
    [drainPendingDeviceMcpCalls],
  );

  useEffect(() => {
    activeDeviceMcpDrainTrigger = () => scheduleMcpDrainBurst('urgent');
    return () => {
      if (activeDeviceMcpDrainTrigger) {
        activeDeviceMcpDrainTrigger = null;
      }
    };
  }, [scheduleMcpDrainBurst]);

  useEffect(() => {
    if (!workspaceId) return;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(makeUniqueRealtimeTopic(`device-mcp-bridge:${workspaceId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'edupi',
          table: 'chat_messages',
          filter: `workspace_id=eq.${workspaceId}`,
        },
        (payload) => {
          const row = payload.new as
            | { message_id?: string; role?: string; status?: string; tool_name?: string | null }
            | undefined;
          if (!row) return;
          if (row.tool_name === 'cn21jy_edu_resource' || row.tool_name === 'jyeoo_question_bank') {
            scheduleMcpDrainBurst('urgent');
          } else if (row.role === 'assistant' && row.status === 'streaming') {
            // Only kick off ONE gentle background probe per assistant turn (never on every streaming chunk!)
            const mid = row.message_id || 'active';
            if (!seenMcpStreamingIdsRef.current.has(mid)) {
              if (seenMcpStreamingIdsRef.current.size > 40) seenMcpStreamingIdsRef.current.clear();
              seenMcpStreamingIdsRef.current.add(mid);
              scheduleMcpDrainBurst('gentle');
            }
          } else if (
            row.role === 'assistant' &&
            (row.status === 'completed' || row.status === 'error' || row.status === 'failed' || row.status === 'cancelled')
          ) {
            if (row.message_id) seenMcpStreamingIdsRef.current.delete(row.message_id);
            for (const t of mcpBurstTimersRef.current) clearTimeout(t);
            mcpBurstTimersRef.current = [];
          }
        },
      )
      .subscribe();

    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void drainPendingDeviceMcpCalls();
      }
    });

    // Check once on mount in case a request was already pending
    const initTimer = setTimeout(() => {
      void drainPendingDeviceMcpCalls();
    }, 600);

    return () => {
      clearTimeout(initTimer);
      for (const t of mcpBurstTimersRef.current) clearTimeout(t);
      mcpBurstTimersRef.current = [];
      appSub.remove();
      safeRemoveRealtimeChannel(supabase, channel);
    };
  }, [drainPendingDeviceMcpCalls, scheduleMcpDrainBurst, workspaceId]);

  const quickSnapScene = (sheetParams.scene as QuickSnapScene | undefined) || 'board';
  const isOwnerAccount = Boolean(aiConfigQuery.data?.quota?.is_owner);

  return (
    <>
      <QuickSnapSheet
        visible={activeSheet === 'quick_snap'}
        onClose={() => closeActiveSheet('quick_snap')}
        initialScene={quickSnapScene}
        todayTimetable={timetable}
        students={students}
        onOpenCalendarImport={(photoUri, fileName) => {
          closeActiveSheet('quick_snap');
          router.push({
            pathname: '/schedule',
            params: { sharedFileUri: photoUri, sharedFileName: fileName },
          } as unknown as Href);
        }}
      />
      <GlobalSearchSheet
        visible={activeSheet === 'global_search'}
        onClose={() => closeActiveSheet('global_search')}
      />
      <ClassroomStandardsSheet
        visible={activeSheet === 'classroom_standards'}
        onClose={() => closeActiveSheet('classroom_standards')}
        workspaceId={workspaceId}
      />
      <AiModelConfigSheet
        visible={activeSheet === 'ai_config'}
        onClose={() => closeActiveSheet('ai_config')}
      />
      <HarnessSkillsMcpSheet
        visible={activeSheet === 'harness_skills'}
        onClose={() => closeActiveSheet('harness_skills')}
      />
      <CoreCapabilitiesSheet
        visible={activeSheet === 'core_capabilities'}
        onClose={() => closeActiveSheet('core_capabilities')}
      />
      <ChinaConnectorsSheet
        visible={activeSheet === 'connectors'}
        onClose={() => closeActiveSheet('connectors')}
      />
      <ReminderInboxSheet
        visible={activeSheet === 'reminders'}
        onClose={() => closeActiveSheet('reminders')}
      />
      <UrgentCallSettingsSheet
        visible={activeSheet === 'urgent_call'}
        onClose={() => closeActiveSheet('urgent_call')}
      />
      <AccountSheet
        visible={activeSheet === 'account'}
        onClose={() => closeActiveSheet('account')}
      />
      <WslhConnectSheet
        visible={activeSheet === 'wslh_connect'}
        onClose={() => closeActiveSheet('wslh_connect')}
      />
      <ReleaseChangelogSheet
        visible={activeSheet === 'changelog'}
        onClose={() => closeActiveSheet('changelog')}
      />
      <CalendarImportSheet
        visible={activeSheet === 'calendar_import'}
        workspaceId={workspaceId}
        onClose={() => closeActiveSheet('calendar_import')}
        onCommitted={() => {
          invalidateQueries(['schedule', 'tasks']);
          closeActiveSheet('calendar_import');
        }}
      />
      <TaskFormSheet
        visible={activeSheet === 'task_create'}
        onClose={() => closeActiveSheet('task_create')}
      />
      <ObservationFormSheet
        visible={activeSheet === 'observation_create'}
        onClose={() => closeActiveSheet('observation_create')}
      />
      <ClassRoleSheet
        visible={activeSheet === 'class_role'}
        className={wslh.activeClassName || undefined}
        currentConfig={classRole.config}
        isManualOverride={classRole.isManualOverride}
        onSave={async (next) => {
          await classRole.setRole(next);
          showToast('已更新本班教师身份', 'success');
        }}
        onResetAuto={async () => {
          await classRole.resetToAuto();
          showToast('已恢复自动识别身份', 'info');
        }}
        onClose={() => closeActiveSheet('class_role')}
      />
      <HomeroomCustomizeSheet
        visible={activeSheet === 'homeroom_customize'}
        config={uiCfg.config}
        saving={uiCfg.isSaving}
        onSave={uiCfg.savePatch}
        onReset={uiCfg.resetConfig}
        onClose={() => closeActiveSheet('homeroom_customize')}
      />
      <ProactiveDeliveryPolicySheet
        visible={activeSheet === 'delivery_policy'}
        onClose={() => closeActiveSheet('delivery_policy')}
        l4Cockpit={l4CockpitQuery.data ?? null}
        savingPolicy={saveL4PolicyMutation.isPending}
        onSavePolicy={(patch) => {
          void saveL4PolicyMutation
            .mutateAsync(patch)
            .then(() => {
              triggerSuccessHaptic();
              showToast('已同步主动交付策略', 'success');
            })
            .catch(() => showToast('同步策略失败', 'error'));
        }}
        onStartStyleChat={(_type, prompt) => {
          closeActiveSheet('delivery_policy');
          navigateToTarget('chat', { prompt });
        }}
        onSavedToast={(msg) => showToast(msg, 'success')}
      />
      <OnboardingWelcomeModal
        visible={activeSheet === 'onboarding'}
        progress={{
          isOwner: isOwnerAccount,
          hasAiReady: isOwnerAccount || Boolean(aiConfigQuery.data?.has_custom_key),
          hasSchedule: timetable.length > 0 || upcomingCalendar.length > 0,
          hasStudents: students.length > 0 || wslh.linked,
          hasChat: (sessionsQuery.data?.sessions?.length ?? 0) > 0,
          voiceTrialRemaining: Number(aiConfigQuery.data?.quota?.voice_trial_remaining ?? 3),
        }}
        onClose={() => closeActiveSheet('onboarding')}
        onOpenAiConfig={() => openSheet('ai_config')}
        onOpenSchedule={() => navigateToTarget('schedule')}
        onOpenClasses={() => navigateToTarget('classes')}
        onOpenChatWithPrompt={(prompt) => navigateToTarget('chat', prompt ? { prompt } : undefined)}
      />
      {activeSheet === 'realtime_call' ? (
        <RealtimeCallModal
          visible
          workspaceId={workspaceId}
          sessionId={sheetParams.sessionId || null}
          screenContext={pathname || '/'}
          onClose={() => closeActiveSheet('realtime_call')}
        />
      ) : null}
    </>
  );
}
