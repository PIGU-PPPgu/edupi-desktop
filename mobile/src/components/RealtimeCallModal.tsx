// Pure Human-Like Realtime Voice Call Screen for EduPi
// Centered on a living Canvas 2D Bot Avatar (bot-avatars@0.2.2 · MIT License · https://libraries.dev/bots)
// Distinct from Deep Tool Call: minimal FaceTime-style call UI with natural living states:
// 接通中 (connecting) · 等待中 (waiting) · 倾听中 (listening) · 思考中 (thinking) · 说话中 (speaking) · 已静音 (sleeping)

import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import * as SecureStore from 'expo-secure-store';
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
  fetchVoiceConfig,
  runVoiceRealtimeTurn,
  type QwenVoiceOption,
} from '@/api';
import { BotAvatarCanvas } from '@/components/BotAvatarCanvas';
import { useTheme } from '@/theme';
import {
  IconButton,
  Sheet,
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
  BOT_AVATAR_MATERIALS_ZH,
  BOT_AVATAR_SHAPES_ZH,
  DEFAULT_BOT_APPEARANCE,
  formatCallDuration,
  isSpeechActiveDb,
  mapCallStateToBotVisual,
  normalizeMicLevelDb,
  type BotAvatarAppearance,
  type BotCallState,
} from '@/utils/botCallState';

const BOT_PREF_KEY = 'edupi_bot_avatar_pref_v1';

const VOICE_OPTIONS: QwenVoiceOption[] = [
  { id: 'longanqian', label: '龙安倩', desc: '温暖自然' },
  { id: 'longanlingxi', label: '龙安灵汐', desc: '轻快亲和' },
  { id: 'longanlingxin', label: '龙安灵心', desc: '知性沉稳' },
  { id: 'longanlufeng', label: '龙安路风', desc: '清朗男声' },
];

// 16kHz mono 16-bit Linear PCM WAV — also resampled server-side if iOS overrides hardware sample rate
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

export interface RealtimeCallModalProps {
  visible: boolean;
  workspaceId: string | null;
  sessionId: string | null;
  onMessagesUpdated?: () => void;
  onSwitchToDeepCall?: () => void;
  onClose: () => void;
}

