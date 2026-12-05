import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type MobileStudent } from '@/api';
import { useDashboardData } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  usePaginatedList,
} from '@/ui';

interface SpaceInsightsSheetProps {
  visible: boolean;
  onClose: () => void;
}

interface ParsedStudentMetric {
  student: MobileStudent;
  mastery: number | null;
  submitRate: number | null;
  missingCount: number;
  traitsCount: number;
  latestNote: string | null;
}

function parseStudentMetric(student: MobileStudent): ParsedStudentMetric {
  const traj = Array.isArray(student.profile?.trajectory) ? student.profile.trajectory : [];
  const traits = Array.isArray(student.profile?.traits)
    ? student.profile.traits.filter((t) => typeof t === 'string' && t.trim())
    : [];

  let mastery: number | null = null;
  let submitRate: number | null = null;
  let missingCount = 0;
  let latestNote: string | null = null;

  for (let i = traj.length - 1; i >= 0; i -= 1) {
    const item = traj[i];
    if (typeof item?.score === 'number' && mastery === null) {
      mastery = item.score;
    }
    const note = typeof item?.note === 'string' ? item.note.trim() : '';
    if (note && !latestNote) latestNote = note;
    if (note) {
      const mMatch = /掌握度\s*([0-9]+(?:\.[0-9]+)?)/.exec(note);
      if (mMatch && mastery === null) mastery = Number.parseFloat(mMatch[1]);
      const rMatch = /作业提交率\s*([0-9]+(?:\.[0-9]+)?)%/.exec(note);
      if (rMatch && submitRate === null) submitRate = Number.parseFloat(rMatch[1]);
      const missMatch = /缺\s*([0-9]+)\s*次/.exec(note);
      if (missMatch && missingCount === 0) missingCount = Number.parseInt(missMatch[1], 10);
    }
  }

  return {
    student,
    mastery,
    submitRate,
    missingCount,
    traitsCount: traits.length,
    latestNote,
  };
}

