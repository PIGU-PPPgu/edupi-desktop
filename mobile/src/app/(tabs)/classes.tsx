import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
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
import { useDashboardData } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  Card,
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
  const trajectory = student.profile?.trajectory ?? [];
  for (let i = trajectory.length - 1; i >= 0; i -= 1) {
    const item = trajectory[i];
    if (item?.note?.trim()) return item.note.trim();
    if (item?.event?.trim()) return item.event.trim();
  }
  return null;
}

export default function ClassesScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scrollY } = useLargeTitleScroll();

  const { query, students, classes } = useDashboardData();
  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [accountOpen, setAccountOpen] = useState(false);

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
        if (student.name.toLowerCase().includes(q)) return true;
        if (cls.toLowerCase().includes(q)) return true;
        return (student.profile?.traits ?? []).some((trait) =>
          trait.toLowerCase().includes(q),
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }, [search, selectedClass, students]);

  const listHeader = (
    <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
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
            { key: 'ALL', label: `全部 (${students.length})` },
            ...classes.map((cls) => ({
              key: cls,
              label: `${cls} (${classCounts.get(cls) ?? 0})`,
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
                    backgroundColor: active ? colors.actionBg : colors.surface,
                    borderColor: active ? colors.actionBg : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    typography.footnote,
                    {
                      color: active ? colors.actionContrast : colors.textMuted,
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
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <FlashList
        data={query.isLoading ? [] : filteredStudents}
        keyExtractor={(item) => item.student_id}
        onScroll={(event) => {
          scrollY.set(event.nativeEvent.contentOffset.y);
        }}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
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
          const traits = (item.profile?.traits ?? []).filter((t) => t.trim().length > 0);
          const snippet = latestStudentSnippet(item);
          const classLabel = item.class_name?.trim() || '未分班';

          return (
            <View style={{ marginBottom: spacing.xs }}>
              <Card
                padding="md"
                onPress={() => {
                  triggerLightHaptic();
                  router.push(`/student/${encodeURIComponent(item.student_id)}`);
                }}>
                <View style={styles.studentRow}>
                  <Avatar name={item.name} seed={item.student_id} size={42} />
                  <View style={styles.studentMain}>
                    <View style={styles.studentTop}>
                      <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
                        {item.name}
                      </Text>
                      <Pill label={classLabel} tone="neutral" />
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
                  <SymbolIcon
                    name="chevron.right"
                    size={12}
                    color={colors.textDim}
                    weight="semibold"
                  />
                </View>
              </Card>
            </View>
          );
        }}
      />

      <LargeTitleNavBar
        title="班级"
        scrollY={scrollY}
        right={
          <IconButton
            icon="person.crop.circle"
            accessibilityLabel="账户与设置"
            variant="surface"
            size={36}
            onPress={() => setAccountOpen(true)}
          />
        }
      />

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
