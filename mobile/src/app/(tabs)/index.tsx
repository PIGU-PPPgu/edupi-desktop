import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type MobileCalendarItem, type MobileTask, type TaskStage } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import {
  nextStageActionLabel,
  nextTaskStage,
  TaskDetailSheet,
} from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { useDashboardData, useMoveTaskStageMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  FloatingAiBot,
  GroupedList,
  IconButton,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  formatDateRange,
  formatPeriodLabel,
  formatShortDate,
  formatTodayHeader,
  formatWeekdayLabel,
} from '@/utils/date';

const STAGE_META: Record<
  TaskStage,
  {
    label: string;
    tone: 'neutral' | 'accent';
  }
> = {
  todo: { label: '待开始', tone: 'neutral' },
  progress: { label: '进行中', tone: 'neutral' },
  review: { label: '待确认', tone: 'accent' },
  done: { label: '已完成', tone: 'neutral' },
};

function stageMeta(stage: string) {
  return STAGE_META[(stage as TaskStage) in STAGE_META ? (stage as TaskStage) : 'todo'];
}

function formatCompactMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '待定';
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return '—';
  return `${Number.parseInt(match[1], 10)}/${Number.parseInt(match[2], 10)}`;
}

function NotionCheckbox({ stage, onPress }: { stage: string; onPress: () => void }) {
  const { colors } = useTheme();
  const isDone = stage === 'done';
  const isReview = stage === 'review';
  const isProgress = stage === 'progress';

  const borderColor = isDone
    ? colors.text
    : isReview
      ? colors.accent
      : isProgress
        ? colors.text
        : colors.borderStrong;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="推进任务状态"
      hitSlop={10}
      onPress={onPress}
      style={[
        styles.checkbox,
        {
          borderColor,
          backgroundColor: isDone ? colors.text : 'transparent',
        },
      ]}>
      {isDone ? (
        <SymbolIcon name="checkmark" size={10} color={colors.canvas} weight="bold" />
      ) : isProgress || isReview ? (
        <View
          style={[
            styles.checkboxDot,
            { backgroundColor: isReview ? colors.accent : colors.text },
          ]}
        />
      ) : null}
    </Pressable>
  );
}

