import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  fetchNoticeCollections,
  type ArtifactRecord,
  type MobileTask,
  type TaskStage,
} from '@/api';
import {
  useWslhFollowupsQuery,
  useWslhHomeworkListQuery,
  useWslhRisksQuery,
  useWslhTasksQuery,
  useWslhUpdateFollowupMutation,
} from '@/api/wslh/queries';
import type { WslhFollowUp, WslhFollowUpMethod } from '@/api/wslh/types';
import { AccountSheet } from '@/components/AccountSheet';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { NoticeCollectionSheet } from '@/components/NoticeAndCareRadarSheets';
import {
  nextStageActionLabel,
  nextTaskStage,
  TaskDetailSheet,
} from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { WslhHomeworkSheet } from '@/components/WslhHomeworkSheet';
import {
  WslhCreateRiskSheet,
  WslhNoticeLibrarySheet,
  WslhRiskDetailSheet,
  WslhTaskDetailSheet,
} from '@/components/WslhRiskAndNoticeSheets';
import {
  useArtifactsQuery,
  useDashboardData,
  useMoveTaskStageMutation,
  usePullToRefresh,
  useUpdateTaskMutation,
} from '@/state/queries';
import { subscribeAppControlEvents } from '@/state/appControl';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import { setTabBadgeCount } from '@/utils/tabScrollToTop';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  ListFoldFooter,
  MarkdownText,
  Pill,
  Row,
  Screen,
  SearchField,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare, printArtifactDocument } from '@/utils/artifactExport';
import { artifactToGeneratedFile, getFileKindVisual } from '@/utils/chatFileBlocks';
import {
  formatRelativeDayBadge,
  formatShortDate,
  getTodayIso,
  sortDatedItemsByProximity,
} from '@/utils/date';
import {
  computeDeferredDueDate,
  countTaskTimeBuckets,
  filterWorkspaceTasks,
  type TaskTimeFocus,
} from '@/utils/workspaceTaskHelpers';

type FilterStage = 'all' | TaskStage;
type WorkspaceSection = 'tasks' | 'homeroom' | 'artifacts';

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

const FOLLOWUP_METHODS: readonly { key: WslhFollowUpMethod; label: string }[] = [
  { key: 'phone', label: '电话' },
  { key: 'wechat', label: '微信' },
  { key: 'meet', label: '面谈' },
  { key: 'dingtalk', label: '钉钉' },
];

function stageMeta(stage: string) {
  return STAGE_META[(stage as TaskStage) in STAGE_META ? (stage as TaskStage) : 'todo'];
}

function artifactReadableNotes(item: ArtifactRecord): string {
  const obj = item.artifact || {};
  if (typeof obj.content === 'string' && obj.content.trim()) return obj.content.trim();
  if (typeof obj.markdown === 'string' && obj.markdown.trim()) return obj.markdown.trim();
  if (typeof obj.preview_text === 'string' && obj.preview_text.trim()) return obj.preview_text.trim();
  if (typeof obj.summary === 'string' && obj.summary.trim()) return obj.summary.trim();
  return '';
}

function artifactBody(item: ArtifactRecord): string {
  const text = artifactReadableNotes(item);
  if (text) return text;
  return JSON.stringify(item.artifact || {}, null, 2);
}

