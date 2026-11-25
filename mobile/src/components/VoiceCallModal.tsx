// OpenMausBot-Style Full-Screen Voice Call Studio for EduPi
// Supports:
//   Mode 1 (Default): 深度通话 (39 EduPi/Wslh/Connector tools + live tool narration + spoken approval + Qwen TTS)
//   Mode 2 (Optional): 极速全双工 (Alibaba Cloud Qwen Audio Realtime speech-to-speech + instant barge-in)
// Uses React Native core Animated API only.

import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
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
  runVoiceRealtimeTurn,
  sendMobileChatMessage,
  synthesizeVoiceTts,
  transcribeVoiceAsr,
  type QwenVoiceOption,
} from '@/api';
import { extractConnectorActionsFromMarkdown } from '@/components/ConnectorActionCard';
import { extractWslhActionsFromMarkdown } from '@/components/WslhActionConfirmCard';
import { useTheme } from '@/theme';
import {
  IconButton,
  Pill,
  SegmentedControl,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  playBase64Audio,
  readRecordingUriAsBase64,
  stopActiveAudioPlayback,
} from '@/utils/audioPlayback';
import {
  detectSpokenConsent,
  narrateToolCall,
  rewriteMarkdownForSpeech,
} from '@/utils/speechText';

type CallMode = 'deep_tools' | 'realtime_duplex';
type CallPhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'awaiting_approval';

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
  onClose: () => void;
}

const VOICE_OPTIONS: QwenVoiceOption[] = [
  { id: 'longanqian', label: '龙安倩', desc: '温暖自然' },
  { id: 'longanhuan', label: '龙安欢', desc: '轻快亲和' },
  { id: 'longanlingxin', label: '龙安灵心', desc: '知性沉稳' },
];

