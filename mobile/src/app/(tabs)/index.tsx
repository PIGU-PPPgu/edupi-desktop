import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AccountSheet } from '@/components/AccountSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { TaskDetailSheet } from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import {
  useChatSessionsQuery,
  useDashboardData,
  useFactsQuery,
  useHarnessQuery,
  useRemindersQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  EmptyState,
  FloatingAiBot,
  GroupedList,
  IconButton,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
} from '@/ui';
import { formatPeriodLabel, formatShortDate, formatTodayHeader } from '@/utils/date';

function plainPreview(text: string | null | undefined): string {
  if (!text) return '点击继续对话';
  return text.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim() || '点击继续对话';
}

export default function HomeScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { workspaceError, reloadWorkspaces } = useSession();
  const {
    query,
    tasks,
    pendingTasks,
    reviewTasks,
    todayTimetable,
    upcomingCalendar,
    students,
  } = useDashboardData();
  const harnessQuery = useHarnessQuery(true);
  const sessionsQuery = useChatSessionsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const factsQuery = useFactsQuery(true);

  const [accountOpen, setAccountOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);
  const [obsCreateOpen, setObsCreateOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.task_id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  );

  const { dateLabel } = formatTodayHeader();
  const runtime = harnessQuery.data?.runtime;
  const executionTarget = harnessQuery.data?.execution_target || 'auto';
  const spaceLabel =
    executionTarget === 'desktop'
      ? runtime?.desktop_online
        ? '电脑端 · 在线'
        : '电脑端 · 离线'
      : executionTarget === 'cloud'
        ? '云端空间'
        : runtime?.desktop_online
          ? '电脑端优先'
          : '云端空间';

  const pendingRemindersCount = (remindersQuery.data ?? []).filter(
    (r) => !r.acknowledged_at,
  ).length;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;
  const attentionCount = reviewTasks.length + pendingFactsCount + pendingRemindersCount;

  const recentSessions = (sessionsQuery.data?.sessions ?? []).slice(0, 4);
  const nextSlot = todayTimetable[0] ?? null;
  const nextCal = upcomingCalendar[0] ?? null;

  const openChat = (params?: { sessionId?: string; prompt?: string }) => {
    router.push({ pathname: '/chat', params } as unknown as Href);
  };

  return (
    <View style={styles.root}>
      <Screen
        title="首页"
        eyebrow={`${dateLabel} · ${students.length} 名学生`}
        background="plain"
        refreshing={query.isRefetching || sessionsQuery.isRefetching || harnessQuery.isRefetching}
        onRefresh={() => {
          void query.refetch();
          void sessionsQuery.refetch();
          void harnessQuery.refetch();
          void remindersQuery.refetch();
          void factsQuery.refetch();
        }}
        headerLeft={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换云端空间或电脑端"
            onPress={() => {
              triggerLightHaptic();
              setAccountOpen(true);
            }}
            style={[
              styles.spaceChip,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
              },
            ]}>
            <SymbolIcon
              name={
                executionTarget === 'desktop' ||
                (executionTarget === 'auto' && runtime?.desktop_online)
                  ? 'desktopcomputer'
                  : 'icloud'
              }
              size={12}
              color={colors.accent}
            />
            <Text
              numberOfLines={1}
              style={[typography.caption1, { color: colors.text, fontWeight: '600', maxWidth: 132 }]}>
              {spaceLabel}
            </Text>
            <SymbolIcon name="chevron.down" size={9} color={colors.textDim} weight="semibold" />
          </Pressable>
        }
        headerRight={
          <>
            <IconButton
              icon="bell"
              accessibilityLabel="提醒收件箱"
              variant={pendingRemindersCount > 0 ? 'accent' : 'ghost'}
              size={30}
              onPress={() => setRemindersOpen(true)}
            />
            <IconButton
              icon="plus"
              accessibilityLabel="快速记录"
              variant="surface"
              size={30}
              onPress={() => setQuickCaptureOpen(true)}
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
        {workspaceError || query.error ? (
          <View
            style={[
              styles.calloutError,
              { backgroundColor: colors.warningSoft, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="exclamationmark.triangle" size={15} color={colors.warning} />
            <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
              {workspaceError ||
                (query.error instanceof Error ? query.error.message : '数据暂时无法读取')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                if (workspaceError) void reloadWorkspaces();
                else void query.refetch();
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
          </View>
        ) : (
          <>
            {/* Compact Status Bar (Links straight to dedicated Desktop-aligned tabs — zero duplicate lists!) */}
            <View
              style={[
                styles.metricCallout,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/(tabs)/tasks' as Href);
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={pendingTasks.length}
                  lineHeight={26}
                  style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>进行中任务</Text>
              </Pressable>

              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  if (pendingRemindersCount > 0) setRemindersOpen(true);
                  else router.push('/(tabs)/tasks' as Href);
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={attentionCount}
                  lineHeight={26}
                  style={{
                    ...typography.title2,
                    color: attentionCount > 0 ? colors.accent : colors.text,
                    fontWeight: '700',
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>待我确认</Text>
              </Pressable>

              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/(tabs)/schedule' as Href);
                }}
                style={styles.metricCell}>
                <RollingNumber
                  value={todayTimetable.length}
                  lineHeight={26}
                  style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>今日课节</Text>
              </Pressable>
            </View>

            {/* Desktop Launchpad 2x2 Quick Actions */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="协作入口" />
              <View style={styles.launchGrid}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    openChat();
                  }}
                  style={[
                    styles.launchTile,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="sparkles" size={18} color={colors.accent} />
                  <Text style={[typography.headline, { color: colors.text }]}>AI 协作</Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    {spaceLabel}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    openChat({
                      prompt:
                        '请结合我的周课表、教学记忆与班级学情，帮我准备下一节课的 40 分钟教案与随堂小测（含参考答案）。',
                    });
                  }}
                  style={[
                    styles.launchTile,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="book.closed" size={18} color={colors.text} />
                  <Text style={[typography.headline, { color: colors.text }]}>课前准备</Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    教案与随堂测
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setObsCreateOpen(true);
                  }}
                  style={[
                    styles.launchTile,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="note.text.badge.plus" size={18} color={colors.text} />
                  <Text style={[typography.headline, { color: colors.text }]}>记录观察</Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    学情与同伴互动
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setGraphOpen(true);
                  }}
                  style={[
                    styles.launchTile,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon
                    name="point.3.connected.trianglepath.dotted"
                    size={18}
                    color={colors.text}
                  />
                  <Text style={[typography.headline, { color: colors.text }]}>学生图谱</Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    学习 · 互动 · 家校
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Next Up Single-Line Contextual Strip (No duplication with Schedule/Workspace) */}
            {(nextSlot || nextCal || reviewTasks.length > 0) ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="当前焦点" />
                <GroupedList variant="flat">
                  {nextSlot ? (
                    <Row
                      title={`${nextSlot.subject || '课程'}${nextSlot.class_name ? ` · ${nextSlot.class_name}` : ''}`}
                      subtitle={nextSlot.notes || '点击前往日程查看本周完整课表'}
                      icon="calendar.badge.clock"
                      trailing={
                        <Pill label={formatPeriodLabel(nextSlot.period) || '今日'} tone="neutral" />
                      }
                      chevron
                      onPress={() => router.push('/(tabs)/schedule' as Href)}
                    />
                  ) : nextCal ? (
                    <Row
                      title={nextCal.name}
                      subtitle={nextCal.notes || '即将到来的校历节点'}
                      icon="calendar"
                      trailing={
                        nextCal.date ? (
                          <Pill label={formatShortDate(nextCal.date)} tone="neutral" />
                        ) : null
                      }
                      chevron
                      onPress={() => router.push('/(tabs)/schedule' as Href)}
                    />
                  ) : null}

                  {reviewTasks.slice(0, 2).map((task) => (
                    <Row
                      key={task.task_id}
                      title={task.title}
                      subtitle={task.note || (task.due_date ? `${formatShortDate(task.due_date)} 截止` : '待确认')}
                      icon="checkmark.shield"
                      iconTone="accent"
                      trailing={<Pill label="待确认" tone="accent" />}
                      chevron
                      onPress={() => setSelectedTaskId(task.task_id)}
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}

            {/* Recent AI Collaboration Sessions (Synced with Desktop!) */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="近期 AI 协作"
                actionLabel="新建对话"
                onAction={() => openChat()}
              />
              {recentSessions.length > 0 ? (
                <GroupedList variant="flat">
                  {recentSessions.map((s) => (
                    <Row
                      key={s.session_id}
                      title={s.title}
                      subtitle={plainPreview(s.last_message_preview)}
                      subtitleLines={1}
                      icon="bubble.left.and.bubble.right"
                      trailing={
                        s.source_kind === 'desktop' ? (
                          <Pill label="电脑端" tone="neutral" />
                        ) : undefined
                      }
                      chevron
                      onPress={() => openChat({ sessionId: s.session_id })}
                    />
                  ))}
                </GroupedList>
              ) : (
                <EmptyState
                  icon="sparkles"
                  title="开始第一轮教学协作"
                  message="支持云端直连或连接电脑，手机端与桌面端历史自动同步。"
                  actionLabel="打开 AI 协作"
                  onAction={() => openChat()}
                />
              )}
            </View>
          </>
        )}
      </Screen>

      <FloatingAiBot onPress={() => openChat()} />

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />

      <Sheet
        visible={quickCaptureOpen}
        title="快速新建"
        onClose={() => setQuickCaptureOpen(false)}>
        <GroupedList variant="flat">
          <Row
            title="记录学生观察"
            subtitle="写入学情表现或同伴互动，自动更新学生图谱"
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
            subtitle="进入工作区看板并同步至桌面端"
            icon="checkmark.square"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setTaskCreateOpen(true);
            }}
          />
          <Row
            title="上传教学材料"
            subtitle="拍照或选取讲义试卷存入积累材料库"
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  spaceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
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
  launchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  launchTile: {
    width: '48.2%',
    padding: 14,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