export default function WorkspaceBoardScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId, phase } = useSession();
  const { tab: routeTab } = useLocalSearchParams<{ tab?: string }>();
  const wslh = useWslhSession();
  const { query, tasks } = useDashboardData();
  const artifactsQuery = useArtifactsQuery(undefined, true);
  const noticeCollectionsQuery = useQuery({
    queryKey: ['notice-collections', workspaceId],
    queryFn: () => fetchNoticeCollections(workspaceId!),
    enabled: phase === 'ready' && Boolean(workspaceId),
    staleTime: 20_000,
    retry: false,
  });
  const moveMutation = useMoveTaskStageMutation();
  const updateTaskMutation = useUpdateTaskMutation();
  const [exportingPdf, setExportingPdf] = useState(false);

  // Wslh homeroom workspace queries (only active when linked)
  const homeworkQuery = useWslhHomeworkListQuery(wslh.linked);
  const wslhTasksQuery = useWslhTasksQuery(wslh.linked);
  const wslhRisksQuery = useWslhRisksQuery(wslh.linked);
  const wslhFollowupsQuery = useWslhFollowupsQuery('open', wslh.linked);
  const updateFollowupMutation = useWslhUpdateFollowupMutation();

  const rawRouteTab = Array.isArray(routeTab) ? routeTab[0] : routeTab;
  const routeDefaultSection: WorkspaceSection =
    rawRouteTab === 'notices' || rawRouteTab === 'homeroom' || rawRouteTab === 'risks'
      ? 'homeroom'
      : rawRouteTab === 'artifacts' || rawRouteTab === 'files'
        ? 'artifacts'
        : 'tasks';
  const [sectionOverride, setSectionOverride] = useState<{
    routeKey: string;
    value: WorkspaceSection;
  } | null>(null);
  const section: WorkspaceSection =
    sectionOverride && sectionOverride.routeKey === (rawRouteTab ?? '')
      ? sectionOverride.value
      : routeDefaultSection;
  const setSection = (next: WorkspaceSection) => {
    setSectionOverride({ routeKey: rawRouteTab ?? '', value: next });
  };
  const [filter, setFilter] = useState<FilterStage>('all');
  const [taskSearch, setTaskSearch] = useState('');
  const [timeFocus, setTimeFocus] = useState<TaskTimeFocus>('all');
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [artifactSearch, setArtifactSearch] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedArtifact, setSelectedArtifact] = useState<ArtifactRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  // Wslh Sheets
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [homeworkRecordId, setHomeworkRecordId] = useState<string | null>(null);
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);
  const [createRiskOpen, setCreateRiskOpen] = useState(false);
  const [selectedWslhTaskId, setSelectedWslhTaskId] = useState<string | null>(null);
  const [noticeLibraryOpen, setNoticeLibraryOpen] = useState(false);
  const [noticeCollectionOpen, setNoticeCollectionOpen] = useState(false);
  const [selectedNoticeCollectionId, setSelectedNoticeCollectionId] = useState<string | null>(null);

  // Followup quick-log modal
  const [selectedFollowup, setSelectedFollowup] = useState<WslhFollowUp | null>(null);
  const [followupNote, setFollowupNote] = useState('');
  const [followupMethod, setFollowupMethod] = useState<WslhFollowUpMethod>('phone');

  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type !== 'close_sheet') return;
      const t = ev.sheet;
      if (t === 'all' || t === 'current') {
        setSelectedTaskId(null);
        setSelectedArtifact(null);
        setCreateOpen(false);
        setAccountOpen(false);
        setHomeworkOpen(false);
        setSelectedRiskId(null);
        setCreateRiskOpen(false);
        setSelectedWslhTaskId(null);
        setNoticeLibraryOpen(false);
        setNoticeCollectionOpen(false);
        setSelectedNoticeCollectionId(null);
        setSelectedFollowup(null);
        return;
      }
      if (t === 'account') setAccountOpen(false);
      if (t === 'task_create') setCreateOpen(false);
    });
  }, []);

  const activeSection: WorkspaceSection = section;
  const noticeCollections = useMemo(
    () => noticeCollectionsQuery.data?.collections ?? [],
    [noticeCollectionsQuery.data],
  );

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.task_id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  );
  const selectedArtifactFile = useMemo(
    () => (selectedArtifact ? artifactToGeneratedFile(selectedArtifact) : null),
    [selectedArtifact],
  );

  const todayIso = getTodayIso();
  const artifacts = useMemo(() => artifactsQuery.data ?? [], [artifactsQuery.data]);
  const homeworks = useMemo(() => {
    const raw = Array.isArray(homeworkQuery.data) ? homeworkQuery.data : [];
    return sortDatedItemsByProximity(raw, (hw) => hw.deadline || hw.date, {
      getTitle: (hw) => hw.title,
      todayIso,
    });
  }, [homeworkQuery.data, todayIso]);
  const wslhTasks = useMemo(() => {
    const raw = Array.isArray(wslhTasksQuery.data) ? wslhTasksQuery.data : [];
    return sortDatedItemsByProximity(raw, (t) => t.deadline || t.createdAt, {
      getTitle: (t) => t.title,
      todayIso,
    });
  }, [todayIso, wslhTasksQuery.data]);
  const wslhRisks = useMemo(
    () => (Array.isArray(wslhRisksQuery.data) ? wslhRisksQuery.data : []),
    [wslhRisksQuery.data],
  );
  const openRisks = useMemo(
    () => wslhRisks.filter((r) => r.status !== 'closed'),
    [wslhRisks],
  );
  const wslhFollowups = useMemo(
    () => (Array.isArray(wslhFollowupsQuery.data) ? wslhFollowupsQuery.data : []),
    [wslhFollowupsQuery.data],
  );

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

  const timeBuckets = useMemo(
    () => countTaskTimeBuckets(tasks, todayIso),
    [tasks, todayIso],
  );

  const visibleTasks = useMemo(
    () =>
      filterWorkspaceTasks(tasks, {
        stage: filter,
        timeFocus,
        search: taskSearch,
        todayIso,
      }),
    [filter, taskSearch, tasks, timeFocus, todayIso],
  );

  const openVisibleTasks = useMemo(
    () => visibleTasks.filter((t) => t.stage !== 'done'),
    [visibleTasks],
  );

  const toggleBatchSelect = (taskId: string) => {
    triggerSelectionHaptic();
    setBatchSelectedIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  };

  const handleBatchComplete = async () => {
    if (batchSubmitting || batchSelectedIds.length === 0) return;
    const targets = tasks.filter(
      (t) => batchSelectedIds.includes(t.task_id) && t.stage !== 'done',
    );
    if (targets.length === 0) {
      setBatchMode(false);
      setBatchSelectedIds([]);
      return;
    }
    setBatchSubmitting(true);
    let doneCount = 0;
    try {
      for (const task of targets) {
        await moveMutation.mutateAsync({
          taskId: task.task_id,
          toStage: 'done',
          expectedRevision: task.revision,
        });
        doneCount += 1;
      }
      triggerSuccessHaptic();
      showToast(`已批量标记完成 ${doneCount} 项任务`, 'success');
      setBatchSelectedIds([]);
      setBatchMode(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(
        doneCount > 0
          ? `已完成 ${doneCount}/${targets.length} 项，其余失败`
          : err instanceof Error
            ? err.message
            : '批量完结失败',
        'error',
      );
    } finally {
      setBatchSubmitting(false);
    }
  };

  const handleBatchDefer = async (mode: 'tomorrow' | 'next_monday') => {
    if (batchSubmitting || batchSelectedIds.length === 0) return;
    const targets = tasks.filter(
      (t) => batchSelectedIds.includes(t.task_id) && t.stage !== 'done',
    );
    if (targets.length === 0) {
      setBatchMode(false);
      setBatchSelectedIds([]);
      return;
    }
    setBatchSubmitting(true);
    let movedCount = 0;
    try {
      for (const task of targets) {
        const nextDue = computeDeferredDueDate(task.due_date, todayIso, mode);
        await updateTaskMutation.mutateAsync({
          taskId: task.task_id,
          expectedRevision: task.revision,
          dueDate: nextDue,
        });
        movedCount += 1;
      }
      triggerSuccessHaptic();
      const targetLabel =
        mode === 'tomorrow'
          ? '明天'
          : `下周一（${formatShortDate(computeDeferredDueDate(null, todayIso, 'next_monday'))}）`;
      showToast(`已将 ${movedCount} 项任务顺延至${targetLabel}`, 'success');
      setBatchSelectedIds([]);
      setBatchMode(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(
        movedCount > 0
          ? `已顺延 ${movedCount}/${targets.length} 项，其余失败`
          : err instanceof Error
            ? err.message
            : '批量顺延失败',
        'error',
      );
    } finally {
      setBatchSubmitting(false);
    }
  };

  const filteredArtifacts = useMemo(() => {
    const q = artifactSearch.trim().toLowerCase();
    if (!q) return artifacts;
    return artifacts.filter(
      (art) =>
        art.title.toLowerCase().includes(q) ||
        (art.relative_path || '').toLowerCase().includes(q) ||
        (art.origin || '').toLowerCase().includes(q),
    );
  }, [artifactSearch, artifacts]);

  const paginatedTasks = usePaginatedList(visibleTasks, {
    initialSize: 8,
    pageSize: 8,
    resetKey: `${filter}|${timeFocus}|${taskSearch.trim()}`,
  });
  const paginatedFollowups = usePaginatedList(wslhFollowups, {
    initialSize: 6,
    pageSize: 6,
  });
  const paginatedArtifacts = usePaginatedList(filteredArtifacts, {
    initialSize: 8,
    pageSize: 8,
    resetKey: artifactSearch.trim(),
  });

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

  const handleSnoozeTaskOneDay = async (task: MobileTask) => {
    if (updateTaskMutation.isPending) return;
    const baseStr =
      task.due_date && /^\d{4}-\d{2}-\d{2}$/.test(task.due_date) ? task.due_date : todayIso;
    const baseDate = new Date(`${baseStr}T12:00:00+08:00`);
    baseDate.setDate(baseDate.getDate() + 1);
    const nextDue = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;
    try {
      await updateTaskMutation.mutateAsync({
        taskId: task.task_id,
        expectedRevision: task.revision,
        dueDate: nextDue,
      });
      triggerSuccessHaptic();
      showToast(`已顺延至 ${formatShortDate(nextDue)}`, 'info');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '顺延任务失败', 'error');
    }
  };

  const handleSubmitFollowup = async (closeAfter: boolean) => {
    if (!selectedFollowup) return;
    if (!followupNote.trim()) {
      triggerErrorHaptic();
      showToast('请填写跟进沟通摘要', 'warning');
      return;
    }
    try {
      await updateFollowupMutation.mutateAsync({
        followupId: selectedFollowup._id || selectedFollowup.id || '',
        note: followupNote.trim(),
        method: followupMethod,
        close: closeAfter,
      });
      triggerSuccessHaptic();
      showToast(closeAfter ? '已记录并关闭跟进' : '已追加跟进记录', 'success');
      setFollowupNote('');
      setSelectedFollowup(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新跟进失败', 'error');
    }
  };

  const { refreshing: tasksRefreshing, onRefresh: onTasksRefresh } = usePullToRefresh(async () => {
    await Promise.all([
      query.refetch(),
      artifactsQuery.refetch(),
      ...(wslh.linked
        ? [
            homeworkQuery.refetch(),
            wslhTasksQuery.refetch(),
            wslhRisksQuery.refetch(),
            wslhFollowupsQuery.refetch(),
          ]
        : []),
    ]);
  });

  const topPriorityTask = useMemo(() => {
    const open = tasks.filter((t) => t.stage !== 'done');
    return open.find((t) => t.stage === 'review') || open[0] || null;
  }, [tasks]);

  // M108: Publish restrained badge count (overdue tasks + active incomplete notice collections) to bottom Tab bar
  useEffect(() => {
    const overdueTasks = tasks.filter(
      (t) =>
        t.stage !== 'done' &&
        Boolean(t.due_date && /^\d{4}-\d{2}-\d{2}$/.test(t.due_date) && t.due_date < todayIso),
    ).length;
    const activeNotices = (noticeCollectionsQuery.data?.collections ?? []).filter(
      (c) => c.pending_count > 0,
    ).length;
    setTabBadgeCount('tasks', overdueTasks + activeNotices);
  }, [noticeCollectionsQuery.data?.collections, tasks, todayIso]);

  const eyebrow = wslh.linked
    ? `任务 ${tasks.length} · 作业 ${homeworks.length} · 通知与风险 ${wslhTasks.length + openRisks.length}`
    : `任务板 ${tasks.length} 项 · 产物 ${artifacts.length} 份`;

  return (
    <Screen
      hideTitle
      scrollToTopKey="tasks"
      eyebrow={eyebrow}
      background="plain"
      refreshing={tasksRefreshing}
      onRefresh={onTasksRefresh}
      headerRight={
        <>
          <IconButton
            icon="plus"
            accessibilityLabel={
              activeSection === 'homeroom'
                ? wslh.linked
                  ? '新增风险记录'
                  : '新建通知清点卡'
                : '新建任务'
            }
            variant="accent"
            size={34}
            onPress={() => {
              if (activeSection === 'homeroom') {
                if (wslh.linked) {
                  setCreateRiskOpen(true);
                } else {
                  setSelectedNoticeCollectionId(null);
                  setNoticeCollectionOpen(true);
                }
              } else {
                setCreateOpen(true);
              }
            }}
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
      <HeadlessJobsBanner workspaceId={workspaceId} />
      <SegmentedControl<WorkspaceSection>
        value={activeSection}
        onChange={setSection}
        options={[
          { value: 'tasks', label: wslh.linked ? '任务与作业' : '任务板' },
          { value: 'homeroom', label: wslh.linked ? '通知与风险' : '通知与收集' },
          { value: 'artifacts', label: '教学产物' },
        ]}
      />

      {activeSection === 'tasks' ? (
        <View style={{ gap: spacing.lg }}>
          {/* #1 Focal Priority Task Card */}
          {topPriorityTask ? (
            <Card variant="elevated" padding="md">
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Pill
                    label={topPriorityTask.stage === 'review' ? '优先确认' : '当前最优先'}
                    tone="accent"
                  />
                  {topPriorityTask.due_date ? (
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      {formatRelativeDayBadge(topPriorityTask.due_date) || formatShortDate(topPriorityTask.due_date)}
                    </Text>
                  ) : null}
                </View>
                <View style={{ gap: 2 }}>
                  <Text numberOfLines={2} style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                    {topPriorityTask.title}
                  </Text>
                  {topPriorityTask.note ? (
                    <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                      {topPriorityTask.note}
                    </Text>
                  ) : null}
                </View>
                <Button
                  title="打开处理"
                  size="sm"
                  variant="primary"
                  fullWidth
                  onPress={() => {
                    triggerLightHaptic();
                    setSelectedTaskId(topPriorityTask.task_id);
                  }}
                />
              </View>
            </Card>
          ) : null}

          {/* Wslh Homework Registry Section (only when linked) */}
          {wslh.linked ? (
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="班级作业登记"
                actionLabel="作业登记"
                onAction={() => {
                  setHomeworkRecordId(null);
                  setHomeworkOpen(true);
                }}
              />
              {homeworkQuery.isLoading ? (
                <SkeletonCard lines={2} />
              ) : homeworks.length > 0 ? (
                <GroupedList variant="flat">
                  {homeworks.slice(0, 5).map((hw) => {
                    const summary = hw.summary || {};
                    const missing = summary.missing ?? 0;
                    const submitted =
                      (summary.submitted ?? 0) + (summary.excellent ?? 0) + (summary.late ?? 0);
                    return (
                      <Row
                        key={hw._id}
                        title={hw.title}
                        subtitle={`${hw.subject || '综合'} · ${hw.date} · 已交 ${submitted}/${hw.totalCount || 0}`}
                        icon="doc.text.magnifyingglass"
                        iconTone="neutral"
                        trailing={
                          <Pill
                            label={missing > 0 ? `缺交 ${missing}` : '已收齐'}
                            tone={missing > 0 ? 'accent' : 'neutral'}
                          />
                        }
                        chevron
                        onPress={() => {
                          setHomeworkRecordId(hw._id);
                          setHomeworkOpen(true);
                        }}
                      />
                    );
                  })}
                </GroupedList>
              ) : (
                <GroupedList variant="flat">
                  <Row
                    title="登记今日班级作业"
                    subtitle="支持按学生快速标记已交/缺交并同步行为积分"
                    icon="plus.circle"
                    iconTone="accent"
                    chevron
                    onPress={() => {
                      setHomeworkRecordId(null);
                      setHomeworkOpen(true);
                    }}
                  />
                </GroupedList>
              )}
            </View>
          ) : null}

          {/* EduPi Task Board */}
          <View style={{ gap: spacing.xs }}>
            {wslh.linked ? (
              <SectionHeader
                title="教学与备课任务"
                actionLabel="新建"
                onAction={() => setCreateOpen(true)}
              />
            ) : null}

            {/* M110: Task Search + Time-Focus Pills + Batch Organize Toggle */}
            <SearchField
              value={taskSearch}
              onChangeText={setTaskSearch}
              placeholder="搜索任务标题或备注…"
            />

            <View style={styles.timeFocusRow}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
                style={{ flex: 1 }}>
                {(
                  [
                    { key: 'all', label: '全部时间' },
                    {
                      key: 'today',
                      label: timeBuckets.today > 0 ? `今日到期 ${timeBuckets.today}` : '今日到期',
                    },
                    {
                      key: 'week',
                      label: timeBuckets.week > 0 ? `本周 ${timeBuckets.week}` : '本周',
                    },
                    {
                      key: 'overdue',
                      label:
                        timeBuckets.overdue > 0 ? `已逾期 ${timeBuckets.overdue}` : '已逾期',
                    },
                  ] as const
                ).map((item) => {
                  const active = timeFocus === item.key;
                  const isOverdueAlert = item.key === 'overdue' && timeBuckets.overdue > 0;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setTimeFocus(item.key);
                      }}
                      style={[
                        styles.timeFocusPill,
                        {
                          borderRadius: radii.pill,
                          backgroundColor: active
                            ? isOverdueAlert
                              ? colors.danger
                              : colors.accentSoft
                            : colors.surfaceSoft,
                          borderColor: active
                            ? isOverdueAlert
                              ? colors.danger
                              : colors.accent
                            : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: active
                              ? isOverdueAlert
                                ? '#FFFFFF'
                                : colors.accent
                              : isOverdueAlert
                                ? colors.danger
                                : colors.textMuted,
                            fontWeight: active || isOverdueAlert ? '600' : '500',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={batchMode ? '退出批量整理' : '批量整理任务'}
                onPress={() => {
                  triggerLightHaptic();
                  setBatchMode((prev) => {
                    if (prev) setBatchSelectedIds([]);
                    return !prev;
                  });
                }}
                style={[
                  styles.batchToggleBtn,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: batchMode ? colors.text : colors.surface,
                    borderColor: batchMode ? colors.text : colors.border,
                  },
                ]}>
                <SymbolIcon
                  name={batchMode ? 'xmark' : 'checklist'}
                  size={11}
                  color={batchMode ? colors.canvas : colors.textMuted}
                  weight="semibold"
                />
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: batchMode ? colors.canvas : colors.text,
                      fontWeight: '600',
                    },
                  ]}>
                  {batchMode ? '退出' : '批量整理'}
                </Text>
              </Pressable>
            </View>

            {batchMode ? (
              <View
                style={[
                  styles.batchBar,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: 8,
                  },
                ]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      const allIds = openVisibleTasks.map((t) => t.task_id);
                      setBatchSelectedIds((prev) =>
                        prev.length === allIds.length && allIds.length > 0 ? [] : allIds,
                      );
                    }}
                    style={{ flex: 1 }}>
                    <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                      {batchSelectedIds.length > 0
                        ? `已选 ${batchSelectedIds.length} 项（点此全选/清空）`
                        : `点选下方未完成任务（共 ${openVisibleTasks.length} 项可全选）`}
                    </Text>
                  </Pressable>
                  <Button
                    title={
                      batchSubmitting
                        ? '处理中…'
                        : `批量完结${batchSelectedIds.length > 0 ? ` (${batchSelectedIds.length})` : ''}`
                    }
                    size="sm"
                    variant="primary"
                    loading={batchSubmitting}
                    disabled={batchSelectedIds.length === 0 || batchSubmitting}
                    onPress={() => void handleBatchComplete()}
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="顺延明天"
                      icon="calendar.badge.clock"
                      size="sm"
                      variant="secondary"
                      fullWidth
                      disabled={batchSelectedIds.length === 0 || batchSubmitting}
                      onPress={() => void handleBatchDefer('tomorrow')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="顺延下周一"
                      icon="arrow.right.circle"
                      size="sm"
                      variant="secondary"
                      fullWidth
                      disabled={batchSelectedIds.length === 0 || batchSubmitting}
                      onPress={() => void handleBatchDefer('next_monday')}
                    />
                  </View>
                </View>
              </View>
            ) : null}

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
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                      },
                    ]}>
                    {tab.key === 'review' && count > 0 && !active ? (
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: colors.accent,
                        }}
                      />
                    ) : null}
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
              <View>
                <GroupedList variant="flat">
                  {paginatedTasks.visibleItems.map((task) => {
                    const meta = stageMeta(task.stage);
                    const isDone = task.stage === 'done';
                    const isBatchChecked = batchMode && batchSelectedIds.includes(task.task_id);
                    const relDay = !isDone ? formatRelativeDayBadge(task.due_date, todayIso) : null;
                    const subtitle = [
                      task.due_date
                        ? `${formatShortDate(task.due_date)} 截止${relDay ? `（${relDay}）` : ''}`
                        : null,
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
                        strikethrough={isDone}
                        muted={isDone}
                        leading={
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              batchMode ? `勾选任务 ${task.title}` : `推进任务 ${task.title}`
                            }
                            hitSlop={10}
                            onPress={() => {
                              if (batchMode) {
                                if (!isDone) toggleBatchSelect(task.task_id);
                                return;
                              }
                              void handleAdvanceTask(task);
                            }}
                            style={[
                              styles.checkbox,
                              {
                                borderColor: batchMode
                                  ? isBatchChecked
                                    ? colors.accent
                                    : colors.borderStrong
                                  : isDone
                                    ? colors.text
                                    : task.stage === 'review'
                                      ? colors.accent
                                      : task.stage === 'progress'
                                        ? colors.text
                                        : colors.borderStrong,
                                backgroundColor: batchMode
                                  ? isBatchChecked
                                    ? colors.accent
                                    : 'transparent'
                                  : isDone
                                    ? colors.text
                                    : 'transparent',
                              },
                            ]}>
                            {(batchMode ? isBatchChecked : isDone) ? (
                              <SymbolIcon
                                name="checkmark"
                                size={10}
                                color={batchMode ? '#FFFFFF' : colors.canvas}
                                weight="bold"
                              />
                            ) : !batchMode && (task.stage === 'review' || task.stage === 'progress') ? (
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
                        onPress={() => {
                          if (batchMode) {
                            if (!isDone) toggleBatchSelect(task.task_id);
                            return;
                          }
                          setSelectedTaskId(task.task_id);
                        }}
                        swipeActionLabel={nextStageActionLabel(task.stage)}
                        swipeActionIcon={task.stage === 'review' ? 'checkmark' : 'arrow.right'}
                        swipeActionTone="success"
                        onSwipeAction={() => void handleAdvanceTask(task)}
                        rightSwipeActionLabel="顺延1天"
                        rightSwipeActionIcon="clock.arrow.circlepath"
                        rightSwipeActionTone="warning"
                        onRightSwipeAction={
                          isDone ? undefined : () => void handleSnoozeTaskOneDay(task)
                        }
                      />
                    );
                  })}
                </GroupedList>
                <ListFoldFooter
                  visibleCount={paginatedTasks.visibleCount}
                  totalCount={paginatedTasks.totalCount}
                  initialSize={paginatedTasks.initialSize}
                  nextStep={paginatedTasks.nextStep}
                  hasMore={paginatedTasks.hasMore}
                  canCollapse={paginatedTasks.canCollapse}
                  currentPage={paginatedTasks.currentPage}
                  totalPages={paginatedTasks.totalPages}
                  unitLabel="项任务"
                  onLoadMore={paginatedTasks.loadMore}
                  onCollapse={paginatedTasks.collapse}
                />
              </View>
            ) : (
              <EmptyState
                icon="checkmark.square"
                title="当前筛选下暂无任务"
                actionLabel="新建任务"
                onAction={() => setCreateOpen(true)}
              />
            )}
          </View>
        </View>
      ) : activeSection === 'homeroom' ? (
        <View style={{ gap: spacing.lg }}>
          {/* 0. EduPi M100 School Notice Checklists (Always visible, single source of truth) */}
          <View style={{ gap: spacing.xs }}>
            <SectionHeader
              title="学校通知收齐清点卡"
              actionLabel="新建清点卡"
              onAction={() => {
                setSelectedNoticeCollectionId(null);
                setNoticeCollectionOpen(true);
              }}
            />
            {noticeCollectionsQuery.isLoading ? (
              <SkeletonCard lines={2} />
            ) : noticeCollections.length > 0 ? (
              <GroupedList variant="flat">
                {noticeCollections.map((col) => {
                  const total = col.students.length;
                  const done = col.students.filter((s) => s.submitted).length;
                  const pending = Math.max(0, total - done);
                  return (
                    <Row
                      key={col.collection_id}
                      title={col.title}
                      subtitle={`${col.class_name}${col.due_date ? ` · ${col.due_date} 截止` : ''} · 已交 ${done}/${total}`}
                      icon="checklist"
                      iconTone={pending > 0 ? 'accent' : 'neutral'}
                      trailing={
                        <Pill
                          label={pending > 0 ? `未交 ${pending}` : '已收齐'}
                          tone={pending > 0 ? 'accent' : 'success'}
                        />
                      }
                      chevron
                      onPress={() => {
                        setSelectedNoticeCollectionId(col.collection_id);
                        setNoticeCollectionOpen(true);
                      }}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <GroupedList variant="flat">
                <Row
                  title="粘贴或拍学校通知，自动拆成全班收齐清点卡"
                  subtitle="按学生逐人勾选、语音批量消名，并一键复制催交草稿"
                  icon="checklist"
                  iconTone="accent"
                  chevron
                  onPress={() => {
                    setSelectedNoticeCollectionId(null);
                    setNoticeCollectionOpen(true);
                  }}
                />
              </GroupedList>
            )}
          </View>

          {wslh.linked ? (
            <>
              {/* 1. WSLH Notices & Collections */}
              <View style={{ gap: spacing.xs }}>
                <SectionHeader
                  title="家校通知与收集（万事留痕）"
                  actionLabel="通知模板库"
                  onAction={() => setNoticeLibraryOpen(true)}
                />
            {wslhTasksQuery.isLoading ? (
              <SkeletonCard lines={2} />
            ) : wslhTasks.length > 0 ? (
              <GroupedList variant="flat">
                {wslhTasks.slice(0, 10).map((t) => {
                  const pending = Math.max(0, (t.totalCount || 0) - (t.completedCount || 0));
                  return (
                    <Row
                      key={t._id}
                      title={t.title}
                      subtitle={`${t.type === 'collection' ? '材料收集' : '通知确认'} · 已完成 ${t.completedCount}/${t.totalCount}`}
                      icon={t.type === 'collection' ? 'tray.and.arrow.down' : 'megaphone'}
                      iconTone="neutral"
                      trailing={
                        <Pill
                          label={pending > 0 ? `未完 ${pending}` : '已全完'}
                          tone={pending > 0 ? 'accent' : 'neutral'}
                        />
                      }
                      chevron
                      onPress={() => setSelectedWslhTaskId(t._id)}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState
                icon="megaphone"
                title="暂无通知或收集任务"
                actionLabel="打开通知模板库发布"
                onAction={() => setNoticeLibraryOpen(true)}
              />
            )}
          </View>

          {/* 2. Risk Ledger */}
          <View style={{ gap: spacing.xs }}>
            <SectionHeader
              title="风险台账"
              actionLabel="登记风险"
              onAction={() => setCreateRiskOpen(true)}
            />
            {wslhRisksQuery.isLoading ? (
              <SkeletonCard lines={2} />
            ) : wslhRisks.length > 0 ? (
              <GroupedList variant="flat">
                {wslhRisks.slice(0, 12).map((risk) => {
                  const rid = risk.id || risk._id || '';
                  const isClosed = risk.status === 'closed';
                  return (
                    <Row
                      key={rid}
                      title={`${risk.studentName} · ${risk.title}`}
                      subtitle={risk.reason || '点击查看处置时间轴与证据留存'}
                      subtitleLines={1}
                      icon="exclamationmark.shield"
                      iconTone="neutral"
                      trailing={
                        <Pill
                          label={
                            isClosed
                              ? '已结案'
                              : risk.level === 'urgent'
                                ? '紧急'
                                : risk.level === 'important'
                                  ? '重要'
                                  : '观察'
                          }
                          tone={!isClosed && risk.level === 'urgent' ? 'accent' : 'neutral'}
                        />
                      }
                      chevron
                      onPress={() => setSelectedRiskId(rid)}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState
                icon="checkmark.shield"
                title="当前班级暂无风险记录"
                actionLabel="新增风险台账"
                onAction={() => setCreateRiskOpen(true)}
              />
            )}
          </View>

          {/* 3. Open Followups */}
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title="待跟进事项" />
            {wslhFollowupsQuery.isLoading ? (
              <SkeletonCard lines={2} />
            ) : wslhFollowups.length > 0 ? (
              <View>
                <GroupedList variant="flat">
                  {paginatedFollowups.visibleItems.map((item) => (
                    <Row
                      key={item._id || item.id}
                      title={item.studentName}
                      subtitle={item.reason}
                      subtitleLines={2}
                      icon="phone.badge.checkmark"
                      iconTone="neutral"
                      trailing={<Pill label="待跟进" tone={item.priority === 'high' ? 'accent' : 'neutral'} />}
                      chevron
                      onPress={() => {
                        setFollowupNote('');
                        setFollowupMethod('phone');
                        setSelectedFollowup(item);
                      }}
                    />
                  ))}
                </GroupedList>
                <ListFoldFooter
                  visibleCount={paginatedFollowups.visibleCount}
                  totalCount={paginatedFollowups.totalCount}
                  initialSize={paginatedFollowups.initialSize}
                  nextStep={paginatedFollowups.nextStep}
                  hasMore={paginatedFollowups.hasMore}
                  canCollapse={paginatedFollowups.canCollapse}
                  currentPage={paginatedFollowups.currentPage}
                  totalPages={paginatedFollowups.totalPages}
                  unitLabel="条跟进"
                  onLoadMore={paginatedFollowups.loadMore}
                  onCollapse={paginatedFollowups.collapse}
                />
              </View>
            ) : (
              <EmptyState icon="checkmark.circle" title="暂无待跟进事项" />
            )}
          </View>
            </>
          ) : null}
        </View>
      ) : artifactsQuery.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : artifacts.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          {artifacts.length > 6 ? (
            <SearchField
              value={artifactSearch}
              onChangeText={setArtifactSearch}
              placeholder="搜索教学产物标题或文件名…"
            />
          ) : null}
          {paginatedArtifacts.visibleItems.length > 0 ? (
            <View>
              <GroupedList variant="flat">
                {paginatedArtifacts.visibleItems.map((art) => {
                  const binFile = artifactToGeneratedFile(art);
                  const visual = binFile ? getFileKindVisual(binFile.file_kind) : null;
                  return (
                    <Row
                      key={art.artifact_id}
                      title={art.title}
                      subtitle={art.relative_path || `v${art.revision} · ${art.origin}`}
                      icon={(visual?.icon || 'doc.richtext') as never}
                      trailing={visual ? <Pill label={visual.badge} tone="neutral" /> : undefined}
                      chevron
                      onPress={() => {
                        triggerLightHaptic();
                        setSelectedArtifact(art);
                      }}
                    />
                  );
                })}
              </GroupedList>
              <ListFoldFooter
                visibleCount={paginatedArtifacts.visibleCount}
                totalCount={paginatedArtifacts.totalCount}
                initialSize={paginatedArtifacts.initialSize}
                nextStep={paginatedArtifacts.nextStep}
                hasMore={paginatedArtifacts.hasMore}
                canCollapse={paginatedArtifacts.canCollapse}
                currentPage={paginatedArtifacts.currentPage}
                totalPages={paginatedArtifacts.totalPages}
                unitLabel="份产物"
                onLoadMore={paginatedArtifacts.loadMore}
                onCollapse={paginatedArtifacts.collapse}
              />
            </View>
          ) : (
            <EmptyState
              icon="doc.richtext"
              title="未找到匹配的教学产物"
              message="尝试换一个关键词，或清空搜索查看全部教学产物。"
            />
          )}
        </View>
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
      <NoticeCollectionSheet
        visible={noticeCollectionOpen}
        initialCollectionId={selectedNoticeCollectionId}
        onClose={() => {
          setNoticeCollectionOpen(false);
          setSelectedNoticeCollectionId(null);
        }}
        defaultClassName={wslh.activeClassName || undefined}
      />

      {wslh.linked ? (
        <>
          <WslhHomeworkSheet
            key={homeworkRecordId || 'hw-list'}
            visible={homeworkOpen}
            initialRecordId={homeworkRecordId}
            onClose={() => {
              setHomeworkOpen(false);
              setHomeworkRecordId(null);
            }}
          />
          <WslhRiskDetailSheet riskId={selectedRiskId} onClose={() => setSelectedRiskId(null)} />
          <WslhCreateRiskSheet visible={createRiskOpen} onClose={() => setCreateRiskOpen(false)} />
          <WslhTaskDetailSheet
            taskId={selectedWslhTaskId}
            onClose={() => setSelectedWslhTaskId(null)}
          />
          <WslhNoticeLibrarySheet
            visible={noticeLibraryOpen}
            onClose={() => setNoticeLibraryOpen(false)}
          />
        </>
      ) : null}

      {/* Followup Quick Update Sheet */}
      <Sheet
        visible={Boolean(selectedFollowup)}
        title={selectedFollowup ? `跟进 · ${selectedFollowup.studentName}` : '待跟进'}
        onClose={() => setSelectedFollowup(null)}>
        {selectedFollowup ? (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: 6 }}>
                <Text style={[typography.headline, { color: colors.text }]}>
                  {selectedFollowup.studentName}
                </Text>
                <Text style={[typography.body, { color: colors.textMuted }]}>
                  {selectedFollowup.reason}
                </Text>
              </View>
            </Card>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {FOLLOWUP_METHODS.map((m) => {
                const active = followupMethod === m.key;
                return (
                  <Pressable
                    key={m.key}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setFollowupMethod(m.key);
                    }}
                    style={[
                      styles.methodChip,
                      {
                        borderRadius: radii.sm,
                        backgroundColor: active ? colors.text : colors.surfaceSoft,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={followupNote}
              onChangeText={setFollowupNote}
              placeholder="记录本次沟通情况与后续约定…"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
              style={[
                typography.body,
                styles.followupInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />

            <View style={{ gap: spacing.sm }}>
              <Button
                title={updateFollowupMutation.isPending ? '保存中…' : '记录沟通并继续跟踪'}
                variant="secondary"
                disabled={updateFollowupMutation.isPending}
                onPress={() => void handleSubmitFollowup(false)}
                fullWidth
              />
              <Button
                title={updateFollowupMutation.isPending ? '保存中…' : '记录并关闭此跟进'}
                loading={updateFollowupMutation.isPending}
                onPress={() => void handleSubmitFollowup(true)}
                fullWidth
                size="lg"
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={Boolean(selectedArtifact)}
        title={selectedArtifact?.title || '文件'}
        onClose={() => setSelectedArtifact(null)}
        trailingLabel={selectedArtifactFile ? undefined : '纯文本'}
        onTrailingPress={
          selectedArtifactFile
            ? undefined
            : () => {
                if (selectedArtifact) {
                  void Share.share({
                    title: selectedArtifact.title,
                    message: `${selectedArtifact.title}\n\n${artifactBody(selectedArtifact)}`,
                  });
                }
              }
        }>
        {selectedArtifact ? (
          selectedArtifactFile ? (
            <View style={{ gap: spacing.md }}>
              <ChatFileCardGroup files={[selectedArtifactFile]} workspaceId={workspaceId} />
              {artifactReadableNotes(selectedArtifact) ? (
                <Card>
                  <MarkdownText content={artifactReadableNotes(selectedArtifact)} />
                </Card>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={exportingPdf ? '生成 PDF…' : '导出 PDF / 发微信'}
                    icon="square.and.arrow.up"
                    loading={exportingPdf}
                    onPress={() => {
                      if (exportingPdf) return;
                      setExportingPdf(true);
                      void exportArtifactPdfAndShare({
                        title: selectedArtifact.title,
                        markdown: artifactBody(selectedArtifact),
                      })
                        .then(() => triggerSuccessHaptic())
                        .catch((err) =>
                          showToast(err instanceof Error ? err.message : 'PDF 导出失败', 'error'),
                        )
                        .finally(() => setExportingPdf(false));
                    }}
                    fullWidth
                  />
                </View>
                <Button
                  title="打印"
                  icon="printer"
                  variant="secondary"
                  onPress={() => {
                    void printArtifactDocument({
                      title: selectedArtifact.title,
                      markdown: artifactBody(selectedArtifact),
                    }).catch((err) =>
                      showToast(err instanceof Error ? err.message : '打印调用失败', 'error'),
                    );
                  }}
                />
              </View>
              <Card>
                <MarkdownText content={artifactBody(selectedArtifact)} />
              </Card>
            </View>
          )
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
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  methodChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  followupInput: {
    minHeight: 88,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timeFocusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timeFocusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  batchToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  batchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
