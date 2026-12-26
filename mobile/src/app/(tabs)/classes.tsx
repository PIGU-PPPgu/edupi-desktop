import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  type FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  fetchClassTrendsAndPreClass,
  fetchCorrectionLedgerAndClusters,
  type MobileStudent,
} from '@/api';
import {
  useWslhBehaviorSummaryQuery,
  useWslhDashboardQuery,
  useWslhRisksQuery,
} from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { CorrectionLedgerSheet } from '@/components/CorrectionLedgerSheet';
import { CareRadarSheet } from '@/components/NoticeAndCareRadarSheets';
import { ScoreSheetIntakeSheet } from '@/components/ScoreSheetIntakeSheet';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { StudentCoreToolsSheet } from '@/components/StudentCoreToolsSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhGradeAnalysisSheet } from '@/components/WslhSeatingAndGradesSheets';
import { WslhStudentManageSheet } from '@/components/WslhStudentManageSheet';
import { usePullToRefresh } from '@/state/queries';
import { useSession } from '@/state/session';
import { useUnifiedStudents } from '@/state/unifiedStudents';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  buildRosterAcademicRiskIndex,
  lookupStudentAcademicRisk,
} from '@/utils/rosterRiskSignals';
import { subscribeTabScrollToTop } from '@/utils/tabScrollToTop';
import {
  buildRosterQuickBuckets,
  filterRosterByBucket,
  type RosterDensityMode,
} from '@/utils/rosterQuickJump';
import {
  Avatar,
  Button,
  Card,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  GroupedList,
  IconButton,
  LargeTitleNavBar,
  ListFoldFooter,
  Pill,
  Row,
  SearchField,
  Sheet,
  SkeletonCard,
  SwipeableRow,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useLargeTitleScroll,
  usePaginatedList,
} from '@/ui';

type StudentFilterMode = 'all' | 'focus' | 'unified' | 'tagged';
type StudentSortMode = 'no' | 'name' | 'points';

const ROSTER_DENSITY_STORE_KEY = 'edupi_roster_density_v1';