export default function TodayScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const { accountLabel, activeWorkspace, workspaceError, reloadWorkspaces } = useSession();
  const {
    query,
    tasks,
    pendingTasks,
    reviewTasks,
    todayTimetable,
    timetable,
    upcomingCalendar,
    students,
  } = useDashboardData();
  const moveTaskMutation = useMoveTaskStageMutation();

  const [scheduleScope, setScheduleScope] = useState<'today' | 'week'>('today');
  const [accountOpen, setAccountOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);
  const [obsCreateOpen, setObsCreateOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedCalendar, setSelectedCalendar] = useState<MobileCalendarItem | null>(null);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.task_id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  );

  const { greeting, dateLabel } = formatTodayHeader();
  const visibleTimetable = scheduleScope === 'today' ? todayTimetable : timetable.slice(0, 6);
  const workspaceShort = activeWorkspace ? activeWorkspace.id.slice(0, 6).toUpperCase() : '未选择';

  const handleAdvanceTask = async (task: MobileTask) => {
    if (moveTaskMutation.isPending) return;
    const target = nextTaskStage(task.stage);
    try {
      await moveTaskMutation.mutateAsync({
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
    <View style={styles.root}>
      <Screen
        title="今天"
        eyebrow={`${dateLabel} · ${greeting}`}
        background="plain"
        refreshing={query.isRefetching}
        onRefresh={() => {
          void query.refetch();
        }}
        headerLeft={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换工作区"
            onPress={() => {
              triggerLightHaptic();
              setAccountOpen(true);
            }}
            style={styles.workspaceTrigger}>
            <View style={[styles.workspaceDot, { backgroundColor: colors.accent }]} />
            <Text
              numberOfLines={1}
              style={[
                typography.footnote,
                { color: colors.text, fontWeight: '600', maxWidth: 148 },
              ]}>
              {accountLabel || '工作区'} · {workspaceShort}
            </Text>
            <SymbolIcon name="chevron.down" size={10} color={colors.textDim} weight="semibold" />
          </Pressable>
        }
        headerRight={
          <>
            <IconButton
              icon="bell"
              accessibilityLabel="提醒收件箱"
              variant="ghost"
              size={32}
              onPress={() => setRemindersOpen(true)}
            />
            <IconButton
              icon="plus"
              accessibilityLabel="快速记录"
              variant="accent"
              size={30}
              onPress={() => setQuickCaptureOpen(true)}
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
        {workspaceError || query.error ? (
          <View
            style={[
              styles.calloutError,
              { backgroundColor: colors.warningSoft, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="exclamationmark.triangle" size={15} color={colors.warning} />
            <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
              {workspaceError ||
                (query.error instanceof Error ? query.error.message : '工作台暂时无法读取')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                if (workspaceError) {
                  void reloadWorkspaces();
                } else {
                  void query.refetch();
                }
              }}>
              <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
                重试
              </Text>
            </Pressable>
          </View>
        ) : null}

        {query.isLoading ? (
          <View style={{ gap: spacing.md }}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </View>
        ) : (
          <>
            {/* Borderless Notion Callout Property Bar */}
            <View
              style={[
                styles.metricCallout,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/(tabs)/schedule' as Href);
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={todayTimetable.length}
                  lineHeight={28}
                  style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>今日课程</Text>
              </Pressable>

              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/(tabs)/tasks' as Href);
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={pendingTasks.length}
                  lineHeight={28}
                  style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>待办任务</Text>
              </Pressable>

              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  router.push(
                    (reviewTasks.length > 0 ? '/(tabs)/tasks' : '/(tabs)/classes') as Href,
                  );
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={reviewTasks.length > 0 ? reviewTasks.length : students.length}
                  lineHeight={28}
                  style={{
                    ...typography.title2,
                    color: reviewTasks.length > 0 ? colors.accent : colors.text,
                    fontWeight: '700',
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  {reviewTasks.length > 0 ? '待确认' : '名学生'}
                </Text>
              </Pressable>
            </View>

            {/* Flat Notion Timetable Database */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="课表"
                trailing={
                  timetable.length > 0 ? (
                    <View style={{ width: 116 }}>
                      <SegmentedControl
                        value={scheduleScope}
                        onChange={setScheduleScope}
                        options={[
                          { value: 'today', label: '今日' },
                          { value: 'week', label: '本周' },
                        ]}
                      />
                    </View>
                  ) : null
                }
              />

              {visibleTimetable.length > 0 ? (
                <GroupedList variant="flat">
                  {visibleTimetable.map((slot) => {
                    const weekday = formatWeekdayLabel(slot.day_of_week);
                    const period = formatPeriodLabel(slot.period);
                    const detailParts = [
                      scheduleScope === 'week' ? weekday : null,
                      slot.notes,
                    ].filter(Boolean);
                    return (
                      <Row
                        key={slot.id}
                        title={slot.subject || '课程'}
                        subtitle={detailParts.join(' · ') || undefined}
                        leading={
                          <Text
                            numberOfLines={1}
                            style={[
                              typography.caption1,
                              styles.periodTag,
                              { color: colors.textDim },
                            ]}>
                            {period || '课节'}
                          </Text>
                        }
                        trailing={
                          slot.class_name ? <Pill label={slot.class_name} tone="neutral" /> : null
                        }
                      />
                    );
                  })}
                </GroupedList>
              ) : (
                <EmptyState
                  icon="calendar.badge.clock"
                  title={scheduleScope === 'today' ? '今日无排课' : '暂无课表'}
                  actionLabel={
                    scheduleScope === 'today' && timetable.length > 0
                      ? `查看本周 (${timetable.length})`
                      : undefined
                  }
                  onAction={
                    scheduleScope === 'today' && timetable.length > 0
                      ? () => setScheduleScope('week')
                      : undefined
                  }
                />
              )}
            </View>

            {/* Flat Notion Task Checklist */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="近期任务"
                actionLabel={pendingTasks.length > 0 ? '全部' : undefined}
                onAction={() => router.push('/(tabs)/tasks' as Href)}
              />
              {pendingTasks.length > 0 ? (
                <GroupedList variant="flat">
                  {pendingTasks.slice(0, 4).map((task) => {
                    const meta = stageMeta(task.stage);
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
                          <NotionCheckbox
                            stage={task.stage}
                            onPress={() => void handleAdvanceTask(task)}
                          />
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
                  title="暂无待办任务"
                  actionLabel="新建任务"
                  onAction={() => setTaskCreateOpen(true)}
                />
              )}
            </View>

            {/* Flat Notion School Calendar */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="校历安排"
                actionLabel={upcomingCalendar.length > 0 ? '全部' : undefined}
                onAction={() => router.push('/(tabs)/schedule' as Href)}
              />
              {upcomingCalendar.length > 0 ? (
                <GroupedList variant="flat">
                  {upcomingCalendar.slice(0, 4).map((item) => (
                    <Row
                      key={item.id}
                      title={item.name}
                      subtitle={item.notes || formatDateRange(item.date, item.end_date) || undefined}
                      subtitleLines={1}
                      leading={
                        <Text
                          style={[
                            typography.caption1,
                            styles.dateCol,
                            { color: colors.textMuted },
                          ]}>
                          {formatCompactMonthDay(item.date)}
                        </Text>
                      }
                      onPress={() => setSelectedCalendar(item)}
                    />
                  ))}
                </GroupedList>
              ) : (
                <EmptyState icon="calendar" title="近期没有校历安排" />
              )}
            </View>
          </>
        )}
      </Screen>

      {/* Draggable Minimalist Animated AI Robot on Home */}
      <FloatingAiBot onPress={() => router.push('/chat' as Href)} />

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />

      <Sheet
        visible={quickCaptureOpen}
        title="快速记录"
        onClose={() => setQuickCaptureOpen(false)}>
        <GroupedList variant="flat">
          <Row
            title="记录学生观察"
            subtitle="写入学情表现或同伴互动，自动归档到对应学生"
            icon="note.text.badge.plus"
            iconTone="accent"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setObsCreateOpen(true);
            }}
          />
          <Row
            title="新建教学任务"
            subtitle="设置截止日期与备注，同步至桌面端看板"
            icon="checkmark.square"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setTaskCreateOpen(true);
            }}
          />
          <Row
            title="上传教学材料"
            subtitle="拍照或选取讲义试卷存入云端材料库"
            icon="folder.badge.plus"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              router.push('/(tabs)/workbench' as Href);
            }}
          />
        </GroupedList>
      </Sheet>

      <TaskFormSheet visible={taskCreateOpen} onClose={() => setTaskCreateOpen(false)} />
      <TaskDetailSheet task={selectedTask} onClose={() => setSelectedTaskId(null)} />
      <ObservationFormSheet visible={obsCreateOpen} onClose={() => setObsCreateOpen(false)} />

      <Sheet
        visible={Boolean(selectedCalendar)}
        title="校历详情"
        onClose={() => setSelectedCalendar(null)}>
        {selectedCalendar ? (
          <Card>
            <View style={{ gap: spacing.xs }}>
              <Pill label={selectedCalendar.type || '校历安排'} tone="neutral" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {selectedCalendar.name}
              </Text>
              <Text style={[typography.subheadline, { color: colors.textMuted }]}>
                {formatDateRange(selectedCalendar.date, selectedCalendar.end_date)}
              </Text>
              {selectedCalendar.notes ? (
                <Text style={[typography.body, { color: colors.textMuted, marginTop: 4 }]}>
                  {selectedCalendar.notes}
                </Text>
              ) : null}
            </View>
          </Card>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  workspaceTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  workspaceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  calloutError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
  },
  metricCallout: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  periodTag: {
    width: 46,
    fontVariant: ['tabular-nums'],
  },
  dateCol: {
    width: 44,
    fontVariant: ['tabular-nums'],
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
