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

import type { MobileStudent } from '@/api';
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
import { useUnifiedStudents } from '@/state/unifiedStudents';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import { PiPlanetMiniEmblem } from '@/components/PiPlanetDecor';
import { subscribeTabScrollToTop } from '@/utils/tabScrollToTop';
import {
  buildRosterQuickBuckets,
  filterRosterByBucket,
  type RosterDensityMode,
} from '@/utils/rosterQuickJump';
import {
  Avatar,
  Card,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  FilterSummaryBar,
  GroupedList,
  IconButton,
  LargeTitleNavBar,
  ListFoldFooter,
  Pill,
  Row,
  SearchField,
  Sheet,
  SkeletonCard,
  StatStrip,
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
  const { colors, isDark, isPiPlanet, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scrollY, onScroll } = useLargeTitleScroll();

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
  const [filtersExpanded, setFiltersExpanded] = useState(false);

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
      if ((wId && riskStudentIds.has(wId)) || pts < 0) {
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
  }, [dashQuery.data?.absentToday, pointsByWslhId, riskStudentIds, unifiedRows]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = unifiedRows.filter((row) => {
      const cls = row.className || '未分班';
      if (effectiveSelectedClass !== 'ALL' && cls !== effectiveSelectedClass) return false;
      const wId = row.wslhStudent?._id || row.wslhStudent?.id || '';
      const pts = wId ? (pointsByWslhId.get(wId) ?? 0) : 0;
      const isFocus = (wId && riskStudentIds.has(wId)) || pts < 0;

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

  const filterModeLabel =
    filterMode === 'focus'
      ? `关注 ${overviewStats.focusCount}`
      : filterMode === 'unified'
        ? '已关联学情'
        : filterMode === 'tagged'
          ? '有标签'
          : '全部';
  const activeFilterCount =
    (filterMode !== 'all' ? 1 : 0) +
    (effectiveSelectedClass !== 'ALL' ? 1 : 0) +
    (effectiveBucket !== 'ALL' ? 1 : 0) +
    (sortMode !== 'no' ? 1 : 0);
  const filterSummaryText = [
    effectiveSelectedClass !== 'ALL' ? effectiveSelectedClass : null,
    filterModeLabel,
    effectiveBucket !== 'ALL' ? `分段 ${effectiveBucket}` : null,
    sortLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  const listHeader = (
    <View style={{ gap: spacing.xs + 2, marginBottom: spacing.xs }}>
      {/* 1. Compact Class Header Card (Pigou UI Single Focal Hub — frees first screen for student roster) */}
      <Card variant="elevated" padding="sm" radius="xl">
        <View style={{ gap: 8 }}>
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
              {isPiPlanet && !isDark ? (
                <PiPlanetMiniEmblem variant="candy" size={24} />
              ) : null}
              <Text numberOfLines={1} style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                {isWslhPrimary ? wslh.activeClassName || '当前班级' : '班级与学生档案'}
              </Text>
              {wslh.linked && wslh.classes.length > 1 ? (
                <SymbolIcon name="chevron.down" size={11} color={colors.textDim} weight="semibold" />
              ) : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="切换查看重点关注学生"
              onPress={() => {
                if (overviewStats.focusCount <= 0) return;
                triggerSelectionHaptic();
                setFilterMode((m) => (m === 'focus' ? 'all' : 'focus'));
              }}>
              <Pill
                label={
                  filterMode === 'focus'
                    ? '仅看关注 · 点此恢复'
                    : overviewStats.focusCount > 0
                      ? `关注 ${overviewStats.focusCount} 人`
                      : `共 ${overviewStats.total} 人`
                }
                tone={overviewStats.focusCount > 0 ? 'accent' : 'neutral'}
              />
            </Pressable>
          </View>

          <StatStrip
            items={[
              {
                key: 'total',
                label: '学生总数',
                value: overviewStats.total,
                accent: filterMode === 'all',
                onPress: () => setFilterMode('all'),
              },
              {
                key: 'focus',
                label: '重点关注',
                value: overviewStats.focusCount,
                accent: filterMode === 'focus' || overviewStats.focusCount > 0,
                onPress: () => setFilterMode((m) => (m === 'focus' ? 'all' : 'focus')),
              },
              {
                key: 'tagged',
                label: isWslhPrimary ? '已关联学情' : '有画像',
                value: isWslhPrimary ? overviewStats.unifiedCount : overviewStats.taggedCount,
                accent: filterMode === (isWslhPrimary ? 'unified' : 'tagged'),
                onPress: () => {
                  const targetMode: StudentFilterMode = isWslhPrimary ? 'unified' : 'tagged';
                  setFilterMode((m) => (m === targetMode ? 'all' : targetMode));
                },
              },
              ...(wslh.linked
                ? [
                    {
                      key: 'absent',
                      label: '今日缺勤',
                      value: overviewStats.absentToday,
                      accent: overviewStats.absentToday > 0,
                      onPress: () => setAttendanceOpen(true),
                    },
                  ]
                : []),
            ]}
          />

          {/* Integrated Compact 4-View Quick Row inside Header Card */}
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
                  styles.viewChipCompact,
                  {
                    backgroundColor: pressed
                      ? colors.surfaceSoft
                      : v.accent
                        ? colors.accentSoft
                        : colors.canvasPlain,
                    borderColor: v.accent ? colors.accentBorder : colors.separator,
                    borderRadius: radii.sm,
                  },
                ]}>
                <SymbolIcon
                  name={v.icon}
                  size={13}
                  color={v.accent ? colors.accent : colors.text}
                  weight="medium"
                />
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption2,
                    { color: v.accent ? colors.accent : colors.text, fontWeight: '600' },
                  ]}>
                  {v.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Card>

      {/* 2. Search Bar */}
      <SearchField
        value={search}
        onChangeText={setSearch}
        placeholder={isWslhPrimary ? '搜索姓名、学号或特征标签' : '搜索姓名、班级或特征'}
      />

      {/* 3. Unified FilterSummaryBar (Collapses 4 rows of filters/sort/buckets/classes into 1 crisp row) */}
      <FilterSummaryBar
        summary={filterSummaryText}
        activeCount={activeFilterCount}
        expanded={filtersExpanded}
        onToggleExpand={() => setFiltersExpanded((v) => !v)}
        onReset={() => {
          setFilterMode('all');
          setSelectedClass('ALL');
          setQuickBucket('ALL');
          setSortMode('no');
        }}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换名单紧凑或舒适视图"
            hitSlop={6}
            onPress={toggleRosterDensity}
            style={({ pressed }) => [
              styles.sortBtn,
              {
                backgroundColor:
                  rosterDensity === 'compact' ? colors.accentSoft : colors.surface,
                borderColor: rosterDensity === 'compact' ? colors.accentBorder : colors.border,
                borderRadius: radii.pill,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon
              name={rosterDensity === 'compact' ? 'list.bullet' : 'rectangle.grid.1x2'}
              size={10}
              color={rosterDensity === 'compact' ? colors.accent : colors.textMuted}
            />
            <Text
              style={[
                typography.caption2,
                {
                  color: rosterDensity === 'compact' ? colors.accent : colors.textMuted,
                  fontWeight: '600',
                },
              ]}>
              {rosterDensity === 'compact' ? '紧凑' : '舒适'}
            </Text>
          </Pressable>
        }>
        <View style={{ gap: 10 }}>
          {/* Status Filter Chips + Sort Cycle */}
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
                        backgroundColor: active ? colors.text : colors.surfaceSoft,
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

          {/* Class Switcher (when multi-class) */}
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
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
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

          {/* Quick-Jump Buckets for Large Rosters */}
          {!search.trim() && quickBuckets.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              {[
                { key: 'ALL', label: `全段 ${filteredStudents.length}` },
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
        </View>
      </FilterSummaryBar>
    </View>
  );

  const { refreshing: classesRefreshing, onRefresh: onClassesRefresh } = usePullToRefresh(
    async () => {
      refetch();
      if (wslh.linked) {
        await Promise.all([
          dashQuery.refetch(),
          risksQuery.refetch(),
          behaviorSummaryQuery.refetch(),
        ]);
      }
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
          const hasRisk = Boolean(wId && riskStudentIds.has(wId));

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
                  {hasRisk ? <Pill label="关注" tone="accent" size="sm" /> : null}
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
    gap: 6,
  },
  viewChipCompact: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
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
