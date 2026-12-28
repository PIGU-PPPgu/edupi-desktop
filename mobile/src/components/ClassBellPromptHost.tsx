// M153: Global Class Bell Prompt Host
// Mounted in RootNavigator (_layout.tsx) alongside UrgentIncomingCallHost.
// At the exact moment a scheduled class bell rings (e.g. 10:50), pops a calm Apple-style
// confirmation sheet asking: "是否要帮我记录这节课？" and optionally pins a Lock Screen
// `class_bell` Live Activity card so the teacher can also trigger recording from the Lock Screen.

import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  endAiLiveActivity,
  getClassroomLiveMonitorState,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import { fetchTempScheduleOverrides } from '@/api/l4AndSpace';
import {
  consumePendingManualBellPrompt,
  getDismissedBellKeysSync,
  markBellSlotDismissed,
  readDismissedBellKeys,
  subscribeManualBellPrompt,
  useClassBellSettings,
} from '@/state/classBellStore';
import { useDashboardData } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
} from '@/ui';
import {
  type ActiveBellPromptMatch,
  type BellTimetableSlotInput,
  findActiveBellPromptSlot,
} from '@/utils/classBellSchedule';

const CLASS_BELL_LIVE_SESSION_ID = 'edupi-class-bell-prompt-v1';

