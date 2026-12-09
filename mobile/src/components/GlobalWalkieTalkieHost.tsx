import { useQueryClient } from '@tanstack/react-query';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { type Href, usePathname, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  endAiLiveActivity,
  endAllAiLiveActivities,
  getClassroomLiveMonitorState,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  fetchActiveChatRuns,
  getSupabaseClient,
  type ActiveBackgroundRun,
  type RecentlyCompletedRun,
} from '@/api';
import { LivingPiFab } from '@/components/LivingPiFab';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import {
  useAckAllRemindersMutation,
  useAckReminderMutation,
  useRemindersQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import {
  collectAppControlSnapshot,
  executeAppControlCommands,
  subscribeAppControlEvents,
  undoAppControlAction,
  type AppControlCommand,
} from '@/state/appControl';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  GroupedList,
  Row,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import type { FloatingBotStatusMode } from '@/ui/FloatingAiBot';
import { readRecordingUriAsBase64, releaseCallAudioSession } from '@/utils/audioPlayback';
import { normalizeMicLevelDb } from '@/utils/botCallState';
import { enqueueOfflineOutbox, persistFileForOutbox } from '@/utils/offlineOutbox';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import { makeUniqueRealtimeTopic, safeRemoveRealtimeChannel } from '@/utils/realtimeChannel';
import {
  sendWalkieTalkieCommand,
  undoVoiceAction,
  type VoiceCommandAction,
} from '@/utils/voiceCommandApi';

const WALKIE_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 24000,
  isMeteringEnabled: true,
  ios: {
    extension: '.m4a',
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    sampleRate: 16000,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 24000,
  },
};

type WalkiePhase = 'idle' | 'recording' | 'processing' | 'result';

interface ResultState {
  sessionId: string | null;
  transcript: string;
  summary: string;
  actions: VoiceCommandAction[];
  undoToken: string | null;
  undoLabel: string | null;
  msTotal: number;
  ok: boolean;
}

const BG_TOOL_LABELS: Record<string, string> = {
  edupi_produce_teaching_doc: '正在为你整理并排版文档',
  edupi_edit_docx: '正在无损精排 Word 文档',
  edupi_generate_word: '正在生成 Word 原生公式文档',
  edupi_generate_ppt: '正在制作 PPT 课件',
  edupi_generate_excel: '正在制作 Excel 表格',
  edupi_generate_pdf_latex: '正在排版印刷版 PDF',
  edupi_generate_image: '正在绘制教学配图',
  edupi_generate_diagram: '正在绘制中文图表',
  edupi_generate_audio: '正在合成教学音频',
  edupi_bundle_files: '正在打包备课文件',
  edupi_parse_document: '正在解析教学文档',
  edupi_python_compute: '正在 Python 精确验算',
  edupi_fetch_webpage: '正在抓取网页正文',
  edupi_web_search: '正在联网检索资料',
  zhixue_sync_now: '正在抓取智学网学情',
  zhixue_class_report: '正在分析智学网成绩',
  zhixue_student_trend: '正在追踪学生成绩波动',
};

function describeBackgroundRun(run: ActiveBackgroundRun): string {
  if (run.tool_status && run.tool_status !== 'running') {
    return run.tool_status;
  }
  if (run.tool_name && BG_TOOL_LABELS[run.tool_name]) {
    return BG_TOOL_LABELS[run.tool_name];
  }
  if (run.status === 'queued') return '已入队等待执行';
  return '正在后台思考与生成';
}

function describePathname(pathname: string): string {
  if (pathname.includes('tasks')) return '工作区（任务、作业、通知与产物）';
  if (pathname.includes('homeroom')) return '班务台（考勤、积分、留痕、值日）';
  if (pathname.includes('classes')) return '班级学生档案与图谱';
  if (pathname.includes('workbench')) return '教学积累（记忆、材料库、设置）';
  return '首页今日总览';
}

