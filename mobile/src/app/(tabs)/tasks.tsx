import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { type MobileTask, type TaskStage } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { useDashboardData } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerSelectionHaptic,
  useToast,
} from '@/ui';
import { formatShortDate } from '@/utils/date';

type FilterStage = 'all' | TaskStage;

const STAGE_TABS: readonly { key: FilterStage; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'review', label: '待确认' },
  { key: 'progress', label: '进行中' },
  { key: 'todo', label: '待开始' },
  { key: 'done', label: '已完成' },
];

const STAGE_META: Record<
  TaskStage,
  { label: string; tone: 'neutral' | 'accent' }
> = {
  todo: { label: '待开始', tone: 'neutral' },
  progress: { label: '进行中', tone: 'neutral' },
  review: { label: '待确认', tone: 'accent' },
  done: { label: '已完成', tone: 'neutral' },
};

function stageMeta(stage: string) {
  return STAGE_META[(stage as TaskStage) in STAGE_META ? (stage as TaskStage) : 'todo'];
}

export default function TasksScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { query, tasks } = useDashboardData();

  const [filter, setFilter] = useState<FilterStage>('all');
  const [selectedTask, setSelectedTask] = useState<MobileTask | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const stageCounts = useMemo(() => {
    const map: Record<FilterStage, number> = {
      all: tasks.length,
      todo: 0,
      progress: 0,
      review: 0,
      done: 0,
    };
    for (const task of tasks) {
      const key = (task.stage as TaskStage) in map ? (task.stage as TaskStage) : 'todo';
      map[key] += 1;
    }
    return map;
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'all') return tasks;
    return tasks.filter((task) => task.stage === filter);
  }, [filter, tasks]);

  return (
    <Screen
      title="任务"
      eyebrow={`共 ${tasks.length} 项任务`}
      background="plain"
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
      }}
      headerRight={
        <>
          <IconButton
            icon="plus"
            accessibilityLabel="新建任务"
            variant="accent"
            size={30}
            onPress={() => showToast('任务新建与状态流转将在下一步接入', 'info')}
          />
          <IconButton
            icon="ellipsis"
            accessibilityLabel="账户与设置"
            variant="ghost"
            size={34}
            onPress={() => setAccountOpen(true)}
          />
        </>
      }>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}>
        {STAGE_TABS.map((tab) => {
          const active = filter === tab.key;
          const count = stageCounts[tab.key];
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                triggerSelectionHaptic();
                setFilter(tab.key);
              }}
              style={[
                styles.filterTab,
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
                {tab.label}
                {count > 0 ? ` ${count}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {query.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : visibleTasks.length > 0 ? (
        <GroupedList variant="flat">
          {visibleTasks.map((task) => {
            const meta = stageMeta(task.stage);
            const isDone = task.stage === 'done';
            const subtitle = [
              task.due_date ? `${formatShortDate(task.due_date)} 截止` : null,
              task.note,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <Row
                key={task.task_id}
                title={task.title}
                subtitle={subtitle || undefined}
                subtitleLines={1}
                leading={
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderColor: isDone
                          ? colors.text
                          : task.stage === 'review'
                            ? colors.accent
                            : task.stage === 'progress'
                              ? colors.text
                              : colors.borderStrong,
                        backgroundColor: isDone ? colors.text : 'transparent',
                      },
                    ]}>
                    {isDone ? (
                      <SymbolIcon name="checkmark" size={10} color={colors.canvas} weight="bold" />
                    ) : task.stage === 'review' || task.stage === 'progress' ? (
                      <View
                        style={[
                          styles.checkboxDot,
                          {
                            backgroundColor:
                              task.stage === 'review' ? colors.accent : colors.text,
                          },
                        ]}
                      />
                    ) : null}
                  </View>
                }
                trailing={<Pill label={meta.label} tone={meta.tone} />}
                onPress={() => setSelectedTask(task)}
                swipeActionLabel="详情"
                onSwipeAction={() => setSelectedTask(task)}
              />
            );
          })}
        </GroupedList>
      ) : (
        <EmptyState icon="checkmark.square" title="当前筛选下暂无任务" />
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      <Sheet
        visible={Boolean(selectedTask)}
        title="任务详情"
        onClose={() => setSelectedTask(null)}>
        {selectedTask ? (() => {
          const meta = stageMeta(selectedTask.stage);
          return (
            <View style={{ gap: spacing.md }}>
              <Card>
                <View style={{ gap: spacing.xs }}>
                  <Pill label={meta.label} tone={meta.tone} dot />
                  <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                    {selectedTask.title}
                  </Text>
                  {selectedTask.note ? (
                    <Text style={[typography.body, { color: colors.textMuted }]}>
                      {selectedTask.note}
                    </Text>
                  ) : null}
                </View>
              </Card>
              <GroupedList variant="flat">
                <Row
                  title="截止日期"
                  value={selectedTask.due_date ? formatShortDate(selectedTask.due_date) : '未设置'}
                  icon="calendar"
                />
                <Row title="状态" value={meta.label} icon="flag" />
                <Row title="版本" value={`v${selectedTask.revision}`} icon="number" />
              </GroupedList>
            </View>
          );
        })() : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    gap: 4,
  },
  filterTab: {
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
