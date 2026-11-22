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
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type MobileStudent } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { useDashboardData } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  AmbientSkyBackdrop,
  Avatar,
  Card,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  IconButton,
  LargeTitleHeader,
  LargeTitleNavBar,
  Pill,
  type PillTone,
  SearchField,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useLargeTitleScroll,
} from '@/ui';

const TRAIT_TONES: readonly PillTone[] = ['sky', 'mint', 'berry', 'peach', 'honey', 'sakura'];

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function BouncyFilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors, motion, radii, typography } = useTheme();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={() => {
        triggerSelectionHaptic();
        onPress();
      }}
      onPressIn={() => {
        scale.set(withSpring(0.93, motion.springSnappy));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.springBouncy));
      }}
      style={[
        styles.filterChip,
        {
          borderRadius: radii.pill,
          backgroundColor: active ? colors.accent : colors.surface,
          borderColor: active ? colors.accent : colors.border,
          borderBottomColor: active ? colors.accentLip : colors.cardLip,
        },
        animatedStyle,
      ]}>
      <Text
        style={[
          typography.footnote,
          {
            color: active ? colors.accentContrast : colors.textMuted,
            fontWeight: '700',
          },
        ]}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}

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
  const { colors, spacing, typography } = useTheme();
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
        eyebrow={students.length > 0 ? `共 ${students.length} 位同学` : '学生名册'}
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
            { key: 'ALL', label: `全部 · ${students.length}` },
            ...classes.map((cls) => ({
              key: cls,
              label: `${cls} · ${classCounts.get(cls) ?? 0}`,
            })),
          ].map((chip) => (
            <BouncyFilterChip
              key={chip.key}
              label={chip.label}
              active={selectedClass === chip.key}
              onPress={() => setSelectedClass(chip.key)}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );

  const bottomPad = insets.bottom + (Platform.OS === 'ios' ? 98 : 80);

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <AmbientSkyBackdrop scrollY={scrollY} />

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
            tintColor={colors.accent}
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
              mood={search ? 'thinking' : 'sleepy'}
              title={search ? '没有找到这位同学' : '工作区暂无学生档案'}
              message={search ? '换个关键词或班级看看吧。' : '在桌面端导入班级名单后，这里会自动同步。'}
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
            <View style={{ marginBottom: 10 }}>
              <Card
                padding="md"
                onPress={() => {
                  triggerLightHaptic();
                  router.push(`/student/${encodeURIComponent(item.student_id)}`);
                }}>
                <View style={styles.studentRow}>
                  <Avatar name={item.name} seed={item.student_id} size={50} />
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
                          <Pill
                            key={`${trait}-${index}`}
                            label={trait}
                            tone={TRAIT_TONES[index % TRAIT_TONES.length]}
                          />
                        ))}
                      </View>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.chevronBadge,
                      { backgroundColor: colors.surfaceSoft },
                    ]}>
                    <SymbolIcon
                      name="chevron.right"
                      size={12}
                      color={colors.textDim}
                      weight="bold"
                    />
                  </View>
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
            accessibilityLabel="账户与工作区"
            variant="surface"
            size={38}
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
    paddingVertical: 3,
  },
  filterChip: {
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  studentMain: {
    flex: 1,
    gap: 4,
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
  chevronBadge: {
    width: 26,
    height: 26,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
