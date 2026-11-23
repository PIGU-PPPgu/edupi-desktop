import { useRouter } from 'expo-router';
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

import { type MobileStudent } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { useDashboardData } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  IconButton,
  LargeTitleHeader,
  LargeTitleNavBar,
  Pill,
  SearchField,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useLargeTitleScroll,
} from '@/ui';

function latestStudentSnippet(student: MobileStudent): string | null {
  const trajectory = Array.isArray(student.profile?.trajectory) ? student.profile.trajectory : [];
  for (let i = trajectory.length - 1; i >= 0; i -= 1) {
    const item = trajectory[i];
    if (typeof item?.note === 'string' && item.note.trim()) return item.note.trim();
    if (typeof item?.event === 'string' && item.event.trim()) return item.event.trim();
  }
  return null;
}

export default function ClassesScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scrollY, onScroll } = useLargeTitleScroll();

  const { query, students, classes } = useDashboardData();
  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [accountOpen, setAccountOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);

  const classCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const student of students) {
      const cls = student.class_name?.trim() || '未分班';
      map.set(cls, (map.get(cls) ?? 0) + 1);
    }
    return map;
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((student) => {
        const cls = student.class_name?.trim() || '未分班';
        if (selectedClass !== 'ALL' && cls !== selectedClass) return false;
        if (!q) return true;
        const name = typeof student.name === 'string' ? student.name : '';
        if (name.toLowerCase().includes(q)) return true;
        if (cls.toLowerCase().includes(q)) return true;
        const traits = Array.isArray(student.profile?.traits) ? student.profile.traits : [];
        return traits.some((trait) => typeof trait === 'string' && trait.toLowerCase().includes(q));
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-CN'));
  }, [search, selectedClass, students]);

  const listHeader = (
    <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
      <LargeTitleHeader
        title="班级"
        eyebrow={students.length > 0 ? `共 ${students.length} 名学生` : '学生名册'}
        scrollY={scrollY}
      />

      <SearchField
        value={search}
        onChangeText={setSearch}
        placeholder="搜索姓名、班级或特征"
      />

      {classes.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {[
            { key: 'ALL', label: `全部 ${students.length}` },
            ...classes.map((cls) => ({
              key: cls,
              label: `${cls} ${classCounts.get(cls) ?? 0}`,
            })),
          ].map((chip) => {
            const active = selectedClass === chip.key;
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
        data={query.isLoading ? [] : filteredStudents}
        keyExtractor={(item) => item.student_id}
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
            refreshing={query.isRefetching}
            onRefresh={() => {
              void query.refetch();
            }}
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
          query.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : (
            <EmptyState
              icon="person.2"
              title={search ? '没有匹配的学生' : '工作区暂无学生档案'}
              message={search ? '试试更换关键词或班级筛选。' : '在桌面端导入班级名单后，这里会自动同步。'}
              actionLabel={search ? '清除搜索' : undefined}
              onAction={search ? () => setSearch('') : undefined}
            />
          )
        }
        renderItem={({ item }) => {
          const rawTraits = Array.isArray(item.profile?.traits) ? item.profile.traits : [];
          const traits = rawTraits.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
          const snippet = latestStudentSnippet(item);
          const classLabel = item.class_name?.trim() || '未分班';
          const displayName = item.name?.trim() || '未命名学生';

          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                router.push(`/student/${encodeURIComponent(item.student_id)}`);
              }}
              style={({ pressed }) => [
                styles.studentItem,
                {
                  borderBottomColor: colors.separator,
                  backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                },
              ]}>
              <Avatar name={displayName} seed={item.student_id} size={38} />
              <View style={styles.studentMain}>
                <View style={styles.studentTop}>
                  <Text numberOfLines={1} style={[typography.body, { color: colors.text, fontWeight: '500' }]}>
                    {displayName}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>{classLabel}</Text>
                </View>
                {snippet ? (
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.textMuted }]}>
                    {snippet}
                  </Text>
                ) : null}
                {traits.length > 0 ? (
                  <View style={styles.traitsRow}>
                    {traits.slice(0, 3).map((trait, index) => (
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
        title="班级"
        scrollY={scrollY}
        right={
          <>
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
      <ClassGraphSheet
        visible={graphOpen}
        onClose={() => setGraphOpen(false)}
        initialClass={selectedClass}
      />
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
    alignItems: 'baseline',
    gap: 8,
  },
  traitsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
});
