// M146: Full-Screen "Podium Remote" (讲台遥控器)
// Designed to sit on the teacher's podium during every 45-minute lesson:
//   - Big-font card-flip student picker (Fair Round-Robin / Praise Rising Stars / Challenge Activate)
//   - Instant 1-tap praise & points (+1/+2) synced to Classroom Points + Student Observation (offline-safe!)
//   - Giant classroom countdown clock synced live to iPhone Dynamic Island
//   - 1-tap podium shortcuts to "走廊/课上拍题大白话讲评" & "课堂实录"

import { useQuery } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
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
  createStudentEvent,
  fetchClassTrendsAndPreClass,
  mutateClassroomPoints,
} from '@/api';
import { SnapExplainCameraSheet } from '@/components/SnapExplainCameraSheet';
import { useDashboardData } from '@/state/queries';
import { useSession } from '@/state/session';
import { useUnifiedStudents } from '@/state/unifiedStudents';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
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
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
  makeOutboxId,
} from '@/utils/offlineOutbox';
import {
  computeCountdownProgress,
  formatCountdownClock,
  pickNextPodiumStudent,
  PODIUM_SPARK_TAGS,
  PODIUM_TIMER_PRESETS,
  type PodiumCallMode,
  type PodiumSparkTag,
  type PodiumStudentCandidate,
} from '@/utils/podiumRemoteLogic';

const PODIUM_LIVE_SESSION_ID = 'edupi-podium-timer-v1';