export function ClassBellPromptHost() {
  const router = useRouter();
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { timetable } = useDashboardData();
  const { settings } = useClassBellSettings();

  const tempOverridesQuery = useQuery({
    queryKey: ['temp-schedule-overrides', workspaceId],
    queryFn: () => fetchTempScheduleOverrides(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });

  const effectiveTimetable = useMemo<BellTimetableSlotInput[]>(() => {
    const overrides = tempOverridesQuery.data?.active_overrides ?? [];
    const eff = tempOverridesQuery.data?.effective_slots;
    if (overrides.length > 0 && Array.isArray(eff) && eff.length > 0) {
      return eff.map((slot) => ({
        id: slot.input_id,
        day_of_week: slot.day_of_week,
        period: slot.period,
        subject: slot.subject,
        class_name: slot.class_name,
        notes: slot.notes,
        is_cancelled: slot.is_cancelled,
      }));
    }
    return timetable;
  }, [tempOverridesQuery.data, timetable]);

  const [activePrompt, setActivePrompt] = useState<ActiveBellPromptMatch | null>(null);
  const shownKeyRef = useRef<string | null>(null);

  const pushLockScreenBellCard = useCallback(
    (match: ActiveBellPromptMatch) => {
      if (!settings.lockScreenBellCardEnabled) return;
      try {
        const clsPrefix = match.className ? `${match.className} · ` : '';
        startOrUpdateAiLiveActivity({
          sessionId: CLASS_BELL_LIVE_SESSION_ID,
          activityKind: 'class_bell',
          status: 'running',
          taskTitle: `${match.startLabel} ${clsPrefix}${match.subject}`,
          stepText: '上课铃响 · 是否要帮我记录这节课？',
          runnerLabel: `第${match.period}节`,
          progress: 0.12,
          fileName: match.lessonTitle,
          startedAtEpoch: Date.now() / 1000,
        });
      } catch {
        // Non-fatal in simulator or when Live Activities are disabled
      }
    },
    [settings.lockScreenBellCardEnabled],
  );

  const clearLockScreenBellCard = useCallback(() => {
    try {
      endAiLiveActivity({
        sessionId: CLASS_BELL_LIVE_SESSION_ID,
        status: 'completed',
        taskTitle: '上课提醒已处理',
        stepText: '',
        dismissAfterSeconds: 1,
      });
    } catch {
      // ignore
    }
  }, []);

  const checkBellWindow = useCallback(() => {
    if (!settings.bellRecordPromptEnabled) return;
    const monitor = getClassroomLiveMonitorState();
    const isRecording = Boolean(monitor?.running);
    const match = findActiveBellPromptSlot({
      nowMs: Date.now(),
      timetable: effectiveTimetable,
      settings,
      dismissedSlotKeys: getDismissedBellKeysSync(),
      isRecording,
    });
    if (!match) return;
    if (shownKeyRef.current === match.slotKey) return;
    shownKeyRef.current = match.slotKey;
    triggerSuccessHaptic();
    pushLockScreenBellCard(match);
    setActivePrompt(match);
  }, [effectiveTimetable, pushLockScreenBellCard, settings]);

  useEffect(() => {
    void readDismissedBellKeys().then(() => {
      checkBellWindow();
    });
  }, [checkBellWindow]);

  useEffect(() => {
    const showManual = (match: ActiveBellPromptMatch) => {
      const monitor = getClassroomLiveMonitorState();
      if (monitor?.running) return;
      shownKeyRef.current = match.slotKey;
      triggerSuccessHaptic();
      pushLockScreenBellCard(match);
      setActivePrompt(match);
    };

    const unsubManual = subscribeManualBellPrompt(showManual);
    // Drain any bell notification tap that fired during cold-start before mount
    const pending = consumePendingManualBellPrompt();
    let coldTimer: ReturnType<typeof setTimeout> | null = null;
    if (pending) {
      coldTimer = setTimeout(() => showManual(pending), 420);
    }
    return () => {
      unsubManual();
      if (coldTimer) clearTimeout(coldTimer);
    };
  }, [pushLockScreenBellCard]);

  useEffect(() => {
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        checkBellWindow();
      }
    }, 15_000);
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkBellWindow();
      }
    });
    return () => {
      clearInterval(id);
      appSub.remove();
    };
  }, [checkBellWindow]);

  const handleStartRecord = () => {
    if (!activePrompt) return;
    const current = activePrompt;
    triggerSuccessHaptic();
    void markBellSlotDismissed(current.slotKey);
    clearLockScreenBellCard();
    setActivePrompt(null);
    router.push({
      pathname: '/classroom-live',
      params: {
        autoStart: '1',
        className: current.className,
        subject: current.subject,
        lessonTitle: current.lessonTitle,
      },
    } as unknown as Href);
  };

  const handleOpenPodium = () => {
    if (!activePrompt) return;
    const current = activePrompt;
    triggerLightHaptic();
    void markBellSlotDismissed(current.slotKey);
    clearLockScreenBellCard();
    setActivePrompt(null);
    router.push({
      pathname: '/podium-remote',
      params: {
        ...(current.className ? { className: current.className } : {}),
        ...(current.subject ? { subject: current.subject } : {}),
      },
    } as unknown as Href);
  };

  const handleKeepOnLockScreen = () => {
    if (!activePrompt) return;
    const current = activePrompt;
    triggerLightHaptic();
    void markBellSlotDismissed(current.slotKey);
    pushLockScreenBellCard(current);
    setActivePrompt(null);
  };

  const handleDismiss = () => {
    if (!activePrompt) return;
    const current = activePrompt;
    triggerLightHaptic();
    void markBellSlotDismissed(current.slotKey);
    clearLockScreenBellCard();
    setActivePrompt(null);
  };

  if (!activePrompt) return null;

  const badgeText =
    activePrompt.phase === 'about_to_ring'
      ? `${activePrompt.startLabel} 即将上课 · 第 ${activePrompt.period} 节`
      : `${activePrompt.startLabel} 上课铃响 · 第 ${activePrompt.period} 节`;
  const classHeadline = activePrompt.className
    ? `${activePrompt.className} · ${activePrompt.subject}`
    : activePrompt.subject;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleDismiss}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleKeepOnLockScreen} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.xl,
              padding: spacing.lg,
            },
          ]}>
          {/* Top Apple-style badge */}
          <View style={styles.topRow}>
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(235, 87, 87, 0.22)'
                    : 'rgba(220, 62, 48, 0.12)',
                },
              ]}>
              <SymbolIcon name="bell.badge.fill" size={22} color="#DC3E30" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[typography.caption1, { color: '#DC3E30', fontWeight: '700' }]}>
                {badgeText}
              </Text>
              <Text style={[typography.title2, { color: colors.text }]} numberOfLines={1}>
                {classHeadline}
              </Text>
            </View>
          </View>

          {/* Main question */}
          <View
            style={[
              styles.promptBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.md,
                padding: spacing.md,
              },
            ]}>
            <Text style={[typography.headline, { color: colors.text }]}>
              是否要帮我记录这节课？
            </Text>
            <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
              点击开始后直接锁屏放讲台即可，支持息屏稳态录音、灵动岛实时计时与下课自动课堂复盘。
            </Text>
          </View>

          {/* Primary & secondary CTAs */}
          <View style={{ gap: 10 }}>
            <Button
              title="帮我记录这节课"
              variant="accent"
              size="lg"
              icon="waveform"
              fullWidth
              onPress={handleStartRecord}
            />
            <Button
              title="先打开讲台演示（点名 / 计时）"
              variant="secondary"
              size="md"
              icon="play.tv.fill"
              fullWidth
              onPress={handleOpenPodium}
            />
          </View>

          {/* Subtle footer links */}
          <View style={styles.footerRow}>
            <Pressable onPress={handleKeepOnLockScreen} hitSlop={8} style={styles.footerLink}>
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                先留在锁屏待命
              </Text>
            </Pressable>
            <View style={[styles.footerDot, { backgroundColor: colors.border }]} />
            <Pressable onPress={handleDismiss} hitSlop={8} style={styles.footerLink}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                这节不录
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 10, 12, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.24,
    shadowRadius: 28,
    elevation: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptBox: {
    gap: 2,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingTop: 2,
  },
  footerLink: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  footerDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
});
