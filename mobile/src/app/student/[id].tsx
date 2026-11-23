import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';

import { useDashboardData, useStudentEventsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  Card,
  EmptyState,
  GildedShimmer,
  Pill,
  type PillTone,
  SegmentedControl,
  SkeletonCard,
  SymbolIcon,
} from '@/ui';
import { formatShortDate } from '@/utils/date';

type DossierTab = 'events' | 'trajectory' | 'parent';
const TRAIT_TONES: readonly PillTone[] = ['honey', 'mint', 'peach', 'berry', 'sakura'];

export default function StudentDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const studentId = typeof id === 'string' ? decodeURIComponent(id) : '';
  const { colors, fonts, isDark, radii, spacing, typography } = useTheme();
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
          {/* Hermes Gilded Dossier Hero Card */}
          <Animated.View
            entering={FadeInDown.springify().damping(18).stiffness(220)}
            style={[
              styles.heroCard,
              {
                backgroundColor: colors.surface,
                borderRadius: radii.lg,
                borderColor: colors.borderStrong,
              },
            ]}>
            <LinearGradient
              colors={
                isDark
                  ? ['#192136', '#171928', '#251E16']
                  : ['#FDFBF5', '#F8F0DF', '#EFE3C9']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={[styles.corner, styles.cornerTL, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerTR, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerBL, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerBR, { borderColor: colors.borderStrong }]} />
            </View>
            <GildedShimmer intervalMs={5200} />

            {/* Subtle pixel cross stars */}
            <View pointerEvents="none" style={styles.heroSparkles}>
              <Svg width={70} height={50} viewBox="0 0 70 50">
                <Rect x="50" y="10" width="3" height="9" fill={colors.accent} opacity={0.7} />
                <Rect x="47" y="13" width="9" height="3" fill={colors.accent} opacity={0.7} />
                <Rect x="34" y="28" width="4" height="4" fill={colors.teal} opacity={0.75} />
              </Svg>
            </View>

            <View style={styles.heroHeader}>
              <Avatar
                name={student.name}
                seed={student.student_id}
                size={68}
                interactive
              />
              <View style={styles.heroInfo}>
                <Text style={[typography.title1, { color: colors.text }]}>{student.name}</Text>
                <View style={styles.metaRow}>
                  <Pill label={student.class_name?.trim() || '未分班'} tone="honey" size="md" />
                  <Pill label={`档案 v${student.revision}`} tone="mint" size="md" />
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
                  const kindTone = ev.kind === 'interaction' ? 'peach' : 'mint';
                  const topic = ev.canonical_topic || ev.topic;
                  return (
                    <Card
                      key={ev.id}
                      padding="md"
                      enteringDelay={index * 45}
                      accentStripeColor={
                        ev.kind === 'interaction' ? colors.warning : colors.teal
                      }>
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.eventHeader}>
                          <Pill label={kindLabel} tone={kindTone} dot />
                          {topic ? <Pill label={topic} tone="honey" /> : null}
                          <View style={{ flex: 1 }} />
                          <Text
                            style={[
                              typography.caption1,
                              { color: colors.textDim, fontFamily: fonts.mono },
                            ]}>
                            {ev.observed_on ? formatShortDate(ev.observed_on) : ''}
                          </Text>
                        </View>
                        <Text style={[typography.body, { color: colors.text }]}>{ev.summary}</Text>
                        <View style={styles.eventFooter}>
                          <SymbolIcon name="clock" size={12} color={colors.textDim} />
                          <Text style={[typography.caption1, { color: colors.textDim, fontFamily: fonts.mono }]}>
                            v{ev.revision}
                            {ev.history_count > 0 ? ` · ${ev.history_count} 次修订` : ''}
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
                    accentStripeColor={colors.accent}>
                    <View style={{ gap: 6 }}>
                      <View style={styles.eventHeader}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.accent, fontFamily: fonts.mono, fontWeight: '700' },
                          ]}>
                          {item.date ? formatShortDate(item.date) : '记录'}
                        </Text>
                        {item.event ? <Pill label={item.event} tone="honey" /> : null}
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
                    accentStripeColor={colors.berry}>
                    <View style={{ gap: 6 }}>
                      {item.date ? (
                        <Text style={[typography.caption1, { color: colors.textDim, fontFamily: fonts.mono }]}>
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
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  corner: {
    position: 'absolute',
    width: 11,
    height: 11,
  },
  cornerTL: {
    top: 8,
    left: 8,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderTopLeftRadius: 3,
  },
  cornerTR: {
    top: 8,
    right: 8,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderTopRightRadius: 3,
  },
  cornerBL: {
    bottom: 8,
    left: 8,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    borderBottomLeftRadius: 3,
  },
  cornerBR: {
    bottom: 8,
    right: 8,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    borderBottomRightRadius: 3,
  },
  heroSparkles: {
    position: 'absolute',
    top: 10,
    right: 10,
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
