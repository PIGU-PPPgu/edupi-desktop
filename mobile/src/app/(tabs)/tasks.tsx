import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { type ArtifactRecord, type MobileTask, type TaskStage } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import {
  nextStageActionLabel,
  nextTaskStage,
  TaskDetailSheet,
} from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import {
  useArtifactsQuery,
  useDashboardData,
  useMoveTaskStageMutation,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  MarkdownText,
  Pill,
  Row,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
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

const STAGE_META: Record<TaskStage, { label: string; tone: 'neutral' | 'accent' }> = {
  todo: { label: '待开始', tone: 'neutral' },
  progress: { label: '进行中', tone: 'neutral' },
  review: { label: '待确认', tone: 'accent' },
  done: { label: '已完成', tone: 'neutral' },
};

function stageMeta(stage: string) {
  return STAGE_META[(stage as TaskStage) in STAGE_META ? (stage as TaskStage) : 'todo'];
}

function artifactBody(item: ArtifactRecord): string {
  const obj = item.artifact || {};
  if (typeof obj.content === 'string' && obj.content.trim()) return obj.content.trim();
  if (typeof obj.markdown === 'string' && obj.markdown.trim()) return obj.markdown.trim();
  if (typeof obj.summary === 'string' && obj.summary.trim()) return obj.summary.trim();
  return JSON.stringify(obj, null, 2);
}

export default function WorkspaceBoardScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { query, tasks } = useDashboardData();
  const artifactsQuery = useArtifactsQuery(undefined, true);
  const moveMutation = useMoveTaskStageMutation();

  const [section, setSection] = useState<'tasks' | 'artifacts'>('tasks');
  const [filter, setFilter] = useState<FilterStage>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedArtifact, setSelectedArtifact] = useState<ArtifactRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.task_id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  );

  const artifacts = artifactsQuery.data ?? [];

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

  const handleAdvanceTask = async (task: MobileTask) => {
    if (moveMutation.isPending) return;
    const target = nextTaskStage(task.stage);
    try {
      await moveMutation.mutateAsync({
        taskId: task.task_id,
        toStage: target,
        expectedRevision: task.revision,
      });
      triggerSuccessHaptic();
      showToast(`已切换为「${stageMeta(target).label}」`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新任务状态失败', 'error');
    }
  };

  return (
    <Screen
      title="工作区"
      eyebrow={`任务板 ${tasks.length} 项 · 产物 ${artifacts.length} 份`}
      background="plain"
      refreshing={query.isRefetching || artifactsQuery.isRefetching}
      onRefresh={() => {
        void query.refetch();
        void artifactsQuery.refetch();
      }}
      headerRight={
        <>
          <IconButton
            icon="plus"
            accessibilityLabel="新建任务"
            variant="accent"
            size={30}
            onPress={() => setCreateOpen(true)}
          />
          <IconButton
            icon="ellipsis"
            accessibilityLabel="空间与账户"
            variant="ghost"
            size={34}
            onPress={() => setAccountOpen(true)}
          />
        </>
      }>
      <SegmentedControl<'tasks' | 'artifacts'>
        value={section}
        onChange={setSection}
        options={[
          { value: 'tasks', label: '任务板', badge: tasks.length },
          { value: 'artifacts', label: '教学产物', badge: artifacts.length },
        ]}
      />

      {section === 'tasks' ? (
        <>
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
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`推进任务 ${task.title}`}
                        hitSlop={10}
                        onPress={() => void handleAdvanceTask(task)}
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
                      </Pressable>
                    }
                    trailing={<Pill label={meta.label} tone={meta.tone} />}
                    onPress={() => setSelectedTaskId(task.task_id)}
                    swipeActionLabel={nextStageActionLabel(task.stage)}
                    swipeActionIcon={task.stage === 'review' ? 'checkmark' : 'arrow.right'}
                    onSwipeAction={() => void handleAdvanceTask(task)}
                  />
                );
              })}
            </GroupedList>
          ) : (
            <EmptyState
              icon="checkmark.square"
              title="当前筛选下暂无任务"
              actionLabel="新建任务"
              onAction={() => setCreateOpen(true)}
            />
          )}
        </>
      ) : artifactsQuery.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : artifacts.length > 0 ? (
        <GroupedList variant="flat">
          {artifacts.map((art) => (
            <Row
              key={art.artifact_id}
              title={art.title}
              subtitle={art.relative_path || `v${art.revision} · ${art.origin}`}
              icon="doc.richtext"
              chevron
              onPress={() => {
                triggerLightHaptic();
                setSelectedArtifact(art);
              }}
            />
          ))}
        </GroupedList>
      ) : (
        <EmptyState
          icon="doc.richtext"
          title="暂无教学产物"
          message="在 AI 协作中生成的教案、小测和备课方案会自动沉淀到这里，并与桌面端共享。"
        />
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <TaskFormSheet visible={createOpen} onClose={() => setCreateOpen(false)} />
      <TaskDetailSheet task={selectedTask} onClose={() => setSelectedTaskId(null)} />

      <Sheet
        visible={Boolean(selectedArtifact)}
        title={selectedArtifact?.title || '教学产物'}
        onClose={() => setSelectedArtifact(null)}
        trailingLabel="分享"
        onTrailingPress={() => {
          if (selectedArtifact) {
            void Share.share({
              title: selectedArtifact.title,
              message: `${selectedArtifact.title}\n\n${artifactBody(selectedArtifact)}`,
            });
          }
        }}>
        {selectedArtifact ? (
          <Card>
            <MarkdownText content={artifactBody(selectedArtifact)} />
          </Card>
        ) : null}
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
