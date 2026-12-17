import { useQuery } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  fetchNativeHomeroomLedgerApi,
  recordNativeHomeroomEntryApi,
  syncWslhToEduPiApi,
} from '@/api/l4AndSpace';
import {
  useWslhAttendanceQuery,
  useWslhDashboardQuery,
  useWslhDutyTodayQuery,
  useWslhRisksQuery,
  useWslhShopOverviewQuery,
} from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { ClassRoleSheet } from '@/components/ClassRoleSheet';
import { HomeroomClearanceRingCard } from '@/components/HomeroomClearanceRingCard';
import { HomeroomCustomizeSheet } from '@/components/HomeroomCustomizeSheet';
import { HomeroomQuickCloseCard } from '@/components/HomeroomQuickCloseCard';
import {
  CareRadarSheet,
  NoticeCollectionSheet,
} from '@/components/NoticeAndCareRadarSheets';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { WeeklyDigestSheet } from '@/components/WeeklyDigestSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhDutySheet, WslhPeAttendanceSheet } from '@/components/WslhDutyAndPeSheets';
import { WslhClassReportSheet } from '@/components/WslhGrowthAndReportSheets';
import { WslhHomeworkSheet } from '@/components/WslhHomeworkSheet';
import { WslhPraiseSheet, WslhShopAndScanSheet } from '@/components/WslhPraiseAndShopSheets';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import {
  WslhCreateRiskSheet,
  WslhNoticeLibrarySheet,
} from '@/components/WslhRiskAndNoticeSheets';
import { useResolvedClassRole } from '@/state/classRole';
import { useOfflineHomeroomQueue } from '@/state/offlineQueue';
import { useProactivePrefs } from '@/state/proactivePulse';
import { useDashboardData, usePullToRefresh } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWorkspaceUiConfig } from '@/state/workspaceUiConfig';
import { useWslhSession } from '@/state/wslhSession';
import type { HomeroomQuickTileId } from '@/api/workspaceUiConfig';
import { useTheme } from '@/theme';
import { setTabBadgeCount } from '@/utils/tabScrollToTop';
import { computeHomeroomDailyClearance } from '@/utils/homeroomCloseoutMetrics';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import { buildWidgetHomeroomFields } from '@/utils/widgetSnapshotBuilder';
import {
  Button,
  Card,
  configureSpringLayout,
  GroupedList,
  IconButton,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useReducedMotion,
  useToast,
} from '@/ui';
import { subscribeAppControlEvents } from '@/state/appControl';
import { getTodayIso } from '@/utils/date';

