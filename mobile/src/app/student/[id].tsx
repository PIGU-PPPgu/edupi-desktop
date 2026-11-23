import { useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDashboardData, useStudentEventsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  EmptyState,
  Pill,
  SegmentedControl,
  SkeletonCard,
  SymbolIcon,
} from '@/ui';
import { formatShortDate } from '@/utils/date';

type DossierTab = 'events' | 'trajectory' | 'parent';

export default function StudentDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const studentId = typeof id === 'string' ? decodeURIComponent(id) : '';
  const { colors, spacing, typography } = useTheme();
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
      style={{ flex: 1, backgroundColor: colors.canvasPlain }}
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
          tintColor={colors.textMuted}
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
          {/* Pure Notion Document Page Header */}
          <View style={[styles.pageHeader, { borderBottomColor: colors.separator }]}>
            <View style={styles.heroHeader}>
              <Avatar name={student.name} seed={student.student_id} size={52} />
              <View style={styles.heroInfo}>
                <Text style={[typography.title1, { color: colors.text }]}>{student.name}</Text>
                <View style={styles.metaRow}>
                  <Pill label={student.class_name?.trim() || '未分班'} tone="neutral" />
                  <Pill label={`档案 v${student.revision}`} tone="neutral" />
                </View>
              </View>
            </View>

            {traits.length > 0 ? (
              <View style={styles.traitsWrap}>
                {traits.map((trait, index) => (
                  <Pill key={`${trait}-${index}`} label={trait} tone="neutral" />
                ))}
              </View>
            ) : null}
          </View>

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
                icon="exclamationmark.triangle"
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
              <View>
                {events.map((ev) => {
                  const kindLabel = ev.kind === 'interaction' ? '互动观察' : '学情记录';
                  const kindTone = ev.kind === 'interaction' ? 'accent' : 'neutral';
                  const topic = ev.canonical_topic || ev.topic;
                  return (
                    <View
                      key={ev.id}
                      style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                      <View style={styles.eventHeader}>
                        <Pill label={kindLabel} tone={kindTone} />
                        {topic ? <Pill label={topic} tone="neutral" /> : null}
                        <View style={{ flex: 1 }} />
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          {ev.observed_on ? formatShortDate(ev.observed_on) : ''}
                        </Text>
                      </View>
                      <Text style={[typography.body, { color: colors.text }]}>{ev.summary}</Text>
                      <View style={styles.eventFooter}>
                        <SymbolIcon name="clock" size={11} color={colors.textDim} />
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          修订 v{ev.revision}
                          {ev.history_count > 0 ? ` · ${ev.history_count} 次历史` : ''}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <EmptyState icon="note.text" title="暂无观察记录" />
            )
          ) : null}

          {section === 'trajectory' ? (
            trajectory.length > 0 ? (
              <View>
                {trajectory.map((item, idx) => (
                  <View
                    key={`${item.date || 't'}-${idx}`}
                    style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                    <View style={styles.eventHeader}>
                      <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                        {item.date ? formatShortDate(item.date) : '记录'}
                      </Text>
                      {item.event ? <Pill label={item.event} tone="neutral" /> : null}
                      <View style={{ flex: 1 }} />
                      {typeof item.score === 'number' ? (
                        <Pill label={`${item.score} 分`} tone="neutral" />
                      ) : null}
                    </View>
                    {item.note ? (
                      <Text style={[typography.body, { color: colors.text }]}>{item.note}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : (
              <EmptyState icon="chart.line.uptrend.xyaxis" title="暂无成长轨迹" />
            )
          ) : null}

          {section === 'parent' ? (
            parentNotes.length > 0 ? (
              <View>
                {parentNotes.map((item, idx) => (
                  <View
                    key={`${item.date || 'p'}-${idx}`}
                    style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                    {item.date ? (
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        {formatShortDate(item.date)}
                      </Text>
                    ) : null}
                    <Text style={[typography.body, { color: colors.text }]}>
                      {item.note || '—'}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <EmptyState icon="person.2.wave.2" title="暂无家校备注" />
            )
          ) : null}
        </>
      ) : dashboardQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : (
        <EmptyState icon="person.crop.circle.badge.questionmark" title="未找到该学生档案" />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pageHeader: {
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroInfo: {
    flex: 1,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  traitsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  entryBlock: {
    paddingVertical: 14,
    gap: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    marginTop: 1,
  },
});
