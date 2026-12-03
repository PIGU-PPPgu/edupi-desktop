// Dedicated Deep Tool Voice Call Workspace (39 EduPi/Wslh/Connector Tools + Spoken Approval + Qwen TTS/ASR)
// Kept cleanly separate from RealtimeCallModal (pure human-like living Bot call).
// Uses React Native core Animated API & BotAvatarCanvas only.

import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  executeWorkspaceConnectorAction,
  fetchChatMessages,
  sendMobileChatMessage,
  synthesizeVoiceTts,
  transcribeVoiceAsr,
  type QwenVoiceOption,
} from '@/api';
import { BotAvatarCanvas } from '@/components/BotAvatarCanvas';
import { extractConnectorActionsFromMarkdown } from '@/components/ConnectorActionCard';
import { extractWslhActionsFromMarkdown } from '@/components/WslhActionConfirmCard';
import { useTheme } from '@/theme';
import {
  IconButton,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  playBase64Audio,
  prepareCallAudioSession,
  readRecordingUriAsBase64,
  releaseCallAudioSession,
  stopActiveAudioPlayback,
} from '@/utils/audioPlayback';
import {
  isSpeechActiveDb,
  normalizeMicLevelDb,
  type BotCallState,
} from '@/utils/botCallState';
import {
  detectSpokenConsent,
  narrateToolCall,
  rewriteMarkdownForSpeech,
} from '@/utils/speechText';

type DeepCallPhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'awaiting_approval';

interface CallLogEntry {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
}

interface PendingApprovalAction {
  kind: 'connector';
  connectorId: string;
  title?: string;
  content: string;
  repo?: string;
  summaryText: string;
}

interface VoiceCallModalProps {
  visible: boolean;
  workspaceId: string | null;
  sessionId: string | null;
  wslhSessionToken?: string | null;
  onSessionChanged?: (sessionId: string) => void;
  onMessagesUpdated?: () => void;
  onSwitchToRealtimeCall?: () => void;
  onClose: () => void;
}

const VOICE_OPTIONS: QwenVoiceOption[] = [
  { id: 'longanqian', label: '龙安倩', desc: '温暖自然' },
  { id: 'longanlingxi', label: '龙安灵汐', desc: '轻快亲和' },
  { id: 'longanlingxin', label: '龙安灵心', desc: '知性沉稳' },
  { id: 'longanlufeng', label: '龙安路风', desc: '清朗男声' },
];

const PCM16_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 256000,
  isMeteringEnabled: true,
  android: {
    outputFormat: 'default',
    audioEncoder: 'default',
  },
  ios: {
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/wav',
  },
};