export function RealtimeCallModal({
  visible,
  workspaceId,
  sessionId,
  onMessagesUpdated,
  onSwitchToDeepCall,
  onClose,
}: RealtimeCallModalProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [callState, setCallState] = useState<BotCallState>('connecting');
  const [appearance, setAppearance] = useState<BotAvatarAppearance>(DEFAULT_BOT_APPEARANCE);
  const [voice, setVoice] = useState<string>('longanqian');
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [captionText, setCaptionText] = useState<string>('');
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pokeToken, setPokeToken] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [textInputOpen, setTextInputOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');

  const mountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const callStateRef = useRef<BotCallState>('connecting');
  const voiceRef = useRef(voice);
  const mutedRef = useRef(muted);
  const turnSeqRef = useRef(0);
  const historyRef = useRef<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const processingStopRef = useRef(false);

  // Adaptive VAD refs
  const noiseFloorRef = useRef(-52);
  const hasSpokenRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef(0);

  const recorder = useAudioRecorder(PCM16_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 120);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Restore saved Bot Avatar & voice preference
  useEffect(() => {
    void SecureStore.getItemAsync(BOT_PREF_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<BotAvatarAppearance & { voice?: string }>;
        setAppearance((prev) => ({
          ...prev,
          ...(parsed.shape ? { shape: parsed.shape } : {}),
          ...(parsed.shading ? { shading: parsed.shading } : {}),
          ...(typeof parsed.headphones === 'boolean' ? { headphones: parsed.headphones } : {}),
          ...(parsed.hat ? { hat: parsed.hat } : {}),
          ...(parsed.glasses ? { glasses: parsed.glasses } : {}),
          ...(typeof parsed.bowTie === 'boolean' ? { bowTie: parsed.bowTie } : {}),
        }));
        if (typeof parsed.voice === 'string' && parsed.voice) {
          setVoice(parsed.voice);
        }
      })
      .catch(() => {});
  }, []);

  const persistPrefs = useCallback((nextApp: BotAvatarAppearance, nextVoice: string) => {
    void SecureStore.setItemAsync(
      BOT_PREF_KEY,
      JSON.stringify({ ...nextApp, voice: nextVoice }),
    ).catch(() => {});
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopActiveAudioPlayback();
    };
  }, []);

  // Call duration timer (starts once connected)
  useEffect(() => {
    if (!visible || callState === 'connecting') return;
    const id = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [visible, callState]);

  const startListening = useCallback(async () => {
    if (!visibleRef.current || !mountedRef.current || mutedRef.current) return;
    stopActiveAudioPlayback();
    processingStopRef.current = false;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!mountedRef.current || !visibleRef.current) return;
      if (!perm.granted) {
        setCallState('waiting');
        setErrorNote('未开启麦克风权限，可点击左下设置或在系统设置开启');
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
      setErrorNote(null);
      setCallState('listening');
    } catch (err) {
      if (!mountedRef.current) return;
      setCallState('waiting');
      setErrorNote(err instanceof Error ? err.message : '麦克风启动失败，可点击下方键盘打字通话');
    }
  }, [recorder]);

  // Auto-connect flow when modal becomes visible (feels like a real phone call!)
  useEffect(() => {
    if (!visible) return;
    const seq = ++turnSeqRef.current;
    historyRef.current = [];

    void (async () => {
      await Promise.resolve();
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      setCallState('connecting');
      setMuted(false);
      setCaptionText('');
      setErrorNote(null);
      setElapsedSec(0);
      try {
        if (workspaceId) {
          const cfg = await fetchVoiceConfig(workspaceId);
          if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
          if (!cfg.configured) {
            setCallState('waiting');
            setErrorNote('云端语音服务暂未就绪，请稍后再试');
            return;
          }
        }
        await prepareCallAudioSession();
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
        setPokeToken((t) => t + 1);
        triggerSuccessHaptic();
        await startListening();
      } catch (err) {
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
        setCallState('waiting');
        setErrorNote(err instanceof Error ? err.message : '语音通道接通失败，请轻点小派重试');
      }
    })();

    return () => {
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      if (recorder.isRecording) {
        void recorder.stop().catch(() => {});
      }
    };
  }, [visible, workspaceId, startListening, recorder]);

  const executeRealtimeTurn = useCallback(
    async (payload: { audioBase64?: string; text?: string }, seq: number) => {
      if (!workspaceId) {
        setCallState('waiting');
        setErrorNote('未选择当前工作区');
        return;
      }
      setCallState('thinking');
      setErrorNote(null);

      try {
        const res = await runVoiceRealtimeTurn(workspaceId, {
          audioBase64: payload.audioBase64 || null,
          text: payload.text || null,
          voice: voiceRef.current,
          sessionId,
          history: historyRef.current.slice(-6),
        });
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;

        const userText = (res.user_transcript || payload.text || '').trim();
        const assistantText = (res.assistant_text || '').trim();

        if (!userText && !assistantText && !res.audio_base64) {
          setCaptionText('');
          setErrorNote('没听清刚才的话，请再说一次');
          setCallState('waiting');
          if (!mutedRef.current) {
            setTimeout(() => {
              if (mountedRef.current && visibleRef.current && turnSeqRef.current === seq) {
                void startListening();
              }
            }, 450);
          }
          return;
        }

        if (userText) {
          historyRef.current = [...historyRef.current.slice(-7), { role: 'user', text: userText }];
        }
        if (assistantText) {
          historyRef.current = [
            ...historyRef.current.slice(-7),
            { role: 'assistant', text: assistantText },
          ];
          setCaptionText(assistantText);
        }
        onMessagesUpdated?.();

        if (res.audio_base64 && res.mime) {
          setCallState('speaking');
          await playBase64Audio(res.audio_base64, res.mime, { keepCallSession: true });
        }

        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
        if (mutedRef.current) {
          setCallState('sleeping');
        } else {
          setCallState('waiting');
          await startListening();
        }
      } catch (err) {
        if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
        triggerErrorHaptic();
        const msg = err instanceof Error ? err.message : '实时语音响应失败';
        setErrorNote(msg);
        setCallState(mutedRef.current ? 'sleeping' : 'waiting');
        showToast(msg, 'error');
      }
    },
    [onMessagesUpdated, sessionId, showToast, startListening, workspaceId],
  );

  const stopRecordingAndSend = useCallback(async () => {
    if (processingStopRef.current) return;
    if (!recorder.isRecording && !recorderState.isRecording) return;
    processingStopRef.current = true;
    const seq = ++turnSeqRef.current;

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        processingStopRef.current = false;
        setCallState('waiting');
        return;
      }
      setCallState('thinking');
      const b64 = await readRecordingUriAsBase64(uri);
      processingStopRef.current = false;
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      await executeRealtimeTurn({ audioBase64: b64 }, seq);
    } catch (err) {
      processingStopRef.current = false;
      if (!mountedRef.current || !visibleRef.current || turnSeqRef.current !== seq) return;
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '录音读取失败';
      setErrorNote(msg);
      setCallState('waiting');
      showToast(msg, 'error');
    }
  }, [executeRealtimeTurn, recorder, recorderState.isRecording, showToast]);

  // Adaptive hands-free pause endpointing while listening
  useEffect(() => {
    if (!visible || callState !== 'listening' || !recorderState.isRecording) return;
    const db = typeof recorderState.metering === 'number' ? recorderState.metering : -60;
    const now = Date.now();
    const elapsed = now - recordStartedAtRef.current;

    // Calibrate quiet background noise floor during first 500ms before speech starts
    if (!hasSpokenRef.current && elapsed < 700 && db < -30) {
      noiseFloorRef.current = noiseFloorRef.current * 0.7 + db * 0.3;
    }

    if (isSpeechActiveDb(db, noiseFloorRef.current)) {
      hasSpokenRef.current = true;
      silenceSinceRef.current = null;
    } else if (hasSpokenRef.current && elapsed > 900) {
      if (silenceSinceRef.current === null) {
        silenceSinceRef.current = now;
      } else if (now - silenceSinceRef.current >= 1400) {
        silenceSinceRef.current = null;
        hasSpokenRef.current = false;
        void stopRecordingAndSend();
      }
    } else if (elapsed > 25_000) {
      void stopRecordingAndSend();
    }
  }, [visible, callState, recorderState.isRecording, recorderState.metering, stopRecordingAndSend]);

  const handlePrimaryTap = async () => {
    triggerLightHaptic();
    if (callState === 'speaking' || callState === 'thinking') {
      // Instant barge-in interrupt!
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      setMuted(false);
      setErrorNote(null);
      setPokeToken((t) => t + 1);
      await startListening();
      return;
    }
    if (callState === 'listening' && (recorder.isRecording || recorderState.isRecording)) {
      await stopRecordingAndSend();
      return;
    }
    setMuted(false);
    setPokeToken((t) => t + 1);
    await startListening();
  };

  const handleToggleMute = async () => {
    triggerSelectionHaptic();
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (nextMuted) {
      turnSeqRef.current += 1;
      stopActiveAudioPlayback();
      if (recorder.isRecording || recorderState.isRecording) {
        await recorder.stop().catch(() => {});
      }
      setCallState('sleeping');
    } else {
      await startListening();
    }
  };

  const handleSendTextFallback = async () => {
    const clean = textDraft.trim();
    if (!clean) return;
    setTextDraft('');
    setTextInputOpen(false);
    const seq = ++turnSeqRef.current;
    stopActiveAudioPlayback();
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    await executeRealtimeTurn({ text: clean }, seq);
  };

  const handleHangUp = async () => {
    turnSeqRef.current += 1;
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    await releaseCallAudioSession();
    onClose();
  };

  const handleSwitchDeep = async () => {
    turnSeqRef.current += 1;
    stopActiveAudioPlayback();
    if (recorder.isRecording || recorderState.isRecording) {
      await recorder.stop().catch(() => {});
    }
    onClose();
    setTimeout(() => {
      onSwitchToDeepCall?.();
    }, 180);
  };

  const visual = mapCallStateToBotVisual(callState);
  const micLevel = callState === 'listening' ? normalizeMicLevelDb(recorderState.metering) : 0;

  const dotColor =
    callState === 'listening'
      ? colors.success
      : callState === 'speaking' || callState === 'thinking' || callState === 'connecting'
        ? colors.accent
        : colors.textDim;

  const centerIcon =
    callState === 'speaking' || callState === 'thinking'
      ? 'hand.raised.fill'
      : callState === 'listening'
        ? 'arrow.up'
        : 'mic.fill';

  const centerLabel =
    callState === 'speaking'
      ? '插话'
      : callState === 'thinking'
        ? '打断'
        : callState === 'listening'
          ? '说完发送'
          : '说话';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => void handleHangUp()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.root,
          {
            backgroundColor: isDark ? '#121214' : '#F8F6F1',
            paddingTop: Math.max(insets.top + 10, 24),
            paddingBottom: Math.max(insets.bottom + 20, 30),
          },
        ]}>
        {/* Minimalist Top Call Bar */}
        <View style={styles.topBar}>
          <View
            style={[
              styles.timerPill,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.separator },
            ]}>
            <View style={[styles.liveDot, { backgroundColor: dotColor }]} />
            <Text
              style={[
                typography.caption1,
                { color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
              ]}>
              {callState === 'connecting' ? '正在接通' : formatCallDuration(elapsedSec)}
            </Text>
          </View>

          <View style={styles.topActions}>
            {onSwitchToDeepCall ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="切换到深度工具通话"
                onPress={() => void handleSwitchDeep()}
                style={[
                  styles.topChip,
                  { backgroundColor: colors.surfaceSoft, borderColor: colors.separator },
                ]}>
                <SymbolIcon name="wrench.and.screwdriver" size={13} color={colors.textMuted} />
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  深度工具
                </Text>
              </Pressable>
            ) : null}
            <IconButton
              icon="slider.horizontal.3"
              accessibilityLabel="外观与音色设置"
              variant="surface"
              size={34}
              onPress={() => {
                triggerLightHaptic();
                setSettingsOpen(true);
              }}
            />
          </View>
        </View>

        {/* Center Living Bot Stage */}
        <View style={styles.stage}>
          <BotAvatarCanvas
            callState={callState}
            appearance={appearance}
            micLevel={micLevel}
            size={268}
            pokeToken={pokeToken}
            onPress={() => void handlePrimaryTap()}
          />

          <View style={styles.stateBlock}>
            <View
              style={[
                styles.stateBadge,
                {
                  backgroundColor: colors.surface,
                  borderColor:
                    callState === 'speaking' || callState === 'thinking'
                      ? colors.accent
                      : callState === 'listening'
                        ? colors.success
                        : colors.separator,
                },
              ]}>
              <View style={[styles.stateDot, { backgroundColor: dotColor }]} />
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                {visual.labelZh}
              </Text>
            </View>

            <Text
              style={[
                typography.footnote,
                {
                  color: errorNote ? colors.danger : colors.textMuted,
                  textAlign: 'center',
                  paddingHorizontal: spacing.xl,
                },
              ]}>
              {errorNote || visual.hintZh}
            </Text>
          </View>

          {/* Subtle 2-line fading live caption (never a chat-bubble log) */}
          <View style={styles.captionWrap}>
            {showCaptions && captionText ? (
              <Text
                numberOfLines={3}
                style={[
                  typography.body,
                  {
                    color: colors.text,
                    textAlign: 'center',
                    lineHeight: 24,
                    opacity: callState === 'speaking' ? 0.96 : 0.62,
                  },
                ]}>
                {captionText}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Optional quiet-room text input bar */}
        {textInputOpen ? (
          <View
            style={[
              styles.textBar,
              {
                backgroundColor: colors.surface,
                borderColor: colors.separator,
                borderRadius: radii.lg,
              },
            ]}>
            <TextInput
              value={textDraft}
              onChangeText={setTextDraft}
              placeholder="安静场合不便说话？直接打一句听小派语音回复…"
              placeholderTextColor={colors.textDim}
              returnKeyType="send"
              autoFocus
              onSubmitEditing={() => void handleSendTextFallback()}
              style={[typography.subheadline, { flex: 1, color: colors.text, paddingVertical: 8 }]}
            />
            <IconButton
              icon="arrow.up"
              accessibilityLabel="发送"
              variant="accent"
              size={32}
              disabled={!textDraft.trim()}
              onPress={() => void handleSendTextFallback()}
            />
          </View>
        ) : null}

        {/* Pure FaceTime-Style 3-Button Call Dock */}
        <View style={styles.dock}>
          <View style={styles.dockItem}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={muted ? '取消静音' : '静音休眠'}
              onPress={() => void handleToggleMute()}
              style={[
                styles.circleBtn,
                {
                  backgroundColor: muted ? colors.text : colors.surface,
                  borderColor: colors.separator,
                },
              ]}>
              <SymbolIcon
                name={muted ? 'mic.slash.fill' : 'mic.fill'}
                size={24}
                color={muted ? colors.canvasPlain : colors.text}
              />
            </Pressable>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              {muted ? '已静音' : '静音'}
            </Text>
          </View>

          <View style={styles.dockItem}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={centerLabel}
              onPress={() => void handlePrimaryTap()}
              style={[
                styles.primaryCircleBtn,
                {
                  backgroundColor:
                    callState === 'speaking'
                      ? colors.warning
                      : callState === 'listening'
                        ? colors.success
                        : colors.accent,
                },
              ]}>
              <SymbolIcon name={centerIcon} size={28} color="#FFFFFF" />
            </Pressable>
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              {centerLabel}
            </Text>
          </View>

          <View style={styles.dockItem}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="挂断通话"
              onPress={() => void handleHangUp()}
              style={[styles.circleBtn, { backgroundColor: colors.danger, borderColor: colors.danger }]}>
              <SymbolIcon name="phone.down.fill" size={24} color="#FFFFFF" />
            </Pressable>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>挂断</Text>
          </View>
        </View>

        {/* Discreet keyboard shortcut below dock */}
        <View style={styles.footerRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerSelectionHaptic();
              setTextInputOpen((v) => !v);
            }}
            style={styles.footerLink}>
            <SymbolIcon name="keyboard" size={14} color={colors.textDim} />
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              {textInputOpen ? '收起键盘' : '静音打字说'}
            </Text>
          </Pressable>
        </View>

        {/* Secondary Appearance & Voice Settings Sheet */}
        <Sheet
          visible={settingsOpen}
          title="小派形象与音色"
          onClose={() => setSettingsOpen(false)}>
          <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 16 }}>
            {/* Voice selector */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                阿里云 Qwen 实时音色
              </Text>
              <View style={styles.chipWrap}>
                {VOICE_OPTIONS.map((v) => {
                  const active = voice === v.id;
                  return (
                    <Pressable
                      key={v.id}
                      onPress={() => {
                        triggerSelectionHaptic();
                        setVoice(v.id);
                        persistPrefs(appearance, v.id);
                      }}
                      style={[
                        styles.optionChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.separator,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.footnote,
                          { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                        ]}>
                        {v.label} · {v.desc}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* 18 Bot Avatar Shapes */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                小派形态（18 款动态形象）
              </Text>
              <View style={styles.chipWrap}>
                {BOT_AVATAR_SHAPES_ZH.map((item) => {
                  const active = appearance.shape === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        triggerSelectionHaptic();
                        const next = { ...appearance, shape: item.id };
                        setAppearance(next);
                        persistPrefs(next, voice);
                      }}
                      style={[
                        styles.shapeChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.separator,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <View style={[styles.swatchDot, { backgroundColor: item.color }]} />
                      <Text
                        style={[
                          typography.caption1,
                          { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                        ]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* 5 Materials */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                材质质感
              </Text>
              <View style={styles.chipWrap}>
                {BOT_AVATAR_MATERIALS_ZH.map((m) => {
                  const active = appearance.shading === m.id;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => {
                        triggerSelectionHaptic();
                        const next = { ...appearance, shading: m.id };
                        setAppearance(next);
                        persistPrefs(next, voice);
                      }}
                      style={[
                        styles.optionChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.separator,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.footnote,
                          { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                        ]}>
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Accessories & Captions */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                配饰与字幕
              </Text>
              <View style={styles.chipWrap}>
                <Pressable
                  onPress={() => {
                    triggerSelectionHaptic();
                    const next = { ...appearance, headphones: !appearance.headphones };
                    setAppearance(next);
                    persistPrefs(next, voice);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: appearance.headphones ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: appearance.headphones ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: appearance.headphones ? colors.accent : colors.text },
                    ]}>
                    头戴耳机
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    triggerSelectionHaptic();
                    const next = {
                      ...appearance,
                      glasses: appearance.glasses === 'round' ? ('none' as const) : ('round' as const),
                    };
                    setAppearance(next);
                    persistPrefs(next, voice);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: appearance.glasses !== 'none' ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: appearance.glasses !== 'none' ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: appearance.glasses !== 'none' ? colors.accent : colors.text },
                    ]}>
                    圆框眼镜
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    triggerSelectionHaptic();
                    const next = { ...appearance, bowTie: !appearance.bowTie };
                    setAppearance(next);
                    persistPrefs(next, voice);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: appearance.bowTie ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: appearance.bowTie ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: appearance.bowTie ? colors.accent : colors.text },
                    ]}>
                    小领结
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    triggerSelectionHaptic();
                    setShowCaptions((v) => !v);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: showCaptions ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: showCaptions ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: showCaptions ? colors.accent : colors.text },
                    ]}>
                    {showCaptions ? '字幕已开' : '字幕已关'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </Sheet>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingHorizontal: 20,
  },
  stateBlock: {
    alignItems: 'center',
    gap: 8,
  },
  stateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  stateDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  captionWrap: {
    minHeight: 72,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  textBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginBottom: 14,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: 24,
  },
  dockItem: {
    alignItems: 'center',
    gap: 8,
  },
  circleBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCircleBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    alignItems: 'center',
    marginTop: 14,
  },
  footerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  shapeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  swatchDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