export default function HomeroomScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const reducedMotion = useReducedMotion();
  const { showToast } = useToast();
  const router = useRouter();
  const wslh = useWslhSession();
  const { workspaceId } = useSession();
  const uiCfg = useWorkspaceUiConfig();
  const { query: dashboardQuery, timetable } = useDashboardData();
  const { prefs: proactivePrefs } = useProactivePrefs();
  const classRole = useResolvedClassRole({
    linked: wslh.linked,
    classId: wslh.activeClassId,
    className: wslh.activeClassName,
    isSubjectTeacher: wslh.isSubjectTeacher,
    timetable,
  });
  const canManageHomeroom = classRole.capabilities.canManageHomeroom;
  const canTeachSubject = classRole.capabilities.canTeachSubject;
  const offlineQueue = useOfflineHomeroomQueue(wslh.linked);

  const todayIso = getTodayIso();
  const currentSlot: 'am' | 'pm' = new Date().getHours() < 12 ? 'am' : 'pm';

  const dashQuery = useWslhDashboardQuery(wslh.linked);
  const attQuery = useWslhAttendanceQuery(todayIso, currentSlot, wslh.linked && canManageHomeroom);
  const dutyQuery = useWslhDutyTodayQuery(wslh.linked && canManageHomeroom);
  const risksQuery = useWslhRisksQuery(wslh.linked);
  const shopQuery = useWslhShopOverviewQuery(wslh.linked);
  // M124 (P1): EduPi native homeroom ledger so unlinked teachers get full Homeroom capabilities!
  const nativeHomeroomQuery = useQuery({
    queryKey: ['homeroom-native-ledger', workspaceId],
    queryFn: () => fetchNativeHomeroomLedgerApi(workspaceId!),
    enabled: Boolean(workspaceId) && !wslh.linked,
    staleTime: 60_000,
    retry: false,
  });

  const [accountOpen, setAccountOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [roleSheetOpen, setRoleSheetOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [weeklyDigestOpen, setWeeklyDigestOpen] = useState(false);
  const [showExtraHomeroomTools, setShowExtraHomeroomTools] = useState(false);
  const [submittingNativeAtt, setSubmittingNativeAtt] = useState(false);
  const [syncingWslhBridge, setSyncingWslhBridge] = useState(false);

  // Top 6 + Tier 1 Native Wslh Sheets
  const routeParams = useLocalSearchParams<{ open?: string }>();
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);

  useEffect(() => {
    if (routeParams.open === 'attendance') {
      const t = setTimeout(() => {
        if (wslh.linked) {
          setAttendanceOpen(true);
        } else {
          setConnectOpen(true);
        }
      }, 120);
      return () => clearTimeout(t);
    }
  }, [routeParams.open, wslh.linked]);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [dutyOpen, setDutyOpen] = useState(false);
  const [peOpen, setPeOpen] = useState(false);
  const [praiseOpen, setPraiseOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopInitialTab, setShopInitialTab] = useState<'orders' | 'products' | 'scan'>('orders');
  const [noticeLibOpen, setNoticeLibOpen] = useState(false);
  const [createRiskOpen, setCreateRiskOpen] = useState(false);
  const [classReportOpen, setClassReportOpen] = useState(false);
  const [noticeColOpen, setNoticeColOpen] = useState(false);
  const [careRadarOpen, setCareRadarOpen] = useState(false);

  // Pure EduPi quick capture sheets (when unlinked)
  const [obsOpen, setObsOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);

  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type !== 'close_sheet') return;
      const t = ev.sheet;
      if (t === 'all' || t === 'current') {
        setAccountOpen(false);
        setConnectOpen(false);
        setRoleSheetOpen(false);
        setAttendanceOpen(false);
        setBehaviorOpen(false);
        setQuickNoteOpen(false);
        setHomeworkOpen(false);
        setDutyOpen(false);
        setPeOpen(false);
        setPraiseOpen(false);
        setShopOpen(false);
        setNoticeLibOpen(false);
        setCreateRiskOpen(false);
        setClassReportOpen(false);
        setNoticeColOpen(false);
        setCareRadarOpen(false);
        setObsOpen(false);
        setTaskOpen(false);
        setTeachingNotesOpen(false);
        return;
      }
      if (t === 'account') setAccountOpen(false);
      if (t === 'wslh_connect') setConnectOpen(false);
      if (t === 'class_role') setRoleSheetOpen(false);
      if (t === 'observation_create') setObsOpen(false);
      if (t === 'task_create') setTaskOpen(false);
    });
  }, []);

  const attendanceSubmitted = useMemo(
    () =>
      wslh.linked
        ? (Array.isArray(attQuery.data) ? attQuery.data : []).some((r) => r.submitted === true)
        : Boolean(nativeHomeroomQuery.data?.attendance_submitted),
    [attQuery.data, nativeHomeroomQuery.data?.attendance_submitted, wslh.linked],
  );
  const activeRisksCount = useMemo(
    () =>
      wslh.linked
        ? (risksQuery.data ?? []).filter((r) => r.status !== 'closed').length
        : (nativeHomeroomQuery.data?.open_risks_count ?? 0),
    [nativeHomeroomQuery.data?.open_risks_count, risksQuery.data, wslh.linked],
  );

  useEffect(() => {
    setTabBadgeCount('homeroom', activeRisksCount);
  }, [activeRisksCount]);
  const dutyStatusLabel = useMemo(() => {
    if (!wslh.linked) return '待验收';
    if (!dutyQuery.data?.configured) return '未排班';
    if (dutyQuery.data.todayLog?.result === 'qualified') return '已验收';
    if (dutyQuery.data.todayLog?.result === 'rework') return '待返工';
    return '待验收';
  }, [dutyQuery.data, wslh.linked]);

  const dailyClearance = useMemo(
    () =>
      computeHomeroomDailyClearance({
        canManageHomeroom,
        attendanceSubmitted,
        dutyStatusLabel,
        pendingRisksAndFollowups: (wslh.linked ? (dashQuery.data?.openFollowups ?? 0) : 0) + activeRisksCount,
        pendingShopOrders: wslh.linked ? (shopQuery.data?.pendingOrders ?? 0) : 0,
      }),
    [
      activeRisksCount,
      attendanceSubmitted,
      canManageHomeroom,
      dashQuery.data?.openFollowups,
      dutyStatusLabel,
      shopQuery.data?.pendingOrders,
      wslh.linked,
    ],
  );

  const handleNativeQuickAttendance = async () => {
    if (!workspaceId || submittingNativeAtt) return;
    setSubmittingNativeAtt(true);
    try {
      await recordNativeHomeroomEntryApi(workspaceId, {
        op: 'submit_attendance',
        dateIso: todayIso,
        absentNames: [],
        lateNames: [],
        note: '全班到齐（EduPi 原生考勤）',
      });
      await nativeHomeroomQuery.refetch();
      triggerSuccessHaptic();
      showToast('今日全勤考勤已记录到云端档案', 'success');
    } catch {
      showToast('考勤提交失败，请重试', 'error');
    } finally {
      setSubmittingNativeAtt(false);
    }
  };

  const handleSyncWslhToCloud = async () => {
    if (!workspaceId || !wslh.linked || syncingWslhBridge) return;
    setSyncingWslhBridge(true);
    try {
      const openRisks = (risksQuery.data ?? [])
        .filter((r) => r.status !== 'closed')
        .slice(0, 30)
        .map((r) => ({
          id: r._id || r.id,
          student_name: r.studentName || '学生',
          title: r.title || r.type || '风险跟进',
          level: r.level || 'normal',
          status: r.status || 'open',
        }));
      const res = await syncWslhToEduPiApi(workspaceId, {
        className: wslh.activeClassName || undefined,
        dateIso: todayIso,
        risks: openRisks,
      });
      triggerSuccessHaptic();
      showToast(`已同步 ${res.syncedEvents} 条班务记录至 EduPi 云端图谱`, 'success');
    } catch {
      showToast('班务副手同步失败，请稍后重试', 'error');
    } finally {
      setSyncingWslhBridge(false);
    }
  };

  const handleRefresh = async () => {
    if (!wslh.linked) {
      await Promise.all([dashboardQuery.refetch(), nativeHomeroomQuery.refetch()]);
      return;
    }
    await Promise.all([
      dashQuery.refetch(),
      attQuery.refetch(),
      dutyQuery.refetch(),
      risksQuery.refetch(),
      shopQuery.refetch(),
    ]);
  };
  const { refreshing: manualRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(handleRefresh);

  const shownQuickTileIds = useMemo(() => {
    if (!wslh.linked || uiCfg.config.hidden_sections.includes('homeroom_quick_grid')) {
      return new Set<HomeroomQuickTileId>();
    }
    const limit = Math.max(2, Math.min(8, uiCfg.config.homeroom_quick_limit || 6));
    const availableIds = uiCfg.config.homeroom_quick_tiles.filter((id) => {
      if (id === 'homework') return uiCfg.config.enabled_modules.homework_action !== false;
      if (id === 'mentor_pair') return uiCfg.config.enabled_modules.mentor_pair === true;
      if (id === 'parent_meeting') return uiCfg.config.enabled_modules.parent_meeting !== false;
      return true;
    });
    return new Set<HomeroomQuickTileId>(availableIds.slice(0, limit));
  }, [
    uiCfg.config.enabled_modules.homework_action,
    uiCfg.config.enabled_modules.mentor_pair,
    uiCfg.config.enabled_modules.parent_meeting,
    uiCfg.config.hidden_sections,
    uiCfg.config.homeroom_quick_limit,
    uiCfg.config.homeroom_quick_tiles,
    wslh.linked,
  ]);

  // M122 / M124: Keep iOS WidgetKit Homeroom Clearance state synchronized (native OR helper!)
  useEffect(() => {
    patchEduPiWidgetSnapshot(buildWidgetHomeroomFields(dailyClearance));
  }, [dailyClearance]);

  const homeroomFocal = useMemo(() => {
    if (!wslh.linked) {
      return {
        badge: '课堂速记',
        title: '随时记下课堂观察，或一键开录这节课',
        sub: '不用先配复杂规则，先记录或开录，小派会慢慢适配你的习惯。',
        cta: '开始课堂实录',
        onPress: () => router.push('/classroom-live' as Href),
      };
    }
    const absent = dashQuery.data?.absentToday ?? 0;
    if (canManageHomeroom && absent > 0) {
      return {
        badge: '此刻优先',
        title: `今日缺勤 ${absent} 人，请核实请假情况`,
        sub: attendanceSubmitted ? '已提交点名，可补充请假去向与家校联系' : '今日考勤尚未提交，点一下快速核对',
        cta: '查看考勤点名',
        onPress: () => setAttendanceOpen(true),
      };
    }
    if (activeRisksCount > 0) {
      return {
        badge: '重点跟进',
        title: `当前有 ${activeRisksCount} 条班级风险待关注`,
        sub: '优先核查近期需要回访或家校沟通的学生记录',
        cta: '查看关心雷达',
        onPress: () => setCareRadarOpen(true),
      };
    }
    return {
      badge: '今日班务平稳',
      title: canManageHomeroom && !attendanceSubmitted ? '今日考勤待点名' : '随时记下一笔课堂表现或谈话',
      sub:
        canManageHomeroom && !attendanceSubmitted
          ? '3 秒网格速点，自动同步给家长与台账'
          : '支持语音速记、拍照留痕与批量行为加减分',
      cta: canManageHomeroom && !attendanceSubmitted ? '立即点名' : '随手留痕',
      onPress: () => (canManageHomeroom && !attendanceSubmitted ? setAttendanceOpen(true) : setQuickNoteOpen(true)),
    };
  }, [activeRisksCount, attendanceSubmitted, canManageHomeroom, dashQuery.data?.absentToday, router, wslh.linked]);

  return (
    <View style={styles.root}>
      <Screen
        hideTitle
        scrollToTopKey="homeroom"
        eyebrow={wslh.linked ? undefined : `${classRole.badgeLabel} · 课堂速记与教学高频台`}
        background="plain"
        refreshing={manualRefreshing}
        onRefresh={onPullRefresh}
        headerRight={
          <>
            <IconButton
              icon="calendar"
              accessibilityLabel="查看日程与课表"
              variant="ghost"
              size={34}
              onPress={() => router.push('/schedule' as Href)}
            />
            <IconButton
              icon="ellipsis"
              accessibilityLabel="账户与设置"
              variant="ghost"
              size={34}
              onPress={() => setAccountOpen(true)}
            />
          </>
        }>
        {wslh.linked ? (
          <View style={{ gap: spacing.lg }}>
            {/* Top Context Pill + Class Switcher + LeiBox Metaball Quick Menu */}
            <View style={{ gap: spacing.md }}>
              <View style={styles.topRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setConnectOpen(true);
                  }}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <View style={[styles.liveDot, { backgroundColor: colors.accent }]} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    {wslh.activeClassName || '切换班级'}
                  </Text>
                  <SymbolIcon name="chevron.down" size={10} color={colors.textDim} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="设置本班教师身份标签"
                  onPress={() => {
                    triggerLightHaptic();
                    setRoleSheetOpen(true);
                  }}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <SymbolIcon name="person.text.rectangle" size={11} color={colors.textMuted} />
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    {classRole.badgeLabel}
                  </Text>
                  <SymbolIcon name="chevron.down" size={9} color={colors.textDim} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="同步万事留痕班务数据到云端图谱"
                  disabled={syncingWslhBridge}
                  onPress={() => void handleSyncWslhToCloud()}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.accentBorder,
                      borderRadius: radii.pill,
                      opacity: syncingWslhBridge ? 0.6 : 1,
                    },
                  ]}>
                  <SymbolIcon name="arrow.triangle.2.circlepath" size={10} color={colors.accent} />
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                    {syncingWslhBridge ? '同步中…' : '同步云端'}
                  </Text>
                </Pressable>
              </View>

              {/* Offline Queue Auto-Sync Banner */}
              {offlineQueue.count > 0 ? (
                <Card variant="tinted">
                  <View style={styles.offlineBanner}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        有 {offlineQueue.count} 条离线班务待补传
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        {offlineQueue.items[0]?.label || '联网后将自动同步至万事留痕'}
                      </Text>
                    </View>
                    <Button
                      title={offlineQueue.syncing ? '同步中…' : '立即补传'}
                      size="sm"
                      loading={offlineQueue.syncing}
                      onPress={() => {
                        void offlineQueue.flushNow().then((res) => {
                          if (res.synced > 0) {
                            triggerSuccessHaptic();
                            showToast(`已成功补传 ${res.synced} 条离线班务`, 'success');
                          } else {
                            showToast('网络仍不稳定，稍后会自动重试', 'warning');
                          }
                        });
                      }}
                    />
                  </View>
                </Card>
              ) : null}

              {/* #1 Clear Homeroom Focal Hero Card */}
              <Card variant="elevated" padding="md">
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Pill label={homeroomFocal.badge} tone="accent" />
                  </View>
                  <View style={{ gap: 3 }}>
                    <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                      {homeroomFocal.title}
                    </Text>
                    <Text numberOfLines={2} style={[typography.footnote, { color: colors.textMuted }]}>
                      {homeroomFocal.sub}
                    </Text>
                  </View>
                  <Button
                    title={homeroomFocal.cta}
                    size="sm"
                    variant="primary"
                    fullWidth
                    onPress={() => {
                      triggerLightHaptic();
                      homeroomFocal.onPress();
                    }}
                  />
                </View>
              </Card>

              {/* M116: Daily 4-Item Clearance Ring Card */}
              <HomeroomClearanceRingCard
                clearance={dailyClearance}
                onPressItem={(id) => {
                  if (id === 'attendance') {
                    setAttendanceOpen(true);
                  } else if (id === 'duty') {
                    router.push({
                      pathname: '/classroom-studio',
                      params: {
                        tab: 'duty',
                        ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}),
                      },
                    } as unknown as Href);
                  } else if (id === 'risks') {
                    setCareRadarOpen(true);
                  } else if (id === 'shop') {
                    setShopInitialTab('orders');
                    setShopOpen(true);
                  }
                }}
              />

              {proactivePrefs.showQuickCloseCard !== false ? (
                <HomeroomQuickCloseCard
                  roleConfig={classRole.config}
                  capabilities={classRole.capabilities}
                  onOpenRolePicker={() => setRoleSheetOpen(true)}
                  onOpenAttendance={() => setAttendanceOpen(true)}
                  onOpenHomework={() => setHomeworkOpen(true)}
                  onOpenDuty={() =>
                    router.push({
                      pathname: '/classroom-studio',
                      params: {
                        tab: 'duty',
                        ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}),
                      },
                    } as unknown as Href)
                  }
                  onOpenBehavior={() => setBehaviorOpen(true)}
                  onOpenQuickNote={() => setQuickNoteOpen(true)}
                  onOpenTeachingNotes={() => setTeachingNotesOpen(true)}
                  onOpenWorkspaceHomeroom={() => setCareRadarOpen(true)}
                  onOpenAiPrompt={(prompt) =>
                    router.push({ pathname: '/chat', params: { prompt } } as unknown as Href)
                  }
                />
              ) : null}

              {/* Compact Live Status Strip */}
              <View
                style={[
                  styles.metricRow,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                ]}>
                {canManageHomeroom ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setAttendanceOpen(true)}
                      style={styles.metricCell}>
                      <RollingNumber
                        value={dashQuery.data?.absentToday ?? 0}
                        lineHeight={24}
                        style={{
                          ...typography.title2,
                          color: (dashQuery.data?.absentToday ?? 0) > 0 ? colors.accent : colors.text,
                          fontWeight: '700',
                        }}
                      />
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>今日缺勤</Text>
                    </Pressable>
                    <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                  </>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setCareRadarOpen(true);
                  }}
                  style={styles.metricCell}>
                  <RollingNumber
                    value={(dashQuery.data?.openFollowups ?? 0) + activeRisksCount}
                    lineHeight={24}
                    style={{
                      ...typography.title2,
                      color: activeRisksCount > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                    }}
                  />
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>风险与跟进</Text>
                </Pressable>
                <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setShopInitialTab('orders');
                    setShopOpen(true);
                  }}
                  style={styles.metricCell}>
                  <RollingNumber
                    value={shopQuery.data?.pendingOrders ?? 0}
                    lineHeight={24}
                    style={{
                      ...typography.title2,
                      color: (shopQuery.data?.pendingOrders ?? 0) > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                    }}
                  />
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>待核销奖品</Text>
                </Pressable>
              </View>
            </View>

            {/* Group 1: Customizable Quick Tile Grid (per-workspace sandbox config) */}
            {!uiCfg.config.hidden_sections.includes('homeroom_daily_quick') ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader
                  title={canManageHomeroom ? '每日高频' : '课堂高频'}
                  actionLabel="自定义"
                  onAction={() => {
                    triggerLightHaptic();
                    setCustomizeOpen(true);
                  }}
                />
                {(() => {
                  const activeClsParam = wslh.activeClassName ? { className: wslh.activeClassName } : {};
                  const openStudioTab = (tab: string) => {
                    router.push({
                      pathname: '/classroom-studio',
                      params: { tab, ...activeClsParam },
                    } as unknown as Href);
                  };
                  const catalog: Record<
                    HomeroomQuickTileId,
                    {
                      key: HomeroomQuickTileId;
                      title: string;
                      meta: string;
                      icon: SFSymbol;
                      highlight: boolean;
                      badge?: string;
                      available: boolean;
                      onPress: () => void;
                    }
                  > = {
                    checkin: {
                      key: 'checkin',
                      title: '考勤点名',
                      meta: `${currentSlot === 'am' ? '上午' : '下午'}网格速点`,
                      icon: 'checkmark.circle',
                      highlight: canManageHomeroom && !attendanceSubmitted,
                      badge: canManageHomeroom ? (attendanceSubmitted ? '已打卡' : '待打卡') : undefined,
                      available: true,
                      onPress: () => setAttendanceOpen(true),
                    },
                    points: {
                      key: 'points',
                      title: '积分加减',
                      meta: '个人与小组记分',
                      icon: 'star.circle',
                      highlight: false,
                      available: true,
                      onPress: () => openStudioTab('points'),
                    },
                    praise: {
                      key: 'praise',
                      title: '成长表扬',
                      meta: '闪光事迹归档',
                      icon: 'rosette',
                      highlight: false,
                      available: true,
                      onPress: () => setPraiseOpen(true),
                    },
                    duty: {
                      key: 'duty',
                      title: '值日检查',
                      meta: `今日：${dutyStatusLabel}`,
                      icon: 'checklist',
                      highlight: dutyStatusLabel === '待验收',
                      badge: dutyStatusLabel === '待验收' ? '待验收' : undefined,
                      available: true,
                      onPress: () => openStudioTab('duty'),
                    },
                    homework: {
                      key: 'homework',
                      title: '作业联动',
                      meta: '缺交与待订正',
                      icon: 'arrow.triangle.branch',
                      highlight: false,
                      available: uiCfg.config.enabled_modules.homework_action !== false,
                      onPress: () => router.push('/homework-action' as Href),
                    },
                    mentor_pair: {
                      key: 'mentor_pair',
                      title: '师徒提问',
                      meta: '帮扶 · 提问 · 查作业',
                      icon: 'person.2',
                      highlight: false,
                      available: uiCfg.config.enabled_modules.mentor_pair === true,
                      onPress: () => openStudioTab('mentor'),
                    },
                    comments: {
                      key: 'comments',
                      title: '评语档案',
                      meta: 'AI 写评语与查重',
                      icon: 'doc.text',
                      highlight: false,
                      available: true,
                      onPress: () => openStudioTab('comments'),
                    },
                    parent_meeting: {
                      key: 'parent_meeting',
                      title: '家长会',
                      meta: '脱敏汇总与提词',
                      icon: 'person.3',
                      highlight: false,
                      available: uiCfg.config.enabled_modules.parent_meeting !== false,
                      onPress: () => openStudioTab('meeting'),
                    },
                    seating: {
                      key: 'seating',
                      title: '座位编排',
                      meta: '教室排座与换座',
                      icon: 'rectangle.grid.3x2',
                      highlight: false,
                      available: true,
                      onPress: () => openStudioTab('seating'),
                    },
                    observation: {
                      key: 'observation',
                      title: '随手留痕',
                      meta: '观察与语音速记',
                      icon: 'mic.badge.plus',
                      highlight: false,
                      available: true,
                      onPress: () => setQuickNoteOpen(true),
                    },
                    notice: {
                      key: 'notice',
                      title: '通知模板',
                      meta: '常用家校通知',
                      icon: 'bell',
                      highlight: false,
                      available: true,
                      onPress: () => setNoticeLibOpen(true),
                    },
                    pe_attendance: {
                      key: 'pe_attendance',
                      title: '体育考勤',
                      meta: '出勤与见习登记',
                      icon: 'figure.run',
                      highlight: false,
                      available: true,
                      onPress: () => setPeOpen(true),
                    },
                  };
                  const limit = Math.max(2, Math.min(8, uiCfg.config.homeroom_quick_limit || 6));
                  const tiles = uiCfg.config.homeroom_quick_tiles
                    .map((id) => catalog[id])
                    .filter((t): t is (typeof catalog)[HomeroomQuickTileId] => Boolean(t && t.available))
                    .slice(0, limit);
                  const rows: (typeof tiles)[] = [];
                  for (let i = 0; i < tiles.length; i += 2) {
                    rows.push(tiles.slice(i, i + 2));
                  }
                  return (
                    <View style={styles.homeroomTileGrid}>
                      {rows.map((pair, rIdx) => (
                        <View key={rIdx} style={styles.homeroomTileRow}>
                          {pair.map((tile) => (
                            <Pressable
                              key={tile.key}
                              accessibilityRole="button"
                              accessibilityLabel={tile.title}
                              onPress={() => {
                                triggerLightHaptic();
                                tile.onPress();
                              }}
                              style={({ pressed }) => [
                                styles.homeroomTile,
                                {
                                  backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                                  borderColor: tile.highlight ? colors.accentBorder : colors.border,
                                  borderRadius: radii.lg,
                                  transform: [{ scale: pressed ? 0.98 : 1 }],
                                },
                              ]}>
                              <View style={styles.homeroomTileTop}>
                                <View
                                  style={[
                                    styles.homeroomTileIcon,
                                    {
                                      backgroundColor: tile.highlight ? colors.accentSoft : colors.surfaceSoft,
                                    },
                                  ]}>
                                  <SymbolIcon
                                    name={tile.icon}
                                    size={17}
                                    color={tile.highlight ? colors.accent : colors.text}
                                    weight="medium"
                                  />
                                </View>
                                {tile.badge ? (
                                  <Pill
                                    label={tile.badge}
                                    tone={tile.highlight ? 'accent' : 'neutral'}
                                  />
                                ) : null}
                              </View>
                              <Text
                                numberOfLines={1}
                                style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                                {tile.title}
                              </Text>
                              <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                                {tile.meta}
                              </Text>
                            </Pressable>
                          ))}
                          {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                        </View>
                      ))}
                    </View>
                  );
                })()}
              </View>
            ) : null}

                {/* Group 2: Unified Single-Entry Class Operations (dynamically excludes tiles already shown in top quick grid) */}
            {canManageHomeroom ? (
              <>
                {!uiCfg.config.hidden_sections.includes('homeroom_core_list') ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader title="班级运转" />
                    <GroupedList variant="flat">
                      <Row
                        title="学校通知收齐清点卡"
                        subtitle="拍或粘贴通知，按学生勾选收齐与语音批量消名"
                        icon="checklist"
                        iconTone="accent"
                        chevron
                        onPress={() => {
                          triggerLightHaptic();
                          setNoticeColOpen(true);
                        }}
                      />
                      <Row
                        title="跨源关心雷达（近 14 天）"
                        subtitle="请假、作业、成绩暗滑与同伴多维交叉预警，支持标记已跟进"
                        icon="heart.text.square"
                        iconTone="accent"
                        chevron
                        onPress={() => {
                          triggerLightHaptic();
                          setCareRadarOpen(true);
                        }}
                      />
                      {!shownQuickTileIds.has('points') ? (
                        <Row
                          title="积分与商城"
                          subtitle="小组均分 · 个人加减 · 奖品兑换与撤销"
                          icon="star.circle"
                          trailing={
                            (shopQuery.data?.pendingOrders ?? 0) > 0 ? (
                              <Pill label={`${shopQuery.data?.pendingOrders} 待核销`} tone="accent" />
                            ) : null
                          }
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push({
                              pathname: '/classroom-studio',
                              params: { tab: 'points', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                            } as unknown as Href);
                          }}
                        />
                      ) : null}
                      {!shownQuickTileIds.has('duty') ? (
                        <Row
                          title="值日轮岗"
                          subtitle="打卡验收 · 点按调班 · 公平次数差"
                          icon="checklist"
                          trailing={
                            <Pill
                              label={dutyStatusLabel}
                              tone={dutyStatusLabel === '待验收' ? 'accent' : 'neutral'}
                            />
                          }
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push({
                              pathname: '/classroom-studio',
                              params: { tab: 'duty', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                            } as unknown as Href);
                          }}
                        />
                      ) : null}
                      {uiCfg.config.enabled_modules.homework_action !== false && !shownQuickTileIds.has('homework') ? (
                        <Row
                          title="作业联动"
                          subtitle="缺交与待订正 · 联动积分与提醒草稿"
                          icon="arrow.triangle.branch"
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push('/homework-action' as Href);
                          }}
                        />
                      ) : null}
                      {uiCfg.config.enabled_modules.mentor_pair === true && !shownQuickTileIds.has('mentor_pair') ? (
                        <Row
                          title="师徒提问"
                          subtitle="小组帮扶 · 徒弟提问 · 师傅查作业"
                          icon="person.2"
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push({
                              pathname: '/classroom-studio',
                              params: { tab: 'mentor', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                            } as unknown as Href);
                          }}
                        />
                      ) : null}
                      {!shownQuickTileIds.has('comments') ? (
                        <Row
                          title="评语与成长档案"
                          subtitle="AI 写评语 · 查重校验 · 学期成长报告"
                          icon="doc.richtext"
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push({
                              pathname: '/classroom-studio',
                              params: { tab: 'comments', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                            } as unknown as Href);
                          }}
                        />
                      ) : null}
                      {uiCfg.config.enabled_modules.parent_meeting !== false && !shownQuickTileIds.has('parent_meeting') ? (
                        <Row
                          title="家长会提词"
                          subtitle="零姓名班级汇总 · 大字提词模式"
                          icon="person.3"
                          chevron
                          onPress={() => {
                            triggerLightHaptic();
                            router.push({
                              pathname: '/classroom-studio',
                              params: { tab: 'meeting', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                            } as unknown as Href);
                          }}
                        />
                      ) : null}
                      <Row
                        title="本周班务小结"
                        subtitle="自动汇总观察/积分/值日 · 家长草稿与下周行动单"
                        icon="doc.text.magnifyingglass"
                        chevron
                        onPress={() => {
                          triggerLightHaptic();
                          setWeeklyDigestOpen(true);
                        }}
                      />
                    </GroupedList>
                  </View>
                ) : null}

                <View style={{ gap: spacing.xs }}>
                  <SectionHeader
                    title="更多班务与家校工具"
                    actionLabel={showExtraHomeroomTools ? '收起' : '展开'}
                    onAction={() => {
                      triggerLightHaptic();
                      configureSpringLayout(reducedMotion, 220);
                      setShowExtraHomeroomTools((prev) => !prev);
                    }}
                  />
                  {showExtraHomeroomTools ? (
                    <GroupedList variant="flat">
                      <Row
                        title="万事留痕扫码商城"
                        subtitle="核销兑换订单与相机连扫积分码"
                        icon="qrcode.viewfinder"
                        chevron
                        onPress={() => {
                          setShopInitialTab('orders');
                          setShopOpen(true);
                        }}
                      />
                      <Row
                        title="万事留痕作业登记"
                        subtitle="已交 / 未交 / 优秀速点同步"
                        icon="book.closed"
                        chevron
                        onPress={() => setHomeworkOpen(true)}
                      />
                      <Row
                        title="万事留痕行为积分"
                        subtitle="同步微信小程序积分流水"
                        icon="sparkles"
                        chevron
                        onPress={() => setBehaviorOpen(true)}
                      />
                      <Row
                        title="成长表扬"
                        subtitle="记录闪光事迹，归入学期成长档案"
                        icon="rosette"
                        chevron
                        onPress={() => setPraiseOpen(true)}
                      />
                      <Row
                        title="体育考勤"
                        subtitle="体育课出勤、见习与请假登记"
                        icon="figure.run"
                        chevron
                        onPress={() => setPeOpen(true)}
                      />
                      <Row
                        title="班级发展报告"
                        subtitle="阶段诊断报告，可复制转发家长会"
                        icon="doc.text.magnifyingglass"
                        chevron
                        onPress={() => setClassReportOpen(true)}
                      />
                      <Row
                        title="通知模板库"
                        subtitle="编辑常用家长通知模板"
                        icon="bell"
                        chevron
                        onPress={() => setNoticeLibOpen(true)}
                      />
                      <Row
                        title="登记风险台账"
                        subtitle="记录情绪、安全或家校异常并跟进"
                        icon="exclamationmark.shield"
                        iconTone="neutral"
                        chevron
                        onPress={() => setCreateRiskOpen(true)}
                      />
                      {canTeachSubject ? (
                        <Row
                          title="本周教学重点与课后反思"
                          subtitle="30 秒复盘进度，用于下节备课"
                          icon="flag.fill"
                          chevron
                          onPress={() => setTeachingNotesOpen(true)}
                        />
                      ) : null}
                    </GroupedList>
                  ) : null}
                </View>
              </>
            ) : (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader
                  title="更多教学与班务协同"
                  actionLabel={showExtraHomeroomTools ? '收起' : '展开'}
                  onAction={() => {
                    triggerLightHaptic();
                    configureSpringLayout(reducedMotion, 220);
                    setShowExtraHomeroomTools((prev) => !prev);
                  }}
                />
                {showExtraHomeroomTools ? (
                  <GroupedList variant="flat">
                    {uiCfg.config.enabled_modules.mentor_pair === true ? (
                      <Row
                        title="师徒提问"
                        subtitle="小组帮扶 · 徒弟提问 · 师傅查作业"
                        icon="person.2"
                        chevron
                        onPress={() =>
                          router.push({
                            pathname: '/classroom-studio',
                            params: { tab: 'mentor', ...(wslh.activeClassName ? { className: wslh.activeClassName } : {}) },
                          } as unknown as Href)
                        }
                      />
                    ) : null}
                    <Row
                      title="万事留痕作业登记"
                      subtitle="已交 / 未交 / 优秀速点同步"
                      icon="book.closed"
                      chevron
                      onPress={() => setHomeworkOpen(true)}
                    />
                    <Row
                      title="本周教学重点与课后反思"
                      subtitle="30 秒复盘进度与掌握度"
                      icon="flag.fill"
                      chevron
                      onPress={() => setTeachingNotesOpen(true)}
                    />
                    <Row
                      title="成长表扬"
                      subtitle="记录学科或课堂闪光表现"
                      icon="rosette"
                      chevron
                      onPress={() => setPraiseOpen(true)}
                    />
                    <Row
                      title="登记风险台账"
                      subtitle="发现学生异常时同步上报班主任"
                      icon="exclamationmark.shield"
                      chevron
                      onPress={() => setCreateRiskOpen(true)}
                    />
                  </GroupedList>
                ) : null}
              </View>
            )}
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            {/* M124 (P1): Full Native EduPi Homeroom Workspace (Zero External Bind Gate!) */}
            <View style={{ gap: spacing.md }}>
              <View style={styles.topRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="切换本班教师身份"
                  onPress={() => {
                    triggerLightHaptic();
                    setRoleSheetOpen(true);
                  }}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <SymbolIcon name="person.text.rectangle" size={11} color={colors.accent} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    {classRole.badgeLabel}
                  </Text>
                  <SymbolIcon name="chevron.down" size={9} color={colors.textDim} />
                </Pressable>
                <Pill label="EduPi 原生班务" tone="accent" size="sm" />
              </View>

              <Card variant="elevated" padding="lg">
                <View style={{ gap: spacing.md }}>
                  <View style={styles.focalHeaderRow}>
                    <Pill
                      label={attendanceSubmitted ? '今日考勤已完成' : '原生班务就绪'}
                      tone="accent"
                    />
                    <Text style={[typography.caption1, { color: colors.textDim }]}>
                      {todayIso.slice(5)}
                    </Text>
                  </View>
                  <View style={{ gap: 4 }}>
                    <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                      {canManageHomeroom && !attendanceSubmitted
                        ? '今日考勤尚未打卡，点一下记录全班出勤'
                        : activeRisksCount > 0
                          ? `当前有 ${activeRisksCount} 项班级关注事项待跟进`
                          : '今日班务平稳，随时记录课堂观察或值日积分'}
                    </Text>
                    <Text style={[typography.footnote, { color: colors.textMuted }]}>
                      所有记录直接沉淀到 EduPi 统一学生档案与知识图谱，无需绑定任何第三方小程序。
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    {canManageHomeroom && !attendanceSubmitted ? (
                      <Button
                        title={submittingNativeAtt ? '打卡中…' : '一键全勤打卡'}
                        icon="checkmark.circle.fill"
                        variant="primary"
                        size="sm"
                        loading={submittingNativeAtt}
                        style={{ flex: 1 }}
                        onPress={() => void handleNativeQuickAttendance()}
                      />
                    ) : (
                      <Button
                        title="记一条学生观察"
                        icon="note.text.badge.plus"
                        variant="primary"
                        size="sm"
                        style={{ flex: 1 }}
                        onPress={() => {
                          triggerLightHaptic();
                          setObsOpen(true);
                        }}
                      />
                    )}
                    <Button
                      title="开始录课"
                      icon="waveform.path.ecg"
                      variant="secondary"
                      size="sm"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push({
                          pathname: '/classroom-live',
                          params: { autoStart: '1' },
                        } as unknown as Href);
                      }}
                    />
                  </View>
                </View>
              </Card>

              <HomeroomClearanceRingCard
                clearance={dailyClearance}
                onPressItem={(id) => {
                  if (id === 'attendance') {
                    void handleNativeQuickAttendance();
                  } else if (id === 'duty') {
                    router.push({ pathname: '/classroom-studio', params: { tab: 'duty' } } as unknown as Href);
                  } else if (id === 'risks') {
                    setCareRadarOpen(true);
                  } else if (id === 'shop') {
                    router.push({ pathname: '/classroom-studio', params: { tab: 'points' } } as unknown as Href);
                  }
                }}
              />
            </View>

            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="班级运转"
                actionLabel="自定义"
                onAction={() => {
                  triggerLightHaptic();
                  setCustomizeOpen(true);
                }}
              />
              <GroupedList variant="flat">
                <Row
                  title="学校通知收齐清点卡"
                  subtitle="拍或粘贴通知，按学生勾选收齐与语音批量消名"
                  icon="checklist"
                  iconTone="accent"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    setNoticeColOpen(true);
                  }}
                />
                <Row
                  title="跨源关心雷达（近 14 天）"
                  subtitle="请假、作业、成绩暗滑与同伴多维交叉预警，支持标记已跟进"
                  icon="heart.text.square"
                  iconTone="accent"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    setCareRadarOpen(true);
                  }}
                />
                <Row
                  title="积分与商城"
                  subtitle="小组均分 · 撤销 · 兑换仅扣可用余额"
                  icon="star.circle"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    router.push({ pathname: '/classroom-studio', params: { tab: 'points' } } as unknown as Href);
                  }}
                />
                <Row
                  title="值日轮岗"
                  subtitle="打卡完成 · 点按互换调班 · 次数差统计"
                  icon="checklist"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    router.push({ pathname: '/classroom-studio', params: { tab: 'duty' } } as unknown as Href);
                  }}
                />
                {uiCfg.config.enabled_modules.homework_action !== false ? (
                  <Row
                    title="作业联动"
                    subtitle="缺交与待订正 · 联动积分与提醒草稿"
                    icon="arrow.triangle.branch"
                    chevron
                    onPress={() => {
                      triggerLightHaptic();
                      router.push('/homework-action' as Href);
                    }}
                  />
                ) : null}
                {uiCfg.config.enabled_modules.mentor_pair === true ? (
                  <Row
                    title="师徒提问"
                    subtitle="小组帮扶 · 徒弟提问 · 师傅查作业"
                    icon="person.2"
                    chevron
                    onPress={() => {
                      triggerLightHaptic();
                      router.push({ pathname: '/classroom-studio', params: { tab: 'mentor' } } as unknown as Href);
                    }}
                  />
                ) : null}
                <Row
                  title="评语与成长档案"
                  subtitle="AI 写评语 · 错名与查重校验 · 一键复制"
                  icon="doc.richtext"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    router.push({ pathname: '/classroom-studio', params: { tab: 'comments' } } as unknown as Href);
                  }}
                />
                {uiCfg.config.enabled_modules.parent_meeting !== false ? (
                  <Row
                    title="家长会提词"
                    subtitle="零姓名班级汇总 · 大字提词模式"
                    icon="person.3"
                    chevron
                    onPress={() => {
                      triggerLightHaptic();
                      router.push({ pathname: '/classroom-studio', params: { tab: 'meeting' } } as unknown as Href);
                    }}
                  />
                ) : null}
                <Row
                  title="本周班务小结"
                  subtitle="自动汇总观察/积分/值日 · 家长草稿与下周行动单"
                  icon="doc.text.magnifyingglass"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    setWeeklyDigestOpen(true);
                  }}
                />
              </GroupedList>
            </View>

            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="EduPi 快捷记录" />
              <GroupedList variant="flat">
                <Row
                  title="记一条学生观察"
                  subtitle="写入云端学生档案与 3 模式关系图谱"
                  icon="note.text.badge.plus"
                  iconTone="accent"
                  chevron
                  onPress={() => setObsOpen(true)}
                />
                <Row
                  title="新建教学任务"
                  subtitle="同步至工作区与桌面端待办"
                  icon="plus.circle"
                  chevron
                  onPress={() => setTaskOpen(true)}
                />
                <Row
                  title="查看周课表与校历"
                  subtitle="管理课程安排与校历节点"
                  icon="calendar"
                  chevron
                  onPress={() => router.push('/schedule' as Href)}
                />
              </GroupedList>
            </View>

            {/* M124 (P1): Optional External Helper Entry (Quiet Footer — Never a Gate!) */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="可选数据副手" />
              <GroupedList variant="flat">
                <Row
                  title="万事留痕数据副手（可选）"
                  subtitle="如果您同时使用万事留痕小程序，可接入并同步考勤与台账"
                  icon="arrow.triangle.2.circlepath"
                  value="可选接入"
                  chevron
                  onPress={() => setConnectOpen(true)}
                />
              </GroupedList>
            </View>
          </View>
        )}

        <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
        <HomeroomCustomizeSheet
          visible={customizeOpen}
          config={uiCfg.config}
          saving={uiCfg.isSaving}
          onSave={uiCfg.savePatch}
          onReset={uiCfg.resetConfig}
          onClose={() => setCustomizeOpen(false)}
        />
        <WslhConnectSheet visible={connectOpen} onClose={() => setConnectOpen(false)} />
        <ClassRoleSheet
          key={`hr-role-${classRole.classKey}-${roleSheetOpen ? 'open' : 'closed'}`}
          visible={roleSheetOpen}
          className={wslh.activeClassName || '当前班级'}
          currentConfig={classRole.config}
          isManualOverride={classRole.isManualOverride}
          onSave={classRole.setRole}
          onResetAuto={classRole.resetToAuto}
          onClose={() => setRoleSheetOpen(false)}
        />

        <WslhAttendanceSheet visible={attendanceOpen} onClose={() => setAttendanceOpen(false)} />
        <WslhBehaviorSheet visible={behaviorOpen} onClose={() => setBehaviorOpen(false)} />
        <WslhQuickNoteSheet visible={quickNoteOpen} onClose={() => setQuickNoteOpen(false)} />
        <WslhHomeworkSheet visible={homeworkOpen} onClose={() => setHomeworkOpen(false)} />
        <WslhDutySheet visible={dutyOpen} onClose={() => setDutyOpen(false)} />
        <WslhPeAttendanceSheet visible={peOpen} onClose={() => setPeOpen(false)} />
        <WslhPraiseSheet visible={praiseOpen} onClose={() => setPraiseOpen(false)} />
        <WslhShopAndScanSheet
          visible={shopOpen}
          initialTab={shopInitialTab}
          onClose={() => setShopOpen(false)}
        />
        <WslhNoticeLibrarySheet visible={noticeLibOpen} onClose={() => setNoticeLibOpen(false)} />
        <WslhCreateRiskSheet visible={createRiskOpen} onClose={() => setCreateRiskOpen(false)} />
        <WslhClassReportSheet
          visible={classReportOpen}
          onClose={() => setClassReportOpen(false)}
        />
        <NoticeCollectionSheet
          visible={noticeColOpen}
          onClose={() => setNoticeColOpen(false)}
          defaultClassName={wslh.activeClassName || undefined}
        />
        <CareRadarSheet
          visible={careRadarOpen}
          onClose={() => setCareRadarOpen(false)}
          className={wslh.activeClassName || undefined}
        />

        <ObservationFormSheet visible={obsOpen} onClose={() => setObsOpen(false)} />
        <TaskFormSheet visible={taskOpen} onClose={() => setTaskOpen(false)} />
        <TeachingPrioritiesAndReflectionSheet
          visible={teachingNotesOpen}
          initialTab="reflections"
          onClose={() => setTeachingNotesOpen(false)}
        />
        <WeeklyDigestSheet
          visible={weeklyDigestOpen}
          workspaceId={workspaceId}
          onClose={() => setWeeklyDigestOpen(false)}
          onTasksChanged={async () => {
            await dashboardQuery.refetch();
          }}
        />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  classPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 11,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  unlinkedCard: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  homeroomTileGrid: {
    gap: 12,
  },
  homeroomTileRow: {
    flexDirection: 'row',
    gap: 12,
  },
  homeroomTile: {
    flex: 1,
    padding: 14,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  homeroomTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
    gap: 6,
  },
  homeroomTileIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
