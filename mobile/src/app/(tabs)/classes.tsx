import { useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useMemo, useState } from 'react';
import {
  Animated as RNAnimated,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSheet } from '@/components/AccountSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhHomeworkSheet } from '@/components/WslhHomeworkSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import {
  WslhGradeAnalysisSheet,
  WslhSeatingSheet,
} from '@/components/WslhSeatingAndGradesSheets';
import { WslhStudentManageSheet } from '@/components/WslhStudentManageSheet';
import { useUnifiedStudents } from '@/state/unifiedStudents';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Avatar,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  IconButton,
  LargeTitleNavBar,
  Pill,
  SearchField,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useLargeTitleScroll,
} from '@/ui';

export default function ClassesScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scrollY, onScroll } = useLargeTitleScroll();

  const wslh = useWslhSession();
  const {
    rows: unifiedRows,
    classes,
    isWslhPrimary,
    isLoading,
    isRefetching,
    refetch,
  } = useUnifiedStudents();

  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [accountOpen, setAccountOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);

  // Top 6 + Tier 1 native homeroom action sheets
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [seatingOpen, setSeatingOpen] = useState(false);
  const [gradesOpen, setGradesOpen] = useState(false);
  const [addStudentOpen, setAddStudentOpen] = useState(false);

  const nextSuggestedNo = useMemo(() => {
    let maxNo = 0;
    for (const row of unifiedRows) {
      if (typeof row.no === 'number' && row.no > maxNo) maxNo = row.no;
    }
    return maxNo + 1;
  }, [unifiedRows]);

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

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedRows.filter((row) => {
      const cls = row.className || '未分班';
      if (effectiveSelectedClass !== 'ALL' && cls !== effectiveSelectedClass) return false;
      if (!q) return true;
      if (row.name.toLowerCase().includes(q)) return true;
      if (cls.toLowerCase().includes(q)) return true;
      if (row.studentNo && row.studentNo.toLowerCase().includes(q)) return true;
      if (typeof row.no === 'number' && String(row.no) === q) return true;
      return row.tags.some((tag) => tag.toLowerCase().includes(q));
    });
  }, [effectiveSelectedClass, search, unifiedRows]);

  const eyebrowText = isWslhPrimary
    ? `${wslh.activeClassName || '当前班级'} · 共 ${unifiedRows.length} 名学生（万事留痕主名单）`
    : unifiedRows.length > 0
      ? `共 ${unifiedRows.length} 名学生`
      : '学生名册';

  const listHeader = (
    <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
      <Text
        numberOfLines={1}
        style={[typography.footnote, { color: colors.textMuted, paddingHorizontal: 4 }]}>
        {eyebrowText}
      </Text>

      <SearchField
        value={search}
        onChangeText={setSearch}
        placeholder={isWslhPrimary ? '搜索姓名、学号或特征标签' : '搜索姓名、班级或特征'}
      />

      {wslh.linked ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.actionStrip}>
          {(
            [
              {
                key: 'attendance',
                label: '考勤点名',
                icon: 'checkmark.circle' as SFSymbol,
                accent: true,
                onPress: () => setAttendanceOpen(true),
              },
              {
                key: 'behavior',
                label: '行为积分',
                icon: 'star.circle' as SFSymbol,
                accent: false,
                onPress: () => setBehaviorOpen(true),
              },
              {
                key: 'homework',
                label: '作业登记',
                icon: 'doc.text.magnifyingglass' as SFSymbol,
                accent: false,
                onPress: () => setHomeworkOpen(true),
              },
              {
                key: 'seating',
                label: '座位表',
                icon: 'rectangle.grid.3x2' as SFSymbol,
                accent: false,
                onPress: () => setSeatingOpen(true),
              },
              {
                key: 'grades',
                label: '成绩分析',
                icon: 'chart.bar.xaxis' as SFSymbol,
                accent: false,
                onPress: () => setGradesOpen(true),
              },
              {
                key: 'note',
                label: '随手留痕',
                icon: 'mic.badge.plus' as SFSymbol,
                accent: false,
                onPress: () => setQuickNoteOpen(true),
              },
              {
                key: 'add-student',
                label: '新增学生',
                icon: 'person.badge.plus' as SFSymbol,
                accent: false,
                onPress: () => setAddStudentOpen(true),
              },
              ...(wslh.classes.length > 1
                ? [
                    {
                      key: 'switch-class',
                      label: '切换班级',
                      icon: 'arrow.left.arrow.right' as SFSymbol,
                      accent: false,
                      onPress: () => setWslhConnectOpen(true),
                    },
                  ]
                : []),
            ]
          ).map((act) => (
            <Pressable
              key={act.key}
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                act.onPress();
              }}
              style={({ pressed }) => [
                styles.actionPill,
                {
                  borderRadius: radii.pill,
                  backgroundColor: act.accent ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: act.accent ? colors.accent : colors.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}>
              <SymbolIcon
                name={act.icon}
                size={13}
                color={act.accent ? colors.accent : colors.text}
              />
              <Text
                style={[
                  typography.footnote,
                  {
                    color: act.accent ? colors.accent : colors.text,
                    fontWeight: '600',
                  },
                ]}>
                {act.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {!isWslhPrimary && classes.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {[
            { key: 'ALL', label: `全部 ${unifiedRows.length}` },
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
                    backgroundColor: active ? colors.text : 'transparent',
                  },
                ]}>
                <Text
                  style={[
                    typography.footnote,
                    {
                      color: active ? colors.canvas : colors.textMuted,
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

  const bottomPad = insets.bottom + (Platform.OS === 'ios' ? 92 : 76);

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <RNAnimated.FlatList
        data={isLoading ? [] : filteredStudents}
        keyExtractor={(item) => item.routeId}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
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
              title={search ? '没有匹配的学生' : '当前班级暂无学生名单'}
              message={
                search
                  ? '试试更换关键词或清除筛选。'
                  : isWslhPrimary
                    ? '可在万事留痕小程序或导入中心录入名单后下拉刷新。'
                    : '在桌面端导入班级名单，或在「积累」中绑定万事留痕后会自动同步。'
              }
              actionLabel={search ? '清除搜索' : undefined}
              onAction={search ? () => setSearch('') : undefined}
            />
          )
        }
        renderItem={({ item }) => {
          const seatOrNo =
            typeof item.no === 'number' && item.no > 0
              ? `#${item.no}`
              : item.className || '未分班';

          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                router.push(`/student/${encodeURIComponent(item.routeId)}`);
              }}
              style={({ pressed }) => [
                styles.studentItem,
                {
                  borderBottomColor: colors.separator,
                  backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                },
              ]}>
              <Avatar name={item.name} seed={item.routeId} size={38} />
              <View style={styles.studentMain}>
                <View style={styles.studentTop}>
                  <Text
                    numberOfLines={1}
                    style={[typography.body, { color: colors.text, fontWeight: '500' }]}>
                    {item.name}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>{seatOrNo}</Text>
                  {item.source === 'unified' ? <Pill label="已关联学情" tone="accent" /> : null}
                </View>
                {item.snippet ? (
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.textMuted }]}>
                    {item.snippet}
                  </Text>
                ) : null}
                {item.tags.length > 0 ? (
                  <View style={styles.traitsRow}>
                    {item.tags.slice(0, 3).map((trait, index) => (
                      <Pill key={`${trait}-${index}`} label={trait} tone="neutral" />
                    ))}
                  </View>
                ) : null}
              </View>
              <SymbolIcon name="chevron.right" size={11} color={colors.textDim} weight="medium" />
            </Pressable>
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
                size={30}
                onPress={() => setAddStudentOpen(true)}
              />
            ) : null}
            <IconButton
              icon="point.3.connected.trianglepath.dotted"
              accessibilityLabel="班级关系图谱"
              variant="surface"
              size={30}
              onPress={() => setGraphOpen(true)}
            />
            <IconButton
              icon="square.grid.2x2"
              accessibilityLabel="班级方案"
              variant="ghost"
              size={32}
              onPress={() => setClassroomOpen(true)}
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
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />

      {wslh.linked ? (
        <>
          <WslhAttendanceSheet visible={attendanceOpen} onClose={() => setAttendanceOpen(false)} />
          <WslhBehaviorSheet visible={behaviorOpen} onClose={() => setBehaviorOpen(false)} />
          <WslhHomeworkSheet visible={homeworkOpen} onClose={() => setHomeworkOpen(false)} />
          <WslhQuickNoteSheet visible={quickNoteOpen} onClose={() => setQuickNoteOpen(false)} />
          <WslhSeatingSheet visible={seatingOpen} onClose={() => setSeatingOpen(false)} />
          <WslhGradeAnalysisSheet visible={gradesOpen} onClose={() => setGradesOpen(false)} />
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
  actionStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterRow: {
    gap: 4,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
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
    gap: 8,
  },
  traitsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
});
