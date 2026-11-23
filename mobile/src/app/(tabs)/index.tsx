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
  GildedShimmer,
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
    day: String(Number.parseInt(match[2], 10)).padStart(2, '0'),
  };
}

function formatHermesEyebrow(): string {
  const now = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const { greeting } = formatTodayHeader();
  return `${months[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')} · ${days[now.getDay()]} · ${greeting}`;
}

export default function TodayScreen() {
  const { colors, fonts, isDark, radii, setSkinPreference, spacing, typography } = useTheme();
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

  const visibleTimetable = scheduleScope === 'today' ? todayTimetable : timetable.slice(0, 8);
  const workspaceShort = activeWorkspace ? activeWorkspace.id.slice(0, 6).toUpperCase() : '未选择';

  const heroMood: PiMood =
    reviewTasks.length > 0 ? 'waving' : pendingTasks.length === 0 ? 'excited' : 'happy';

  return (
    <Screen
      title="今天"
      eyebrow={formatHermesEyebrow()}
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
          <View style={[styles.workspaceDot, { backgroundColor: colors.teal }]} />
          <Text numberOfLines={1} style={[typography.caption1, { color: colors.text }]}>
            {accountLabel || '工作区'} · {workspaceShort}
          </Text>
        </Pressable>
      }
      headerRight={
        <>
          <IconButton
            icon={isDark ? 'sun.max' : 'moon.stars'}
            accessibilityLabel="切换皮肤"
            variant="surface"
            size={36}
            onPress={() => setSkinPreference(isDark ? 'parchment' : 'obsidian')}
          />
          <IconButton
            icon="plus"
            accessibilityLabel="快速记录"
            variant="coral"
            size={36}
            onPress={() => setQuickRecordOpen(true)}
          />
          <IconButton
            icon="person.crop.circle"
            accessibilityLabel="账户与皮肤"
            variant="surface"
            size={36}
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
              color={colors.warning}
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
          {/* Hermes Obsidian & Antique Gold Hero Companion Card */}
          <Animated.View
            entering={FadeInDown.delay(35).springify().damping(18).stiffness(220)}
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
                  ? ['#192136', '#1A1A28', '#292018']
                  : ['#FDFBF5', '#F8F0DE', '#EFE3C8']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {/* 4-corner Hermes telemetry brackets */}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={[styles.corner, styles.cornerTL, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerTR, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerBL, { borderColor: colors.borderStrong }]} />
              <View style={[styles.corner, styles.cornerBR, { borderColor: colors.borderStrong }]} />
            </View>
            <GildedShimmer intervalMs={4800} />

            <View style={styles.heroLeft}>
              <Text
                style={[
                  typography.caption2,
                  {
                    color: colors.teal,
                    fontFamily: fonts.mono,
                    letterSpacing: 1,
                  },
                ]}>
                {boopNote ? 'EDUPI · BOOSTED ✨' : 'EDUPI · READY'}
              </Text>
              <Text numberOfLines={2} style={[typography.title3, { color: colors.text, marginTop: 4 }]}>
                今日{' '}
                <Text style={{ color: colors.accent, fontFamily: fonts.mono }}>
                  {todayTimetable.length}
                </Text>{' '}
                节课 ·{' '}
                <Text style={{ color: colors.teal, fontFamily: fonts.mono }}>
                  {pendingTasks.length}
                </Text>{' '}
                项待办
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                轻点像素猫头鹰触发翼振
              </Text>
            </View>

            <PiMascot
              size={106}
              mood={heroMood}
              interactive
              sparkles
              onBoop={() => {
                setBoopNote(true);
                setTimeout(() => setBoopNote(false), 1600);
              }}
            />
          </Animated.View>

          {/* 3 Hermes Monospace Zero-Padded Metric Tiles */}
          <View style={styles.summaryRow}>
            <View style={styles.summaryCell}>
              <Card padding="md" enteringDelay={80} style={styles.summaryTile}>
                <RollingNumber
                  value={todayTimetable.length}
                  padDigits={2}
                  lineHeight={38}
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 32,
                    fontWeight: '700',
                    color: colors.accent,
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                  今日课程
                </Text>
              </Card>
            </View>

            <View style={styles.summaryCell}>
              <Card
                padding="md"
                enteringDelay={125}
                onPress={() => router.push('/(tabs)/workbench')}
                style={styles.summaryTile}>
                <RollingNumber
                  value={pendingTasks.length}
                  padDigits={2}
                  lineHeight={38}
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 32,
                    fontWeight: '700',
                    color: colors.teal,
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                  待办任务
                </Text>
              </Card>
            </View>

            <View style={styles.summaryCell}>
              <Card
                padding="md"
                enteringDelay={170}
                onPress={() => router.push('/(tabs)/classes')}
                style={styles.summaryTile}>
                <RollingNumber
                  value={reviewTasks.length > 0 ? reviewTasks.length : students.length}
                  padDigits={2}
                  lineHeight={38}
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 32,
                    fontWeight: '700',
                    color: reviewTasks.length > 0 ? colors.warning : colors.accent,
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                  {reviewTasks.length > 0 ? '待确认' : '名学生'}
                </Text>
              </Card>
            </View>
          </View>

          {/* Timetable Card */}
          <Animated.View
            entering={FadeInDown.delay(215).springify().damping(18)}
            layout={LinearTransition.springify().damping(18).stiffness(240)}
            style={{ gap: spacing.sm }}>
            <SectionHeader
              title="课表"
              trailing={
                timetable.length > 0 ? (
                  <View style={{ width: 136 }}>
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
                  const isGold = index % 2 === 0;
                  return (
                    <Row
                      key={slot.id}
                      title={slot.subject || '课程'}
                      subtitle={detailParts.join(' · ') || undefined}
                      icon="book.closed.fill"
                      iconTone={isGold ? 'honey' : 'mint'}
                      trailing={
                        slot.class_name ? (
                          <Pill label={slot.class_name} tone={isGold ? 'honey' : 'mint'} />
                        ) : null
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
          </Animated.View>

          {/* Tasks Card with Elastic Right-Swipe Gesture */}
          <Animated.View
            entering={FadeInDown.delay(270).springify().damping(18)}
            style={{ gap: spacing.sm }}>
            <SectionHeader
              title="近期任务"
              actionLabel={pendingTasks.length > 0 ? '全部' : undefined}
              onAction={() => router.push('/(tabs)/workbench')}
            />
            {pendingTasks.length > 0 ? (
              <GroupedList footer="向右轻滑任务行可快速预览详情。">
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
              <EmptyState mood="excited" title="待办全部清空" />
            )}
          </Animated.View>

          {/* Calendar Card */}
          <Animated.View
            entering={FadeInDown.delay(320).springify().damping(18)}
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
                              backgroundColor: colors.surfaceSoft,
                              borderColor: colors.border,
                              borderRadius: radii.sm,
                            },
                          ]}>
                          <View
                            style={[
                              styles.dateLeafTop,
                              { backgroundColor: colors.accent },
                            ]}>
                            <Text
                              allowFontScaling={false}
                              style={[styles.dateLeafMonth, { color: colors.accentContrast }]}>
                              {badge.month}
                            </Text>
                          </View>
                          <Text
                            allowFontScaling={false}
                            style={[
                              typography.subheadline,
                              {
                                color: colors.text,
                                fontFamily: fonts.mono,
                                fontWeight: '700',
                                lineHeight: 22,
                              },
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
              <Card brackets>
                <View style={{ gap: spacing.xs }}>
                  <Pill label={selectedMeta.label} tone={selectedMeta.tone} dot />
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
                  value={selectedMeta.label}
                  icon="flag.fill"
                  iconTone="honey"
                />
                <Row title="版本" value={`v${selectedTask.revision}`} icon="number" iconTone="mint" />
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
          <Card brackets>
            <View style={{ gap: spacing.xs }}>
              <Pill label={selectedCalendar.type || '校历安排'} tone="honey" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {selectedCalendar.name}
              </Text>
              <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700' }]}>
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
    borderWidth: 1.2,
    maxWidth: 162,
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
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 8,
    paddingVertical: 14,
    borderWidth: 1.2,
    overflow: 'hidden',
    gap: 8,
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
    alignItems: 'center',
    paddingVertical: 14,
  },
  dateLeaf: {
    width: 42,
    height: 44,
    alignItems: 'center',
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  dateLeafTop: {
    width: '100%',
    paddingVertical: 2,
    alignItems: 'center',
  },
  dateLeafMonth: {
    fontSize: 10,
    fontWeight: '800',
  },
});