export function VoiceCallModal({
  visible,
  workspaceId,
  sessionId,
  wslhSessionToken,
  onSessionChanged,
  onMessagesUpdated,
  onSwitchToRealtimeCall,
  onClose,
}: VoiceCallModalProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [voice, setVoice] = useState<string>('longanqian');
  const [phase, setPhase] = useState<DeepCallPhase>('idle');
  const [autoLoop, setAutoLoop] = useState(true);
  const [muted, setMuted] = useState(false);
  const [liveStatus, setLiveStatus] = useState('深度工具通话就绪，直接开口或点击说话');
  const [liveToolChip, setLiveToolChip] = useState<string | null>(null);
  const [callLog, setCallLog] = useState<CallLogEntry[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalAction | null>(null);
  const [textFallbackOpen, setTextFallbackOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');

  const activeSessionRef = useRef<string | null>(sessionId);
  const mountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const phaseRef = useRef<DeepCallPhase>('idle');
  const voiceRef = useRef<string>(voice);
  const autoLoopRef = useRef<boolean>(autoLoop);
  const mutedRef = useRef<boolean>(muted);
  const pendingApprovalRef = useRef<PendingApprovalAction | null>(null);
  const turnSeqRef = useRef(0);
  const processingStopRef = useRef(false);

  const noiseFloorRef = useRef(-52);
  const hasSpokenRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);

  const recorder = useAudioRecorder(PCM16_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 120);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    activeSessionRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    autoLoopRef.current = autoLoop;
  }, [autoLoop]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    pendingApprovalRef.current = pendingApproval;
  }, [pendingApproval]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopActiveAudioPlayback();
    };
  }, []);

  const appendLog = useCallback((role: CallLogEntry['role'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setCallLog((prev) => [
      ...prev.slice(-14),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text: clean },
    ]);
  }, []);

  const speakShortText = useCallback(
    async (
      text: string,
      seqGuard: number,
      opts?: { skipRewrite?: boolean; reportError?: boolean },
    ): Promise<boolean> => {
      if (!workspaceId || !mountedRef.current || !visibleRef.current || turnSeqRef.current !== seqGuard) {
        return false;
      }
      try {
        const tts = await synthesizeVoiceTts(workspaceId, {
          text,
          voice: voiceRef.current,
          skipRewrite: opts?.skipRewrite === true,
        });
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seqGuard) return false;
        setPhase('speaking');
        setLiveStatus('小派正在播报（轻点下方可随时插话打断）');
        await playBase64Audio(tts.audio_base64, tts.mime, { keepCallSession: true });
        return mountedRef.current && visibleRef.current && turnSeqRef.current === seqGuard;
      } catch (err) {
        if (opts?.reportError && mountedRef.current && turnSeqRef.current === seqGuard) {
          const msg = err instanceof Error ? err.message : '语音播报失败';
          setLiveStatus(msg);
          showToast(msg, 'error');
        }
        return false;
      }
    },
    [showToast, workspaceId],
  );

  const startListening = useCallback(async () => {
    if (!visibleRef.current || !mountedRef.current || mutedRef.current) return;
    stopActiveAudioPlayback();
    processingStopRef.current = false;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!mountedRef.current || !visibleRef.current) return;
      if (!perm.granted) {
        setPhase('idle');
        setLiveStatus('请在系统设置中开启麦克风权限，或点底部「打字说」');
        return;
      }
      await prepareCallAudioSession();
      if (recorder.isRecording) {
        await recorder.stop().catch(() => {});
      }
      await recorder.prepareToRecordAsync();
      noiseFloorRef.current = -52;
      hasSpokenRef.current = false;
      silenceSinceRef.current = null;
      recordStartedAtRef.current = Date.now();
      recorder.record();
      setPhase('listening');
      setLiveStatus(
        pendingApprovalRef.current
          ? '请口头说「确认执行」或「取消」'
          : '正在聆听… 说完停顿片刻自动调用工具',
      );
      triggerLightHaptic();
    } catch (err) {
      if (!mountedRef.current) return;
      setPhase('idle');
      setLiveStatus(err instanceof Error ? err.message : '麦克风启动失败，可点底部「打字说」');
    }
  }, [recorder]);

  // Auto-arm microphone when opening Deep Tool Call
  useEffect(() => {
    if (!visible) return;
    const seq = ++turnSeqRef.current;
    void (async () => {
      await Promise.resolve();
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      setMuted(false);
      setLiveToolChip(null);
      setPendingApproval(null);
      await startListening();
    })();

    return () => {
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      if (recorder.isRecording) {
        void recorder.stop().catch(() => {});
      }
    };
  }, [visible, startListening, recorder]);

  const handleApprovalSpokenTurn = useCallback(
    async (transcript: string, seq: number) => {
      const pending = pendingApprovalRef.current;
      if (!pending || !workspaceId) return;
      const decision = detectSpokenConsent(transcript);
      if (decision === 'approve') {
        setPendingApproval(null);
        setPhase('thinking');
        setLiveStatus('已收到明确确认，正在执行发送…');
        try {
          const res = await executeWorkspaceConnectorAction(workspaceId, {
            connectorId: pending.connectorId,
            title: pending.title,
            content: pending.content,
            repo: pending.repo,
          });
          const doneMsg = res.summary || '已经按你的确认完成发送。';
          appendLog('assistant', doneMsg);
          await speakShortText(doneMsg, seq, { skipRewrite: true, reportError: true });
          triggerSuccessHaptic();
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : '发送失败，请稍后重试。';
          appendLog('system', errMsg);
          await speakShortText(errMsg, seq, { skipRewrite: true });
        }
      } else if (decision === 'reject') {
        setPendingApproval(null);
        const cancelMsg = '好的，已经取消发送，不会对外发出任何内容。';
        appendLog('assistant', cancelMsg);
        await speakShortText(cancelMsg, seq, { skipRewrite: true, reportError: true });
      } else {
        const retryMsg = '为确保安全，我没有把刚才的话当作授权。请明确说“确认执行”或“取消”。';
        appendLog('assistant', retryMsg);
        await speakShortText(retryMsg, seq, { skipRewrite: true, reportError: true });
        if (mountedRef.current && visibleRef.current && turnSeqRef.current === seq) {
          setPhase('awaiting_approval');
          if (autoLoopRef.current && !mutedRef.current) {
            void startListening();
          }
        }
        return;
      }

      if (mountedRef.current && visibleRef.current && turnSeqRef.current === seq) {
        setPhase('idle');
        if (autoLoopRef.current && !mutedRef.current) {
          void startListening();
        }
      }
    },
    [appendLog, speakShortText, startListening, workspaceId],
  );

  const runDeepToolsTurn = useCallback(
    async (spokenText: string, seq: number) => {
      if (!workspaceId) return;
      setPhase('thinking');
      setLiveToolChip(null);
      setLiveStatus('小派正在思考并调用教务/班务工具…');

      const sent = await sendMobileChatMessage(workspaceId, {
        sessionId: activeSessionRef.current,
        content: spokenText,
        wslhSessionToken: wslhSessionToken || null,
      });
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;

      const sid = sent.session.session_id;
      if (sid && sid !== activeSessionRef.current) {
        activeSessionRef.current = sid;
        onSessionChanged?.(sid);
      }
      // Immediately surface the newly sent spoken turn in the underlying chat list
      onMessagesUpdated?.();
      const targetMsgId = sent.assistant_message.message_id;
      let lastNarratedTool = '';
      let narratedOnce = false;
      let finalContent = '';

      for (let attempt = 0; attempt < 95; attempt += 1) {
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
        await new Promise((r) => setTimeout(r, 750));
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;

        const loaded = await fetchChatMessages(workspaceId, { sessionId: sid });
        const msg = loaded.messages.find((m) => m.message_id === targetMsgId);
        if (!msg) continue;

        if (msg.status === 'streaming' && msg.tool_name && msg.tool_name !== lastNarratedTool) {
          lastNarratedTool = msg.tool_name;
          const narration = narrateToolCall(msg.tool_name);
          setLiveToolChip(narration);
          setLiveStatus(narration);
          if (!narratedOnce) {
            narratedOnce = true;
            void speakShortText(narration, seq, { skipRewrite: true, reportError: false });
          }
        }

        if (msg.status === 'completed') {
          finalContent = msg.content || '';
          break;
        }
        if (msg.status === 'error' || msg.status === 'cancelled') {
          throw new Error(msg.error_message || '云端模型执行中断，请重试');
        }
      }

      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      if (!finalContent) {
        throw new Error('等待回复超时，请重试或切换到极速实时通话');
      }

      onMessagesUpdated?.();
      setLiveToolChip(null);

      const connectorActions = extractConnectorActionsFromMarkdown(finalContent).actions;
      const wslhActions = extractWslhActionsFromMarkdown(finalContent).actions;
      const spokenAnswer = rewriteMarkdownForSpeech(finalContent);
      appendLog('assistant', spokenAnswer);

      let toSpeak = spokenAnswer;
      if (connectorActions.length > 0) {
        const first = connectorActions[0];
        setPendingApproval({
          kind: 'connector',
          connectorId: first.connector_id,
          title: first.title,
          content: first.content,
          repo: first.repo,
          summaryText: first.title || first.connector_id,
        });
        toSpeak = `${spokenAnswer} 我已经起草了发往外部连接器的确认卡，需要现在执行吗？请明确说“确认执行”或“取消”。`;
      } else if (wslhActions.length > 0) {
        toSpeak = `${spokenAnswer} 班务写入确认卡已经放在对话里，挂断后点一下即可写入万事留痕。`;
      }

      await speakShortText(toSpeak, seq, { skipRewrite: true, reportError: true });
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;

      if (connectorActions.length > 0) {
        setPhase('awaiting_approval');
        setLiveStatus('等待口头确认：请说「确认执行」或「取消」');
      } else {
        setPhase('idle');
        setLiveStatus('点击麦克风或直接开口继续');
      }

      if (autoLoopRef.current && !mutedRef.current) {
        void startListening();
      }
    },
    [
      appendLog,
      onMessagesUpdated,
      onSessionChanged,
      speakShortText,
      startListening,
      workspaceId,
      wslhSessionToken,
    ],
  );

  const stopRecordingAndProcess = useCallback(async () => {
    if (processingStopRef.current) return;
    if (!workspaceId || (!recorder.isRecording && !recorderState.isRecording)) return;
    processingStopRef.current = true;
    const seq = ++turnSeqRef.current;

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        processingStopRef.current = false;
        setPhase('idle');
        return;
      }
      setPhase('transcribing');
      setLiveStatus('正在识别语音…');
      const b64 = await readRecordingUriAsBase64(uri);
      processingStopRef.current = false;
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;

      const asr = await transcribeVoiceAsr(workspaceId, b64);
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      const transcript = (asr.transcript || '').trim();
      if (!transcript) {
        setPhase('idle');
        setLiveStatus('没听清刚才的话，请贴近麦克风再说一次');
        if (autoLoopRef.current && !mutedRef.current) {
          setTimeout(() => {
            if (mountedRef.current && visibleRef.current && phaseRef.current === 'idle') {
              void startListening();
            }
          }, 500);
        }
        return;
      }

      appendLog('user', transcript);
      if (pendingApprovalRef.current) {
        await handleApprovalSpokenTurn(transcript, seq);
      } else {
        await runDeepToolsTurn(transcript, seq);
      }
    } catch (err) {
      processingStopRef.current = false;
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '深度语音通话处理失败';
      setPhase('idle');
      setLiveToolChip(null);
      setLiveStatus(msg);
      showToast(msg, 'error');
    }
  }, [
    appendLog,
    handleApprovalSpokenTurn,
    recorder,
    recorderState.isRecording,
    runDeepToolsTurn,
    showToast,
    startListening,
    workspaceId,
  ]);

  // Adaptive silence endpointing while listening
  useEffect(() => {
    if (!visible || phase !== 'listening' || !recorderState.isRecording) return;
    const db = typeof recorderState.metering === 'number' ? recorderState.metering : -60;
    const now = Date.now();
    const elapsed = now - recordStartedAtRef.current;

    if (!hasSpokenRef.current && elapsed < 700 && db < -30) {
      noiseFloorRef.current = noiseFloorRef.current * 0.7 + db * 0.3;
    }

    if (isSpeechActiveDb(db, noiseFloorRef.current)) {
      hasSpokenRef.current = true;
      silenceSinceRef.current = null;
    } else if (hasSpokenRef.current && elapsed > 900) {
      if (silenceSinceRef.current === null) {
        silenceSinceRef.current = now;
      } else if (now - silenceSinceRef.current >= 1450) {
        silenceSinceRef.current = null;
        hasSpokenRef.current = false;
        void stopRecordingAndProcess();
      }
    } else if (elapsed > 26_000) {
      void stopRecordingAndProcess();
    }
  }, [visible, phase, recorderState.isRecording, recorderState.metering, stopRecordingAndProcess]);

  const handleCenterButtonPress = async () => {
    triggerLightHaptic();
    if (phase === 'speaking' || phase === 'thinking' || phase === 'transcribing') {
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      setLiveToolChip(null);
      setMuted(false);
      await startListening();
      return;
    }
    if (phase === 'listening' && (recorder.isRecording || recorderState.isRecording)) {
      await stopRecordingAndProcess();
      return;
    }
    setMuted(false);
    await startListening();
  };

  const handleSendTextInCall = async () => {
    const clean = textDraft.trim();
    if (!clean || !workspaceId) return;
    setTextDraft('');
    setTextFallbackOpen(false);
    const seq = ++turnSeqRef.current;
    stopActiveAudioPlayback();
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    appendLog('user', clean);
    try {
      if (pendingApprovalRef.current) {
        await handleApprovalSpokenTurn(clean, seq);
      } else {
        await runDeepToolsTurn(clean, seq);
      }
    } catch (err) {
      triggerErrorHaptic();
      setPhase('idle');
      const msg = err instanceof Error ? err.message : '深度通话请求失败';
      setLiveStatus(msg);
      showToast(msg, 'error');
    }
  };

  const handleHangUp = async () => {
    turnSeqRef.current += 1;
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    await releaseCallAudioSession();
    setPhase('idle');
    setLiveToolChip(null);
    setPendingApproval(null);
    onClose();
  };

  const handleSwitchRealtime = async () => {
    turnSeqRef.current += 1;
    stopActiveAudioPlayback();
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    onClose();
    setTimeout(() => {
      onSwitchToRealtimeCall?.();
    }, 180);
  };

  const botState: BotCallState = muted
    ? 'sleeping'
    : phase === 'listening'
      ? 'listening'
      : phase === 'thinking' || phase === 'transcribing'
        ? 'thinking'
        : phase === 'speaking'
          ? 'speaking'
          : 'waiting';

  const centerActionLabel =
    phase === 'speaking'
      ? '点击插话打断'
      : phase === 'thinking' || phase === 'transcribing'
        ? '点击打断重说'
        : phase === 'listening'
          ? '说完了 · 立即发送'
          : '开始说话';

  const centerIconName =
    phase === 'speaking' || phase === 'thinking' || phase === 'transcribing'
      ? 'hand.raised.fill'
      : phase === 'listening'
        ? 'arrow.up.circle.fill'
        : 'mic.fill';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => void handleHangUp()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.container,
          {
            backgroundColor: colors.canvasPlain,
            paddingTop: Math.max(insets.top + 8, 22),
            paddingBottom: Math.max(insets.bottom + 14, 24),
          },
        ]}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: typography.headline.fontSize, fontWeight: '700' }}>
              深度工具通话
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize }}>
              39 项教务/班务/连接器工具 · 口播进度 · 语音确认
            </Text>
          </View>
          {onSwitchToRealtimeCall ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleSwitchRealtime()}
              style={[
                styles.switchPill,
                { backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: radii.pill },
              ]}>
              <SymbolIcon name="waveform" size={12} color={colors.accent} />
              <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600' }}>实时通话</Text>
            </Pressable>
          ) : null}
          <IconButton
            icon="xmark"
            accessibilityLabel="结束通话"
            variant="surface"
            size={34}
            onPress={() => void handleHangUp()}
          />
        </View>

        {/* Compact Voice Picker */}
        <View style={styles.voiceRowWrap}>
          {VOICE_OPTIONS.map((v) => {
            const active = voice === v.id;
            return (
              <Pressable
                key={v.id}
                onPress={() => {
                  triggerSelectionHaptic();
                  setVoice(v.id);
                }}
                style={[
                  styles.voiceChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accent : colors.separator,
                    borderRadius: radii.pill,
                  },
                ]}>
                <Text
                  style={{
                    color: active ? colors.accent : colors.textMuted,
                    fontSize: typography.caption1.fontSize,
                    fontWeight: active ? '700' : '500',
                  }}>
                  {v.label} · {v.desc}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Compact Living Bot Indicator & Live Tool Narration */}
        <View style={styles.orbSection}>
          <BotAvatarCanvas
            callState={botState}
            appearance={{ shape: 'droid', shading: 'fabric', headphones: true }}
            micLevel={phase === 'listening' ? normalizeMicLevelDb(recorderState.metering) : 0}
            size={116}
            onPress={() => void handleCenterButtonPress()}
          />

          {liveToolChip ? <Pill label={liveToolChip} tone="accent" /> : null}

          <Text
            style={{
              color: colors.text,
              fontSize: typography.subheadline.fontSize,
              fontWeight: '600',
              textAlign: 'center',
              paddingHorizontal: spacing.lg,
            }}>
            {liveStatus}
          </Text>

          {pendingApproval ? (
            <View
              style={[
                styles.approvalCard,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accent,
                  borderRadius: radii.md,
                },
              ]}>
              <Text style={{ color: colors.text, fontSize: typography.footnote.fontSize, fontWeight: '700' }}>
                待语音确认：{pendingApproval.summaryText}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize }}>
                请口头说「确认执行」或「取消」，绝不私自外发
              </Text>
            </View>
          ) : null}
        </View>

        {/* Tool-Grounded Live Transcript Log */}
        <ScrollView
          style={[styles.feed, { borderColor: colors.separator, backgroundColor: colors.surface }]}
          contentContainerStyle={{ padding: spacing.md, gap: 10 }}>
          {callLog.length === 0 ? (
            <Text style={{ color: colors.textDim, fontSize: typography.footnote.fontSize, textAlign: 'center' }}>
              适合边走边查学生档案、记考勤/积分、调起工具与口头确认；记录会自动同步进当前对话。
            </Text>
          ) : (
            callLog.map((entry) => (
              <View
                key={entry.id}
                style={{
                  alignSelf: entry.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  backgroundColor: entry.role === 'user' ? colors.accent : colors.surfaceSoft,
                  borderRadius: radii.md,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}>
                <Text
                  style={{
                    color: entry.role === 'user' ? '#FFFFFF' : colors.text,
                    fontSize: typography.footnote.fontSize,
                    lineHeight: 20,
                  }}>
                  {entry.text}
                </Text>
              </View>
            ))
          )}
        </ScrollView>

        {textFallbackOpen ? (
          <View style={[styles.textBar, { borderColor: colors.separator, backgroundColor: colors.surface }]}>
            <TextInput
              value={textDraft}
              onChangeText={setTextDraft}
              placeholder="安静环境时直接打字触发工具并听语音播报…"
              placeholderTextColor={colors.textDim}
              returnKeyType="send"
              onSubmitEditing={() => void handleSendTextInCall()}
              style={{ flex: 1, color: colors.text, fontSize: typography.subheadline.fontSize, paddingVertical: 8 }}
            />
            <IconButton
              icon="arrow.up"
              accessibilityLabel="发送"
              variant="accent"
              size={32}
              disabled={!textDraft.trim()}
              onPress={() => void handleSendTextInCall()}
            />
          </View>
        ) : null}

        {/* Bottom Deck */}
        <View style={styles.deck}>
          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              const next = !autoLoop;
              setAutoLoop(next);
              showToast(next ? '已开启自动连麦' : '已切为手动点按说话', 'info');
            }}
            style={[
              styles.deckSideBtn,
              {
                backgroundColor: autoLoop ? colors.accentSoft : colors.surfaceSoft,
                borderRadius: radii.pill,
              },
            ]}>
            <SymbolIcon
              name={autoLoop ? 'infinity' : 'hand.tap'}
              size={20}
              color={autoLoop ? colors.accent : colors.textMuted}
            />
            <Text style={{ color: autoLoop ? colors.accent : colors.textMuted, fontSize: 11, fontWeight: '600' }}>
              {autoLoop ? '连麦中' : '点按说'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void handleCenterButtonPress()}
            style={[
              styles.deckMainBtn,
              {
                backgroundColor: phase === 'speaking' ? colors.warning : colors.accent,
                borderRadius: radii.pill,
              },
            ]}>
            <SymbolIcon name={centerIconName} size={22} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: typography.footnote.fontSize, fontWeight: '700' }}>
              {centerActionLabel}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              setTextFallbackOpen((v) => !v);
            }}
            style={[
              styles.deckSideBtn,
              {
                backgroundColor: textFallbackOpen ? colors.accentSoft : colors.surfaceSoft,
                borderRadius: radii.pill,
              },
            ]}>
            <SymbolIcon
              name="keyboard"
              size={20}
              color={textFallbackOpen ? colors.accent : colors.textMuted}
            />
            <Text
              style={{
                color: textFallbackOpen ? colors.accent : colors.textMuted,
                fontSize: 11,
                fontWeight: '600',
              }}>
              打字说
            </Text>
          </Pressable>
        </View>

        <View style={styles.hangupRow}>
          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              const nextMuted = !muted;
              setMuted(nextMuted);
              if (nextMuted && (recorder.isRecording || recorderState.isRecording)) {
                void recorder.stop().catch(() => {});
                setPhase('idle');
                setLiveStatus('已静音');
              } else if (!nextMuted) {
                void startListening();
              }
            }}
            style={[styles.pillAction, { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill }]}>
            <SymbolIcon
              name={muted ? 'mic.slash.fill' : 'mic'}
              size={15}
              color={muted ? colors.danger : colors.textMuted}
            />
            <Text style={{ color: muted ? colors.danger : colors.textMuted, fontSize: typography.caption1.fontSize, fontWeight: '600' }}>
              {muted ? '已静音' : '静音'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void handleHangUp()}
            style={[styles.pillAction, { backgroundColor: colors.danger, borderRadius: radii.pill, paddingHorizontal: 22 }]}>
            <SymbolIcon name="phone.down.fill" size={16} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: typography.caption1.fontSize, fontWeight: '700' }}>
              挂断通话
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 10,
  },
  switchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  voiceRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 18,
    gap: 6,
  },
  voiceChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  orbSection: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 10,
  },
  approvalCard: {
    marginHorizontal: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    gap: 4,
    alignItems: 'center',
  },
  feed: {
    flex: 1,
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  deck: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    gap: 12,
  },
  deckSideBtn: {
    width: 68,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  deckMainBtn: {
    flex: 1,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  hangupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  pillAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
});