export default function ClassesScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scrollY, onScroll } = useLargeTitleScroll();

  const { workspaceId, phase } = useSession();
  const wslh = useWslhSession();
  const {
    rows: unifiedRows,
    classes,
    isWslhPrimary,
    isLoading,
    refetch,
  } = useUnifiedStudents();

  const dashQuery = useWslhDashboardQuery(wslh.linked);
  const risksQuery = useWslhRisksQuery(wslh.linked);
  const behaviorSummaryQuery = useWslhBehaviorSummaryQuery(wslh.linked);

  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<StudentFilterMode>('all');
  const [sortMode, setSortMode] = useState<StudentSortMode>('no');
  const [rosterDensity, setRosterDensity] = useState<RosterDensityMode>('comfort');
  const [quickBucket, setQuickBucket] = useState<string>('ALL');

  const queryClassName =
    selectedClass !== 'ALL' && classes.includes(selectedClass) ? selectedClass : undefined;

  // M143: Fuse EduPi M135 Longitudinal Silent-Slippers + Ebbinghaus Relapse signals into Class Roster
  const trendsQuery = useQuery({
    queryKey: ['class-trends-roster', workspaceId, queryClassName ?? 'ALL'],
    queryFn: () => fetchClassTrendsAndPreClass(workspaceId!, queryClassName),
    enabled: phase === 'ready' && Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const correctionLedgerQuery = useQuery({
    queryKey: ['correction-ledger-roster', workspaceId, queryClassName ?? 'ALL'],
    queryFn: () => fetchCorrectionLedgerAndClusters(workspaceId!, queryClassName),
    enabled: phase === 'ready' && Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });

  const academicRiskIndex = useMemo(
    () =>
      buildRosterAcademicRiskIndex({
        slippers: trendsQuery.data?.trends?.silent_slippers,
        ledgerItems: correctionLedgerQuery.data?.ledger?.pending_items,
      }),
    [
      correctionLedgerQuery.data?.ledger?.pending_items,
      trendsQuery.data?.trends?.silent_slippers,
    ],
  );

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(ROSTER_DENSITY_STORE_KEY)
      .then((raw) => {
        if (active && (raw === 'compact' || raw === 'comfort')) {
          setRosterDensity(raw);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const toggleRosterDensity = () => {
    triggerSelectionHaptic();
    setRosterDensity((prev) => {
      const next: RosterDensityMode = prev === 'comfort' ? 'compact' : 'comfort';
      void SecureStore.setItemAsync(ROSTER_DENSITY_STORE_KEY, next).catch(() => {});
      return next;
    });
  };

  const [accountOpen, setAccountOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);

  // Classroom native sheets + quick swipe-action targets
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [behaviorTargetStudentId, setBehaviorTargetStudentId] = useState<string | null>(null);
  const [obsOpen, setObsOpen] = useState(false);
  const [obsTargetStudent, setObsTargetStudent] = useState<MobileStudent | null>(null);
  const [studyHubOpen, setStudyHubOpen] = useState(false);
  const [careRadarOpen, setCareRadarOpen] = useState(false);
  const [gradesOpen, setGradesOpen] = useState(false);
  const [scoreIntakeOpen, setScoreIntakeOpen] = useState(false);
  const [correctionLedgerOpen, setCorrectionLedgerOpen] = useState(false);
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [coreRosterImportOpen, setCoreRosterImportOpen] = useState(false);

  const nextSuggestedNo = useMemo(() => {
    let maxNo = 0;
    for (const row of unifiedRows) {
      if (typeof row.no === 'number' && row.no > maxNo) maxNo = row.no;
    }
    return maxNo + 1;
  }, [unifiedRows]);

  const pointsByWslhId = useMemo(() => {
    const map = new Map<string, number>();
    const stats =
      behaviorSummaryQuery.data?.studentStats ??
      behaviorSummaryQuery.data?.studentTotals ??
      behaviorSummaryQuery.data?.students ??
      [];
    for (const s of stats) {
      if (s.studentId && typeof s.points === 'number') {
        map.set(s.studentId, s.points);
      }
    }
    return map;
  }, [behaviorSummaryQuery.data]);

  const riskStudentIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of risksQuery.data ?? []) {
      if (r.status === 'closed') continue;
      if (r.studentId) set.add(r.studentId);
      for (const sid of r.studentIds ?? []) set.add(sid);
    }
    return set;
  }, [risksQuery.data]);

  const effectiveSelectedClass =
    selectedClass !== 'ALL' && !classes.includes(selectedClass) ? 'ALL' : selectedClass;

  const classCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of unifiedRows) {
      const cls = row.className || '未分班';
      map.set(cls, (map.get(cls) ?? 0) + 1);
    }
    return map;
  }, [unifiedRows]);

  const overviewStats = useMemo(() => {
    let unifiedCount = 0;
    let focusCount = 0;
    let taggedCount = 0;
    for (const row of unifiedRows) {
      if (row.source === 'unified') unifiedCount += 1;
      if (row.tags.length > 0) taggedCount += 1;
      const wId = row.wslhStudent?._id || row.wslhStudent?.id || '';
      const pts = wId ? (pointsByWslhId.get(wId) ?? 0) : 0;
      const academicRisk = lookupStudentAcademicRisk(academicRiskIndex, {
        studentId: row.edupiStudent?.student_id,
        name: row.name,
      });
      if ((wId && riskStudentIds.has(wId)) || pts < 0 || academicRisk?.isAcademicFocus) {
        focusCount += 1;
      }
    }
    return {
      total: unifiedRows.length,
      unifiedCount,
      focusCount,
      taggedCount,
      absentToday: dashQuery.data?.absentToday ?? 0,
    };
  }, [academicRiskIndex, dashQuery.data?.absentToday, pointsByWslhId, riskStudentIds, unifiedRows]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = unifiedRows.filter((row) => {
      const cls = row.className || '未分班';
      if (effectiveSelectedClass !== 'ALL' && cls !== effectiveSelectedClass) return false;
      const wId = row.wslhStudent?._id || row.wslhStudent?.id || '';
      const pts = wId ? (pointsByWslhId.get(wId) ?? 0) : 0;
      const academicRisk = lookupStudentAcademicRisk(academicRiskIndex, {
        studentId: row.edupiStudent?.student_id,
        name: row.name,
      });
      const isFocus =
        Boolean((wId && riskStudentIds.has(wId)) || pts < 0 || academicRisk?.isAcademicFocus);

      if (filterMode === 'focus' && !isFocus) return false;
      if (filterMode === 'unified' && row.source !== 'unified') return false;
      if (filterMode === 'tagged' && row.tags.length === 0) return false;

      if (!q) return true;
      if (row.name.toLowerCase().includes(q)) return true;
      if (cls.toLowerCase().includes(q)) return true;
      if (row.studentNo && row.studentNo.toLowerCase().includes(q)) return true;
      if (typeof row.no === 'number' && String(row.no) === q) return true;
      return row.tags.some((tag) => tag.toLowerCase().includes(q));
    });

    if (sortMode === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    }
    if (sortMode === 'points' && wslh.linked) {
      return [...list].sort((a, b) => {
        const pa = pointsByWslhId.get(a.wslhStudent?._id || a.wslhStudent?.id || '') ?? 0;
        const pb = pointsByWslhId.get(b.wslhStudent?._id || b.wslhStudent?.id || '') ?? 0;
        return pb - pa || (a.no ?? 999) - (b.no ?? 999);
      });
    }
    return list;
  }, [
    academicRiskIndex,
    effectiveSelectedClass,
    filterMode,
    pointsByWslhId,
    riskStudentIds,
    search,
    sortMode,
    unifiedRows,
    wslh.linked,
  ]);

  const quickBuckets = useMemo(
    () => buildRosterQuickBuckets(filteredStudents),
    [filteredStudents],
  );
  const effectiveBucket =
    quickBucket !== 'ALL' && !quickBuckets.some((b) => b.key === quickBucket) ? 'ALL' : quickBucket;
  const displayedStudents = useMemo(
    () => filterRosterByBucket(filteredStudents, effectiveBucket),
    [effectiveBucket, filteredStudents],
  );

  const paginatedStudents = usePaginatedList(displayedStudents, {
    initialSize: rosterDensity === 'compact' ? 24 : 15,
    pageSize: 20,
    resetKey: `${effectiveSelectedClass}|${filterMode}|${sortMode}|${effectiveBucket}|${search.trim()}`,
  });

  const cycleSort = () => {
    triggerSelectionHaptic();
    if (wslh.linked) {
      setSortMode((prev) => (prev === 'no' ? 'points' : prev === 'points' ? 'name' : 'no'));
    } else {
      setSortMode((prev) => (prev === 'no' ? 'name' : 'no'));
    }
  };

  const sortLabel = sortMode === 'points' ? '按积分' : sortMode === 'name' ? '按姓名' : '按学号';

  const activeClassParam = wslh.activeClassName ? { className: wslh.activeClassName } : {};
  const classroomViews: {
    key: string;
    label: string;
    icon: SFSymbol;
    accent?: boolean;
    onPress: () => void;
  }[] = [
    {
      key: 'study_hub',
      label: '学情中心',
      icon: 'chart.bar.xaxis',
      accent: true,
      onPress: () => setStudyHubOpen(true),
    },
    {
      key: 'graph',
      label: '班级图谱',
      icon: 'point.3.connected.trianglepath.dotted',
      onPress: () => setGraphOpen(true),
    },
    {
      key: 'seating',
      label: '座位编排',
      icon: 'rectangle.grid.3x2',
      onPress: () => {
        router.push({
          pathname: '/classroom-studio',
          params: { tab: 'seating', ...activeClassParam },
        } as unknown as Href);
      },
    },
    {
      key: 'obs',
      label: '记录观察',
      icon: 'note.text.badge.plus',
      onPress: () => {
        setObsTargetStudent(null);
        setObsOpen(true);
      },
    },
  ];

  const listHeader = (
    <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
      {/* 1. #1 Focal Class Overview Card */}
      <Card variant="elevated" padding="md">
        <View style={{ gap: 10 }}>
          <View style={styles.pulseTopRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                if (wslh.linked) setWslhConnectOpen(true);
                else {
                  router.push({
                    pathname: '/classroom-studio',
                    params: effectiveSelectedClass !== 'ALL' ? { className: effectiveSelectedClass } : {},
                  } as unknown as Href);
                }
              }}
              style={styles.classTitleTap}>
              <Text numberOfLines={1} style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                {isWslhPrimary ? wslh.activeClassName || '当前班级' : '班级与学生档案'}
              </Text>
              {wslh.linked && wslh.classes.length > 1 ? (
                <SymbolIcon name="chevron.down" size={11} color={colors.textDim} weight="semibold" />
              ) : null}
            </Pressable>
            <Pill
              label={
                overviewStats.focusCount > 0
                  ? `重点关注 ${overviewStats.focusCount} 人`
                  : `共 ${overviewStats.total} 人`
              }
              tone={overviewStats.focusCount > 0 ? 'accent' : 'neutral'}
            />
          </View>

          <View style={[styles.pulseMetrics, { borderTopColor: colors.separator }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setFilterMode('all');
              }}
              style={styles.pulseMetricCell}>
              <Text
                style={[
                  typography.headline,
                  {
                    color: filterMode === 'all' ? colors.accent : colors.text,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  },
                ]}>
                {overviewStats.total}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>学生总数</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setFilterMode((m) => (m === 'focus' ? 'all' : 'focus'));
              }}
              style={styles.pulseMetricCell}>
              <Text
                style={[
                  typography.headline,
                  {
                    color:
                      filterMode === 'focus' || overviewStats.focusCount > 0
                        ? colors.accent
                        : colors.text,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  },
                ]}>
                {overviewStats.focusCount}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>重点关注</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                const targetMode: StudentFilterMode = isWslhPrimary ? 'unified' : 'tagged';
                setFilterMode((m) => (m === targetMode ? 'all' : targetMode));
              }}
              style={styles.pulseMetricCell}>
              <Text
                style={[
                  typography.headline,
                  {
                    color:
                      filterMode === (isWslhPrimary ? 'unified' : 'tagged')
                        ? colors.accent
                        : colors.text,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  },
                ]}>
                {isWslhPrimary ? overviewStats.unifiedCount : overviewStats.taggedCount}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                {isWslhPrimary ? '已关联学情' : '有特征画像'}
              </Text>
            </Pressable>

            {wslh.linked ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setAttendanceOpen(true);
                }}
                style={styles.pulseMetricCell}>
                <Text
                  style={[
                    typography.headline,
                    {
                      color: overviewStats.absentToday > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {overviewStats.absentToday}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>今日缺勤</Text>
              </Pressable>
            ) : null}
          </View>

          {overviewStats.focusCount > 0 ? (
            <Button
              title={
                filterMode === 'focus'
                  ? '显示全班名单'
                  : `优先查看 ${overviewStats.focusCount} 位重点关注学生`
              }
              size="sm"
              variant={filterMode === 'focus' ? 'secondary' : 'primary'}
              fullWidth
              onPress={() => {
                triggerSelectionHaptic();
                setFilterMode((m) => (m === 'focus' ? 'all' : 'focus'));
              }}
            />
          ) : null}
        </View>
      </Card>

      {/* 2. Clean 4-Tile Primary Actions (Study Hub / Class Graph / Seating / Observe) */}
      <View style={styles.viewsRow}>
        {classroomViews.map((v) => (
          <Pressable
            key={v.key}
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              v.onPress();
            }}
            style={({ pressed }) => [
              styles.viewTile,
              {
                backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                borderColor: v.accent ? colors.accent : colors.border,
                borderRadius: radii.md,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}>
            <View style={[styles.viewTileIcon, { backgroundColor: v.accent ? colors.accentSoft : colors.surfaceSoft }]}>
              <SymbolIcon name={v.icon} size={15} color={v.accent ? colors.accent : colors.text} weight="medium" />
            </View>
            <Text
              numberOfLines={1}
              style={[typography.caption1, { color: v.accent ? colors.accent : colors.text, fontWeight: '600' }]}>
              {v.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* 3. Search + Smart Filter & Sort Row */}
      <SearchField
        value={search}
        onChangeText={setSearch}
        placeholder={isWslhPrimary ? '搜索姓名、学号或特征标签' : '搜索姓名、班级或特征'}
      />

      <View style={styles.filterSortBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {(
            [
              { key: 'all' as StudentFilterMode, label: '全部' },
              ...(overviewStats.focusCount > 0
                ? [{ key: 'focus' as StudentFilterMode, label: `关注 ${overviewStats.focusCount}` }]
                : []),
              ...(isWslhPrimary
                ? [{ key: 'unified' as StudentFilterMode, label: '已关联学情' }]
                : []),
              { key: 'tagged' as StudentFilterMode, label: '有标签' },
            ]
          ).map((chip) => {
            const active = filterMode === chip.key;
            return (
              <Pressable
                key={chip.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setFilterMode(chip.key);
                }}
                style={[
                  styles.filterChip,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: active ? colors.text : 'transparent',
                  },
                ]}>
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: active ? colors.canvas : colors.textMuted,
                      fontWeight: active ? '600' : '500',
                    },
                  ]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="切换名单紧凑或舒适视图"
          onPress={toggleRosterDensity}
          style={({ pressed }) => [
            styles.sortBtn,
            {
              backgroundColor:
                rosterDensity === 'compact' ? colors.accentSoft : colors.surfaceSoft,
              borderColor: rosterDensity === 'compact' ? colors.accentBorder : colors.separator,
              borderRadius: radii.sm,
              opacity: pressed ? 0.72 : 1,
            },
          ]}>
          <SymbolIcon
            name={rosterDensity === 'compact' ? 'list.bullet' : 'rectangle.grid.1x2'}
            size={11}
            color={rosterDensity === 'compact' ? colors.accent : colors.textMuted}
          />
          <Text
            style={[
              typography.caption1,
              {
                color: rosterDensity === 'compact' ? colors.accent : colors.textMuted,
                fontWeight: '600',
              },
            ]}>
            {rosterDensity === 'compact' ? '紧凑' : '舒适'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="切换学生排序方式"
          onPress={cycleSort}
          style={({ pressed }) => [
            styles.sortBtn,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.separator,
              borderRadius: radii.sm,
              opacity: pressed ? 0.72 : 1,
            },
          ]}>
          <SymbolIcon name="arrow.up.arrow.down" size={11} color={colors.textMuted} />
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            {sortLabel}
          </Text>
        </Pressable>
      </View>

      {/* M115: Quick-Jump Buckets for Large Rosters */}
      {!search.trim() && quickBuckets.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {[
            { key: 'ALL', label: `全部 ${filteredStudents.length}` },
            ...quickBuckets.map((b) => ({ key: b.key, label: b.label })),
          ].map((bk) => {
            const active = effectiveBucket === bk.key;
            return (
              <Pressable
                key={bk.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setQuickBucket(bk.key);
                }}
                style={[
                  styles.quickBucketChip,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accentBorder : colors.separator,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: active ? colors.accent : colors.textMuted,
                      fontWeight: active ? '700' : '500',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {bk.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {classes.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {[
            { key: 'ALL', label: `全部班级 ${unifiedRows.length}` },
            ...classes.map((cls) => ({
              key: cls,
              label: `${cls} ${classCounts.get(cls) ?? 0}`,
            })),
          ].map((chip) => {
            const active = effectiveSelectedClass === chip.key;
            return (
              <Pressable
                key={chip.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setSelectedClass(chip.key);
                }}
                style={[
                  styles.filterChip,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: active ? colors.accentSoft : 'transparent',
                  },
                ]}>
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: active ? colors.accent : colors.textMuted,
                      fontWeight: active ? '600' : '400',
                    },
                  ]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  const { refreshing: classesRefreshing, onRefresh: onClassesRefresh } = usePullToRefresh(
    async () => {
      refetch();
      await Promise.all([
        trendsQuery.refetch(),
        correctionLedgerQuery.refetch(),
        ...(wslh.linked
          ? [dashQuery.refetch(), risksQuery.refetch(), behaviorSummaryQuery.refetch()]
          : []),
      ]);
    },
  );

  const bottomPad = insets.bottom + (Platform.OS === 'ios' ? 92 : 76);
  const flatListRef = useRef<FlatList<(typeof paginatedStudents.visibleItems)[number]> | null>(null);

  useEffect(
    () =>
      subscribeTabScrollToTop('classes', () => {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }),
    [],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <RNAnimated.FlatList
        ref={flatListRef}
        data={isLoading ? [] : paginatedStudents.visibleItems}
        keyExtractor={(item) => item.routeId}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        ListFooterComponent={
          !isLoading && paginatedStudents.totalCount > paginatedStudents.initialSize ? (
            <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.xs }}>
              <ListFoldFooter
                visibleCount={paginatedStudents.visibleCount}
                totalCount={paginatedStudents.totalCount}
                initialSize={paginatedStudents.initialSize}
                nextStep={paginatedStudents.nextStep}
                hasMore={paginatedStudents.hasMore}
                canCollapse={paginatedStudents.canCollapse}
                currentPage={paginatedStudents.currentPage}
                totalPages={paginatedStudents.totalPages}
                unitLabel="名学生"
                onLoadMore={paginatedStudents.loadMore}
                onCollapse={paginatedStudents.collapse}
                onPageChange={paginatedStudents.goToPage}
              />
            </View>
          ) : undefined
        }
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={classesRefreshing}
            onRefresh={onClassesRefresh}
            tintColor={colors.textMuted}
            progressViewOffset={insets.top + COMPACT_NAV_HEIGHT}
          />
        }
        contentContainerStyle={{
          paddingTop: insets.top + COMPACT_NAV_HEIGHT + 8,
          paddingHorizontal: spacing.md,
          paddingBottom: bottomPad,
        }}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : (
            <EmptyState
              icon="person.2"
              title={search || filterMode !== 'all' ? '没有匹配的学生' : '当前班级暂无学生名单'}
              message={
                search || filterMode !== 'all'
                  ? '试试更换关键词或清除筛选条件。'
                  : isWslhPrimary
                    ? '可在万事留痕小程序或右上角新增学生后下拉刷新。'
                    : '在桌面端导入班级名单，或在「积累」中绑定万事留痕后会自动同步。'
              }
              actionLabel={search || filterMode !== 'all' ? '重置筛选' : undefined}
              onAction={
                search || filterMode !== 'all'
                  ? () => {
                      setSearch('');
                      setFilterMode('all');
                    }
                  : undefined
              }
            />
          )
        }
        renderItem={({ item }) => {
          const seatOrNo =
            typeof item.no === 'number' && item.no > 0
              ? `#${item.no}${item.seatNo ? ` · 座${item.seatNo}` : ''}`
              : item.className || '未分班';
          const wId = item.wslhStudent?._id || item.wslhStudent?.id || '';
          const pts = wId ? pointsByWslhId.get(wId) : undefined;
          const hasHomeroomRisk = Boolean(wId && riskStudentIds.has(wId));
          const academicRisk = lookupStudentAcademicRisk(academicRiskIndex, {
            studentId: item.edupiStudent?.student_id,
            name: item.name,
          });
          const hasRisk = hasHomeroomRisk || Boolean(academicRisk?.isAcademicFocus);

          const rowCard = (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                router.push(`/student/${encodeURIComponent(item.routeId)}`);
              }}
              style={({ pressed }) => [
                styles.studentItem,
                {
                  paddingVertical: rosterDensity === 'compact' ? 7 : 12,
                  borderBottomColor: colors.separator,
                  backgroundColor: pressed ? colors.surfaceSoft : colors.canvasPlain,
                },
              ]}>
              <Avatar
                name={item.name}
                seed={item.routeId}
                size={rosterDensity === 'compact' ? 28 : 38}
                ringColor={hasRisk ? colors.accent : undefined}
              />
              <View style={styles.studentMain}>
                <View style={styles.studentTop}>
                  <Text
                    numberOfLines={1}
                    style={[
                      rosterDensity === 'compact' ? typography.subheadline : typography.body,
                      { color: colors.text, fontWeight: '600' },
                    ]}>
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      typography.caption1,
                      { color: colors.textDim, fontVariant: ['tabular-nums'] },
                    ]}>
                    {seatOrNo}
                  </Text>
                  {academicRisk?.primaryLabel ? (
                    <Pill
                      label={academicRisk.primaryLabel}
                      tone={academicRisk.tone || 'warning'}
                      size="sm"
                    />
                  ) : null}
                  {academicRisk?.secondaryLabel ? (
                    <Pill label={academicRisk.secondaryLabel} tone="danger" size="sm" />
                  ) : null}
                  {hasHomeroomRisk && !academicRisk?.primaryLabel ? (
                    <Pill label="关注" tone="accent" size="sm" />
                  ) : null}
                </View>
                {rosterDensity !== 'compact' && (item.snippet || item.tags.length > 0) ? (
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.textMuted }]}>
                    {item.snippet || item.tags.slice(0, 3).join(' · ')}
                  </Text>
                ) : null}
              </View>
              {typeof pts === 'number' && pts !== 0 ? (
                pts < 0 ? (
                  <Pill label={`${pts}`} tone="accent" />
                ) : (
                  <Text
                    style={[
                      typography.footnote,
                      {
                        color: colors.success,
                        fontWeight: '600',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    +{pts}
                  </Text>
                )
              ) : null}
              <SymbolIcon name="chevron.right" size={11} color={colors.textDim} weight="medium" />
            </Pressable>
          );

          return (
            <SwipeableRow
              leftSwipeAction={{
                label: '记观察',
                icon: 'note.text.badge.plus',
                tone: 'accent',
                onTrigger: () => {
                  setObsTargetStudent(item.edupiStudent);
                  setObsOpen(true);
                },
              }}
              rightSwipeAction={
                wId
                  ? {
                      label: '记积分',
                      icon: 'star.circle',
                      tone: 'success',
                      onTrigger: () => {
                        setBehaviorTargetStudentId(wId);
                        setBehaviorOpen(true);
                      },
                    }
                  : undefined
              }>
              {rowCard}
            </SwipeableRow>
          );
        }}
      />

      <LargeTitleNavBar
        scrollY={scrollY}
        right={
          <>
            {wslh.linked ? (
              <IconButton
                icon="person.badge.plus"
                accessibilityLabel="新增班务学生"
                variant="accent"
                size={34}
                onPress={() => setAddStudentOpen(true)}
              />
            ) : null}
            <IconButton
              icon="square.and.arrow.down"
              accessibilityLabel="批量导入花名册"
              variant="ghost"
              size={34}
              onPress={() => setCoreRosterImportOpen(true)}
            />
            <IconButton
              icon="square.grid.2x2"
              accessibilityLabel="班级工作台"
              variant="ghost"
              size={34}
              onPress={() => {
                triggerLightHaptic();
                router.push({
                  pathname: '/classroom-studio',
                  params: effectiveSelectedClass !== 'ALL' ? { className: effectiveSelectedClass } : {},
                } as unknown as Href);
              }}
            />
            <IconButton
              icon="ellipsis"
              accessibilityLabel="空间与账户"
              variant="ghost"
              size={34}
              onPress={() => setAccountOpen(true)}
            />
          </>
        }
      />

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ClassGraphSheet
        visible={graphOpen}
        onClose={() => setGraphOpen(false)}
        initialClass={effectiveSelectedClass}
      />
      <StudentCoreToolsSheet
        visible={coreRosterImportOpen}
        onClose={() => setCoreRosterImportOpen(false)}
        defaultClassName={effectiveSelectedClass !== 'ALL' ? effectiveSelectedClass : undefined}
        initialMode="import"
        onMutated={() => void refetch()}
      />
      <ObservationFormSheet
        visible={obsOpen}
        fixedStudent={obsTargetStudent}
        onClose={() => {
          setObsOpen(false);
          setObsTargetStudent(null);
        }}
      />
      <Sheet
        visible={studyHubOpen}
        title="学情中心"
        onClose={() => setStudyHubOpen(false)}>
        <GroupedList variant="flat">
          <Row
            title="拍照录分与讲评清单"
            subtitle="拍或粘贴纸质成绩表，核对入账并生成分段讲评与巩固卷"
            icon="camera.viewfinder"
            iconTone="accent"
            chevron
            onPress={() => {
              setStudyHubOpen(false);
              setScoreIntakeOpen(true);
            }}
          />
          <Row
            title="订正与复习（回炉小测 · 考前分簇）"
            subtitle="批量订正消账、满 5 天旧错回炉与 3–4 簇考前专练/一人一卷"
            icon="checkmark.seal"
            iconTone="accent"
            chevron
            onPress={() => {
              setStudyHubOpen(false);
              setCorrectionLedgerOpen(true);
            }}
          />
          <Row
            title="跨源关心雷达（近 14 天）"
            subtitle="综合请假、作业、成绩暗滑与同伴信号，支持已跟进暂缓 14 天"
            icon="heart.text.square"
            iconTone="neutral"
            chevron
            onPress={() => {
              setStudyHubOpen(false);
              setCareRadarOpen(true);
            }}
          />
          <Row
            title="成绩学情与历史考试"
            subtitle="查看历次考试成绩分布与班级学情快照"
            icon="chart.bar.xaxis"
            chevron
            onPress={() => {
              setStudyHubOpen(false);
              setGradesOpen(true);
            }}
          />
          <Row
            title="智学网学情直连"
            subtitle="同步最新测验数据、生成月报与分层巩固卷"
            icon="chart.bar.doc.horizontal.fill"
            chevron
            onPress={() => {
              setStudyHubOpen(false);
              router.push('/zhixue' as Href);
            }}
          />
        </GroupedList>
      </Sheet>
      <CareRadarSheet
        visible={careRadarOpen}
        onClose={() => setCareRadarOpen(false)}
        className={effectiveSelectedClass !== 'ALL' ? effectiveSelectedClass : wslh.activeClassName || undefined}
      />
      <WslhGradeAnalysisSheet visible={gradesOpen} onClose={() => setGradesOpen(false)} />
      <ScoreSheetIntakeSheet
        visible={scoreIntakeOpen}
        onClose={() => setScoreIntakeOpen(false)}
        defaultClassName={effectiveSelectedClass !== 'ALL' ? effectiveSelectedClass : wslh.activeClassName || undefined}
        onOpenChatWithPrompt={(prompt) => {
          router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
        }}
      />
      <CorrectionLedgerSheet
        visible={correctionLedgerOpen}
        onClose={() => setCorrectionLedgerOpen(false)}
        className={effectiveSelectedClass !== 'ALL' ? effectiveSelectedClass : wslh.activeClassName || undefined}
        onOpenChatWithPrompt={(prompt) => {
          router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
        }}
      />

      {wslh.linked ? (
        <>
          <WslhAttendanceSheet visible={attendanceOpen} onClose={() => setAttendanceOpen(false)} />
          <WslhBehaviorSheet
            key={`cls-beh-${behaviorTargetStudentId ?? 'all'}`}
            visible={behaviorOpen}
            initialStudentId={behaviorTargetStudentId}
            onClose={() => {
              setBehaviorOpen(false);
              setBehaviorTargetStudentId(null);
            }}
          />
          <WslhStudentManageSheet
            visible={addStudentOpen}
            suggestedNextNo={nextSuggestedNo}
            onClose={() => setAddStudentOpen(false)}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  pulseTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  classTitleTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  pulseMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  pulseMetricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  viewsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  viewTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  viewTileIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterSortBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterRow: {
    gap: 4,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  studentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  studentMain: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  studentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  traitsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  quickBucketChip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
