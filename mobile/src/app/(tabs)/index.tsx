import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type MobileCalendarItem, type MobileTask, type TaskStage } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { useDashboardData } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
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
  { label: string; tone: 'neutral' | 'accent' | 'warning' | 'success'; icon: 'circle' | 'clock.fill' | 'exclamationmark.circle.fill' | 'checkmark.circle.fill' }
> = {
  todo: { label: '待开始', tone: 'neutral', icon: 'circle' },
  progress: { label: '进行中', tone: 'accent', icon: 'clock.fill' },
  review: { label: '待确认', tone: 'warning', icon: 'exclamationmark.circle.fill' },
  done: { label: '已完成', tone: 'success', icon: 'checkmark.circle.fill' },
};

function stageMeta(stage: string) {
  return STAGE_META[(stage as TaskStage) in STAGE_META ? (stage as TaskStage) : 'todo'];
}

function parseMonthDay(isoDate: string | null | undefined): { month: string; day: string } {
  if (!isoDate) return { month: '待定', day: '—' };
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return { month: '日期', day: '—' };
  return {
    month: `${Number.parseInt(match[1], 10)}月`,
    day: String(Number.parseInt(match[2], 10)),
  };
}

export default function TodayScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { accountLabel, activeWorkspace, workspaceError, reloadWorkspaces } = useSession();
  const {
    query,
    pendingTasks,
    reviewTasks,
    todayTimetable,
    timetable,
    upcomingCalendar,
    students,
  } = useDashboardData();

  const [scheduleScope, setScheduleScope] = useState<'today' | 'week'>('today');
  const [accountOpen, setAccountOpen] = useState(false);
  const [quickRecordOpen, setQuickRecordOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<MobileTask | null>(null);
  const [selectedCalendar, setSelectedCalendar] = useState<MobileCalendarItem | null>(null);

  const { greeting, dateLabel } = formatTodayHeader();
  const visibleTimetable = scheduleScope === 'today' ? todayTimetable : timetable.slice(0, 8);
  const workspaceShort = activeWorkspace ? activeWorkspace.id.slice(0, 6).toUpperCase() : '未选择';

  return (
    <Screen
      title="今天"
      eyebrow={`${dateLabel} · ${greeting}`}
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
          style={[
            styles.workspaceChip,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.pill,
            },
          ]}>
          <View style={[styles.workspaceDot, { backgroundColor: colors.success }]} />
          <Text numberOfLines={1} style={[typography.caption1, { color: colors.text }]}>
            {accountLabel || '工作区'} · {workspaceShort}
          </Text>
        </Pressable>
      }
      headerRight={
        <>
          <IconButton
            icon="plus"
            accessibilityLabel="快速记录"
            variant="surface"
            size={38}
            onPress={() => setQuickRecordOpen(true)}
          />
          <IconButton
            icon="person.crop.circle"
            accessibilityLabel="账户与工作区"
            variant="surface"
            size={38}
            onPress={() => setAccountOpen(true)}
          />
        </>
      }>
      {workspaceError || query.error ? (
        <Card variant="tinted">
          <View style={styles.errorRow}>
            <SymbolIcon
              name="exclamationmark.triangle.fill"
              size={18}
              color={colors.warning}
              weight="semibold"
            />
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
        </Card>
      ) : null}

      {query.isLoading ? (
        <View style={{ gap: spacing.md }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </View>
      ) : (
        <>
          <View style={styles.summaryRow}>
            <Card style={styles.summaryTile} padding="md">
              <Text style={[typography.title1, { color: colors.text }]}>
                {todayTimetable.length}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>今日课程</Text>
            </Card>

            <Card
              style={styles.summaryTile}
              padding="md"
              onPress={() => router.push('/(tabs)/workbench')}>
              <Text style={[typography.title1, { color: colors.text }]}>
                {pendingTasks.length}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>待办任务</Text>
            </Card>

            <Card
              style={styles.summaryTile}
              padding="md"
              accentStripeColor={reviewTasks.length > 0 ? colors.warning : undefined}
              onPress={() => router.push('/(tabs)/classes')}>
              <Text
                style={[
                  typography.title1,
                  { color: reviewTasks.length > 0 ? colors.warning : colors.text },
                ]}>
                {reviewTasks.length > 0 ? reviewTasks.length : students.length}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {reviewTasks.length > 0 ? '待确认' : '名学生'}
              </Text>
            </Card>
          </View>

          <View style={{ gap: spacing.sm }}>
            <SectionHeader
              title="课表"
              trailing={
                timetable.length > 0 ? (
                  <View style={{ width: 132 }}>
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
              <GroupedList>
                {visibleTimetable.map((slot) => {
                  const weekday = formatWeekdayLabel(slot.day_of_week);
                  const period = formatPeriodLabel(slot.period);
                  const detailParts = [
                    scheduleScope === 'week' ? weekday : null,
                    period,
                    slot.notes,
                  ].filter(Boolean);
                  return (
                    <Row
                      key={slot.id}
                      title={slot.subject || '课程'}
                      subtitle={detailParts.join(' · ') || undefined}
                      icon="book.closed"
                      iconTone="accent"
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

          <View style={{ gap: spacing.sm }}>
            <SectionHeader
              title="近期任务"
              actionLabel={pendingTasks.length > 0 ? '全部' : undefined}
              onAction={() => router.push('/(tabs)/workbench')}
            />
            {pendingTasks.length > 0 ? (
              <GroupedList>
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
                      icon={meta.icon}
                      iconTone={meta.tone}
                      trailing={<Pill label={meta.label} tone={meta.tone} />}
                      chevron
                      onPress={() => setSelectedTask(task)}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState icon="checkmark.circle" title="暂无待办任务" />
            )}
          </View>

          <View style={{ gap: spacing.sm }}>
            <SectionHeader title="校历安排" />
            {upcomingCalendar.length > 0 ? (
              <GroupedList>
                {upcomingCalendar.slice(0, 4).map((item) => {
                  const badge = parseMonthDay(item.date);
                  return (
                    <Row
                      key={item.id}
                      title={item.name}
                      subtitle={
                        [formatDateRange(item.date, item.end_date), item.notes]
                          .filter(Boolean)
                          .join(' · ') || undefined
                      }
                      subtitleLines={1}
                      leading={
                        <View
                          style={[
                            styles.dateLeaf,
                            {
                              backgroundColor: colors.accentSoft,
                              borderRadius: radii.sm,
                            },
                          ]}>
                          <Text style={[typography.caption2, { color: colors.accent }]}>
                            {badge.month}
                          </Text>
                          <Text
                            style={[
                              typography.subheadline,
                              { color: colors.accent, fontWeight: '700', lineHeight: 18 },
                            ]}>
                            {badge.day}
                          </Text>
                        </View>
                      }
                      chevron
                      onPress={() => setSelectedCalendar(item)}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState icon="calendar" title="近期没有校历安排" />
            )}
          </View>
        </>
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      <Sheet
        visible={quickRecordOpen}
        title="快速记录"
        onClose={() => setQuickRecordOpen(false)}>
        <EmptyState
          icon="square.and.pencil"
          title="课堂记录即将开放写入"
          message="当前可从「班级」打开学生档案查看已有观察记录，写入入口将在下一阶段接入。"
          actionLabel="前往班级名册"
          onAction={() => {
            setQuickRecordOpen(false);
            router.push('/(tabs)/classes');
          }}
        />
      </Sheet>

      <Sheet
        visible={Boolean(selectedTask)}
        title="任务详情"
        onClose={() => setSelectedTask(null)}>
        {selectedTask ? (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <Pill
                  label={stageMeta(selectedTask.stage).label}
                  tone={stageMeta(selectedTask.stage).tone}
                  dot
                />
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

            <GroupedList>
              <Row
                title="截止日期"
                value={selectedTask.due_date ? formatShortDate(selectedTask.due_date) : '未设置'}
                icon="calendar"
              />
              <Row
                title="当前状态"
                value={stageMeta(selectedTask.stage).label}
                icon="flag"
              />
              <Row title="版本" value={`v${selectedTask.revision}`} icon="number" />
            </GroupedList>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={Boolean(selectedCalendar)}
        title="校历详情"
        onClose={() => setSelectedCalendar(null)}>
        {selectedCalendar ? (
          <Card>
            <View style={{ gap: spacing.xs }}>
              <Pill label={selectedCalendar.type || '校历安排'} tone="accent" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {selectedCalendar.name}
              </Text>
              <Text style={[typography.subheadline, { color: colors.accent }]}>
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  workspaceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 168,
  },
  workspaceDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryTile: {
    flex: 1,
    gap: 2,
  },
  dateLeaf: {
    width: 40,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
