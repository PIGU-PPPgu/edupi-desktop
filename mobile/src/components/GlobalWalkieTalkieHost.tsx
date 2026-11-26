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
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getSupabaseClient } from '@/api';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  FloatingAiBot,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { readRecordingUriAsBase64, releaseCallAudioSession } from '@/utils/audioPlayback';
import { normalizeMicLevelDb } from '@/utils/botCallState';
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

  const recordingStartedAtRef = useRef(0);
  const activeHoldRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          undoToken: reversible?.undo_token ?? null,
          undoLabel: reversible?.label ?? null,
          msTotal: res.ms_total ?? 0,
          ok: true,
        });
        setPhase('result');
        scheduleResultAutoDismiss(reversible ? 6200 : 4800);
      } catch (err) {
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
    if (!result?.undoToken || !workspaceId || undoing) return;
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

  return (
    <>
      <FloatingAiBot
        onPress={() => router.push('/chat' as Href)}
        onLongPressStart={() => void handleLongPressStart()}
        onLongPressMove={handleLongPressMove}
        onLongPressEnd={(cancelled) => void handleLongPressEnd(cancelled)}
        isListening={phase === 'recording'}
        bottomOffset={bottomAboveTab + 18}
      />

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
            <View style={[styles.liveDot, { backgroundColor: cancelHover ? '#FFFFFF' : '#34D399' }]} />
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
                        height: 6 + Math.round(micEnergy * w * 18),
                        backgroundColor: '#34D399',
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
    borderWidth: StyleSheet.hairlineWidth * 1.5,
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
});
