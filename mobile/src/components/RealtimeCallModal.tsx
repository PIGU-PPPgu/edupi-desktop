// Flagship True Full-Duplex Streaming Realtime Voice Call Screen for EduPi
// Architecture:
//   - Persistent WebSocket -> WorkClaw `edupi-voice-relay` -> OpenAI GA Realtime (`gpt-realtime-mini` / `gpt-realtime-2.1`)
//     OR Alibaba Cloud Qwen Audio Realtime (`qwen-audio-3.0-realtime-plus`, sentence-buffered smooth fallback).
//   - Native iOS `EduPiDuplexAudio` (`AVAudioEngine` + `.voiceChat` hardware AEC + `AVAudioPlayerNode`) keeps mic
//     continuously live while speaking for genuine voice barge-in (<5ms flush) + instant soft connect chime!
//   - Automatic fallback to `useAudioStream` + `StreamingWavQueuePlayer` when native module is unavailable.
//   - Direct EduPi + Wslh (万事留痕) voice tools with interactive 5-second Undo pill right inside the call!
//   - Pure living Bot Avatar UI (`bot-avatars@0.2.2` · MIT License · https://libraries.dev/bots).

import { useQueryClient } from '@tanstack/react-query';
import {
  beginNativeDuplexTurn,
  enqueueNativeDuplexAudio,
  flushNativeDuplexPlayback,
  isNativeDuplexAudioAvailable,
  markNativeDuplexStreamEnded,
  playNativeConnectChime,
  playNativeDisconnectChime,
  setNativeDuplexMicMuted,
  startNativeDuplexAudio,
  stopNativeDuplexAudio,
  subscribeNativeMicChunk,
  subscribeNativePlaybackFinished,
} from 'edupi-duplex-audio';
import {
  requestRecordingPermissionsAsync,
  useAudioStream,
  type AudioStreamBuffer,
} from 'expo-audio';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

import { getSupabaseClient } from '@/api';
import { SUPABASE_URL } from '@/api/config';
import { BotAvatarCanvas } from '@/components/BotAvatarCanvas';
import { VoiceModelConfigSheet } from '@/components/VoiceModelConfigSheet';
import {
  collectAppControlSnapshot,
  executeAppControlCommands,
  subscribeAppControlEvents,
  undoAppControlAction,
  updateLiveCallControlState,
  type AppControlCommand,
} from '@/state/appControl';
import {
  hydrateBotPrefs,
  subscribeBotPrefs,
  updateBotPrefsGlobal,
} from '@/state/botPrefs';
import { useWslhSession } from '@/state/wslhSession';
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
import { releaseCallAudioSession } from '@/utils/audioPlayback';
import {
  BOT_AVATAR_MATERIALS_ZH,
  BOT_AVATAR_SHAPES_ZH,
  buildVoiceRelayWsUrl,
  DEFAULT_BOT_APPEARANCE,
  formatCallDuration,
  formatRealtimeProviderBadge,
  mapCallStateToBotVisual,
  REALTIME_PROVIDERS_ZH,
  REALTIME_VOICES_BY_PROVIDER,
  resolveVoiceForProvider,
  type BotAvatarAppearance,
  type BotCallState,
  type RealtimeProviderId,
  type VoiceRealtimeProtocol,
} from '@/utils/botCallState';
import {
  arrayBufferToBase64,
  buildGentleChimeWavBase64,
  computeInt16Energy,
  StreamingWavQueuePlayer,
} from '@/utils/streamingAudioPlayer';
import { undoVoiceAction } from '@/utils/voiceCommandApi';

export interface RealtimeCallModalProps {
  visible: boolean;
  workspaceId: string | null;
  sessionId: string | null;
  screenContext?: string;
  /** When answering an urgent proactive call from 小派, relay speaks this briefing FIRST immediately on connect. */
  openingBriefing?: string | null;
  urgentTitle?: string | null;
  onSessionCreated?: (sessionId: string) => void;
  onMessagesUpdated?: (sessionId?: string | null) => void;
  onSwitchToDeepCall?: () => void;
  onClose: () => void;
}

interface RelayServerMessage {
  type?: string;
  provider?: string;
  protocol?: string;
  audio_mode?: string;
  model?: string;
  voice?: string;
  custom_label?: string | null;
  session_id?: string | null;
  wslh_linked?: boolean;
  qwen_buffered?: boolean;
  opening_briefing_active?: boolean;
  greeting_text?: string;
  greeting_audio_b64?: string | null;
  greeting_streamed?: boolean;
  turn_id?: number;
  seq?: number;
  final?: boolean;
  wav_b64?: string;
  delta?: string;
  text?: string;
  user_transcript?: string;
  assistant_text?: string;
  message?: string;
  code?: string;
  status?: string;
  tool?: string;
  label?: string;
  undo_token?: string | null;
  ok?: boolean;
  ms?: number;
  end_call?: boolean;
  background_running?: boolean;
  title?: string;
  reason?: string;
  action_id?: string;
  summary?: string;
  commands?: AppControlCommand[];
}