export function SpaceInsightsSheet({ visible, onClose }: SpaceInsightsSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { students } = useDashboardData();
  const [view, setView] = useState<'attention' | 'top'>('attention');

  const summary = useMemo(() => {
    const metrics = students.map(parseStudentMetric);
    const withMastery = metrics.filter((m) => m.mastery !== null);
    const avgMastery =
      withMastery.length > 0
        ? withMastery.reduce((acc, m) => acc + (m.mastery ?? 0), 0) / withMastery.length
        : null;

    const withRate = metrics.filter((m) => m.submitRate !== null);
    const avgSubmit =
      withRate.length > 0
        ? withRate.reduce((acc, m) => acc + (m.submitRate ?? 0), 0) / withRate.length
        : null;

    const buckets = [
      { label: '85+', count: withMastery.filter((m) => (m.mastery ?? 0) >= 85).length },
      {
        label: '70-84',
        count: withMastery.filter((m) => (m.mastery ?? 0) >= 70 && (m.mastery ?? 0) < 85).length,
      },
      {
        label: '60-69',
        count: withMastery.filter((m) => (m.mastery ?? 0) >= 60 && (m.mastery ?? 0) < 70).length,
      },
      { label: '<60', count: withMastery.filter((m) => (m.mastery ?? 0) < 60).length },
    ];
    const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

    const attention = [...metrics]
      .filter((m) => (m.mastery !== null && m.mastery < 65) || m.missingCount >= 2 || m.traitsCount > 0)
      .sort((a, b) => {
        const ma = a.mastery ?? 999;
        const mb = b.mastery ?? 999;
        if (ma !== mb) return ma - mb;
        return b.missingCount - a.missingCount;
      })
      .slice(0, 12);

    const top = [...withMastery]
      .sort((a, b) => (b.mastery ?? 0) - (a.mastery ?? 0))
      .slice(0, 12);

    return {
      total: students.length,
      avgMastery,
      avgSubmit,
      needAttentionCount: metrics.filter((m) => (m.mastery ?? 100) < 60 || m.missingCount >= 3).length,
      buckets,
      maxBucket,
      attention,
      top,
    };
  }, [students]);

  const list = view === 'attention' ? summary.attention : summary.top;
  const paginatedList = usePaginatedList(list, { initialSize: 6, pageSize: 6, resetKey: view });

  return (
    <Sheet visible={visible} title="班级洞察与成长对比" onClose={onClose}>
      {students.length === 0 ? (
        <EmptyState icon="chart.bar.xaxis" title="暂无学生学情数据" />
      ) : (
        <View style={{ gap: spacing.lg }}>
          {/* Editorial KPI Strip */}
          <View
            style={[
              styles.kpiBar,
              { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
            ]}>
            <View style={styles.kpiCell}>
              <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                {summary.avgMastery !== null ? summary.avgMastery.toFixed(1) : '—'}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>平均掌握度</Text>
            </View>
            <View style={[styles.kpiDiv, { backgroundColor: colors.separator }]} />
            <View style={styles.kpiCell}>
              <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                {summary.avgSubmit !== null ? `${Math.round(summary.avgSubmit)}%` : '—'}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>作业提交率</Text>
            </View>
            <View style={[styles.kpiDiv, { backgroundColor: colors.separator }]} />
            <View style={styles.kpiCell}>
              <Text
                style={[
                  typography.title2,
                  {
                    color: summary.needAttentionCount > 0 ? colors.accent : colors.text,
                    fontWeight: '700',
                  },
                ]}>
                {summary.needAttentionCount}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>重点跟进</Text>
            </View>
          </View>

          {/* Clean Distribution Histogram */}
          <Card>
            <View style={{ gap: 10 }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                掌握度分布（共 {summary.total} 人）
              </Text>
              <View style={styles.barsWrap}>
                {summary.buckets.map((bucket) => {
                  const pct = Math.max(8, Math.round((bucket.count / summary.maxBucket) * 100));
                  const isLow = bucket.label === '<60';
                  return (
                    <View key={bucket.label} style={styles.barRow}>
                      <Text style={[typography.caption1, styles.barLabel, { color: colors.textMuted }]}>
                        {bucket.label}
                      </Text>
                      <View style={[styles.barTrack, { backgroundColor: colors.surfaceSoft }]}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              width: `${bucket.count === 0 ? 0 : pct}%`,
                              backgroundColor: isLow ? colors.accent : colors.text,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[typography.caption1, styles.barValue, { color: colors.text }]}>
                        {bucket.count}人
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          </Card>

          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: 'attention', label: '重点关注', badge: summary.attention.length },
              { value: 'top', label: '掌握领先', badge: summary.top.length },
            ]}
          />

          <View>
            {paginatedList.visibleItems.map((m) => (
              <Pressable
                key={m.student.student_id}
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  onClose();
                  router.push(`/student/${encodeURIComponent(m.student.student_id)}`);
                }}
                style={({ pressed }) => [
                  styles.studentRow,
                  {
                    borderBottomColor: colors.separator,
                    backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                  },
                ]}>
                <Avatar name={m.student.name} seed={m.student.student_id} size={34} />
                <View style={styles.studentMain}>
                  <View style={styles.studentTop}>
                    <Text style={[typography.body, { color: colors.text, fontWeight: '500' }]}>
                      {m.student.name}
                    </Text>
                    {m.mastery !== null ? (
                      <Pill
                        label={`掌握 ${m.mastery.toFixed(1)}`}
                        tone={m.mastery < 60 ? 'accent' : 'neutral'}
                      />
                    ) : null}
                    {m.missingCount > 0 ? (
                      <Pill label={`缺交 ${m.missingCount} 次`} tone="neutral" />
                    ) : null}
                  </View>
                  {m.latestNote ? (
                    <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
                      {m.latestNote}
                    </Text>
                  ) : null}
                </View>
                <SymbolIcon name="chevron.right" size={11} color={colors.textDim} />
              </Pressable>
            ))}
            <ListFoldFooter
              visibleCount={paginatedList.visibleCount}
              totalCount={paginatedList.totalCount}
              initialSize={paginatedList.initialSize}
              nextStep={paginatedList.nextStep}
              hasMore={paginatedList.hasMore}
              canCollapse={paginatedList.canCollapse}
              currentPage={paginatedList.currentPage}
              totalPages={paginatedList.totalPages}
              unitLabel="名学生"
              onLoadMore={paginatedList.loadMore}
              onCollapse={paginatedList.collapse}
            />
          </View>

          <Button
            title="AI 深度学情诊断与分层辅导建议"
            icon="sparkles"
            onPress={() => {
              onClose();
              router.push({
                pathname: '/chat',
                params: {
                  prompt:
                    '请结合当前班级掌握度分布、作业缺交情况与带特征标签的学生档案，生成一份分层辅导与重点跟进清单。',
                },
              } as unknown as Href);
            }}
            fullWidth
            size="lg"
          />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  kpiBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  kpiDiv: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  barsWrap: {
    gap: 8,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  barLabel: {
    width: 44,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  barValue: {
    width: 38,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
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
    flexWrap: 'wrap',
    gap: 6,
  },
});