// 16kHz mono 16-bit Linear PCM WAV — accepted directly by Qwen Realtime & Fun-ASR with zero transcoding!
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
  onClose,
}: VoiceCallModalProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [mode, setMode] = useState<CallMode>('deep_tools');
  const [voice, setVoice] = useState<string>('longanqian');
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [autoLoop, setAutoLoop] = useState(true);
  const [muted, setMuted] = useState(false);
  const [liveStatus, setLiveStatus] = useState('点击下方开始通话，停顿 1.5 秒自动发送');
  const [liveToolChip, setLiveToolChip] = useState<string | null>(null);
  const [callLog, setCallLog] = useState<CallLogEntry[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalAction | null>(null);
  const [textFallbackOpen, setTextFallbackOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');

  const activeSessionRef = useRef<string | null>(sessionId);
  const mountedRef = useRef(true);
  const phaseRef = useRef<CallPhase>('idle');
  const modeRef = useRef<CallMode>(mode);
  const voiceRef = useRef<string>(voice);
  const autoLoopRef = useRef<boolean>(autoLoop);
  const mutedRef = useRef<boolean>(muted);
  const pendingApprovalRef = useRef<PendingApprovalAction | null>(null);
  const callHistoryRef = useRef<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const turnSeqRef = useRef(0);

  // Silence endpointing refs (OpenMausBot 1.6s natural pause detection)
  const hasSpokenRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);

  // Core Animated pulse orb (useState initializer avoids react-hooks/refs render warning)
  const [orbScale] = useState(() => new Animated.Value(1));
  const [ringOpacity] = useState(() => new Animated.Value(0.35));

  const recorder = useAudioRecorder(PCM16_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 140);

  useEffect(() => {
    activeSessionRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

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

  // Animate orb based on active call phase & mic level
  useEffect(() => {
    if (!visible) return;
    if (phase === 'speaking' || phase === 'thinking') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(orbScale, {
              toValue: phase === 'speaking' ? 1.14 : 1.06,
              duration: phase === 'speaking' ? 520 : 900,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(ringOpacity, {
              toValue: 0.72,
              duration: phase === 'speaking' ? 520 : 900,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(orbScale, {
              toValue: 0.96,
              duration: phase === 'speaking' ? 520 : 900,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(ringOpacity, {
              toValue: 0.25,
              duration: phase === 'speaking' ? 520 : 900,
              useNativeDriver: true,
            }),
          ]),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }
    if (phase === 'listening') {
      const db = typeof recorderState.metering === 'number' ? recorderState.metering : -50;
      const norm = Math.max(0, Math.min(1, (db + 52) / 42));
      Animated.timing(orbScale, {
        toValue: 1 + norm * 0.22,
        duration: 120,
        useNativeDriver: true,
      }).start();
      ringOpacity.setValue(0.3 + norm * 0.55);
      return;
    }
    Animated.timing(orbScale, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    ringOpacity.setValue(0.22);
  }, [visible, phase, recorderState.metering, orbScale, ringOpacity]);

  const appendLog = useCallback((role: CallLogEntry['role'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setCallLog((prev) => [
      ...prev.slice(-14),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text: clean },
    ]);
    if (role === 'user' || role === 'assistant') {
      callHistoryRef.current = [...callHistoryRef.current.slice(-8), { role, text: clean }];
    }
  }, []);

  const speakShortText = useCallback(
    async (text: string, seqGuard: number, skipRewrite = false): Promise<boolean> => {
      if (!workspaceId || !mountedRef.current || turnSeqRef.current !== seqGuard) return false;
      try {
        const tts = await synthesizeVoiceTts(workspaceId, {
          text,
          voice: voiceRef.current,
          skipRewrite,
        });
        if (!mountedRef.current || turnSeqRef.current !== seqGuard) return false;
        setPhase('speaking');
        setLiveStatus('小派正在说（点击下方可随时插话打断）');
        await playBase64Audio(tts.audio_base64, tts.mime);
        return mountedRef.current && turnSeqRef.current === seqGuard;
      } catch {
        return false;
      }
    },
    [workspaceId],
  );

  const startListening = useCallback(async () => {
    if (!visible || !mountedRef.current || mutedRef.current) return;
    stopActiveAudioPlayback();
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setLiveStatus('请在系统设置中开启麦克风权限，或点底部键盘打字通话');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      hasSpokenRef.current = false;
      silenceSinceRef.current = null;
      recordStartedAtRef.current = Date.now();
      recorder.record();
      setPhase('listening');
      setLiveStatus(
        pendingApprovalRef.current
          ? '请口头说「确认执行」或「取消」'
          : '正在聆听… 说完停顿 1.5 秒自动发送',
      );
      triggerLightHaptic();
    } catch {
      setPhase('idle');
      setLiveStatus('麦克风暂不可用，可点击底部「打字插一句」体验语音回复');
    }
  }, [recorder, visible]);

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
          await speakShortText(doneMsg, seq, true);
          triggerSuccessHaptic();
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : '发送失败，请稍后重试。';
          appendLog('system', errMsg);
          await speakShortText(errMsg, seq, true);
        }
      } else if (decision === 'reject') {
        setPendingApproval(null);
        const cancelMsg = '好的，已经取消发送，不会对外发出任何内容。';
        appendLog('assistant', cancelMsg);
        await speakShortText(cancelMsg, seq, true);
      } else {
        const retryMsg = '为确保安全，我没有把刚才的话当作授权。请明确说“确认执行”或“取消”。';
        appendLog('assistant', retryMsg);
        await speakShortText(retryMsg, seq, true);
        if (mountedRef.current && turnSeqRef.current === seq) {
          setPhase('awaiting_approval');
          if (autoLoopRef.current && !mutedRef.current) {
            void startListening();
          }
        }
        return;
      }

      if (mountedRef.current && turnSeqRef.current === seq) {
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
      if (!mountedRef.current || turnSeqRef.current !== seq) return;

      const sid = sent.session.session_id;
      if (sid && sid !== activeSessionRef.current) {
        activeSessionRef.current = sid;
        onSessionChanged?.(sid);
      }
      const targetMsgId = sent.assistant_message.message_id;
      let lastNarratedTool = '';
      let finalContent = '';

      // Poll live assistant message for tool narration + completion
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (!mountedRef.current || turnSeqRef.current !== seq) return;
        await new Promise((r) => setTimeout(r, 900));
        if (!mountedRef.current || turnSeqRef.current !== seq) return;

        const loaded = await fetchChatMessages(workspaceId, { sessionId: sid });
        const msg = loaded.messages.find((m) => m.message_id === targetMsgId);
        if (!msg) continue;

        // OpenMausBot-style live tool narration so the teacher never hears dead silence
        if (msg.status === 'streaming' && msg.tool_name && msg.tool_name !== lastNarratedTool) {
          lastNarratedTool = msg.tool_name;
          const narration = narrateToolCall(msg.tool_name);
          setLiveToolChip(narration);
          setLiveStatus(narration);
          // Speak short narration asynchronously only for first tool to avoid blocking completion
          if (attempt <= 4) {
            void speakShortText(narration, seq, true);
          }
        }

        if (msg.status === 'completed') {
          finalContent = msg.content || '';
          break;
        }
        if (msg.status === 'error' || msg.status === 'cancelled') {
          throw new Error(msg.error_message || '云端执行中断');
        }
      }

      if (!mountedRef.current || turnSeqRef.current !== seq) return;
      onMessagesUpdated?.();
      setLiveToolChip(null);

      // Check for connector / wslh confirmation proposals (OpenMausBot spoken approval!)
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

      await speakShortText(toSpeak, seq, true);
      if (!mountedRef.current || turnSeqRef.current !== seq) return;

      if (connectorActions.length > 0) {
        setPhase('awaiting_approval');
        setLiveStatus('等待口头确认：请说「确认执行」或「取消」');
      } else {
        setPhase('idle');
        setLiveStatus('点击麦克风继续说');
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

  const runRealtimeDuplexTurn = useCallback(
    async (opts: { audioBase64?: string; text?: string }, seq: number) => {
      if (!workspaceId) return;
      setPhase('thinking');
      setLiveToolChip('Qwen 实时语音直连中');
      setLiveStatus('正在实时对话响应…');

      const res = await runVoiceRealtimeTurn(workspaceId, {
        audioBase64: opts.audioBase64 || null,
        text: opts.text || null,
        voice: voiceRef.current,
        sessionId: activeSessionRef.current,
        history: callHistoryRef.current.slice(-6),
      });
      if (!mountedRef.current || turnSeqRef.current !== seq) return;
      setLiveToolChip(null);

      if (res.user_transcript && !opts.text) {
        appendLog('user', res.user_transcript);
      }
      if (res.assistant_text) {
        appendLog('assistant', res.assistant_text);
      }
      onMessagesUpdated?.();

      if (res.audio_base64 && res.mime) {
        setPhase('speaking');
        setLiveStatus('小派正在回复（随时点击下方可插话打断）');
        await playBase64Audio(res.audio_base64, res.mime);
      }

      if (!mountedRef.current || turnSeqRef.current !== seq) return;
      setPhase('idle');
      setLiveStatus('随时说话，继续对话');
      if (autoLoopRef.current && !mutedRef.current) {
        void startListening();
      }
    },
    [appendLog, onMessagesUpdated, startListening, workspaceId],
  );

  const stopRecordingAndProcess = useCallback(async () => {
    if (!workspaceId || !recorderState.isRecording) return;
    const seq = ++turnSeqRef.current;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setPhase('idle');
        return;
      }
      setPhase('transcribing');
      setLiveStatus(modeRef.current === 'realtime_duplex' ? '实时语音发送中…' : 'Qwen 语音识别中…');
      const b64 = await readRecordingUriAsBase64(uri);
      if (!mountedRef.current || turnSeqRef.current !== seq) return;

      // In Realtime Duplex mode (when not awaiting a spoken tool approval), send raw WAV straight to Qwen Realtime!
      if (modeRef.current === 'realtime_duplex' && !pendingApprovalRef.current) {
        await runRealtimeDuplexTurn({ audioBase64: b64 }, seq);
        return;
      }

      // Scheme 1 (Deep Tools Mode): transcribe via Qwen Fun-ASR -> route through full 39-tool EduPi brain!
      const asr = await transcribeVoiceAsr(workspaceId, b64);
      if (!mountedRef.current || turnSeqRef.current !== seq) return;
      const transcript = (asr.transcript || '').trim();
      if (!transcript) {
        setPhase('idle');
        setLiveStatus('没听清刚才的话，请再说一次');
        if (autoLoopRef.current && !mutedRef.current) {
          setTimeout(() => {
            if (mountedRef.current && phaseRef.current === 'idle') void startListening();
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
      if (!mountedRef.current || turnSeqRef.current !== seq) return;
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '语音对话处理失败';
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
    runRealtimeDuplexTurn,
    showToast,
    startListening,
    workspaceId,
  ]);

  // Automatic 1.6s silence endpointing while listening (OpenMausBot-style hands-free turn taking)
  useEffect(() => {
    if (!visible || phase !== 'listening' || !recorderState.isRecording) return;
    const db = typeof recorderState.metering === 'number' ? recorderState.metering : -60;
    const now = Date.now();
    const elapsed = now - recordStartedAtRef.current;

    if (db > -34) {
      hasSpokenRef.current = true;
      silenceSinceRef.current = null;
    } else if (hasSpokenRef.current && elapsed > 1200) {
      if (silenceSinceRef.current === null) {
        silenceSinceRef.current = now;
      } else if (now - silenceSinceRef.current >= 1550) {
        silenceSinceRef.current = null;
        hasSpokenRef.current = false;
        void stopRecordingAndProcess();
      }
    } else if (elapsed > 28_000) {
      // Safety ceiling per utterance
      void stopRecordingAndProcess();
    }
  }, [visible, phase, recorderState.isRecording, recorderState.metering, stopRecordingAndProcess]);

  // Interrupt / Barge-In handler (works immediately during AI speaking or thinking!)
  const handleCenterButtonPress = async () => {
    triggerLightHaptic();
    if (phase === 'speaking' || phase === 'thinking') {
      // Barge-in interrupt!
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      setLiveToolChip(null);
      setMuted(false);
      await startListening();
      return;
    }
    if (phase === 'listening' && recorderState.isRecording) {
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
    turnSeqRef.current += 1;
    const seq = turnSeqRef.current;
    stopActiveAudioPlayback();
    if (recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    appendLog('user', clean);
    try {
      if (pendingApprovalRef.current) {
        await handleApprovalSpokenTurn(clean, seq);
      } else if (modeRef.current === 'realtime_duplex') {
        await runRealtimeDuplexTurn({ text: clean }, seq);
      } else {
        await runDeepToolsTurn(clean, seq);
      }
    } catch (err) {
      triggerErrorHaptic();
      setPhase('idle');
      showToast(err instanceof Error ? err.message : '通话请求失败', 'error');
    }
  };

  const handleHangUp = async () => {
    turnSeqRef.current += 1;
    stopActiveAudioPlayback();
    if (recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    setPhase('idle');
    setLiveToolChip(null);
    setPendingApproval(null);
    onClose();
  };

  const centerActionLabel =
    phase === 'speaking'
      ? '点击插话打断'
      : phase === 'thinking' || phase === 'transcribing'
        ? '点击打断重说'
        : phase === 'listening'
          ? '说完了 · 立即发送'
          : '开始说话';

  const centerIconName =
    phase === 'speaking' || phase === 'thinking'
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
              与小派语音通话
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize }}>
              {mode === 'deep_tools'
                ? '方案 1 · 调用全部 39 个教务/班务工具 + Qwen 语音'
                : '全双工备选 · 阿里云 Qwen Realtime 实时对话'}
            </Text>
          </View>
          <IconButton
            icon="xmark"
            accessibilityLabel="结束通话"
            variant="surface"
            size={34}
            onPress={() => void handleHangUp()}
          />
        </View>

        {/* Mode Switch + Voice Picker */}
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.md }}>
          <SegmentedControl<CallMode>
            value={mode}
            onChange={(v) => {
              triggerSelectionHaptic();
              setMode(v);
              setLiveStatus(
                v === 'deep_tools'
                  ? '深度通话：可查学生档案、记班务、口播工具进度并语音确认'
                  : '极速全双工：Qwen Realtime 实时对话，随时点按插话打断',
              );
            }}
            options={[
              { value: 'deep_tools', label: '深度通话 · 39工具' },
              { value: 'realtime_duplex', label: '极速全双工 · Qwen' },
            ]}
          />

          <View style={styles.voiceRow}>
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
        </View>

        {/* Center Voice Orb & Live Tool Narration */}
        <View style={styles.orbSection}>
          <View style={styles.orbWrapper}>
            <Animated.View
              style={[
                styles.orbHalo,
                {
                  backgroundColor: colors.accent,
                  opacity: ringOpacity,
                  transform: [{ scale: orbScale }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.orbCore,
                {
                  backgroundColor: phase === 'listening' ? colors.accent : colors.surface,
                  borderColor: colors.accent,
                  transform: [{ scale: orbScale }],
                },
              ]}>
              <SymbolIcon
                name={
                  phase === 'speaking'
                    ? 'waveform'
                    : phase === 'thinking'
                      ? 'sparkles'
                      : phase === 'listening'
                        ? 'mic.fill'
                        : 'phone.fill'
                }
                size={38}
                color={phase === 'listening' ? '#FFFFFF' : colors.accent}
              />
            </Animated.View>
          </View>

          {liveToolChip ? (
            <Pill label={liveToolChip} tone="accent" />
          ) : null}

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

        {/* Live Transcript Feed */}
        <ScrollView
          style={[styles.feed, { borderColor: colors.separator, backgroundColor: colors.surface }]}
          contentContainerStyle={{ padding: spacing.md, gap: 10 }}>
          {callLog.length === 0 ? (
            <Text style={{ color: colors.textDim, fontSize: typography.footnote.fontSize, textAlign: 'center' }}>
              通话字幕会实时显示在这里，挂断后自动沉淀进当前对话记录。
            </Text>
          ) : (
            callLog.map((entry) => (
              <View
                key={entry.id}
                style={{
                  alignSelf: entry.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  backgroundColor:
                    entry.role === 'user'
                      ? colors.accent
                      : entry.role === 'system'
                        ? colors.surfaceSoft
                        : colors.surfaceSoft,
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

        {/* Optional Quick Text Input inside Call (for silent environments / Simulator) */}
        {textFallbackOpen ? (
          <View style={[styles.textBar, { borderColor: colors.separator, backgroundColor: colors.surface }]}>
            <TextInput
              value={textDraft}
              onChangeText={setTextDraft}
              placeholder="静音环境或演示时，直接打一句听小派语音回复…"
              placeholderTextColor={colors.textDim}
              returnKeyType="send"
              onSubmitEditing={() => void handleSendTextInCall()}
              style={{ flex: 1, color: colors.text, fontSize: typography.subheadline.fontSize, paddingVertical: 8 }}
            />
            <IconButton
              icon="arrow.up"
              accessibilityLabel="发送语音消息"
              variant="accent"
              size={32}
              disabled={!textDraft.trim()}
              onPress={() => void handleSendTextInCall()}
            />
          </View>
        ) : null}

        {/* Bottom Call Deck */}
        <View style={styles.deck}>
          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              const next = !autoLoop;
              setAutoLoop(next);
              showToast(next ? '已开启自动连麦（回复完自动继续听）' : '已切为手动点按说话', 'info');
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
            <SymbolIcon name={centerIconName} size={24} color="#FFFFFF" />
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
              if (nextMuted && recorderState.isRecording) {
                void recorder.stop();
                setPhase('idle');
                setLiveStatus('已静音');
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
    gap: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 12,
  },
  voiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
    paddingVertical: 10,
    gap: 12,
  },
  orbWrapper: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHalo: {
    position: 'absolute',
    width: 126,
    height: 126,
    borderRadius: 63,
  },
  orbCore: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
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
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  deckMainBtn: {
    flex: 1,
    height: 54,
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