export function RealtimeCallModal({
  visible,
  workspaceId,
  sessionId,
  screenContext,
  openingBriefing,
  urgentTitle,
  onSessionCreated,
  onMessagesUpdated,
  onSwitchToDeepCall,
  onClose,
}: RealtimeCallModalProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const wslh = useWslhSession();

  const [callState, setCallState] = useState<BotCallState>('connecting');
  const [appearance, setAppearance] = useState<BotAvatarAppearance>(DEFAULT_BOT_APPEARANCE);
  const [provider, setProvider] = useState<RealtimeProviderId>('qwen');
  const [voice, setVoice] = useState<string>('longanqian');
  const [customLabel, setCustomLabel] = useState<string | null>(null);
  const [customModelId, setCustomModelId] = useState<string | null>(null);
  const [autoGreeting, setAutoGreeting] = useState(false);
  const [hardwareAecActive, setHardwareAecActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [userCaption, setUserCaption] = useState('');
  const [assistantCaption, setAssistantCaption] = useState('');
  const [toolBadge, setToolBadge] = useState<{
    label: string;
    ok: boolean;
    running: boolean;
    undoToken?: string | null;
    undoing?: boolean;
  } | null>(null);
  const [backgroundDispatch, setBackgroundDispatch] = useState<{
    sessionId: string;
    title: string;
  } | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [pokeToken, setPokeToken] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceConfigOpen, setVoiceConfigOpen] = useState(false);
  const [textInputOpen, setTextInputOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const mountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const sessionIdRef = useRef(sessionId);
  const screenContextRef = useRef(screenContext);
  const openingBriefingRef = useRef(openingBriefing ?? null);
  const urgentTitleRef = useRef(urgentTitle ?? null);
  const openingHoldUntilRef = useRef<number>(0);
  const openingUnmuteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mutedRef = useRef(muted);
  const providerRef = useRef<RealtimeProviderId>(provider);
  const voiceRef = useRef<string>(voice);
  const autoGreetingRef = useRef(autoGreeting);
  const callStateRef = useRef<BotCallState>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<StreamingWavQueuePlayer | null>(null);
  const usingNativeDuplexRef = useRef(false);
  const nativeAecEnabledRef = useRef(false);
  const micActiveRef = useRef(false);
  const activeTurnIdRef = useRef(0);
  const connGenRef = useRef(0);
  const lastUiMeterAtRef = useRef(0);
  const prefsReadyRef = useRef<Promise<void>>(Promise.resolve());
  const onMessagesUpdatedRef = useRef(onMessagesUpdated);
  const onSessionCreatedRef = useRef(onSessionCreated);
  const wslhRef = useRef(wslh);
  const pendingAutoHangupRef = useRef(false);
  const autoHangupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hangingUpRef = useRef(false);
  const handleHangUpRef = useRef<() => Promise<void>>(async () => {});
  const startLiveMicRef = useRef<() => Promise<void>>(async () => {});
  const stopLiveMicRef = useRef<() => void>(() => {});
  const pendingRevealActionRef = useRef<{
    cmds: AppControlCommand[];
    actionId?: string;
    summary?: string;
  } | null>(null);
  const pendingRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onMessagesUpdatedRef.current = onMessagesUpdated;
  }, [onMessagesUpdated]);

  useEffect(() => {
    onSessionCreatedRef.current = onSessionCreated;
  }, [onSessionCreated]);

  useEffect(() => {
    wslhRef.current = wslh;
  }, [wslh]);

  useEffect(() => {
    screenContextRef.current = screenContext;
  }, [screenContext]);

  useEffect(() => {
    openingBriefingRef.current = openingBriefing ?? null;
  }, [openingBriefing]);

  useEffect(() => {
    urgentTitleRef.current = urgentTitle ?? null;
  }, [urgentTitle]);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    providerRef.current = provider;
  }, [provider]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    autoGreetingRef.current = autoGreeting;
  }, [autoGreeting]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  // Restore & stay live-synced with shared Bot appearance + Realtime provider/voice/greeting store
  useEffect(() => {
    const applyLoaded = (loaded: {
      shape: BotAvatarAppearance['shape'];
      shading: BotAvatarAppearance['shading'];
      headphones: boolean;
      hat: BotAvatarAppearance['hat'];
      glasses: BotAvatarAppearance['glasses'];
      bowTie: boolean;
      provider: RealtimeProviderId;
      voice: string;
      autoGreeting: boolean;
      customLabel?: string | null;
      customModelId?: string | null;
      customProtocol?: VoiceRealtimeProtocol | null;
    }) => {
      setAppearance({
        shape: loaded.shape,
        shading: loaded.shading,
        headphones: loaded.headphones,
        hat: loaded.hat,
        glasses: loaded.glasses,
        bowTie: loaded.bowTie,
      });
      providerRef.current = loaded.provider;
      voiceRef.current = loaded.voice;
      autoGreetingRef.current = loaded.autoGreeting;
      setProvider(loaded.provider);
      setVoice(loaded.voice);
      setAutoGreeting(loaded.autoGreeting);
      setCustomLabel(loaded.customLabel ?? null);
      setCustomModelId(loaded.customModelId ?? null);
    };
    const unsub = subscribeBotPrefs(applyLoaded);
    prefsReadyRef.current = hydrateBotPrefs()
      .then(applyLoaded)
      .catch(() => {});
    return unsub;
  }, []);

  // Keep global AppControl live call state synced & respond to call-level agent controls
  useEffect(() => {
    updateLiveCallControlState({
      active: visible,
      muted,
      show_captions: showCaptions,
      settings_open: settingsOpen,
      text_input_open: textInputOpen,
    });
  }, [muted, settingsOpen, showCaptions, textInputOpen, visible]);

  useEffect(() => {
    if (!visible) return undefined;
    return subscribeAppControlEvents((ev) => {
      if (ev.type === 'close_sheet') {
        if (ev.sheet === 'realtime_call') {
          void handleHangUpRef.current();
          return;
        }
        if (ev.sheet === 'all' || ev.sheet === 'current') {
          setSettingsOpen(false);
          setVoiceConfigOpen(false);
          setTextInputOpen(false);
        }
        return;
      }
      if (ev.type !== 'call_controls') return;
      const p = ev.patch;
      if (typeof p.showCaptions === 'boolean') setShowCaptions(p.showCaptions);
      if (typeof p.settingsOpen === 'boolean') setSettingsOpen(p.settingsOpen);
      if (typeof p.textInputOpen === 'boolean') setTextInputOpen(p.textInputOpen);
      if (p.poke) setPokeToken((n) => n + 1);
      if (typeof p.muted === 'boolean') {
        mutedRef.current = p.muted;
        setMuted(p.muted);
        if (usingNativeDuplexRef.current) {
          setNativeDuplexMicMuted(p.muted);
        } else if (p.muted) {
          stopLiveMicRef.current();
        } else {
          void startLiveMicRef.current();
        }
      }
      if (p.endCall) {
        pendingAutoHangupRef.current = true;
        if (autoHangupTimerRef.current) clearTimeout(autoHangupTimerRef.current);
        autoHangupTimerRef.current = setTimeout(() => {
          if (pendingAutoHangupRef.current && visibleRef.current) {
            pendingAutoHangupRef.current = false;
            void handleHangUpRef.current();
          }
        }, 4500);
      }
    });
  }, [visible]);

  const persistPrefs = useCallback(
    (
      nextApp: BotAvatarAppearance,
      nextProv: RealtimeProviderId,
      nextVoice: string,
      nextAutoGreeting = autoGreetingRef.current,
    ) => {
      void updateBotPrefsGlobal({
        ...nextApp,
        provider: nextProv,
        voice: nextVoice,
        autoGreeting: nextAutoGreeting,
      });
    },
    [],
  );

  // Live 100ms 16kHz Int16 PCM microphone streaming callback (fallback Expo audio stream)
  const handleMicBuffer = useCallback((buffer: AudioStreamBuffer) => {
    if (usingNativeDuplexRef.current) return;
    if (!micActiveRef.current || mutedRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const energy = computeInt16Energy(buffer.data);
    const now = Date.now();
    if (now - lastUiMeterAtRef.current >= 70) {
      lastUiMeterAtRef.current = now;
      setMicLevel(energy);
    }

    try {
      const pcm16_b64 = arrayBufferToBase64(buffer.data);
      ws.send(JSON.stringify({ type: 'audio', pcm16_b64 }));
    } catch {
      // ignore transient socket close
    }
  }, []);

  const { stream: micStream } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer: handleMicBuffer,
  });

  const stopLiveMic = useCallback(() => {
    micActiveRef.current = false;
    setMicLevel(0);
    if (usingNativeDuplexRef.current) {
      setNativeDuplexMicMuted(true);
      return;
    }
    playerRef.current?.resetSpeakerFlag();
    try {
      if (micStream.isStreaming) {
        micStream.stop();
      }
    } catch {
      // ignore
    }
  }, [micStream]);

  const startLiveMic = useCallback(async () => {
    if (!visibleRef.current || !mountedRef.current || mutedRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setCallState('waiting');
      return;
    }
    if (usingNativeDuplexRef.current) {
      setNativeDuplexMicMuted(false);
      micActiveRef.current = true;
      setErrorNote(null);
      setCallState('listening');
      return;
    }
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!mountedRef.current || !visibleRef.current) return;
      if (!perm.granted) {
        setCallState('waiting');
        setErrorNote('未开启麦克风权限，请在系统设置中允许 EduPi 使用麦克风');
        return;
      }
      playerRef.current?.resetSpeakerFlag();
      if (!micStream.isStreaming) {
        await micStream.start();
      }
      if (!mountedRef.current || !visibleRef.current || mutedRef.current) {
        stopLiveMic();
        return;
      }
      micActiveRef.current = true;
      setErrorNote(null);
      setCallState('listening');
    } catch (err) {
      if (!mountedRef.current) return;
      micActiveRef.current = false;
      setCallState('waiting');
      setErrorNote(err instanceof Error ? err.message : '麦克风启动失败，可点底部打字说');
    }
  }, [micStream, stopLiveMic]);

  useEffect(() => {
    startLiveMicRef.current = startLiveMic;
    stopLiveMicRef.current = stopLiveMic;
  }, [startLiveMic, stopLiveMic]);

  // Subscribe to native hardware-AEC duplex mic & playback events
  useEffect(() => {
    const micSub = subscribeNativeMicChunk((ev) => {
      if (!usingNativeDuplexRef.current || !micActiveRef.current || mutedRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      const now = Date.now();
      if (callStateRef.current === 'listening' && now - lastUiMeterAtRef.current >= 180) {
        lastUiMeterAtRef.current = now;
        const nextLvl = typeof ev.energy === 'number' ? ev.energy : 0;
        setMicLevel((prev) => (Math.abs(nextLvl - prev) >= 0.06 ? nextLvl : prev));
      }
      try {
        ws.send(JSON.stringify({ type: 'audio', pcm16_b64: ev.pcm16_b64 }));
      } catch {
        // ignore
      }
    });

    const finishSub = subscribeNativePlaybackFinished(() => {
      if (!usingNativeDuplexRef.current || !mountedRef.current || !visibleRef.current) return;
      if (pendingAutoHangupRef.current) {
        pendingAutoHangupRef.current = false;
        if (autoHangupTimerRef.current) {
          clearTimeout(autoHangupTimerRef.current);
          autoHangupTimerRef.current = null;
        }
        void handleHangUpRef.current();
        return;
      }
      if (mutedRef.current) {
        setCallState('sleeping');
      } else {
        void startLiveMic();
      }
    });

    return () => {
      micSub.remove();
      finishSub.remove();
    };
  }, [startLiveMic]);

  // Manage fallback StreamingWavQueuePlayer lifecycle
  useEffect(() => {
    mountedRef.current = true;
    const player = new StreamingWavQueuePlayer({
      onPlaybackStart: () => {
        if (usingNativeDuplexRef.current || !mountedRef.current || !visibleRef.current) return;
        setCallState('speaking');
      },
      onAllFinished: () => {
        if (usingNativeDuplexRef.current || !mountedRef.current || !visibleRef.current) return;
        if (pendingAutoHangupRef.current) {
          pendingAutoHangupRef.current = false;
          if (autoHangupTimerRef.current) {
            clearTimeout(autoHangupTimerRef.current);
            autoHangupTimerRef.current = null;
          }
          void handleHangUpRef.current();
          return;
        }
        if (mutedRef.current) {
          setCallState('sleeping');
        } else {
          void startLiveMic();
        }
      },
      onError: (err) => {
        if (usingNativeDuplexRef.current || !mountedRef.current || !visibleRef.current) return;
        setErrorNote(err.message);
        if (!mutedRef.current) {
          void startLiveMic();
        }
      },
    });
    playerRef.current = player;

    return () => {
      mountedRef.current = false;
      player.destroy();
      playerRef.current = null;
    };
  }, [startLiveMic]);

  // Call duration timer (ticks once connected)
  useEffect(() => {
    if (!visible || callState === 'connecting') return;
    const id = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [visible, callState]);

  // Persistent Full-Duplex WebSocket Session Lifecycle
  useEffect(() => {
    if (!visible || !workspaceId) return;
    const myGen = ++connGenRef.current;

    const cleanupSocket = () => {
      pendingAutoHangupRef.current = false;
      hangingUpRef.current = false;
      openingHoldUntilRef.current = 0;
      if (openingUnmuteTimerRef.current) {
        clearTimeout(openingUnmuteTimerRef.current);
        openingUnmuteTimerRef.current = null;
      }
      if (autoHangupTimerRef.current) {
        clearTimeout(autoHangupTimerRef.current);
        autoHangupTimerRef.current = null;
      }
      if (pendingRevealTimerRef.current) {
        clearTimeout(pendingRevealTimerRef.current);
        pendingRevealTimerRef.current = null;
      }
      pendingRevealActionRef.current = null;
      stopLiveMic();
      if (usingNativeDuplexRef.current) {
        usingNativeDuplexRef.current = false;
        nativeAecEnabledRef.current = false;
        setHardwareAecActive(false);
        void stopNativeDuplexAudio();
      }
      playerRef.current?.stopNow();
      const prev = wsRef.current;
      wsRef.current = null;
      if (prev) {
        try {
          prev.onopen = null;
          prev.onmessage = null;
          prev.onerror = null;
          prev.onclose = null;
          prev.close();
        } catch {
          // ignore
        }
      }
    };

    void (async () => {
      await Promise.resolve();
      if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;

      cleanupSocket();
      setCallState('connecting');
      setMuted(false);
      setUserCaption('');
      setAssistantCaption('');
      setToolBadge(null);
      setBackgroundDispatch(null);
      setErrorNote(null);
      setElapsedSec(0);

      try {
        await prefsReadyRef.current;
        if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;

        // Run mic permission check, auth session lookup, AND hardware-AEC audio engine in parallel with WebSocket dial!
        const [perm, sessionRes] = await Promise.all([
          requestRecordingPermissionsAsync(),
          getSupabaseClient().auth.getSession(),
        ]);
        if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;
        if (!perm.granted) {
          setErrorNote('未授予麦克风权限，你仍可听小派说话或使用底部打字');
        }

        const token = sessionRes.data.session?.access_token;
        if (!token) {
          setCallState('waiting');
          setErrorNote('登录态已失效，请重新登录');
          return;
        }

        // Start native hardware-AEC audio engine in parallel with opening the WebSocket so connect is ~2x faster!
        const audioInitPromise = (async () => {
          if (perm.granted && isNativeDuplexAudioAvailable()) {
            try {
              const res = await startNativeDuplexAudio(true);
              if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) {
                if (res.started) void stopNativeDuplexAudio();
                return;
              }
              if (res.started) {
                usingNativeDuplexRef.current = true;
                nativeAecEnabledRef.current = Boolean(res.aecEnabled);
                setHardwareAecActive(Boolean(res.aecEnabled));
                setNativeDuplexMicMuted(true);
                return;
              }
            } catch {
              // fall back to Expo streaming player
            }
          }
          await playerRef.current?.prepareSpeakerPlayback(true);
        })();

        const wsUrl = buildVoiceRelayWsUrl(SUPABASE_URL);
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          void audioInitPromise.then(() => {
            if (connGenRef.current !== myGen || ws.readyState !== WebSocket.OPEN) {
              try {
                ws.close();
              } catch {
                // ignore
              }
              return;
            }
            const w = wslhRef.current;
            ws.send(
              JSON.stringify({
                type: 'auth',
                token,
                workspace_id: workspaceId,
                session_id: sessionIdRef.current || '',
                provider: providerRef.current,
                voice: voiceRef.current,
                skip_greeting: !autoGreetingRef.current,
                ...(w.linked && w.getSessionToken()
                  ? {
                      wslh_session_token: w.getSessionToken(),
                      wslh_class_id: w.activeClassId || '',
                      wslh_class_name: w.activeClassName || '',
                    }
                  : {}),
                ...(screenContextRef.current ? { screen_context: screenContextRef.current } : {}),
                client_app_state: collectAppControlSnapshot(),
                ...(openingBriefingRef.current
                  ? {
                      opening_briefing: openingBriefingRef.current,
                      urgent_title: urgentTitleRef.current || '',
                    }
                  : {}),
              }),
            );
          });
        };

        ws.onmessage = (event) => {
          if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;
          let msg: RelayServerMessage;
          try {
            msg = JSON.parse(String(event.data || '{}')) as RelayServerMessage;
          } catch {
            return;
          }

          switch (msg.type) {
            case 'ready': {
              setPokeToken((p) => p + 1);
              triggerSuccessHaptic();
              if (
                msg.provider === 'openai-mini' ||
                msg.provider === 'openai-pro' ||
                msg.provider === 'qwen' ||
                msg.provider === 'custom'
              ) {
                setProvider(msg.provider);
                providerRef.current = msg.provider;
              }
              if (msg.provider === 'custom') {
                if (msg.custom_label) setCustomLabel(msg.custom_label);
                if (msg.model) setCustomModelId(msg.model);
              }
              if (msg.voice) {
                setVoice(msg.voice);
                voiceRef.current = msg.voice;
              }
              if (msg.greeting_streamed) {
                activeTurnIdRef.current = 0;
                setAssistantCaption(msg.greeting_text || '老师好，小派在呢，您请说！');
                setUserCaption('');
                setCallState('speaking');
                if (usingNativeDuplexRef.current) {
                  beginNativeDuplexTurn();
                  if (nativeAecEnabledRef.current && !mutedRef.current) {
                    setNativeDuplexMicMuted(false);
                    micActiveRef.current = true;
                  }
                } else {
                  playerRef.current?.beginTurn();
                }
              } else if (msg.greeting_audio_b64) {
                activeTurnIdRef.current = 0;
                setAssistantCaption(msg.greeting_text || '老师好，小派在呢，您请说！');
                setUserCaption('');
                setCallState('speaking');
                if (usingNativeDuplexRef.current) {
                  beginNativeDuplexTurn();
                  enqueueNativeDuplexAudio(msg.greeting_audio_b64, 16000);
                  markNativeDuplexStreamEnded();
                } else {
                  playerRef.current?.beginTurn();
                  playerRef.current?.enqueueWavBase64(msg.greeting_audio_b64, { isFinal: true });
                }
              } else if (msg.opening_briefing_active || openingBriefingRef.current) {
                // Answered proactive urgent call: keep mic muted briefly while 小派 starts the opening briefing
                // so CoreAudio hardware AEC converges cleanly with zero self-barge-in chop!
                openingHoldUntilRef.current = Date.now() + 2600;
                setCallState('thinking');
                setAssistantCaption(
                  urgentTitleRef.current
                    ? `小派正在汇报：${urgentTitleRef.current}…`
                    : '小派正在汇报紧急事项…',
                );
                setUserCaption('');
                if (usingNativeDuplexRef.current) {
                  setNativeDuplexMicMuted(true);
                  micActiveRef.current = false;
                  if (openingUnmuteTimerRef.current) clearTimeout(openingUnmuteTimerRef.current);
                  openingUnmuteTimerRef.current = setTimeout(() => {
                    openingUnmuteTimerRef.current = null;
                    if (
                      mountedRef.current &&
                      visibleRef.current &&
                      usingNativeDuplexRef.current &&
                      nativeAecEnabledRef.current &&
                      !mutedRef.current
                    ) {
                      setNativeDuplexMicMuted(false);
                      micActiveRef.current = true;
                    }
                  }, 1800);
                }
              } else {
                // Gentle, soothing warm bell chime + immediate live mic (NO intrusive spoken intro!)
                if (usingNativeDuplexRef.current) {
                  playNativeConnectChime();
                  setAssistantCaption('');
                  void startLiveMic();
                } else {
                  setAssistantCaption('');
                  const chimeB64 = buildGentleChimeWavBase64('connect');
                  playerRef.current?.beginTurn();
                  playerRef.current?.enqueueWavBase64(chimeB64, { isFinal: true });
                }
              }
              break;
            }

            case 'session_bound': {
              if (msg.session_id) {
                sessionIdRef.current = msg.session_id;
                onSessionCreatedRef.current?.(msg.session_id);
                onMessagesUpdatedRef.current?.(msg.session_id);
              }
              if (msg.background_running) {
                triggerSuccessHaptic();
                const bgTitle = msg.title ? String(msg.title).slice(0, 22) : '教学文档与文件';
                if (msg.session_id) {
                  setBackgroundDispatch({
                    sessionId: String(msg.session_id),
                    title: bgTitle,
                  });
                }
                setToolBadge({
                  label: `已挂载后台生成 · ${bgTitle}`,
                  ok: true,
                  running: false,
                  undoToken: null,
                });
                showToast('已挂载后台执行，点卡片或挂断后即可直看进度', 'info');
              }
              break;
            }

            case 'call_end_requested': {
              pendingAutoHangupRef.current = true;
              setToolBadge({
                label: '好的老师，马上挂断…',
                ok: true,
                running: false,
                undoToken: null,
              });
              if (autoHangupTimerRef.current) clearTimeout(autoHangupTimerRef.current);
              autoHangupTimerRef.current = setTimeout(() => {
                if (pendingAutoHangupRef.current && visibleRef.current) {
                  pendingAutoHangupRef.current = false;
                  void handleHangUpRef.current();
                }
              }, 5500);
              break;
            }

            case 'vad_start': {
              // Ignore stray initial acoustic echo during opening briefing AEC convergence window
              if (Date.now() < openingHoldUntilRef.current) {
                break;
              }
              // True full-duplex barge-in: teacher spoke while Bot was speaking or thinking -> flush output in <5ms!
              if (callStateRef.current === 'speaking' || callStateRef.current === 'thinking') {
                activeTurnIdRef.current += 1;
                if (usingNativeDuplexRef.current) {
                  flushNativeDuplexPlayback();
                } else {
                  playerRef.current?.stopNow();
                }
              }
              setErrorNote(null);
              setCallState('listening');
              break;
            }

            case 'app_control': {
              const cmds = Array.isArray(msg.commands) ? msg.commands : [];
              if (cmds.length === 0) break;
              const needsRevealApp = cmds.some(
                (c) =>
                  c.op === 'navigate' ||
                  c.op === 'go_back' ||
                  c.op === 'trigger_demo' ||
                  (c.op === 'open_sheet' && c.sheet !== 'realtime_call') ||
                  (c.op === 'classroom_live_control' &&
                    (c.action === 'start_recording' ||
                      c.action === 'open_recording' ||
                      c.action === 'open_export')),
              );
              const flushDeferredReveal = () => {
                const queued = pendingRevealActionRef.current;
                if (!queued) return;
                pendingRevealActionRef.current = null;
                if (pendingRevealTimerRef.current) {
                  clearTimeout(pendingRevealTimerRef.current);
                  pendingRevealTimerRef.current = null;
                }
                void handleHangUpRef.current().finally(() => {
                  setTimeout(() => {
                    void executeAppControlCommands(queued.cmds, {
                      actionId: queued.actionId,
                      summary: queued.summary,
                      silentToast: false,
                    });
                  }, 340);
                });
              };
              if (needsRevealApp) {
                // Defer dismissing the full-screen call modal until turn_done (or 3.5s safety fallback)
                // so the assistant finishes confirming verbally & persists the voice turn cleanly.
                const prev = pendingRevealActionRef.current;
                pendingRevealActionRef.current = prev
                  ? {
                      cmds: [...prev.cmds, ...cmds],
                      actionId: prev.actionId || msg.action_id,
                      summary: msg.summary || prev.summary,
                    }
                  : {
                      cmds: [...cmds],
                      actionId: msg.action_id,
                      summary: msg.summary || undefined,
                    };
                if (msg.summary) {
                  setPokeToken((p) => p + 1);
                  triggerSuccessHaptic();
                  setToolBadge({
                    label: msg.summary,
                    ok: true,
                    running: false,
                    undoToken: null,
                    undoing: false,
                  });
                }
                if (pendingRevealTimerRef.current) clearTimeout(pendingRevealTimerRef.current);
                pendingRevealTimerRef.current = setTimeout(() => {
                  flushDeferredReveal();
                }, 3500);
              } else {
                void executeAppControlCommands(cmds, {
                  actionId: msg.action_id,
                  summary: msg.summary || undefined,
                  silentToast: true,
                }).then((res) => {
                  if (!mountedRef.current || !visibleRef.current) return;
                  if (msg.summary) {
                    setPokeToken((p) => p + 1);
                    triggerSuccessHaptic();
                    setToolBadge({
                      label: msg.summary,
                      ok: true,
                      running: false,
                      undoToken: res.undoToken,
                      undoing: false,
                    });
                  }
                });
              }
              break;
            }

            case 'tool_event': {
              if (msg.label) {
                setToolBadge((prev) => {
                  const keepLocalUndo =
                    msg.status === 'done' &&
                    !msg.undo_token &&
                    prev?.undoToken?.startsWith('undo_');
                  return {
                    label: msg.label || prev?.label || '',
                    ok: msg.ok !== false,
                    running: msg.status === 'running',
                    undoToken: keepLocalUndo ? prev!.undoToken : (msg.undo_token ?? null),
                    undoing: false,
                  };
                });
                if (msg.status === 'done' && msg.ok !== false) {
                  triggerSuccessHaptic();
                  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
                  void queryClient.invalidateQueries({ queryKey: ['reminders'] });
                  if (wslhRef.current.linked) {
                    void queryClient.invalidateQueries({ queryKey: ['wslh'] });
                  }
                }
              }
              break;
            }

            case 'vad_stop': {
              // Keep mic continuously live when hardware AEC is active (true full-duplex!).
              if (!usingNativeDuplexRef.current || !nativeAecEnabledRef.current) {
                stopLiveMic();
                void playerRef.current?.prepareSpeakerPlayback();
              }
              setCallState('thinking');
              break;
            }

            case 'user_transcript': {
              if (msg.text) {
                setUserCaption(msg.text);
              }
              break;
            }

            case 'response_start': {
              const tid = typeof msg.turn_id === 'number' ? msg.turn_id : activeTurnIdRef.current + 1;
              activeTurnIdRef.current = tid;
              if (!usingNativeDuplexRef.current || !nativeAecEnabledRef.current) {
                stopLiveMic();
              }
              setAssistantCaption('');
              setCallState('thinking');
              if (usingNativeDuplexRef.current) {
                beginNativeDuplexTurn();
              } else {
                playerRef.current?.beginTurn();
                void playerRef.current?.prepareSpeakerPlayback();
              }
              break;
            }

            case 'assistant_text_delta': {
              if (msg.turn_id && msg.turn_id !== activeTurnIdRef.current) break;
              if (msg.delta) {
                setAssistantCaption((prev) => prev + msg.delta);
              }
              break;
            }

            case 'audio_chunk': {
              if (typeof msg.turn_id === 'number' && msg.turn_id !== activeTurnIdRef.current) break;
              if (msg.wav_b64) {
                setCallState('speaking');
                if (usingNativeDuplexRef.current) {
                  enqueueNativeDuplexAudio(msg.wav_b64, 16000);
                  if (msg.final === true) {
                    markNativeDuplexStreamEnded();
                  }
                } else {
                  playerRef.current?.enqueueWavBase64(msg.wav_b64, { isFinal: msg.final === true });
                }
              } else if (msg.final) {
                if (usingNativeDuplexRef.current) {
                  markNativeDuplexStreamEnded();
                } else {
                  playerRef.current?.markStreamEnded();
                }
              }
              break;
            }

            case 'turn_done': {
              if (msg.turn_id && msg.turn_id !== activeTurnIdRef.current) break;
              if (msg.session_id && msg.session_id !== sessionIdRef.current) {
                sessionIdRef.current = msg.session_id;
                onSessionCreatedRef.current?.(msg.session_id);
              }
              if (msg.assistant_text) {
                setAssistantCaption(msg.assistant_text);
              }
              if (msg.end_call === true) {
                pendingAutoHangupRef.current = true;
                if (autoHangupTimerRef.current) clearTimeout(autoHangupTimerRef.current);
                autoHangupTimerRef.current = setTimeout(() => {
                  if (pendingAutoHangupRef.current && visibleRef.current) {
                    pendingAutoHangupRef.current = false;
                    void handleHangUpRef.current();
                  }
                }, 4200);
              }
              if (usingNativeDuplexRef.current) {
                markNativeDuplexStreamEnded();
              } else {
                playerRef.current?.markStreamEnded();
              }
              onMessagesUpdatedRef.current?.(msg.session_id || sessionIdRef.current);
              if (pendingRevealActionRef.current) {
                const queued = pendingRevealActionRef.current;
                pendingRevealActionRef.current = null;
                if (pendingRevealTimerRef.current) {
                  clearTimeout(pendingRevealTimerRef.current);
                  pendingRevealTimerRef.current = null;
                }
                setTimeout(() => {
                  void handleHangUpRef.current().finally(() => {
                    setTimeout(() => {
                      void executeAppControlCommands(queued.cmds, {
                        actionId: queued.actionId,
                        summary: queued.summary,
                        silentToast: false,
                      });
                    }, 340);
                  });
                }, 480);
              }
              break;
            }

            case 'error': {
              const errMsg = msg.message || '实时语音通道异常';
              const errCode = typeof msg.code === 'string' ? msg.code : '';
              setErrorNote(errMsg);
              triggerErrorHaptic();
              showToast(errMsg, 'error');
              if (errCode === 'voice_quota_exceeded' || errMsg.includes('体验次数已用完')) {
                stopLiveMic();
                setCallState('waiting');
              } else if (callStateRef.current === 'connecting') {
                setCallState('waiting');
              } else if (!mutedRef.current) {
                void startLiveMic();
              }
              break;
            }
          }
        };

        ws.onerror = () => {
          if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;
          setErrorNote('实时语音连接受阻，轻点小派重连');
          setCallState('waiting');
        };

        ws.onclose = () => {
          if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;
          stopLiveMic();
          if (callStateRef.current !== 'waiting') {
            setCallState('waiting');
            setErrorNote('通话连接已断开，轻点小派一键重连');
          }
        };
      } catch (err) {
        if (!mountedRef.current || !visibleRef.current || connGenRef.current !== myGen) return;
        setCallState('waiting');
        setErrorNote(err instanceof Error ? err.message : '无法接通实时语音');
      }
    })();

    return () => {
      connGenRef.current += 1;
      cleanupSocket();
    };
  }, [visible, workspaceId, reconnectNonce, startLiveMic, stopLiveMic, showToast, queryClient]);

  const handlePrimaryTap = async () => {
    triggerLightHaptic();
    const ws = wsRef.current;

    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setReconnectNonce((n) => n + 1);
      return;
    }

    if (callState === 'speaking' || callState === 'thinking') {
      activeTurnIdRef.current += 1;
      if (usingNativeDuplexRef.current) {
        flushNativeDuplexPlayback();
      } else {
        playerRef.current?.stopNow();
      }
      setMuted(false);
      setErrorNote(null);
      setPokeToken((p) => p + 1);
      try {
        ws.send(JSON.stringify({ type: 'interrupt' }));
      } catch {
        // ignore
      }
      await startLiveMic();
      return;
    }

    if (callState === 'listening') {
      if (!usingNativeDuplexRef.current || !nativeAecEnabledRef.current) {
        stopLiveMic();
        void playerRef.current?.prepareSpeakerPlayback();
      }
      setCallState('thinking');
      try {
        ws.send(JSON.stringify({ type: 'commit' }));
      } catch {
        // ignore
      }
      return;
    }

    setMuted(false);
    setPokeToken((p) => p + 1);
    await startLiveMic();
  };

  const handleToggleMute = async () => {
    triggerSelectionHaptic();
    const nextMuted = !muted;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    if (nextMuted) {
      stopLiveMic();
      if (usingNativeDuplexRef.current) {
        flushNativeDuplexPlayback();
      } else {
        playerRef.current?.stopNow();
      }
      setCallState('sleeping');
    } else {
      await startLiveMic();
    }
  };

  const handleUndoToolAction = async () => {
    if (!toolBadge?.undoToken || toolBadge.undoing) return;
    if (toolBadge.undoToken.startsWith('undo_')) {
      setToolBadge((prev) => (prev ? { ...prev, undoing: true } : prev));
      try {
        const ok = await undoAppControlAction(toolBadge.undoToken);
        if (ok) {
          triggerSuccessHaptic();
          setToolBadge({ label: '已撤销刚才的应用控制', ok: true, running: false, undoToken: null });
        } else {
          setToolBadge((prev) => (prev ? { ...prev, undoing: false } : prev));
        }
      } catch {
        setToolBadge((prev) => (prev ? { ...prev, undoing: false } : prev));
      }
      return;
    }
    if (!workspaceId) return;
    setToolBadge((prev) => (prev ? { ...prev, undoing: true } : prev));
    try {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('登录态已失效');
      const res = await undoVoiceAction({
        token,
        workspaceId,
        undoToken: toolBadge.undoToken,
      });
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '撤销失败', 'error');
        setToolBadge((prev) => (prev ? { ...prev, undoing: false } : prev));
        return;
      }
      triggerSuccessHaptic();
      showToast(`已撤销：${res.undone_label || '最近操作'}`, 'info');
      setToolBadge(null);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reminders'] });
      if (wslh.linked) void queryClient.invalidateQueries({ queryKey: ['wslh'] });
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '撤销失败', 'error');
      setToolBadge((prev) => (prev ? { ...prev, undoing: false } : prev));
    }
  };

  const handleSendTextFallback = async () => {
    const clean = textDraft.trim();
    const ws = wsRef.current;
    if (!clean || !ws || ws.readyState !== WebSocket.OPEN) return;
    setTextDraft('');
    setTextInputOpen(false);
    if (!usingNativeDuplexRef.current || !nativeAecEnabledRef.current) {
      stopLiveMic();
      await playerRef.current?.prepareSpeakerPlayback(true);
    } else {
      flushNativeDuplexPlayback();
    }
    setUserCaption(clean);
    setAssistantCaption('');
    setCallState('thinking');
    ws.send(JSON.stringify({ type: 'text', text: clean }));
  };

  const handleSelectProvider = (nextProv: RealtimeProviderId) => {
    triggerSelectionHaptic();
    if (nextProv === 'custom' && !customModelId) {
      setSettingsOpen(false);
      setVoiceConfigOpen(true);
      return;
    }
    const nextVoice = resolveVoiceForProvider(nextProv, voice);
    providerRef.current = nextProv;
    voiceRef.current = nextVoice;
    setProvider(nextProv);
    setVoice(nextVoice);
    persistPrefs(appearance, nextProv, nextVoice);
    setSettingsOpen(false);
    setReconnectNonce((n) => n + 1);
  };

  const handleSelectVoice = (nextVoice: string) => {
    triggerSelectionHaptic();
    voiceRef.current = nextVoice;
    setVoice(nextVoice);
    persistPrefs(appearance, provider, nextVoice);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'set_voice', voice: nextVoice }));
      } catch {
        // ignore
      }
    }
  };

  const handleHangUp = useCallback(async () => {
    if (hangingUpRef.current) return;
    hangingUpRef.current = true;
    pendingAutoHangupRef.current = false;
    if (autoHangupTimerRef.current) {
      clearTimeout(autoHangupTimerRef.current);
      autoHangupTimerRef.current = null;
    }
    connGenRef.current += 1;
    stopLiveMic();
    // Play a gentle descending chime before closing the audio engine
    if (usingNativeDuplexRef.current) {
      flushNativeDuplexPlayback();
      const played = playNativeDisconnectChime();
      if (played) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      usingNativeDuplexRef.current = false;
      nativeAecEnabledRef.current = false;
      setHardwareAecActive(false);
      await stopNativeDuplexAudio();
    }
    playerRef.current?.stopNow();
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    await releaseCallAudioSession();
    onMessagesUpdatedRef.current?.(sessionIdRef.current);
    hangingUpRef.current = false;
    onClose();
  }, [onClose, stopLiveMic]);

  useEffect(() => {
    handleHangUpRef.current = handleHangUp;
  }, [handleHangUp]);

  const handleEnterDeepTools = async () => {
    setSettingsOpen(false);
    connGenRef.current += 1;
    stopLiveMic();
    if (usingNativeDuplexRef.current) {
      usingNativeDuplexRef.current = false;
      nativeAecEnabledRef.current = false;
      setHardwareAecActive(false);
      await stopNativeDuplexAudio();
    }
    playerRef.current?.stopNow();
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    onClose();
    setTimeout(() => {
      onSwitchToDeepCall?.();
    }, 200);
  };

  const visual = mapCallStateToBotVisual(callState);
  const currentProviderBadge = useMemo(
    () =>
      formatRealtimeProviderBadge(provider, {
        label: customLabel,
        modelId: customModelId,
      }),
    [provider, customLabel, customModelId],
  );
  const currentVoices = REALTIME_VOICES_BY_PROVIDER[provider] || REALTIME_VOICES_BY_PROVIDER['openai-mini'];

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
        ? 'waveform'
        : 'mic.fill';

  const centerLabel =
    callState === 'speaking'
      ? '插话'
      : callState === 'thinking'
        ? '打断'
        : callState === 'listening'
          ? '说完即回'
          : '连接说话';

  // 5-bar real-time mic activity heights driven directly by live 100ms PCM16 energy
  const micBarWeights = [0.45, 0.85, 1.0, 0.78, 0.5];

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
            backgroundColor: isDark ? '#111113' : '#F8F6F1',
            paddingTop: Math.max(insets.top + 10, 24),
            paddingBottom: Math.max(insets.bottom + 18, 28),
          },
        ]}>
        {/* Pure Minimalist Top Call Bar — Zero Deep-Tools Clutter */}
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
              {callState === 'connecting' ? '接通中' : formatCallDuration(elapsedSec)}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换实时语音模型或自定义双工模型"
            onPress={() => {
              triggerLightHaptic();
              setSettingsOpen(true);
            }}
            style={[
              styles.modelPill,
              {
                backgroundColor: provider === 'custom' ? colors.accentSoft : colors.surface,
                borderColor: provider === 'custom' ? colors.accent : colors.separator,
              },
            ]}>
            <SymbolIcon
              name="waveform"
              size={13}
              color={provider === 'custom' ? colors.accent : colors.accent}
            />
            <Text
              numberOfLines={1}
              style={[
                typography.caption1,
                {
                  color: provider === 'custom' ? colors.accent : colors.text,
                  fontWeight: '700',
                  maxWidth: 165,
                },
              ]}>
              {currentProviderBadge}
            </Text>
            <SymbolIcon
              name="slider.horizontal.3"
              size={13}
              color={provider === 'custom' ? colors.accent : colors.textMuted}
            />
          </Pressable>
        </View>

        {/* Center Living Bot Character Stage */}
        <View style={styles.stage}>
          {urgentTitle ? (
            <View
              style={[
                styles.toolBadge,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accent,
                  marginBottom: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                },
              ]}>
              <SymbolIcon name="phone.badge.waveform.fill" size={13} color={colors.accent} />
              <Text
                numberOfLines={1}
                style={[
                  typography.caption1,
                  { color: colors.accent, fontWeight: '700', maxWidth: 230 },
                ]}>
                紧急来电 · {urgentTitle}
              </Text>
            </View>
          ) : null}

          <BotAvatarCanvas
            callState={callState}
            appearance={appearance}
            micLevel={callState === 'listening' ? micLevel : 0}
            size={274}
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
              {/* Live 5-bar mic activity proof while listening! */}
              {callState === 'listening' ? (
                <View style={styles.micBars}>
                  {micBarWeights.map((w, idx) => {
                    const h = 4 + Math.round(micLevel * w * 14);
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.micBar,
                          {
                            height: h,
                            backgroundColor: micLevel > 0.08 ? colors.success : colors.textDim,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              ) : null}
            </View>

            {backgroundDispatch ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`后台制作中：${backgroundDispatch.title}，点此查看进度`}
                onPress={() => {
                  triggerLightHaptic();
                  void handleHangUp();
                }}
                style={[
                  styles.toolBadge,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: colors.accent,
                    paddingVertical: 7,
                    paddingHorizontal: 12,
                  },
                ]}>
                <SymbolIcon name="bolt.horizontal.circle.fill" size={14} color={colors.accent} />
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption1,
                    { color: colors.accent, fontWeight: '700', maxWidth: 180 },
                  ]}>
                  后台制作中 · {backgroundDispatch.title}
                </Text>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '800' }]}>
                  查看 →
                </Text>
              </Pressable>
            ) : toolBadge ? (
              <View
                style={[
                  styles.toolBadge,
                  {
                    backgroundColor: toolBadge.running
                      ? colors.accentSoft
                      : toolBadge.ok
                        ? colors.surface
                        : colors.surfaceSoft,
                    borderColor: toolBadge.running
                      ? colors.accent
                      : toolBadge.ok
                        ? colors.success
                        : colors.danger,
                  },
                ]}>
                <SymbolIcon
                  name={toolBadge.running ? 'bolt.fill' : toolBadge.ok ? 'checkmark.circle.fill' : 'exclamationmark.circle'}
                  size={13}
                  color={toolBadge.running ? colors.accent : toolBadge.ok ? colors.success : colors.danger}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption1,
                    {
                      color: toolBadge.running ? colors.accent : toolBadge.ok ? colors.text : colors.danger,
                      fontWeight: '600',
                      maxWidth: 196,
                    },
                  ]}>
                  {toolBadge.label}
                </Text>
                {!toolBadge.running && toolBadge.ok && toolBadge.undoToken ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="撤销本次语音操作"
                    disabled={toolBadge.undoing}
                    onPress={() => void handleUndoToolAction()}
                    style={{
                      marginLeft: 4,
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: 999,
                      backgroundColor: colors.accentSoft,
                    }}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.accent, fontWeight: '700' },
                      ]}>
                      {toolBadge.undoing ? '撤销中' : '撤销'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {errorNote ? (
              <Text
                style={[
                  typography.footnote,
                  { color: colors.danger, textAlign: 'center', paddingHorizontal: spacing.xl },
                ]}>
                {errorNote}
              </Text>
            ) : null}
          </View>

          {/* Minimal Fading Live Caption (NOT a chat scroll log) */}
          <View style={styles.captionWrap}>
            {showCaptions && assistantCaption ? (
              <Text
                numberOfLines={3}
                style={[
                  typography.body,
                  {
                    color: colors.text,
                    textAlign: 'center',
                    lineHeight: 24,
                    opacity: callState === 'speaking' ? 0.96 : 0.65,
                  },
                ]}>
                {assistantCaption}
              </Text>
            ) : showCaptions && userCaption ? (
              <Text
                numberOfLines={2}
                style={[
                  typography.footnote,
                  { color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
                ]}>
                “{userCaption}”
              </Text>
            ) : (
              <Text
                style={[
                  typography.footnote,
                  { color: colors.textDim, textAlign: 'center' },
                ]}>
                {visual.hintZh}
              </Text>
            )}
          </View>
        </View>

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
              placeholder="安静场合不便说话？直接打一句听小派秒回…"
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

        {/* Settings Sheet: Realtime Model Selector + Voices + 18 Bot Shapes + Quiet Deep-Tool Option */}
        <Sheet
          visible={settingsOpen}
          title="实时通话设置"
          onClose={() => setSettingsOpen(false)}>
          <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 18 }}>
            {/* Model Provider Switcher (OpenAI Realtime vs Alibaba Cloud Qwen Realtime) */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                实时语音模型（实时流式直连）
              </Text>
              <View style={{ gap: 8 }}>
                {REALTIME_PROVIDERS_ZH.map((p) => {
                  const active = provider === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => handleSelectProvider(p.id)}
                      style={[
                        styles.providerCard,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.separator,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={[
                            typography.subheadline,
                            { color: active ? colors.accent : colors.text, fontWeight: '700' },
                          ]}>
                          {p.label}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>
                          {p.id === 'custom' && (customLabel || customModelId)
                            ? `已配置：${customLabel || customModelId} · 点击切换或下方编辑`
                            : p.desc}
                        </Text>
                      </View>
                      {active ? (
                        <SymbolIcon name="checkmark.circle.fill" size={20} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  );
                })}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="自定义实时语音双工模型与测速"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSettingsOpen(false);
                    setVoiceConfigOpen(true);
                  }}
                  style={[
                    styles.deepLinkRow,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.accent,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="waveform" size={16} color={colors.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.footnote, { color: colors.accent, fontWeight: '700' }]}>
                      自定义双工模型 / WSS 地址 / 一键测速
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      支持阿里云百炼 Omni 原生直出、OpenAI 代理及自定义密钥
                    </Text>
                  </View>
                  <SymbolIcon name="chevron.right" size={13} color={colors.accent} />
                </Pressable>
              </View>
            </View>

            {/* Voice selector for active provider */}
            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                通话音色（{currentProviderBadge}）
              </Text>
              <View style={styles.chipWrap}>
                {currentVoices.map((v) => {
                  const active = voice === v.id;
                  return (
                    <Pressable
                      key={v.id}
                      onPress={() => handleSelectVoice(v.id)}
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
                        persistPrefs(next, provider, voice);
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
                        persistPrefs(next, provider, voice);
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
                    persistPrefs(next, provider, voice);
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
                    persistPrefs(next, provider, voice);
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
                    persistPrefs(next, provider, voice);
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

                <Pressable
                  onPress={() => {
                    triggerSelectionHaptic();
                    const next = !autoGreeting;
                    autoGreetingRef.current = next;
                    setAutoGreeting(next);
                    persistPrefs(appearance, provider, voice, next);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: autoGreeting ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: autoGreeting ? colors.accent : colors.separator,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: autoGreeting ? colors.accent : colors.text },
                    ]}>
                    {autoGreeting ? '接通问候：语音' : '接通提示：轻音秒开'}
                  </Text>
                </Pressable>
              </View>
              {hardwareAecActive ? (
                <Text style={[typography.caption1, { color: colors.success }]}>
                  已启用 iOS 硬件回声消除（全双工随时开口插话）
                </Text>
              ) : null}
            </View>

            {/* Discreet secondary entry to Deep Tool Voice Mode (39 tools) */}
            {onSwitchToDeepCall ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleEnterDeepTools()}
                style={[
                  styles.deepLinkRow,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.separator,
                    borderRadius: radii.md,
                  },
                ]}>
                <SymbolIcon name="wrench.and.screwdriver" size={16} color={colors.textMuted} />
                <View style={{ flex: 1 }}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    进入深度工具语音模式（39 项工具）
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    需要语音写入考勤/成绩/万事留痕或外发确认卡时使用
                  </Text>
                </View>
                <SymbolIcon name="chevron.right" size={13} color={colors.textDim} />
              </Pressable>
            ) : null}
          </ScrollView>
        </Sheet>

        <VoiceModelConfigSheet
          visible={voiceConfigOpen}
          onClose={() => setVoiceConfigOpen(false)}
          onSaved={(saved) => {
            providerRef.current = saved.provider;
            voiceRef.current = saved.voice;
            setProvider(saved.provider);
            setVoice(saved.voice);
            setCustomLabel(saved.customLabel ?? null);
            setCustomModelId(saved.customModelId ?? null);
            setReconnectNonce((n) => n + 1);
          }}
        />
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
  modelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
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
    gap: 8,
    paddingHorizontal: 15,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  stateDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  micBars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 18,
    marginLeft: 2,
  },
  micBar: {
    width: 3,
    borderRadius: 1.5,
  },
  toolBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  captionWrap: {
    minHeight: 72,
    justifyContent: 'center',
    paddingHorizontal: 18,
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
  providerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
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
  deepLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