export function GlobalWalkieTalkieHost() {
  const { colors, isDark, radii, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { showToast } = useToast();

  const recorder = useAudioRecorder(WALKIE_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 80);

  const [phase, setPhase] = useState<WalkiePhase>('idle');
  const [cancelHover, setCancelHover] = useState(false);
  const [result, setResult] = useState<ResultState | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [classroomBg, setClassroomBg] = useState<{
    running: boolean;
    elapsedSec: number;
    lessonTitle: string;
    sliceCount: number;
    interrupted: boolean;
  } | null>(null);

  useEffect(() => {
    const syncClassroom = () => {
      const snap = getClassroomLiveMonitorState();
      if (snap && snap.running) {
        setClassroomBg({
          running: true,
          elapsedSec: snap.elapsedSec,
          lessonTitle: snap.lessonTitle || '课堂实录',
          sliceCount: snap.sliceCount,
          interrupted: snap.interrupted,
        });
      } else {
        setClassroomBg(null);
      }
    };
    syncClassroom();
    const timer = setInterval(syncClassroom, 3000);
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') syncClassroom();
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [pathname]);

  // Global Background AI Task Tracker & Ambient Breathing Halo State (M44)
  const [activeRuns, setActiveRuns] = useState<ActiveBackgroundRun[]>([]);
  const [completedBanner, setCompletedBanner] = useState<RecentlyCompletedRun | null>(null);
  const [completedGlowRun, setCompletedGlowRun] = useState<RecentlyCompletedRun | null>(null);
  const [botPokeToken, setBotPokeToken] = useState(0);
  const [botAlertSheetOpen, setBotAlertSheetOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const seenDoneIdsRef = useRef<Set<string>>(new Set());
  const completedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedGlowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const remindersQuery = useRemindersQuery(Boolean(workspaceId));
  const ackReminderMutation = useAckReminderMutation();
  const ackAllRemindersMutation = useAckAllRemindersMutation();
  const [ackingReminderId, setAckingReminderId] = useState<string | null>(null);
  const pendingReminders = useMemo(
    () => (remindersQuery.data ?? []).filter((r) => !r.acknowledged_at),
    [remindersQuery.data],
  );

  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type === 'close_sheet' && (ev.sheet === 'all' || ev.sheet === 'current')) {
        setBotAlertSheetOpen(false);
      }
    });
  }, []);

  const dismissCompletedGlow = useCallback(() => {
    setCompletedBanner(null);
    setCompletedGlowRun(null);
    if (completedTimerRef.current) clearTimeout(completedTimerRef.current);
    if (completedGlowTimerRef.current) clearTimeout(completedGlowTimerRef.current);
  }, []);

  const handleMarkSingleReminderRead = useCallback(
    async (reminderId: string) => {
      if (ackingReminderId || ackAllRemindersMutation.isPending) return;
      setAckingReminderId(reminderId);
      try {
        await ackReminderMutation.mutateAsync({ reminderId, acknowledged: true });
        triggerLightHaptic();
        if (pendingReminders.length <= 1) {
          dismissCompletedGlow();
          setBotAlertSheetOpen(false);
          showToast('已标为已读，呼吸灯已熄灭', 'success');
        } else {
          showToast('已标为已读', 'success');
        }
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '标记已读失败', 'error');
      } finally {
        setAckingReminderId(null);
      }
    },
    [
      ackAllRemindersMutation.isPending,
      ackReminderMutation,
      ackingReminderId,
      dismissCompletedGlow,
      pendingReminders.length,
      showToast,
    ],
  );

  const handleMarkAllRemindersRead = useCallback(async () => {
    if (ackAllRemindersMutation.isPending) return;
    dismissCompletedGlow();
    try {
      await ackAllRemindersMutation.mutateAsync();
      triggerSuccessHaptic();
      setBotAlertSheetOpen(false);
      showToast('已全部已读，呼吸灯已熄灭', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '全部已读失败', 'error');
    }
  }, [ackAllRemindersMutation, dismissCompletedGlow, showToast]);

  const recordingStartedAtRef = useRef(0);
  const activeHoldRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInFlightRef = useRef(false);
  const refreshPendingForceRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const refreshThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRunsSigRef = useRef('');
  const lastLiveSigRef = useRef('');
  const refreshActiveRunsRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const refreshActiveRuns = useCallback(async (force = false) => {
    if (!workspaceId) return;
    const now = Date.now();
    if (refreshInFlightRef.current) {
      if (force) refreshPendingForceRef.current = true;
      return;
    }
    if (!force && now - lastRefreshAtRef.current < 2800) {
      if (!refreshThrottleTimerRef.current) {
        const waitMs = Math.max(400, 2800 - (now - lastRefreshAtRef.current));
        refreshThrottleTimerRef.current = setTimeout(() => {
          refreshThrottleTimerRef.current = null;
          void refreshActiveRunsRef.current(false);
        }, waitMs);
      }
      return;
    }
    refreshInFlightRef.current = true;
    lastRefreshAtRef.current = now;
    try {
      const res = await fetchActiveChatRuns(workspaceId);
      const nextRunsSig = res.runs
        .map((r) => `${r.message_id}|${r.status}|${r.tool_name || ''}|${r.tool_status || ''}`)
        .join(';;');
      if (nextRunsSig !== lastRunsSigRef.current) {
        lastRunsSigRef.current = nextRunsSig;
        setActiveRuns(res.runs);
      }

      const nextIds = new Set(res.runs.map((r) => r.message_id));
      const hadActive = prevActiveIdsRef.current.size > 0;
      const finishedFromTracked = res.recently_completed.find(
        (c) =>
          !seenDoneIdsRef.current.has(c.message_id) &&
          (prevActiveIdsRef.current.has(c.message_id) || (hadActive && nextIds.size === 0)),
      );
      prevActiveIdsRef.current = nextIds;

      // Sync REAL iOS Dynamic Island & Lock Screen Live Activity + AI Studio Home Widget!
      // Deduplicated by signature so unchanged ticks NEVER spam ActivityKit IPC or App Group disk I/O.
      const leadRun = res.runs[0] ?? null;
      if (leadRun) {
        const stepText = describeBackgroundRun(leadRun);
        const runnerLabel = leadRun.runner_kind === 'desktop' ? '电脑端' : '云端';
        const progress = leadRun.status === 'queued' ? 0.18 : leadRun.tool_name ? 0.66 : 0.44;
        const liveSig = `${leadRun.session_id}|${leadRun.message_id}|${leadRun.status}|${stepText}|${progress}`;
        if (liveSig !== lastLiveSigRef.current) {
          lastLiveSigRef.current = liveSig;
          const startedMs = Date.parse(leadRun.started_at || '');
          startOrUpdateAiLiveActivity({
            sessionId: leadRun.session_id,
            activityKind: leadRun.tool_name?.startsWith('zhixue_') ? 'zhixue_sync' : 'ai_task',
            status: leadRun.status === 'queued' ? 'queued' : 'running',
            taskTitle: leadRun.session_title || '小派后台任务',
            stepText,
            runnerLabel,
            progress,
            startedAtEpoch: Number.isFinite(startedMs) ? startedMs / 1000 : Date.now() / 1000,
          });
          patchEduPiWidgetSnapshot({
            aiRunningTitle: leadRun.session_title || '小派后台任务',
            aiRunningStep: stepText,
            aiRunningSessionId: leadRun.session_id,
          });
        }
      } else if (finishedFromTracked) {
        lastLiveSigRef.current = '';
        seenDoneIdsRef.current.add(finishedFromTracked.message_id);
        triggerSuccessHaptic();
        setCompletedBanner(finishedFromTracked);
        setCompletedGlowRun(finishedFromTracked);
        setBotPokeToken((n) => n + 1);
        endAiLiveActivity({
          sessionId: finishedFromTracked.session_id,
          status: 'completed',
          taskTitle: finishedFromTracked.session_title || '后台任务已完成',
          stepText: finishedFromTracked.file_name
            ? `已生成 ${finishedFromTracked.file_name} · 点此打开`
            : '已完成 · 点此查看详情',
          fileName: finishedFromTracked.file_name,
          dismissAfterSeconds: 30,
        });
        patchEduPiWidgetSnapshot({
          aiRunningTitle: undefined,
          aiRunningStep: undefined,
          aiRunningSessionId: undefined,
          ...(finishedFromTracked.file_name ? { aiLastFileName: finishedFromTracked.file_name } : {}),
        });
        if (completedTimerRef.current) clearTimeout(completedTimerRef.current);
        completedTimerRef.current = setTimeout(() => {
          setCompletedBanner((cur) =>
            cur?.message_id === finishedFromTracked.message_id ? null : cur,
          );
        }, 7500);
        if (completedGlowTimerRef.current) clearTimeout(completedGlowTimerRef.current);
        completedGlowTimerRef.current = setTimeout(() => {
          setCompletedGlowRun((cur) =>
            cur?.message_id === finishedFromTracked.message_id ? null : cur,
          );
        }, 120_000);
        void queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
        void queryClient.invalidateQueries({ queryKey: ['artifacts'] });
      } else if (hadActive) {
        lastLiveSigRef.current = '';
        if (!getClassroomLiveMonitorState()?.running) {
          endAllAiLiveActivities();
        }
        patchEduPiWidgetSnapshot({
          aiRunningTitle: undefined,
          aiRunningStep: undefined,
          aiRunningSessionId: undefined,
        });
      }
    } catch {
      // ignore transient network errors
    } finally {
      refreshInFlightRef.current = false;
      if (refreshPendingForceRef.current) {
        refreshPendingForceRef.current = false;
        void refreshActiveRunsRef.current(true);
      }
    }
  }, [queryClient, workspaceId]);

  useEffect(() => {
    refreshActiveRunsRef.current = refreshActiveRuns;
  }, [refreshActiveRuns]);

  // Realtime subscription to workspace chat_messages + foreground refresh (throttled for streaming!)
  useEffect(() => {
    if (!workspaceId) return;
    const initTimer = setTimeout(() => {
      void refreshActiveRuns(true);
    }, 0);
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(makeUniqueRealtimeTopic(`global-runs:${workspaceId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'edupi',
          table: 'chat_messages',
          filter: `workspace_id=eq.${workspaceId}`,
        },
        (payload) => {
          const row = payload.new as { role?: string; status?: string } | undefined;
          if (row?.role !== 'assistant') return;
          const isTerminal =
            row.status === 'completed' ||
            row.status === 'error' ||
            row.status === 'failed' ||
            row.status === 'cancelled';
          void refreshActiveRuns(isTerminal);
        },
      )
      .subscribe();

    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void refreshActiveRuns(true);
    });

    return () => {
      clearTimeout(initTimer);
      if (refreshThrottleTimerRef.current) {
        clearTimeout(refreshThrottleTimerRef.current);
        refreshThrottleTimerRef.current = null;
      }
      safeRemoveRealtimeChannel(supabase, channel);
      appSub.remove();
      if (completedTimerRef.current) clearTimeout(completedTimerRef.current);
      if (completedGlowTimerRef.current) clearTimeout(completedGlowTimerRef.current);
    };
  }, [refreshActiveRuns, workspaceId]);

  // Single 1s elapsed counter + single 5s reconciliation poll ONLY while at least one background task is running
  useEffect(() => {
    if (activeRuns.length === 0) return;
    const tickId = setInterval(() => setNowTick(Date.now()), 1000);
    const pollId = setInterval(() => void refreshActiveRuns(false), 5000);
    return () => {
      clearInterval(tickId);
      clearInterval(pollId);
    };
  }, [activeRuns.length, refreshActiveRuns]);

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearDismissTimer();
  }, [clearDismissTimer]);

  const scheduleResultAutoDismiss = useCallback(
    (ms: number) => {
      clearDismissTimer();
      dismissTimerRef.current = setTimeout(() => {
        setPhase((cur) => (cur === 'result' ? 'idle' : cur));
        setResult(null);
      }, ms);
    },
    [clearDismissTimer],
  );

  const micEnergy = useMemo(
    () => (phase === 'recording' ? normalizeMicLevelDb(recorderState.metering) : 0),
    [phase, recorderState.metering],
  );

  const invalidateAllWorkspaceData = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['reminders'] });
    void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    void queryClient.invalidateQueries({ queryKey: ['l4Cockpit'] });
    if (wslh.linked) {
      void queryClient.invalidateQueries({ queryKey: ['wslh'] });
    }
  }, [queryClient, wslh.linked]);

  const handleLongPressStart = useCallback(async () => {
    if (!workspaceId) {
      showToast('工作区准备中，请稍候', 'warning');
      return;
    }
    if (getClassroomLiveMonitorState()?.running) {
      showToast('正在后台课堂实录中，请先结束实录后再使用语音对讲', 'warning');
      return;
    }
    clearDismissTimer();
    setResult(null);
    setCancelHover(false);
    activeHoldRef.current = true;

    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!activeHoldRef.current) return;
      if (!perm.granted) {
        activeHoldRef.current = false;
        showToast('需要开启麦克风权限才能使用语音对讲机', 'warning');
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });
      await recorder.prepareToRecordAsync();
      if (!activeHoldRef.current) {
        await releaseCallAudioSession();
        return;
      }
      recorder.record();
      recordingStartedAtRef.current = Date.now();
      setPhase('recording');
    } catch (err) {
      activeHoldRef.current = false;
      setPhase('idle');
      showToast(err instanceof Error ? err.message : '启动对讲机录音失败', 'error');
    }
  }, [clearDismissTimer, recorder, showToast, workspaceId]);

  const handleLongPressMove = useCallback((deltaY: number) => {
    if (!activeHoldRef.current) return;
    setCancelHover(deltaY < -64);
  }, []);

  const handleLongPressEnd = useCallback(
    async (cancelled: boolean) => {
      activeHoldRef.current = false;
      setCancelHover(false);

      const elapsedMs = Date.now() - recordingStartedAtRef.current;
      let uri: string | null = null;
      try {
        if (recorder.isRecording) {
          await recorder.stop();
        }
        uri = recorder.uri || null;
      } catch {
        // ignore stop error
      } finally {
        void releaseCallAudioSession();
      }

      if (cancelled) {
        setPhase('idle');
        triggerLightHaptic();
        return;
      }

      if (!uri || elapsedMs < 320) {
        setPhase('idle');
        showToast('按住小派说话，松手即刻执行', 'info');
        return;
      }

      setPhase('processing');
      try {
        const supabase = getSupabaseClient();
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || !workspaceId) {
          setPhase('idle');
          showToast('登录态已过期，请重新登录', 'error');
          return;
        }

        const audioB64 = await readRecordingUriAsBase64(uri);
        if (!audioB64) {
          setPhase('idle');
          showToast('未捕获到清晰语音，请重试', 'warning');
          return;
        }

        const res = await sendWalkieTalkieCommand({
          token,
          workspaceId,
          wslhSessionToken: wslh.linked ? wslh.getSessionToken() : null,
          wslhClassId: wslh.linked ? wslh.activeClassId : null,
          wslhClassName: wslh.linked ? wslh.activeClassName : null,
          screenContext: describePathname(pathname),
          clientAppState: collectAppControlSnapshot() as unknown as Record<string, unknown>,
          audioB64,
          audioFormat: 'm4a',
        });

        if (!res.ok) {
          triggerErrorHaptic();
          setPhase('idle');
          showToast(res.error || '未能完成语音指令', 'error');
          return;
        }

        const actions = Array.isArray(res.actions) ? res.actions : [];
        let localUndoToken: string | null = null;
        let localUndoLabel: string | null = null;
        const mergedAppCmds: AppControlCommand[] = [];
        const mergedLabels: string[] = [];
        const mergedScopes = new Set<string>();
        let firstActionId: string | undefined;
        for (const act of actions) {
          if (!act.ok) continue;
          if (act.app_control && Array.isArray(act.app_control.commands)) {
            if (!firstActionId && act.app_control.action_id) {
              firstActionId = act.app_control.action_id;
            }
            mergedAppCmds.push(...act.app_control.commands);
            if (act.app_control.summary || act.label) {
              mergedLabels.push(act.app_control.summary || act.label);
            }
          }
          if (Array.isArray(act.invalidate_scopes)) {
            for (const sc of act.invalidate_scopes) {
              if (typeof sc === 'string' && sc.trim()) mergedScopes.add(sc.trim());
            }
          }
        }
        if (mergedScopes.size > 0) {
          mergedAppCmds.push({ op: 'invalidate_queries', scopes: Array.from(mergedScopes) });
        }
        if (mergedAppCmds.length > 0) {
          const combinedSummary = mergedLabels.join('；') || res.spoken_summary || '已执行操作';
          const execRes = await executeAppControlCommands(mergedAppCmds, {
            actionId: firstActionId,
            summary: combinedSummary,
            silentToast: true,
          });
          if (execRes.undoToken) {
            localUndoToken = execRes.undoToken;
            localUndoLabel = combinedSummary;
          }
        }
        const reversible = actions.find((a) => a.ok && a.undo_token);
        if (actions.some((a) => a.ok)) {
          invalidateAllWorkspaceData();
        }
        triggerSuccessHaptic();
        setResult({
          sessionId: res.session_id ?? null,
          transcript: res.transcript || '',
          summary: res.spoken_summary || '已处理',
          actions,
          undoToken: localUndoToken ?? reversible?.undo_token ?? null,
          undoLabel: localUndoLabel ?? reversible?.label ?? null,
          msTotal: res.ms_total ?? 0,
          ok: true,
        });
        setPhase('result');
        scheduleResultAutoDismiss(localUndoToken || reversible ? 6200 : 4800);
      } catch (err) {
        if (isLikelyNetworkError(err) && workspaceId && uri) {
          const durableUri = persistFileForOutbox(uri, `walkie-${Date.now()}.m4a`);
          enqueueOfflineOutbox({
            workspaceId,
            kind: 'walkie_voice',
            label: '离线语音口述指令（联网自动执行）',
            payload: {
              audioUri: durableUri,
              screenContext: describePathname(pathname),
              wslhClassId: wslh.linked ? wslh.activeClassId : null,
              wslhClassName: wslh.linked ? wslh.activeClassName : null,
            },
          });
          triggerSuccessHaptic();
          setPhase('idle');
          showToast('当前弱网：语音指令已安全存入离线队列，联网后自动执行', 'info');
          return;
        }
        triggerErrorHaptic();
        setPhase('idle');
        showToast(err instanceof Error ? err.message : '语音执行失败', 'error');
      }
    },
    [
      invalidateAllWorkspaceData,
      pathname,
      recorder,
      scheduleResultAutoDismiss,
      showToast,
      workspaceId,
      wslh,
    ],
  );

  const handleUndo = useCallback(async () => {
    if (!result?.undoToken || undoing) return;
    if (result.undoToken.startsWith('undo_')) {
      setUndoing(true);
      clearDismissTimer();
      try {
        const ok = await undoAppControlAction(result.undoToken);
        if (ok) {
          triggerSuccessHaptic();
          setPhase('idle');
          setResult(null);
        } else {
          showToast('该项应用设置变更已无法撤销', 'info');
        }
      } finally {
        setUndoing(false);
      }
      return;
    }
    if (!workspaceId) return;
    setUndoing(true);
    clearDismissTimer();
    try {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('登录态已失效');
      const res = await undoVoiceAction({
        token,
        workspaceId,
        undoToken: result.undoToken,
      });
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '撤销失败', 'error');
        return;
      }
      invalidateAllWorkspaceData();
      triggerSuccessHaptic();
      setResult(null);
      setPhase('idle');
      showToast(`已撤销：${res.undone_label || '刚才的语音操作'}`, 'info');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '撤销失败', 'error');
    } finally {
      setUndoing(false);
    }
  }, [clearDismissTimer, invalidateAllWorkspaceData, result, showToast, undoing, workspaceId]);

  const bottomAboveTab = Math.max(insets.bottom, 10) + 74;
  const barWeights = [0.4, 0.85, 1.0, 0.72, 0.45];

  const primaryRun = activeRuns[0] ?? null;
  const primaryElapsedSec = primaryRun
    ? Math.max(1, Math.floor((nowTick - Date.parse(primaryRun.started_at || '')) / 1000) || 1)
    : 0;

  const activeCompletedRun = completedBanner || completedGlowRun;
  const hasAutoDeliveredReady = pendingReminders.some(
    (r) => r.title.startsWith('已为你备好：') || r.title.startsWith('已做好'),
  );
  const botStatusMode: FloatingBotStatusMode =
    phase === 'recording'
      ? 'listening'
      : activeRuns.length > 0 || phase === 'processing'
        ? 'working'
        : activeCompletedRun || hasAutoDeliveredReady
          ? 'completed'
          : pendingReminders.length > 0
            ? 'reminder'
            : 'idle';

  return (
    <>
      <LivingPiFab
        onPress={() => {
          setBotPokeToken((n) => n + 1);
          if (primaryRun) {
            router.push({ pathname: '/chat', params: { sessionId: primaryRun.session_id } } as unknown as Href);
          } else if (activeCompletedRun) {
            const sid = activeCompletedRun.session_id;
            setCompletedBanner(null);
            setCompletedGlowRun(null);
            router.push({ pathname: '/chat', params: { sessionId: sid } } as unknown as Href);
          } else if (pendingReminders.length > 0) {
            setBotAlertSheetOpen(true);
          } else {
            router.push('/chat' as Href);
          }
        }}
        onLongPressStart={() => void handleLongPressStart()}
        onLongPressMove={handleLongPressMove}
        onLongPressEnd={(cancelled) => void handleLongPressEnd(cancelled)}
        statusMode={botStatusMode}
        badgeCount={
          botStatusMode === 'reminder' || (botStatusMode === 'completed' && hasAutoDeliveredReady && !activeCompletedRun)
            ? pendingReminders.length
            : 0
        }
        micLevel={micEnergy}
        pokeToken={botPokeToken}
        bottomOffset={bottomAboveTab + (primaryRun || completedBanner ? 74 : 18)}
      />

      {/* Quick Reminder Popover when tapping Amber/Emerald-Breathing Living Pi */}
      <Sheet
        visible={botAlertSheetOpen}
        title={pendingReminders.length > 0 ? `小派有 ${pendingReminders.length} 条未读提醒` : '小派提醒已清空'}
        trailingLabel={pendingReminders.length > 0 ? '全部已读' : undefined}
        onTrailingPress={pendingReminders.length > 0 ? () => void handleMarkAllRemindersRead() : undefined}
        onClose={() => setBotAlertSheetOpen(false)}>
        <View style={{ gap: 14 }}>
          {pendingReminders.length > 0 ? (
            <GroupedList variant="flat">
              {pendingReminders.slice(0, 12).map((rem) => {
                const isBusy = ackingReminderId === rem.reminder_id || ackAllRemindersMutation.isPending;
                return (
                  <Row
                    key={rem.reminder_id}
                    title={rem.title}
                    subtitle={
                      rem.body
                        ? rem.body.slice(0, 56)
                        : rem.due_at
                          ? `提醒时间：${rem.due_at.slice(0, 16).replace('T', ' ')}`
                          : '待确认提醒'
                    }
                    icon="bell.badge.fill"
                    iconTone="accent"
                    trailing={
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`将「${rem.title}」标为已读`}
                        disabled={isBusy}
                        hitSlop={8}
                        onPress={(e) => {
                          e.stopPropagation();
                          void handleMarkSingleReminderRead(rem.reminder_id);
                        }}
                        style={[
                          styles.readPillBtn,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.pill,
                            opacity: isBusy ? 0.55 : 1,
                          },
                        ]}>
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          {ackingReminderId === rem.reminder_id ? '处理中' : '已读'}
                        </Text>
                      </Pressable>
                    }
                    onPress={() => {
                      void ackReminderMutation.mutateAsync({ reminderId: rem.reminder_id, acknowledged: true }).catch(() => {});
                      setBotAlertSheetOpen(false);
                      router.push({
                        pathname: '/chat',
                        params: {
                          ...(rem.session_id ? { sessionId: rem.session_id } : {}),
                          ...(rem.task_id ? { taskId: rem.task_id } : {}),
                          prompt: `请帮我处理提醒「${rem.title}」：${rem.body || '给我下一步建议并确认是否标记完成。'}`,
                        },
                      } as unknown as Href);
                    }}
                  />
                );
              })}
            </GroupedList>
          ) : null}

          <View style={{ gap: 10 }}>
            {pendingReminders.length > 0 ? (
              <Button
                title={ackAllRemindersMutation.isPending ? '正在标为已读…' : '全部已读（熄灭呼吸灯）'}
                icon="checkmark.circle"
                variant="secondary"
                loading={ackAllRemindersMutation.isPending}
                onPress={() => void handleMarkAllRemindersRead()}
                fullWidth
                size="lg"
              />
            ) : null}
            <Button
              title="直接找小派自由对话"
              icon="text.bubble"
              onPress={() => {
                setBotAlertSheetOpen(false);
                router.push('/chat' as Href);
              }}
              fullWidth
              size="lg"
            />
          </View>
        </View>
      </Sheet>

      {/* Global Live Background Task Capsule (cleanly docked below nav bar across ALL tabs) */}
      {phase === 'idle' && classroomBg?.running && !pathname.includes('classroom-live') ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`课堂实录进行中：${classroomBg.lessonTitle}，点此返回`}
          onPress={() => {
            triggerLightHaptic();
            router.push('/classroom-live' as Href);
          }}
          style={[
            styles.floatingCapsule,
            {
              top: insets.top + 52,
              backgroundColor: isDark ? 'rgba(24, 24, 22, 0.96)' : 'rgba(17, 17, 17, 0.95)',
              borderColor: classroomBg.interrupted ? colors.warning : colors.accent,
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.capsuleRow}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: classroomBg.interrupted ? colors.warning : colors.accent },
              ]}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700' }]}>
                {classroomBg.interrupted ? '实录等待恢复' : '后台课堂实录中'} · {classroomBg.lessonTitle}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  typography.caption1,
                  { color: 'rgba(255,255,255,0.74)', fontVariant: ['tabular-nums'] },
                ]}>
                已录 {String(Math.floor(classroomBg.elapsedSec / 60)).padStart(2, '0')}:
                {String(classroomBg.elapsedSec % 60).padStart(2, '0')} · {classroomBg.sliceCount} 段稳态保存
              </Text>
            </View>
            <View
              style={[
                styles.undoBtn,
                { backgroundColor: colors.accent, borderColor: colors.accent, borderRadius: radii.pill },
              ]}>
              <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>返回</Text>
            </View>
          </View>
        </Pressable>
      ) : phase === 'idle' && primaryRun ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`小派后台工作中：${primaryRun.session_title}，点此查看`}
          onPress={() => {
            triggerLightHaptic();
            router.push({ pathname: '/chat', params: { sessionId: primaryRun.session_id } } as unknown as Href);
          }}
          style={[
            styles.floatingCapsule,
            {
              top: insets.top + 52,
              backgroundColor: isDark ? 'rgba(24, 24, 22, 0.96)' : 'rgba(17, 17, 17, 0.95)',
              borderColor: colors.accent,
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.capsuleRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700' }]}>
                小派后台工作中 · {primaryRun.session_title}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  typography.caption1,
                  { color: 'rgba(255,255,255,0.74)', fontVariant: ['tabular-nums'] },
                ]}>
                {describeBackgroundRun(primaryRun)} · {primaryElapsedSec}s
                {activeRuns.length > 1 ? ` · 共 ${activeRuns.length} 项` : ''}
              </Text>
            </View>
            <View
              style={[
                styles.undoBtn,
                { backgroundColor: colors.accent, borderColor: colors.accent, borderRadius: radii.pill },
              ]}>
              <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>查看</Text>
            </View>
          </View>
        </Pressable>
      ) : phase === 'idle' && completedBanner ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`后台任务已完成：${completedBanner.file_name || completedBanner.session_title}`}
          onPress={() => {
            const sid = completedBanner.session_id;
            dismissCompletedGlow();
            triggerLightHaptic();
            router.push({ pathname: '/chat', params: { sessionId: sid } } as unknown as Href);
          }}
          style={[
            styles.floatingCapsule,
            {
              top: insets.top + 52,
              backgroundColor: colors.surface,
              borderColor: colors.success,
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.capsuleRow}>
            <SymbolIcon name="checkmark.circle.fill" size={18} color={colors.success} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                已完成：{completedBanner.file_name || completedBanner.session_title}
              </Text>
              <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                点此直接预览、下载或一键发微信
              </Text>
            </View>
            <View
              style={[
                styles.undoBtn,
                { backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: radii.pill },
              ]}>
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>打开</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="标为已知晓并关闭提示"
              hitSlop={8}
              onPress={(e) => {
                e.stopPropagation();
                dismissCompletedGlow();
                triggerLightHaptic();
              }}
              style={[
                styles.readPillBtn,
                { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.pill },
              ]}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>知道了</Text>
            </Pressable>
          </View>
        </Pressable>
      ) : null}

      {phase === 'recording' ? (
        <View
          pointerEvents="none"
          style={[
            styles.floatingCapsule,
            {
              bottom: bottomAboveTab,
              backgroundColor: cancelHover
                ? colors.danger
                : isDark
                  ? 'rgba(24, 24, 22, 0.96)'
                  : 'rgba(17, 17, 17, 0.94)',
              borderColor: cancelHover ? colors.danger : 'rgba(255,255,255,0.14)',
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.capsuleRow}>
            <View style={[styles.liveDot, { backgroundColor: cancelHover ? '#FFFFFF' : colors.success }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700' }]}>
                {cancelHover ? '松开手指，取消发送' : '正在听，松手即办…'}
              </Text>
              <Text numberOfLines={1} style={[typography.caption1, { color: 'rgba(255,255,255,0.72)' }]}>
                {cancelHover
                  ? '已滑离语音发送区'
                  : wslh.linked
                    ? `直连班务（${wslh.activeClassName || '当前班'}）· 上滑取消`
                    : '建任务 / 设提醒 / 记观察 · 上滑取消'}
              </Text>
            </View>
            {!cancelHover ? (
              <View style={styles.barsRow}>
                {barWeights.map((w, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.bar,
                      {
                        height: 24,
                        backgroundColor: colors.success,
                        transform: [{ scaleY: Math.max(0.25, Math.min(1, 0.25 + micEnergy * w * 0.75)) }],
                      },
                    ]}
                  />
                ))}
              </View>
            ) : (
              <SymbolIcon name="xmark.circle.fill" size={20} color="#FFFFFF" />
            )}
          </View>
        </View>
      ) : null}

      {phase === 'processing' ? (
        <View
          style={[
            styles.floatingCapsule,
            {
              bottom: bottomAboveTab,
              backgroundColor: isDark ? 'rgba(24, 24, 22, 0.96)' : 'rgba(17, 17, 17, 0.94)',
              borderColor: 'rgba(255,255,255,0.12)',
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.capsuleRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '600', flex: 1 }]}>
              小派正在极速处理…
            </Text>
          </View>
        </View>
      ) : null}

      {phase === 'result' && result ? (
        <View
          style={[
            styles.floatingCapsule,
            {
              bottom: bottomAboveTab,
              backgroundColor: colors.surface,
              borderColor: colors.borderStrong,
              borderRadius: radii.lg,
              shadowColor: colors.shadowColor,
            },
          ]}>
          <View style={styles.resultTop}>
            <SymbolIcon name="checkmark.circle.fill" size={18} color={colors.success} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                numberOfLines={2}
                style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                {result.summary}
              </Text>
              {result.transcript ? (
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textDim }]}>
                  “{result.transcript}”
                </Text>
              ) : null}
            </View>
            {result.sessionId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="在对话中继续"
                onPress={() => {
                  const sid = result.sessionId;
                  clearDismissTimer();
                  setResult(null);
                  setPhase('idle');
                  triggerLightHaptic();
                  if (sid) {
                    router.push({ pathname: '/chat', params: { sessionId: sid } } as unknown as Href);
                  }
                }}
                style={[
                  styles.undoBtn,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  续聊
                </Text>
              </Pressable>
            ) : null}
            {result.undoToken ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="撤销刚才的语音操作"
                disabled={undoing}
                onPress={() => void handleUndo()}
                style={[
                  styles.undoBtn,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: colors.accent,
                    borderRadius: radii.pill,
                  },
                ]}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                  {undoing ? '撤销中' : '撤销'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭提示"
              hitSlop={8}
              onPress={() => {
                clearDismissTimer();
                setResult(null);
                setPhase('idle');
              }}>
              <SymbolIcon name="xmark" size={13} color={colors.textDim} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  floatingCapsule: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 55,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  capsuleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  liveDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 24,
  },
  bar: {
    width: 3,
    borderRadius: 1.5,
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  undoBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
  },
  readPillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