export default function PodiumRemoteScreen() {
  const { className: paramClass } = useLocalSearchParams<{ className?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { students: edupiStudents } = useDashboardData();
  const { rows: unifiedRows, classes } = useUnifiedStudents();

  const [selectedClass, setSelectedClass] = useState<string>(
    (typeof paramClass === 'string' && paramClass.trim()) ||
      (wslh.linked && wslh.activeClassName ? wslh.activeClassName : '') ||
      classes[0] ||
      'ALL',
  );
  const [callMode, setCallMode] = useState<PodiumCallMode>('fair');
  const [calledIds, setCalledIds] = useState<string[]>([]);
  const [picked, setPicked] = useState<PodiumStudentCandidate | null>(null);
  const [pickedReason, setPickedReason] = useState<string>('点下方按钮翻牌点名');
  const [awardingTagId, setAwardingTagId] = useState<string | null>(null);
  const [recentAwards, setRecentAwards] = useState<{ name: string; label: string; delta: number }[]>(
    [],
  );

  // Countdown clock state
  const [timerLabel, setTimerLabel] = useState<string>('小组讨论');
  const [totalSeconds, setTotalSeconds] = useState<number>(180);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(180);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [pinnedToLock, setPinnedToLock] = useState<boolean>(false);
  const pinnedToLockRef = useRef<boolean>(false);
  const timerRunningRef = useRef<boolean>(false);

  useEffect(() => {
    pinnedToLockRef.current = pinnedToLock;
  }, [pinnedToLock]);

  useEffect(() => {
    timerRunningRef.current = timerRunning;
  }, [timerRunning]);

  // M147 Camera Explain Sheet
  const [snapExplainOpen, setSnapExplainOpen] = useState(false);

  const [flipScale] = useState(() => new Animated.Value(1));

  const effectiveClass =
    selectedClass !== 'ALL' && classes.includes(selectedClass)
      ? selectedClass
      : classes[0] || 'ALL';

  const trendsQuery = useQuery({
    queryKey: ['podium-trends', workspaceId, effectiveClass],
    queryFn: () =>
      fetchClassTrendsAndPreClass(
        workspaceId!,
        effectiveClass !== 'ALL' ? effectiveClass : undefined,
      ),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });

  const candidates = useMemo<PodiumStudentCandidate[]>(() => {
    const praiseMap = new Map<string, string>();
    const challengeMap = new Map<string, string>();

    for (const star of trendsQuery.data?.trends?.rising_stars ?? []) {
      const k = star.name.trim().toLowerCase();
      praiseMap.set(
        k,
        star.reason?.trim() ||
          `近期进步 +${Math.round(star.delta_pct || 0)}%，适合顺口表扬`,
      );
    }
    const pool = trendsQuery.data?.preclass_brief?.call_on_pool;
    for (const s of pool?.praise ?? []) {
      praiseMap.set(s.name.trim().toLowerCase(), s.reason || '近期进步亮眼');
    }
    for (const s of [...(pool?.quiet ?? []), ...(pool?.foundation ?? [])]) {
      challengeMap.set(
        s.name.trim().toLowerCase(),
        s.question_level ? `${s.role_label} · ${s.question_level}` : s.reason || '建议温和提问',
      );
    }

    const filtered = unifiedRows.filter((row) => {
      if (effectiveClass === 'ALL') return true;
      return (row.className || '') === effectiveClass;
    });

    return filtered.map((row) => {
      const k = row.name.trim().toLowerCase();
      return {
        id: row.edupiStudent?.student_id || row.routeId,
        name: row.name,
        className: row.className || effectiveClass,
        no: row.no ?? null,
        praiseHint: praiseMap.get(k) || null,
        challengeHint: challengeMap.get(k) || null,
      };
    });
  }, [effectiveClass, trendsQuery.data, unifiedRows]);

  // Countdown tick + Dynamic Island live sync
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          triggerSuccessHaptic();
          try {
            endAiLiveActivity({
              sessionId: PODIUM_LIVE_SESSION_ID,
              status: 'completed',
              taskTitle: `${timerLabel} · 时间到`,
              stepText: '本轮课堂倒计时已结束',
              dismissAfterSeconds: 8,
            });
          } catch {
            // Live Activity unavailable in simulator/unsupported devices
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerLabel, timerRunning]);

  // M154: Sync Lock Screen & Dynamic Island `podium_demo` Live Activity with true countdown target epoch
  useEffect(() => {
    if (!timerRunning) return;
    if (remainingSeconds !== totalSeconds && remainingSeconds % 5 !== 0 && remainingSeconds > 10) {
      return;
    }
    try {
      const targetEndEpoch = Date.now() / 1000 + Math.max(1, remainingSeconds);
      const pickedLabel = picked ? `正在提问：${picked.name}` : `${timerLabel}进行中`;
      startOrUpdateAiLiveActivity({
        sessionId: PODIUM_LIVE_SESSION_ID,
        activityKind: 'podium_demo',
        status: 'running',
        taskTitle: `${effectiveClass !== 'ALL' ? `${effectiveClass} · ` : ''}${timerLabel}`,
        stepText: `${pickedLabel} · 剩余 ${formatCountdownClock(remainingSeconds)}`,
        runnerLabel: '讲台演示',
        progress: computeCountdownProgress(remainingSeconds, totalSeconds),
        fileName: picked ? `提问：${picked.name}` : timerLabel,
        startedAtEpoch: targetEndEpoch,
      });
    } catch {
      // ignore if Dynamic Island disabled
    }
  }, [effectiveClass, picked, remainingSeconds, timerLabel, timerRunning, totalSeconds]);

  useEffect(() => {
    return () => {
      // Keep Lock Screen podium card alive if teacher explicitly pinned it or countdown is running!
      if (pinnedToLockRef.current || timerRunningRef.current) return;
      try {
        endAiLiveActivity({
          sessionId: PODIUM_LIVE_SESSION_ID,
          status: 'completed',
          taskTitle: '讲台计时已结束',
          stepText: '',
          dismissAfterSeconds: 2,
        });
      } catch {
        // ignore
      }
    };
  }, []);

  const handleFlipPick = () => {
    triggerSelectionHaptic();
    Animated.sequence([
      Animated.timing(flipScale, { toValue: 0.92, duration: 85, useNativeDriver: true }),
      Animated.spring(flipScale, {
        toValue: 1,
        tension: 260,
        friction: 16,
        useNativeDriver: true,
      }),
    ]).start();

    const res = pickNextPodiumStudent({
      students: candidates,
      mode: callMode,
      calledIds,
    });
    if (!res.picked) {
      showToast('当前班级暂无学生名单，请先同步花名册', 'warning');
      return;
    }
    setPicked(res.picked);
    setPickedReason(res.reasonBadge);
    setCalledIds(res.nextCalledIds);
    if (res.roundReset) {
      showToast('全班已轮过一圈，自动开启新一轮公平点名', 'info');
    }
  };

  const handleAwardTag = async (tag: PodiumSparkTag) => {
    if (!picked || !workspaceId || awardingTagId) return;
    setAwardingTagId(tag.id);
    triggerLightHaptic();
    const cls = picked.className && picked.className !== 'ALL' ? picked.className : effectiveClass;
    const matchedEdupi = edupiStudents.find(
      (s) => s.student_id === picked.id || s.name.trim() === picked.name.trim(),
    );

    try {
      const tasks: Promise<unknown>[] = [];
      if (cls && cls !== 'ALL') {
        tasks.push(
          mutateClassroomPoints(workspaceId, {
            className: cls,
            scope: 'student',
            target: picked.name,
            delta: tag.delta,
            reason: `讲台点名：${tag.label}`,
          }).catch((err) => {
            if (isLikelyNetworkErrorMessage(err)) {
              enqueueOfflineOutbox({
                id: makeOutboxId('podium-pts'),
                workspaceId,
                kind: 'studio_points_mutate',
                label: `讲台加分 · ${picked.name} +${tag.delta}`,
                payload: {
                  className: cls,
                  scope: 'student',
                  target: picked.name,
                  delta: tag.delta,
                  reason: `讲台点名：${tag.label}`,
                },
              });
              return;
            }
            throw err;
          }),
        );
      }
      if (matchedEdupi?.student_id) {
        tasks.push(
          createStudentEvent(workspaceId, {
            studentIds: [matchedEdupi.student_id],
            kind: 'interaction',
            topic: `课堂闪光 · ${tag.label}`,
            summary: `${picked.name}：${tag.note}（+${tag.delta} 分）`,
            className: cls && cls !== 'ALL' ? cls : undefined,
          }).catch((err) => {
            if (isLikelyNetworkErrorMessage(err)) {
              enqueueOfflineOutbox({
                id: makeOutboxId('podium-ev'),
                workspaceId,
                kind: 'create_student_event',
                label: `课堂闪光 · ${picked.name}`,
                payload: {
                  studentIds: [matchedEdupi.student_id],
                  kind: 'interaction',
                  topic: `课堂闪光 · ${tag.label}`,
                  summary: `${picked.name}：${tag.note}（+${tag.delta} 分）`,
                  className: cls && cls !== 'ALL' ? cls : undefined,
                },
              });
              return;
            }
            throw err;
          }),
        );
      }
      await Promise.all(tasks);
      setRecentAwards((prev) => [{ name: picked.name, label: tag.label, delta: tag.delta }, ...prev].slice(0, 6));
      triggerSuccessHaptic();
      showToast(`已给 ${picked.name} +${tag.delta} 分（${tag.label}），同步计入评语素材`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '加分记录失败，请重试', 'error');
    } finally {
      setAwardingTagId(null);
    }
  };

  const handleSelectTimerPreset = (label: string, sec: number) => {
    triggerSelectionHaptic();
    setTimerRunning(false);
    setTimerLabel(label);
    setTotalSeconds(sec);
    setRemainingSeconds(sec);
  };

  const handleToggleTimer = () => {
    triggerLightHaptic();
    if (remainingSeconds <= 0) {
      setRemainingSeconds(totalSeconds);
      setTimerRunning(true);
      return;
    }
    const next = !timerRunning;
    setTimerRunning(next);
    if (!next) {
      try {
        endAiLiveActivity({
          sessionId: PODIUM_LIVE_SESSION_ID,
          status: 'completed',
          taskTitle: `${timerLabel} · 已暂停`,
          stepText: `剩余 ${formatCountdownClock(remainingSeconds)}`,
          dismissAfterSeconds: 3,
        });
      } catch {
        // ignore
      }
    }
  };

  const handlePinPodiumLockCard = () => {
    if (pinnedToLock) {
      triggerLightHaptic();
      setPinnedToLock(false);
      pinnedToLockRef.current = false;
      try {
        endAiLiveActivity({
          sessionId: PODIUM_LIVE_SESSION_ID,
          status: 'completed',
          taskTitle: '讲台演示已收起',
          stepText: '',
          dismissAfterSeconds: 0,
        });
      } catch {
        // ignore
      }
      showToast('已收起锁屏讲台演示卡', 'info');
      return;
    }

    triggerSuccessHaptic();
    try {
      const classPrefix = effectiveClass !== 'ALL' ? `${effectiveClass} · ` : '';
      const targetEndEpoch = timerRunning
        ? Date.now() / 1000 + Math.max(2, remainingSeconds)
        : Date.now() / 1000;
      const res = startOrUpdateAiLiveActivity({
        sessionId: PODIUM_LIVE_SESSION_ID,
        activityKind: 'podium_demo',
        status: 'running',
        taskTitle: `${classPrefix}讲台演示`,
        stepText: picked
          ? `当前点名：${picked.name} · 锁屏可直达录课或回讲台`
          : `${timerLabel}（${formatCountdownClock(remainingSeconds)}）· 锁屏随时操作`,
        runnerLabel: '讲台演示',
        progress: timerRunning ? computeCountdownProgress(remainingSeconds, totalSeconds) : 0.35,
        fileName: picked ? `提问：${picked.name}` : `${classPrefix}${timerLabel}`,
        startedAtEpoch: targetEndEpoch,
      });
      if (res.ok) {
        setPinnedToLock(true);
        pinnedToLockRef.current = true;
        showToast('已钉到 iPhone 锁屏与灵动岛（切出页面也会保留，再点图标可收起）', 'success');
      } else {
        showToast('请确认系统设置中已允许 EduPi「实时活动」权限', 'warning');
      }
    } catch {
      showToast('当前设备暂不支持锁屏实时活动', 'warning');
    }
  };

  const progressRatio = computeCountdownProgress(remainingSeconds, totalSeconds);

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      {/* Compact Podium Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 6,
            borderBottomColor: colors.separator,
            backgroundColor: colors.canvasPlain,
          },
        ]}>
        <IconButton
          icon="chevron.left"
          accessibilityLabel="返回"
          variant="ghost"
          size={34}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
        />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
            讲台遥控器
          </Text>
          <Text style={[typography.caption2, { color: colors.textMuted }]}>
            {effectiveClass !== 'ALL' ? `${effectiveClass} · ` : ''}已轮抽 {calledIds.length}/{candidates.length} 人
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <IconButton
            icon="play.tv.fill"
            accessibilityLabel={pinnedToLock ? '收起锁屏讲台演示卡' : '推送讲台演示卡到锁屏'}
            variant={pinnedToLock ? 'accent' : 'ghost'}
            size={34}
            onPress={handlePinPodiumLockCard}
          />
          <IconButton
            icon="waveform.path.ecg"
            accessibilityLabel="打开课堂实录"
            variant="ghost"
            size={34}
            onPress={() => {
              triggerLightHaptic();
              router.push({
                pathname: '/classroom-live',
                params: {
                  ...(effectiveClass !== 'ALL' ? { className: effectiveClass } : {}),
                },
              } as unknown as Href);
            }}
          />
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: spacing.md,
          gap: spacing.md,
          paddingBottom: Math.max(insets.bottom, 20) + 24,
        }}>
        {/* Class Selector Chips */}
        {classes.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}>
            {classes.map((cls) => {
              const active = effectiveClass === cls;
              return (
                <Pressable
                  key={cls}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelectedClass(cls);
                    setCalledIds([]);
                    setPicked(null);
                  }}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: active ? colors.accent : colors.surface,
                      borderColor: active ? colors.accent : colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: active ? colors.accentContrast : colors.text, fontWeight: '600' },
                    ]}>
                    {cls}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* 1. Giant Card-Flip Student Picker */}
        <Card variant="elevated" padding="lg">
          <View style={{ gap: spacing.md }}>
            <SegmentedControl<PodiumCallMode>
              value={callMode}
              onChange={(m) => {
                triggerSelectionHaptic();
                setCallMode(m);
              }}
              options={[
                { value: 'fair', label: '公平轮盘' },
                { value: 'praise', label: '顺手夸进步' },
                { value: 'challenge', label: '重点激活' },
              ]}
            />

            <Animated.View
              style={[
                styles.stageBox,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: picked ? colors.accentBorder : colors.border,
                  borderRadius: radii.lg,
                  transform: [{ scale: flipScale }],
                },
              ]}>
              <Pill
                label={picked ? pickedReason : '大字防误触 · 讲台盲操模式'}
                tone={picked ? 'accent' : 'neutral'}
                size="sm"
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.pickedName, { color: colors.text }]}>
                {picked ? picked.name : '准备翻牌点名'}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {picked
                  ? `${picked.className || ''}${typeof picked.no === 'number' ? ` · #${picked.no}号` : ''} · 点下方标签顺手加分`
                  : `当前候选池共 ${candidates.length} 名学生，一轮内不会重复抽到`}
              </Text>
            </Animated.View>

            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Button
                  title={picked ? '翻下一张牌' : '开始翻牌点名'}
                  icon="sparkles"
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={handleFlipPick}
                />
              </View>
              {calledIds.length > 0 ? (
                <Button
                  title="重置轮次"
                  variant="secondary"
                  size="lg"
                  onPress={() => {
                    triggerLightHaptic();
                    setCalledIds([]);
                    showToast('已重置本节轮抽记录', 'info');
                  }}
                />
              ) : null}
            </View>

            {/* Instant 1-Tap Praise & Points Strip */}
            {picked ? (
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  顺手给 {picked.name} 记一次课堂高光（同步加分 + 写入评语素材）
                </Text>
                <View style={styles.tagGrid}>
                  {PODIUM_SPARK_TAGS.map((tag) => {
                    const isBusy = awardingTagId === tag.id;
                    return (
                      <Pressable
                        key={tag.id}
                        accessibilityRole="button"
                        disabled={Boolean(awardingTagId)}
                        onPress={() => void handleAwardTag(tag)}
                        style={({ pressed }) => [
                          styles.sparkTagBtn,
                          {
                            backgroundColor: pressed ? colors.accentSoft : colors.surface,
                            borderColor: colors.accentBorder,
                            borderRadius: radii.md,
                            opacity: awardingTagId && !isBusy ? 0.55 : 1,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.footnote,
                            { color: colors.accent, fontWeight: '700' },
                          ]}>
                          {isBusy ? '记录中…' : `${tag.label} +${tag.delta}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        </Card>

        {/* 2. Giant Classroom Countdown & Dynamic Island Sync */}
        <Card variant="surface" padding="lg">
          <View style={{ gap: spacing.md }}>
            <View style={styles.rowBetween}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <SymbolIcon name="timer" size={16} color={colors.accent} />
                <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                  课堂倒计时 · {timerLabel}
                </Text>
              </View>
              <Pill
                label={timerRunning ? '灵动岛走字中' : '支持锁屏灵动岛'}
                tone={timerRunning ? 'accent' : 'neutral'}
                pulseDot={timerRunning}
                size="sm"
              />
            </View>

            <View style={styles.presetRow}>
              {PODIUM_TIMER_PRESETS.map((p) => {
                const active = timerLabel === p.label && totalSeconds === p.seconds;
                return (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    onPress={() => handleSelectTimerPreset(p.label, p.seconds)}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: active ? colors.accent : colors.text,
                          fontWeight: active ? '700' : '500',
                        },
                      ]}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 4 }}>
              <Text
                style={[
                  styles.clockDigits,
                  {
                    color: remainingSeconds <= 15 && remainingSeconds > 0 ? colors.danger : colors.text,
                  },
                ]}>
                {formatCountdownClock(remainingSeconds)}
              </Text>
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill },
                ]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.round(progressRatio * 100)}%`,
                      backgroundColor: colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Button
                  title={timerRunning ? '暂停计时' : remainingSeconds === 0 ? '重新开始' : '开始倒计时'}
                  icon={timerRunning ? 'pause.fill' : 'play.fill'}
                  variant={timerRunning ? 'secondary' : 'primary'}
                  fullWidth
                  onPress={handleToggleTimer}
                />
              </View>
              <Button
                title="+1分"
                variant="secondary"
                onPress={() => {
                  triggerSelectionHaptic();
                  setTotalSeconds((v) => v + 60);
                  setRemainingSeconds((v) => v + 60);
                }}
              />
              <Button
                title="复位"
                variant="secondary"
                onPress={() => {
                  triggerLightHaptic();
                  setTimerRunning(false);
                  setRemainingSeconds(totalSeconds);
                }}
              />
            </View>
          </View>
        </Card>

        {/* 3. Podium Quick Tools Strip: 1-Sec Photo Explain + Classroom Live Recording */}
        <View style={styles.rowGap}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setSnapExplainOpen(true);
            }}
            style={({ pressed }) => [
              styles.podiumToolCard,
              {
                backgroundColor: pressed ? colors.surfaceSoft : colors.accentSoft,
                borderColor: colors.accentBorder,
                borderRadius: radii.lg,
              },
            ]}>
            <SymbolIcon name="camera.viewfinder" size={20} color={colors.accent} />
            <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700' }]}>
              拍错题讲评
            </Text>
            <Text style={[typography.caption2, { color: colors.textMuted }]}>
              3 步大白话 + 出同型题
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              router.push('/classroom-live' as Href);
            }}
            style={({ pressed }) => [
              styles.podiumToolCard,
              {
                backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                borderColor: colors.border,
                borderRadius: radii.lg,
              },
            ]}>
            <SymbolIcon name="waveform.path.ecg" size={20} color={colors.text} />
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
              静音课堂实录
            </Text>
            <Text style={[typography.caption2, { color: colors.textMuted }]}>
              下课自动出要点与分层作业
            </Text>
          </Pressable>
        </View>

        {/* Recent Awards Log This Lesson */}
        {recentAwards.length > 0 ? (
          <Card variant="surface" padding="md">
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                本节已表扬高光（{recentAwards.length}）
              </Text>
              <View style={styles.awardWrap}>
                {recentAwards.map((aw, idx) => (
                  <Pill
                    key={`${aw.name}-${idx}`}
                    label={`${aw.name} · ${aw.label} +${aw.delta}`}
                    tone="success"
                    size="sm"
                  />
                ))}
              </View>
            </View>
          </Card>
        ) : null}
      </ScrollView>

      <SnapExplainCameraSheet
        visible={snapExplainOpen}
        workspaceId={workspaceId}
        className={effectiveClass !== 'ALL' ? effectiveClass : null}
        students={edupiStudents}
        onClose={() => setSnapExplainOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  classPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stageBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderWidth: 1,
    gap: 10,
  },
  pickedName: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tagGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sparkTagBtn: {
    width: '48%',
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  clockDigits: {
    fontSize: 52,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 2,
  },
  progressTrack: {
    width: '100%',
    height: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  podiumToolCard: {
    flex: 1,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-start',
    gap: 4,
  },
  awardWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
});
