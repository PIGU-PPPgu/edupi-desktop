import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useDashboardData, useStudentEventsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  Card,
  EmptyState,
  Pill,
  type PillTone,
  SegmentedControl,
  SkeletonCard,
  SymbolIcon,
} from '@/ui';
import { formatShortDate } from '@/utils/date';

type DossierTab = 'events' | 'trajectory' | 'parent';
const TRAIT_TONES: readonly PillTone[] = ['sky', 'mint', 'berry', 'peach', 'honey', 'sakura'];

export default function StudentDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const studentId = typeof id === 'string' ? decodeURIComponent(id) : '';
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  const { query: dashboardQuery, students } = useDashboardData();
  const eventsQuery = useStudentEventsQuery(studentId);
  const [section, setSection] = useState<DossierTab>('events');
  const [scrolledHeader, setScrolledHeader] = useState(false);

  const student = useMemo(
    () => students.find((item) => item.student_id === studentId) ?? null,
    [studentId, students],
  );

  useEffect(() => {
    navigation.setOptions({
      headerTitle: scrolledHeader && student ? student.name : '',
    });
  }, [navigation, scrolledHeader, student]);

  const traits = useMemo(
    () => (student?.profile?.traits ?? []).filter((trait) => trait.trim().length > 0),
    [student],
  );

  const trajectory = useMemo(() => {
    const items = [...(student?.profile?.trajectory ?? [])];
    return items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [student]);

  const parentNotes = useMemo(() => {
    const items = [...(student?.profile?.parent_notes ?? [])];
    return items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [student]);

  const events = eventsQuery.data?.records ?? [];
  const isRefreshing = dashboardQuery.isRefetching || eventsQuery.isRefetching;

  const handleRefresh = () => {
    void dashboardQuery.refetch();
    void eventsQuery.refetch();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.canvas }}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(event) => {
        const passed = event.nativeEvent.contentOffset.y > 76;
        if (passed !== scrolledHeader) {
          setScrolledHeader(passed);
        }
      }}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          tintColor={colors.accent}
          progressViewOffset={insets.top + 48}
        />
      }
      contentContainerStyle={{
        paddingTop: insets.top + 56,
        paddingHorizontal: spacing.md,
        paddingBottom: insets.bottom + spacing.xl,
        gap: spacing.lg,
      }}>
      {student ? (
        <>
          {/* Collectible Storybook Hero Card with Interactive Boopable Kawaii Avatar */}
          <Animated.View
            entering={FadeInDown.springify().damping(16).stiffness(210)}
            style={[
              styles.heroCard,
              {
                backgroundColor: colors.surface,
                borderRadius: radii.xl,
                borderColor: colors.candy.berry.border,
                borderBottomColor: colors.candy.berry.lip,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <LinearGradient
              colors={
                isDark
                  ? ['#2B2654', '#211F3B']
                  : ['#F2ECFF', '#FFF5E8']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {/* Decorative floating sparkles */}
            <View pointerEvents="none" style={styles.heroSparkles}>
              <Svg width={90} height={60} viewBox="0 0 90 60">
                <Path
                  d="M68 10 L70.4 16.6 L77 19 L70.4 21.4 L68 28 L65.6 21.4 L59 19 L65.6 16.6 Z"
                  fill={isDark ? '#FFE48F' : '#FFC845'}
                  opacity={0.75}
                />
                <Path
                  d="M42 32 L43.4 35.6 L47 37 L43.4 38.4 L42 42 L40.6 38.4 L37 37 L40.6 35.6 Z"
                  fill={isDark ? '#FFA6C5' : '#FF7DA8'}
                  opacity={0.65}
                />
              </Svg>
            </View>

            <View style={styles.heroHeader}>
              <Avatar
                name={student.name}
                seed={student.student_id}
                size={72}
                interactive
              />
              <View style={styles.heroInfo}>
                <Text style={[typography.title1, { color: colors.text }]}>{student.name}</Text>
                <View style={styles.metaRow}>
                  <Pill label={student.class_name?.trim() || '未分班'} tone="sky" size="md" />
                  <Pill label={`档案 v${student.revision}`} tone="berry" size="md" />
                </View>
              </View>
            </View>

            {traits.length > 0 ? (
              <View style={styles.traitsWrap}>
                {traits.map((trait, index) => (
                  <Pill
                    key={`${trait}-${index}`}
                    label={trait}
                    tone={TRAIT_TONES[index % TRAIT_TONES.length]}
                    size="md"
                  />
                ))}
              </View>
            ) : null}
          </Animated.View>

          <SegmentedControl
            value={section}
            onChange={setSection}
            options={[
              { value: 'events', label: '观察记录', badge: events.length },
              { value: 'trajectory', label: '成长轨迹', badge: trajectory.length },
              { value: 'parent', label: '家校备注', badge: parentNotes.length },
            ]}
          />

          {section === 'events' ? (
            eventsQuery.isLoading ? (
              <View style={{ gap: spacing.sm }}>
                <SkeletonCard lines={2} />
                <SkeletonCard lines={2} />
              </View>
            ) : eventsQuery.error ? (
              <EmptyState
                mood="dizzy"
                title="无法读取观察记录"
                message={
                  eventsQuery.error instanceof Error
                    ? eventsQuery.error.message
                    : '请稍后下拉重试。'
                }
                actionLabel="重试"
                onAction={() => {
                  void eventsQuery.refetch();
                }}
              />
            ) : events.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {events.map((ev, index) => {
                  const kindLabel = ev.kind === 'interaction' ? '互动观察' : '学情记录';
                  const kindTone = ev.kind === 'interaction' ? 'peach' : 'sky';
                  const topic = ev.canonical_topic || ev.topic;
                  return (
                    <Card
                      key={ev.id}
                      padding="md"
                      enteringDelay={index * 45}
                      accentStripeColor={
                        ev.kind === 'interaction' ? colors.coral : colors.accent
                      }>
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.eventHeader}>
                          <Pill label={kindLabel} tone={kindTone} dot />
                          {topic ? <Pill label={topic} tone="berry" /> : null}
                          <View style={{ flex: 1 }} />
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            {ev.observed_on ? formatShortDate(ev.observed_on) : ''}
                          </Text>
                        </View>
                        <Text style={[typography.body, { color: colors.text }]}>{ev.summary}</Text>
                        <View style={styles.eventFooter}>
                          <SymbolIcon name="clock" size={12} color={colors.textDim} />
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            修订 v{ev.revision}
                            {ev.history_count > 0 ? ` · ${ev.history_count} 次历史` : ''}
                          </Text>
                        </View>
                      </View>
                    </Card>
                  );
                })}
              </View>
            ) : (
              <EmptyState mood="sleepy" title="暂无观察记录" />
            )
          ) : null}

          {section === 'trajectory' ? (
            trajectory.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {trajectory.map((item, idx) => (
                  <Card
                    key={`${item.date || 't'}-${idx}`}
                    padding="md"
                    enteringDelay={idx * 45}
                    accentStripeColor={colors.mint}>
                    <View style={{ gap: 6 }}>
                      <View style={styles.eventHeader}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                          {item.date ? formatShortDate(item.date) : '记录'}
                        </Text>
                        {item.event ? <Pill label={item.event} tone="sky" /> : null}
                        <View style={{ flex: 1 }} />
                        {typeof item.score === 'number' ? (
                          <Pill label={`${item.score} 分`} tone="mint" />
                        ) : null}
                      </View>
                      {item.note ? (
                        <Text style={[typography.body, { color: colors.text }]}>{item.note}</Text>
                      ) : null}
                    </View>
                  </Card>
                ))}
              </View>
            ) : (
              <EmptyState mood="happy" title="暂无成长轨迹" />
            )
          ) : null}

          {section === 'parent' ? (
            parentNotes.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {parentNotes.map((item, idx) => (
                  <Card
                    key={`${item.date || 'p'}-${idx}`}
                    padding="md"
                    enteringDelay={idx * 45}
                    accentStripeColor={colors.sakura}>
                    <View style={{ gap: 6 }}>
                      {item.date ? (
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          {formatShortDate(item.date)}
                        </Text>
                      ) : null}
                      <Text style={[typography.body, { color: colors.text }]}>
                        {item.note || '—'}
                      </Text>
                    </View>
                  </Card>
                ))}
              </View>
            ) : (
              <EmptyState mood="waving" title="暂无家校备注" />
            )
          ) : null}
        </>
      ) : dashboardQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : (
        <EmptyState mood="thinking" title="未找到该学生档案" />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    padding: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  heroSparkles: {
    position: 'absolute',
    top: 8,
    right: 8,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  heroInfo: {
    flex: 1,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  traitsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  eventHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  eventFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
});
