// Global WeChat/FaceTime-style Urgent Incoming Call Overlay (M36 · Scheme 2)
// 100% App Store compliant everywhere (zero CallKit/PushKit):
// - Triggered by Supabase Realtime (`edupi.urgent_calls`), Time-Sensitive APNs notification tap,
//   foreground notification delivery, AppState active check, or local test bus.
// - Loops custom `edupi-ringtone.wav` + gentle heartbeat haptics while ringing.
// - Answering dismisses the incoming modal cleanly and hands off after 200ms (zero iOS modal stacking)
//   into `RealtimeCallModal` with `openingBriefing`, where 小派 speaks the emergency report FIRST
//   and transitions directly into live full-duplex conversation!

import {
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
} from 'expo-audio';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  endAiLiveActivity,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  fetchUrgentCalls,
  getSupabaseClient,
  respondUrgentCall,
  type UrgentCallCategory,
  type UrgentCallRecord,
  type UrgentCallUrgency,
} from '@/api';
import * as SecureStore from 'expo-secure-store';
import { BotAvatarCanvas } from '@/components/BotAvatarCanvas';
import { RealtimeCallModal } from '@/components/RealtimeCallModal';
import { useSession } from '@/state/session';
import {
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { DEFAULT_BOT_APPEARANCE, type BotAvatarAppearance } from '@/utils/botCallState';
import { URGENT_CALL_ACTION_SNOOZE } from '@/utils/notifications';

const BOT_PREF_KEY = 'edupi_bot_avatar_pref_v2';

const RINGTONE_ASSET = require('../../assets/sounds/edupi-ringtone.wav');

const MAX_RING_DURATION_MS = 65_000;
const FRESH_RING_WINDOW_MS = 180_000;

type LocalCallListener = (call: UrgentCallRecord, opts?: { autoAnswer?: boolean }) => void;
type DeepLinkAnswerListener = (callId?: string | null) => void;
const localCallListeners = new Set<LocalCallListener>();
const deepLinkAnswerListeners = new Set<DeepLinkAnswerListener>();

export function emitLocalUrgentCall(
  call: UrgentCallRecord,
  opts?: { autoAnswer?: boolean },
): void {
  for (const cb of localCallListeners) {
    cb(call, opts);
  }
}

export function requestUrgentCallDeepLinkAnswer(callId?: string | null): void {
  for (const cb of deepLinkAnswerListeners) {
    cb(callId ?? null);
  }
}

function buildCallFromNotifData(
  workspaceId: string,
  data: Record<string, unknown>,
  fallbackTitle?: string | null,
  fallbackBody?: string | null,
): UrgentCallRecord | null {
  const callId = typeof data.callId === 'string' && data.callId.trim() ? data.callId.trim() : null;
  if (!callId) return null;
  const urgency: UrgentCallUrgency =
    data.urgency === 'critical' || data.urgency === 'high' || data.urgency === 'urgent'
      ? data.urgency
      : 'urgent';
  const category: UrgentCallCategory =
    data.categoryKey === 'safety' ||
    data.categoryKey === 'class_soon' ||
    data.categoryKey === 'deadline' ||
    data.categoryKey === 'zhixue_alert' ||
    data.categoryKey === 'artifact_ready' ||
    data.categoryKey === 'manual'
      ? data.categoryKey
      : 'manual';
  const nowIso = new Date().toISOString();
  return {
    call_id: callId,
    workspace_id: workspaceId,
    created_by: null,
    urgency,
    category,
    caller_name:
      typeof data.callerName === 'string' && data.callerName.trim()
        ? data.callerName.trim()
        : fallbackTitle?.trim() || '小派 · 紧急来电',
    title:
      typeof data.callTitle === 'string' && data.callTitle.trim()
        ? data.callTitle.trim()
        : fallbackTitle?.trim() || '紧急事项来电',
    briefing:
      typeof data.briefing === 'string' && data.briefing.trim()
        ? data.briefing.trim()
        : fallbackBody?.trim() || '小派有一条紧急教学提醒需要立刻与您语音沟通。',
    session_id: typeof data.sessionId === 'string' ? data.sessionId : null,
    task_id: typeof data.taskId === 'string' ? data.taskId : null,
    dedupe_key: null,
    status: 'ringing',
    scheduled_for: nowIso,
    ring_started_at: nowIso,
    answered_at: null,
    ended_at: null,
    snoozed_until: null,
    pushed_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function urgencyBadgeMeta(urgency: UrgentCallUrgency): { label: string; bg: string; fg: string } {
  if (urgency === 'critical') {
    return { label: '特急语音来电', bg: 'rgba(239,68,68,0.22)', fg: '#FCA5A5' };
  }
  if (urgency === 'high') {
    return { label: '重要事项来电', bg: 'rgba(245,158,11,0.22)', fg: '#FCD34D' };
  }
  return { label: '小派紧急来电 · 实时语音', bg: 'rgba(217,84,30,0.24)', fg: '#FDBA74' };
}

export function UrgentIncomingCallHost() {
  const { phase, workspaceId } = useSession();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [incomingCall, setIncomingCall] = useState<UrgentCallRecord | null>(null);
  const [activeVoiceCall, setActiveVoiceCall] = useState<UrgentCallRecord | null>(null);
  const [busyAction, setBusyAction] = useState<'answer' | 'decline' | 'snooze' | null>(null);
  const [botAppearance, setBotAppearance] = useState<BotAvatarAppearance>(DEFAULT_BOT_APPEARANCE);

  // Sync user's customized living BotAvatar appearance whenever an urgent call rings
  useEffect(() => {
    if (!incomingCall) return;
    let cancelled = false;
    void SecureStore.getItemAsync(BOT_PREF_KEY)
      .then((raw) => {
        if (!raw || cancelled) return;
        const parsed = JSON.parse(raw) as Partial<BotAvatarAppearance>;
        setBotAppearance((prev) => ({ ...prev, ...parsed }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [incomingCall]);

  const ringPlayerRef = useRef<AudioPlayer | null>(null);
  const hapticTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const expireTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledCallIdsRef = useRef<Set<string>>(new Set());
  const handledNotifIdsRef = useRef<Set<string>>(new Set());
  const incomingRef = useRef<UrgentCallRecord | null>(null);
  const activeVoiceRef = useRef<UrgentCallRecord | null>(null);

  // Subtle concentric sonar pulses (standard React Native Animated — ZERO Reanimated!)
  const [ring1] = useState(() => new Animated.Value(0));
  const [ring2] = useState(() => new Animated.Value(0));
  const [answerPulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    incomingRef.current = incomingCall;
  }, [incomingCall]);

  useEffect(() => {
    activeVoiceRef.current = activeVoiceCall;
  }, [activeVoiceCall]);

  const stopRingingMedia = useCallback((releaseSession = false) => {
    if (hapticTimerRef.current) {
      clearInterval(hapticTimerRef.current);
      hapticTimerRef.current = null;
    }
    if (expireTimerRef.current) {
      clearTimeout(expireTimerRef.current);
      expireTimerRef.current = null;
    }
    const player = ringPlayerRef.current;
    ringPlayerRef.current = null;
    if (player) {
      try {
        player.pause();
        player.remove();
      } catch {
        // ignore cleanup errors
      }
    }
    if (releaseSession) {
      void setIsAudioActiveAsync(false).catch(() => {});
    }
  }, []);

  const dismissCallLiveActivity = useCallback((call: UrgentCallRecord | null) => {
    if (!call?.call_id) return;
    endAiLiveActivity({
      sessionId: call.call_id,
      status: 'completed',
      taskTitle: call.title,
      stepText: '已处理来电',
      runnerLabel: '紧急来电',
      dismissAfterSeconds: 1,
    });
  }, []);

  const answerCallDirect = useCallback(
    (call: UrgentCallRecord) => {
      if (!workspaceId) return;
      handledCallIdsRef.current.add(call.call_id);
      // Stop ringtone player cleanly WITHOUT deactivating AVAudioSession (avoids iOS CoreAudio 1s reconfigure freeze
      // right as EduPiDuplexAudio immediately claims .playAndRecord + .voiceChat!)
      stopRingingMedia(false);
      dismissCallLiveActivity(call);
      setBusyAction(null);
      setIncomingCall(null);
      triggerSuccessHaptic();

      void respondUrgentCall(workspaceId, {
        callId: call.call_id,
        decision: 'answer',
      }).catch(() => {});

      if (handoffTimerRef.current) {
        clearTimeout(handoffTimerRef.current);
      }
      // Because incoming screen is a pure overlay View (NOT a UIKit <Modal>), wait 120ms so the ringing BotAvatar WebView
      // finishes tearing down cleanly BEFORE RealtimeCallModal opens with ZERO contention or modal race!
      handoffTimerRef.current = setTimeout(() => {
        handoffTimerRef.current = null;
        setActiveVoiceCall(call);
      }, 120);
    },
    [dismissCallLiveActivity, stopRingingMedia, workspaceId],
  );

  const presentIncomingCall = useCallback(
    (call: UrgentCallRecord, opts?: { autoAnswer?: boolean }) => {
      if (!call?.call_id) return;
      if (handledCallIdsRef.current.has(call.call_id)) return;
      if (activeVoiceRef.current) return; // already in an urgent live call
      if (opts?.autoAnswer) {
        answerCallDirect(call);
        return;
      }
      if (incomingRef.current?.call_id === call.call_id) return;
      setBusyAction(null);
      setIncomingCall(call);
    },
    [answerCallDirect],
  );

  const handleDecline = useCallback(() => {
    const current = incomingRef.current;
    if (!current || !workspaceId) return;
    setBusyAction('decline');
    handledCallIdsRef.current.add(current.call_id);
    stopRingingMedia(true);
    dismissCallLiveActivity(current);
    triggerErrorHaptic();
    setIncomingCall(null);
    setBusyAction(null);
    void respondUrgentCall(workspaceId, {
      callId: current.call_id,
      decision: 'decline',
    }).catch(() => {});
  }, [dismissCallLiveActivity, stopRingingMedia, workspaceId]);

  const handleSnooze = useCallback(() => {
    const current = incomingRef.current;
    if (!current || !workspaceId) return;
    setBusyAction('snooze');
    handledCallIdsRef.current.add(current.call_id);
    stopRingingMedia(true);
    dismissCallLiveActivity(current);
    triggerSelectionHaptic();
    setIncomingCall(null);
    setBusyAction(null);
    showToast('已延后，10 分钟后小派会再次呼叫您', 'info');
    void respondUrgentCall(workspaceId, {
      callId: current.call_id,
      decision: 'snooze',
      snoozeMinutes: 10,
    }).catch(() => {});
  }, [dismissCallLiveActivity, showToast, stopRingingMedia, workspaceId]);

  const handleAnswerPress = useCallback(() => {
    const current = incomingRef.current;
    if (!current) return;
    setBusyAction('answer');
    answerCallDirect(current);
  }, [answerCallDirect]);

  // Start looping ringtone + heartbeat haptics + sonar animation while incomingCall is open
  useEffect(() => {
    if (!incomingCall) {
      stopRingingMedia();
      return;
    }

    let cancelled = false;

    const anim1 = Animated.loop(
      Animated.timing(ring1, {
        toValue: 1,
        duration: 2400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    const anim2 = Animated.loop(
      Animated.sequence([
        Animated.delay(1100),
        Animated.timing(ring2, {
          toValue: 1,
          duration: 2400,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    );
    const animBtn = Animated.loop(
      Animated.sequence([
        Animated.timing(answerPulse, {
          toValue: 1.07,
          duration: 720,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(answerPulse, {
          toValue: 1,
          duration: 720,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    ring1.setValue(0);
    ring2.setValue(0);
    answerPulse.setValue(1);
    anim1.start();
    anim2.start();
    animBtn.start();

    // Start looping gentle urgent ringtone via expo-audio
    void (async () => {
      try {
        await setIsAudioActiveAsync(true);
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
          interruptionMode: 'doNotMix',
        });
        if (cancelled) return;
        const player = createAudioPlayer(RINGTONE_ASSET);
        player.loop = true;
        ringPlayerRef.current = player;
        player.play();
      } catch {
        // Non-fatal in headless simulator environments without audio hardware
      }
    })();

    // Also mirror active incoming call to Lock Screen / Dynamic Island Live Activity
    startOrUpdateAiLiveActivity({
      sessionId: incomingCall.call_id,
      activityKind: 'urgent_call',
      status: 'running',
      taskTitle: incomingCall.title,
      stepText: incomingCall.briefing.slice(0, 64),
      runnerLabel: '紧急来电',
      progress: 1,
    });

    // Rhythmic tactile ring vibration pulse
    triggerSuccessHaptic();
    hapticTimerRef.current = setInterval(() => {
      triggerLightHaptic();
    }, 1600);

    // Auto-expire unanswered ring after 65s
    const callIdToExpire = incomingCall.call_id;
    expireTimerRef.current = setTimeout(() => {
      if (incomingRef.current?.call_id !== callIdToExpire) return;
      handledCallIdsRef.current.add(callIdToExpire);
      stopRingingMedia();
      setIncomingCall(null);
      if (workspaceId) {
        void respondUrgentCall(workspaceId, {
          callId: callIdToExpire,
          decision: 'miss',
        }).catch(() => {});
      }
    }, MAX_RING_DURATION_MS);

    return () => {
      cancelled = true;
      anim1.stop();
      anim2.stop();
      animBtn.stop();
      stopRingingMedia();
    };
  }, [answerPulse, incomingCall, ring1, ring2, stopRingingMedia, workspaceId]);

  useEffect(() => {
    return () => {
      if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
      stopRingingMedia();
    };
  }, [stopRingingMedia]);

  // 1. Local test trigger bus & Lock Screen Live Activity deep-link auto-answer
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    const listener: LocalCallListener = (call, opts) => {
      presentIncomingCall(call, opts);
    };
    const deepLinkListener: DeepLinkAnswerListener = (callId) => {
      if (incomingRef.current && (!callId || incomingRef.current.call_id === callId)) {
        answerCallDirect(incomingRef.current);
        return;
      }
      void fetchUrgentCalls(workspaceId)
        .then((res) => {
          const all = [...res.active_ringing, ...res.upcoming, ...res.recent];
          const matched = callId ? all.find((c) => c.call_id === callId) : res.active_ringing[0];
          if (matched) {
            answerCallDirect(matched);
          }
        })
        .catch(() => {});
    };
    localCallListeners.add(listener);
    deepLinkAnswerListeners.add(deepLinkListener);
    return () => {
      localCallListeners.delete(listener);
      deepLinkAnswerListeners.delete(deepLinkListener);
    };
  }, [answerCallDirect, phase, presentIncomingCall, workspaceId]);

  // 2. Supabase Realtime subscription on edupi.urgent_calls
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`edupi-urgent-calls-${workspaceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'edupi',
          table: 'urgent_calls',
          filter: `workspace_id=eq.${workspaceId}`,
        },
        (payload) => {
          const row = payload.new as UrgentCallRecord | undefined;
          if (!row?.call_id) return;
          if (row.status === 'ringing') {
            presentIncomingCall(row);
          } else if (incomingRef.current?.call_id === row.call_id) {
            handledCallIdsRef.current.add(row.call_id);
            stopRingingMedia();
            setIncomingCall(null);
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [phase, presentIncomingCall, stopRingingMedia, workspaceId]);

  // 3. Foreground + Lock-Screen Notification listeners for urgent_call payloads
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;

    const handleNotificationResponse = (
      response: Notifications.NotificationResponse | null | undefined,
    ) => {
      if (!response) return;
      const reqId = response.notification.request.identifier;
      const content = response.notification.request.content;
      const data = (content.data || {}) as Record<string, unknown>;
      if (data.type !== 'urgent_call') return;
      if (reqId && handledNotifIdsRef.current.has(reqId)) return;
      if (reqId) handledNotifIdsRef.current.add(reqId);

      const call = buildCallFromNotifData(workspaceId, data, content.title, content.body);
      if (!call) return;

      if (response.actionIdentifier === URGENT_CALL_ACTION_SNOOZE) {
        handledCallIdsRef.current.add(call.call_id);
        void respondUrgentCall(workspaceId, {
          callId: call.call_id,
          decision: 'snooze',
          snoozeMinutes: 10,
        }).catch(() => {});
        showToast('已延后 10 分钟后再呼', 'info');
        return;
      }

      // Tapping either the notification banner or Lock Screen "接听小派" action connects directly!
      presentIncomingCall(call, { autoAnswer: true });
    };

    void Notifications.getLastNotificationResponseAsync()
      .then(handleNotificationResponse)
      .catch(() => {});

    const recvSub = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification.request.content;
      const data = (content.data || {}) as Record<string, unknown>;
      if (data.type !== 'urgent_call') return;
      const call = buildCallFromNotifData(workspaceId, data, content.title, content.body);
      if (call) presentIncomingCall(call);
    });

    const respSub = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);

    return () => {
      recvSub.remove();
      respSub.remove();
    };
  }, [phase, presentIncomingCall, showToast, workspaceId]);

  // 4. Foreground / cold-start sync: catch any call that started ringing while app was backgrounded
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;

    const checkActiveRinging = () => {
      void fetchUrgentCalls(workspaceId)
        .then((res) => {
          const newest = res.active_ringing[0];
          if (!newest) return;
          const startedAt = Date.parse(newest.ring_started_at || newest.updated_at || '');
          if (Number.isFinite(startedAt) && Date.now() - startedAt > FRESH_RING_WINDOW_MS) {
            return;
          }
          presentIncomingCall(newest);
        })
        .catch(() => {});
    };

    checkActiveRinging();
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkActiveRinging();
      }
    });
    return () => appSub.remove();
  }, [phase, presentIncomingCall, workspaceId]);

  const badge = incomingCall ? urgencyBadgeMeta(incomingCall.urgency) : null;

  return (
    <>
      {incomingCall && badge ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.root,
            {
              paddingTop: Math.max(insets.top + 22, 46),
              paddingBottom: Math.max(insets.bottom + 28, 42),
            },
          ]}>
            {/* Ambient subtle warm glow */}
            <View pointerEvents="none" style={styles.ambientTopGlow} />
            <View pointerEvents="none" style={styles.ambientBottomGlow} />

            {/* Top urgency pill */}
            <View style={[styles.urgencyPill, { backgroundColor: badge.bg }]}>
              <View style={[styles.urgencyDot, { backgroundColor: badge.fg }]} />
              <Text style={[styles.urgencyText, { color: badge.fg }]}>{badge.label}</Text>
            </View>

            {/* Center Caller Identity + Pulsing Sonar Rings + Living Bot Avatar */}
            <View style={styles.centerStage}>
              <View style={styles.avatarStage}>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.sonarRing,
                    {
                      opacity: ring1.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.55, 0.16, 0] }),
                      transform: [
                        {
                          scale: ring1.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.55] }),
                        },
                      ],
                    },
                  ]}
                />
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.sonarRing,
                    {
                      opacity: ring2.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.45, 0.14, 0] }),
                      transform: [
                        {
                          scale: ring2.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.55] }),
                        },
                      ],
                    },
                  ]}
                />
                <View style={styles.avatarRingBg}>
                  {busyAction === null ? (
                    <BotAvatarCanvas
                      callState="speaking"
                      appearance={botAppearance}
                      size={186}
                      onPress={handleAnswerPress}
                    />
                  ) : null}
                </View>
              </View>

              <Text style={styles.callerName} numberOfLines={1}>
                {incomingCall.caller_name || '小派 · 紧急来电'}
              </Text>
              <Text style={styles.callHeadline} numberOfLines={2}>
                {incomingCall.title}
              </Text>

              <View style={styles.briefingCard}>
                <Text style={styles.briefingText} numberOfLines={3}>
                  {incomingCall.briefing}
                </Text>
              </View>
            </View>

            {/* Bottom FaceTime / WeChat Action Dock */}
            <View style={styles.dockWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="10 分钟后再呼"
                disabled={busyAction !== null}
                onPress={handleSnooze}
                style={({ pressed }) => [
                  styles.snoozePill,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.97 }] },
                ]}>
                <SymbolIcon name="clock.arrow.circlepath" size={16} color="#E5E7EB" />
                <Text style={styles.snoozeText}>10 分钟后再呼</Text>
              </Pressable>

              <View style={styles.actionRow}>
                <View style={styles.actionCol}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="挂断紧急来电"
                    disabled={busyAction !== null}
                    onPress={handleDecline}
                    style={({ pressed }) => [
                      styles.circleBtn,
                      styles.declineBtn,
                      pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] },
                    ]}>
                    <SymbolIcon name="phone.down.fill" size={30} color="#FFFFFF" />
                  </Pressable>
                  <Text style={styles.actionLabel}>挂断</Text>
                </View>

                <View style={styles.actionCol}>
                  <Animated.View style={{ transform: [{ scale: answerPulse }] }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="接听并语音对话"
                      disabled={busyAction !== null}
                      onPress={handleAnswerPress}
                      style={({ pressed }) => [
                        styles.circleBtn,
                        styles.answerBtn,
                        pressed && { opacity: 0.88, transform: [{ scale: 0.95 }] },
                      ]}>
                      <SymbolIcon name="phone.fill" size={30} color="#FFFFFF" />
                    </Pressable>
                  </Animated.View>
                  <Text style={[styles.actionLabel, { color: '#86EFAC', fontWeight: '700' }]}>
                    接听并对话
                  </Text>
                </View>
              </View>
            </View>
          </View>
        ) : null}

      {/* Seamless Live Full-Duplex Voice Conversation right after answering! */}
      <RealtimeCallModal
        visible={Boolean(activeVoiceCall)}
        workspaceId={workspaceId}
        sessionId={activeVoiceCall?.session_id ?? null}
        screenContext={activeVoiceCall ? `紧急来电：${activeVoiceCall.title}` : undefined}
        urgentTitle={activeVoiceCall?.title ?? null}
        openingBriefing={
          activeVoiceCall
            ? `${activeVoiceCall.title}。${activeVoiceCall.briefing}`
            : null
        }
        onClose={() => setActiveVoiceCall(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: '#0C0F14',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 26,
    overflow: 'hidden',
  },
  ambientTopGlow: {
    position: 'absolute',
    top: -110,
    width: 360,
    height: 360,
    borderRadius: 180,
    backgroundColor: 'rgba(217, 84, 30, 0.14)',
  },
  ambientBottomGlow: {
    position: 'absolute',
    bottom: -130,
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: 'rgba(34, 197, 94, 0.10)',
  },
  urgencyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  urgencyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  urgencyText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  centerStage: {
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  avatarStage: {
    width: 224,
    height: 224,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  sonarRing: {
    position: 'absolute',
    width: 196,
    height: 196,
    borderRadius: 98,
    borderWidth: 2,
    borderColor: 'rgba(251, 146, 60, 0.65)',
  },
  avatarRingBg: {
    width: 192,
    height: 192,
    borderRadius: 96,
    backgroundColor: 'rgba(217, 84, 30, 0.14)',
    borderWidth: 1.5,
    borderColor: 'rgba(251, 146, 60, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  callerName: {
    fontSize: 16,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.70)',
    letterSpacing: 0.4,
  },
  callHeadline: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 33,
    paddingHorizontal: 8,
  },
  briefingCard: {
    marginTop: 4,
    width: '100%',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  briefingText: {
    fontSize: 14,
    lineHeight: 21,
    color: 'rgba(243,244,246,0.90)',
    textAlign: 'center',
  },
  dockWrap: {
    width: '100%',
    alignItems: 'center',
    gap: 28,
  },
  snoozePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.11)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  snoozeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F3F4F6',
  },
  actionRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
  },
  actionCol: {
    alignItems: 'center',
    gap: 10,
  },
  circleBtn: {
    width: 74,
    height: 74,
    borderRadius: 37,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.38,
    shadowRadius: 16,
  },
  declineBtn: {
    backgroundColor: '#EF4444',
  },
  answerBtn: {
    backgroundColor: '#22C55E',
  },
  actionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
  },
});
