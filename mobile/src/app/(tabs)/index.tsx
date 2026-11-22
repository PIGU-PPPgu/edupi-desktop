import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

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
  PiMascot,
  type PiMood,
  RollingNumber,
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
  {
    label: string;
    tone: 'neutral' | 'sky' | 'peach' | 'mint';
    icon: 'circle' | 'clock.fill' | 'exclamationmark.circle.fill' | 'checkmark.circle.fill';
  }
> = {
  todo: { label: '待开始', tone: 'neutral', icon: 'circle' },
  progress: { label: '进行中', tone: 'sky', icon: 'clock.fill' },
  review: { label: '待确认', tone: 'peach', icon: 'exclamationmark.circle.fill' },
  done: { label: '已完成', tone: 'mint', icon: 'checkmark.circle.fill' },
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
  const { colors, isDark, radii, spacing, typography } = useTheme();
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
  const [boopNote, setBoopNote] = useState(false);

  const { greeting, dateLabel } = formatTodayHeader();
  const visibleTimetable = scheduleScope === 'today' ? todayTimetable : timetable.slice(0, 8);
  const workspaceShort = activeWorkspace ? activeWorkspace.id.slice(0, 6).toUpperCase() : '未选择';

  const heroMood: PiMood =
    reviewTasks.length > 0 ? 'waving' : pendingTasks.length === 0 ? 'excited' : 'happy';

  const heroLine = boopNote
    ? '小派加油打气中 ✨'
    : pendingTasks.length > 0
      ? `${todayTimetable.length} 节课程 · ${pendingTasks.length} 项待办`
      : todayTimetable.length > 0
        ? `今日 ${todayTimetable.length} 节课程，待办已清空`
        : '今天安排很轻松';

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
              borderBottomColor: colors.cardLip,
              borderRadius: radii.pill,
            },
          ]}>
          <View style={[styles.workspaceDot, { backgroundColor: colors.mint }]} />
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
            variant="coral"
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
        <Card tone="peach" enteringDelay={30}>
          <View style={styles.errorRow}>
            <SymbolIcon
              name="exclamationmark.triangle.fill"
              size={18}
              color={colors.coral}
              weight="bold"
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
              <Text style={[typography.footnote, { color: colors.accent, fontWeight: '700' }]}>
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
          {/* Interactive Hero Companion Card with Live Tap-to-Boop Pi Mascot */}
          <Animated.View
            entering={FadeInDown.delay(40).springify().damping(16).stiffness(210)}
            style={[
              styles.heroCard,
              {
                backgroundColor: colors.surface,
                borderRadius: radii.xl,
                borderColor: colors.candy.sky.border,
                borderBottomColor: colors.candy.sky.lip,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <LinearGradient
              colors={
                isDark
                  ? ['#282D5C', '#242147']
                  : ['#DCEBFF', '#FFF3E4']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.heroLeft}>
              <Pill
                label={greeting}
                tone={reviewTasks.length > 0 ? 'peach' : 'sky'}
                dot
                pulse
              />
              <Text
                numberOfLines={2}
                style={[typography.title2, { color: colors.text, marginTop: 6 }]}>
                {heroLine}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2 }]}>
                点一点小派试试看
              </Text>
            </View>
            <PiMascot
              size={98}
              mood={heroMood}
              interactive
              sparkles
              onBoop={() => {
                setBoopNote(true);
                setTimeout(() => setBoopNote(false), 1800);
              }}
            />
          </Animated.View>

          {/* 3 Candy-Pastel Bento KPI Tiles with Mechanical RollingNumber */}
          <View style={styles.summaryRow}>
            <View style={styles.summaryCell}>
              <Card
                tone="sky"
                style={styles.summaryTile}
                padding="md"
                enteringDelay={90}>
                <View style={[styles.kpiIcon, { backgroundColor: colors.candy.sky.bg }]}>
                  <SymbolIcon name="book.closed.fill" size={14} color="#FFFFFF" weight="bold" />
                </View>
                <RollingNumber
                  value={todayTimetable.length}
                  lineHeight={34}
                  style={{ ...typography.title1, color: colors.text }}
                />
                <Text style={[typography.caption1, { color: colors.candy.sky.fg }]}>今日课程</Text>
              </Card>
            </View>

            <View style={styles.summaryCell}>
              <Card
                tone="berry"
                style={styles.summaryTile}
                padding="md"
                enteringDelay={140}
                onPress={() => router.push('/(tabs)/workbench')}>
                <View style={[styles.kpiIcon, { backgroundColor: colors.candy.berry.bg }]}>
                  <SymbolIcon name="checklist" size={14} color="#FFFFFF" weight="bold" />
                </View>
                <RollingNumber
                  value={pendingTasks.length}
                  lineHeight={34}
                  style={{ ...typography.title1, color: colors.text }}
                />
                <Text style={[typography.caption1, { color: colors.candy.berry.fg }]}>待办任务</Text>
              </Card>
            </View>

            <View style={styles.summaryCell}>
              <Card
                tone={reviewTasks.length > 0 ? 'peach' : 'mint'}
                style={styles.summaryTile}
                padding="md"
                enteringDelay={190}
                onPress={() => router.push('/(tabs)/classes')}>
                <View
                  style={[
                    styles.kpiIcon,
                    {
                      backgroundColor:
                        reviewTasks.length > 0 ? colors.candy.peach.bg : colors.candy.mint.bg,
                    },
                  ]}>
                  <SymbolIcon
                    name={reviewTasks.length > 0 ? 'sparkles' : 'person.2.fill'}
                    size={14}
                    color="#FFFFFF"
                    weight="bold"
                  />
                </View>
                <RollingNumber
                  value={reviewTasks.length > 0 ? reviewTasks.length : students.length}
                  lineHeight={34}
                  style={{ ...typography.title1, color: colors.text }}
                />
                <Text
                  style={[
                    typography.caption1,
                    {
                      color:
                        reviewTasks.length > 0 ? colors.candy.peach.fg : colors.candy.mint.fg,
                    },
                  ]}>
                  {reviewTasks.length > 0 ? '待确认' : '名学生'}
                </Text>
              </Card>
            </View>
          </View>

          {/* Timetable Section with Jelly SegmentedControl & Spring Layout Transition */}
          <Animated.View
            entering={FadeInDown.delay(230).springify().damping(17)}
            layout={LinearTransition.springify().damping(18).stiffness(240)}
            style={{ gap: spacing.sm }}>
            <SectionHeader
              title="课表"
              trailing={
                timetable.length > 0 ? (
                  <View style={{ width: 138 }}>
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
                {visibleTimetable.map((slot, index) => {
                  const weekday = formatWeekdayLabel(slot.day_of_week);
                  const period = formatPeriodLabel(slot.period);
                  const detailParts = [
                    scheduleScope === 'week' ? weekday : null,
                    period,
                    slot.notes,
                  ].filter(Boolean);
                  const rowTones = ['sky', 'mint', 'berry', 'honey'] as const;
                  const tone = rowTones[index % rowTones.length];
                  return (
                    <Row
                      key={slot.id}
                      title={slot.subject || '课程'}
                      subtitle={detailParts.join(' · ') || undefined}
                      icon="book.closed.fill"
                      iconTone={tone}
                      trailing={
                        slot.class_name ? <Pill label={slot.class_name} tone={tone} /> : null
                      }
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState
                mood="sleepy"
                title={scheduleScope === 'today' ? '今日无排课' : '暂无课表'}
                actionLabel={
                  scheduleScope === 'today' && timetable.length > 0
                    ? `看看本周 (${timetable.length})`
                    : undefined
                }
                onAction={
                  scheduleScope === 'today' && timetable.length > 0
                    ? () => setScheduleScope('week')
                    : undefined
                }
              />
            )}
          </Animated.View>

          {/* Tasks Section with Elastic Right-Swipe Gesture */}
          <Animated.View
            entering={FadeInDown.delay(290).springify().damping(17)}
            style={{ gap: spacing.sm }}>
            <SectionHeader
              title="近期任务"
              actionLabel={pendingTasks.length > 0 ? '全部' : undefined}
              onAction={() => router.push('/(tabs)/workbench')}
            />
            {pendingTasks.length > 0 ? (
              <GroupedList footer="向右轻滑任务卡片可快速预览详情。">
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
                      swipeActionLabel="详情"
                      swipeActionIcon="sparkles"
                      onSwipeAction={() => setSelectedTask(task)}
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState mood="excited" title="待办全部完成啦" />
            )}
          </Animated.View>

          {/* Calendar Section with Cute Tear-Off Calendar Leaf Badges */}
          <Animated.View
            entering={FadeInDown.delay(350).springify().damping(17)}
            style={{ gap: spacing.sm }}>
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
                              backgroundColor: colors.surface,
                              borderColor: colors.candy.peach.border,
                              borderBottomColor: colors.candy.peach.lip,
                              borderRadius: radii.sm,
                            },
                          ]}>
                          <View
                            style={[
                              styles.dateLeafTop,
                              { backgroundColor: colors.coral },
                            ]}>
                            <Text allowFontScaling={false} style={styles.dateLeafMonth}>
                              {badge.month}
                            </Text>
                          </View>
                          <Text
                            allowFontScaling={false}
                            style={[
                              typography.subheadline,
                              { color: colors.text, fontWeight: '800', lineHeight: 22 },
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
              <EmptyState mood="happy" title="近期没有校历安排" />
            )}
          </Animated.View>
        </>
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      <Sheet
        visible={quickRecordOpen}
        title="快速记录"
        onClose={() => setQuickRecordOpen(false)}>
        <EmptyState
          mood="waving"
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
        {selectedTask ? (() => {
          const selectedMeta = stageMeta(selectedTask.stage);
          return (
          <View style={{ gap: spacing.md }}>
            <Card tone={selectedMeta.tone === 'neutral' ? 'surface' : selectedMeta.tone}>
              <View style={{ gap: spacing.xs }}>
                <Pill
                  label={selectedMeta.label}
                  tone={selectedMeta.tone}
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
                iconTone="peach"
              />
              <Row
                title="当前状态"
                value={stageMeta(selectedTask.stage).label}
                icon="flag.fill"
                iconTone="sky"
              />
              <Row title="版本" value={`v${selectedTask.revision}`} icon="number" iconTone="berry" />
            </GroupedList>
          </View>
          );
        })() : null}
      </Sheet>

      <Sheet
        visible={Boolean(selectedCalendar)}
        title="校历详情"
        onClose={() => setSelectedCalendar(null)}>
        {selectedCalendar ? (
          <Card tone="peach">
            <View style={{ gap: spacing.xs }}>
              <Pill label={selectedCalendar.type || '校历安排'} tone="peach" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {selectedCalendar.name}
              </Text>
              <Text style={[typography.subheadline, { color: colors.coral, fontWeight: '700' }]}>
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
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    maxWidth: 176,
  },
  workspaceDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 14,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    gap: 8,
  },
  heroLeft: {
    flex: 1,
    gap: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCell: {
    flex: 1,
  },
  summaryTile: {
    gap: 4,
  },
  kpiIcon: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dateLeaf: {
    width: 44,
    height: 46,
    alignItems: 'center',
    borderWidth: 1.5,
    borderBottomWidth: 3,
    overflow: 'hidden',
  },
  dateLeafTop: {
    width: '100%',
    paddingVertical: 2,
    alignItems: 'center',
  },
  dateLeafMonth: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
