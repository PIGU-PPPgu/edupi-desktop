import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { type MobileCalendarItem, type MobileTimetableItem } from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import {
  useAddCalendarItemMutation,
  useAddTimetableSlotMutation,
  useDashboardData,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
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
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatDateRange, formatPeriodLabel, formatWeekdayLabel, getTodayIso } from '@/utils/date';

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 7];

function normalizeWeekdayNumber(day: string | number | null | undefined): number {
  if (typeof day === 'number') return day >= 1 && day <= 7 ? day : 1;
  const raw = String(day ?? '').trim().toLowerCase();
  if (/^[1-7]$/.test(raw)) return Number.parseInt(raw, 10);
  if (raw.includes('一') || raw.startsWith('mon')) return 1;
  if (raw.includes('二') || raw.startsWith('tue')) return 2;
  if (raw.includes('三') || raw.startsWith('wed')) return 3;
  if (raw.includes('四') || raw.startsWith('thu')) return 4;
  if (raw.includes('五') || raw.startsWith('fri')) return 5;
  if (raw.includes('六') || raw.startsWith('sat')) return 6;
  if (raw.includes('日') || raw.includes('天') || raw.startsWith('sun')) return 7;
  return 1;
}

function formatCompactMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '待定';
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return '—';
  return `${Number.parseInt(match[1], 10)}/${Number.parseInt(match[2], 10)}`;
}

export default function ScheduleScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { query, timetable, calendar } = useDashboardData();
  const addCalendarMutation = useAddCalendarItemMutation();
  const addTimetableMutation = useAddTimetableSlotMutation();

  const [mode, setMode] = useState<'timetable' | 'calendar'>('timetable');
  const [accountOpen, setAccountOpen] = useState(false);
  const [selectedCalendar, setSelectedCalendar] = useState<MobileCalendarItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // Add timetable form state
  const [slotDay, setSlotDay] = useState(1);
  const [slotPeriod, setSlotPeriod] = useState('1');
  const [slotSubject, setSlotSubject] = useState('');
  const [slotClass, setSlotClass] = useState('');
  const [slotNotes, setSlotNotes] = useState('');

  // Add calendar form state
  const [calName, setCalName] = useState('');
  const [calDate, setCalDate] = useState(getTodayIso());
  const [calType, setCalType] = useState('教学安排');
  const [calNotes, setCalNotes] = useState('');

  const todayWeekday = (() => {
    const jsDay = new Date().getDay();
    return jsDay === 0 ? 7 : jsDay;
  })();

  const groupedTimetable = useMemo(() => {
    const groups = new Map<number, MobileTimetableItem[]>();
    for (const slot of timetable) {
      const dayNum = normalizeWeekdayNumber(slot.day_of_week);
      const list = groups.get(dayNum) ?? [];
      list.push(slot);
      groups.set(dayNum, list);
    }
    return WEEKDAY_ORDER.filter((day) => (groups.get(day)?.length ?? 0) > 0).map((day) => ({
      day,
      label: formatWeekdayLabel(day) || `周${day}`,
      slots: groups.get(day)!,
    }));
  }, [timetable]);

  const openAddSheet = () => {
    setSlotDay(todayWeekday);
    setSlotPeriod('1');
    setSlotSubject('');
    setSlotClass('');
    setSlotNotes('');
    setCalName('');
    setCalDate(getTodayIso());
    setCalType('教学安排');
    setCalNotes('');
    setAddOpen(true);
  };

  const handleSaveTimetable = async () => {
    const periodNum = Number.parseInt(slotPeriod, 10);
    if (!slotSubject.trim() || !Number.isInteger(periodNum) || periodNum < 1 || periodNum > 12) {
      triggerErrorHaptic();
      showToast('请填写学科和有效节次（1-12）', 'warning');
      return;
    }
    try {
      await addTimetableMutation.mutateAsync({
        dayOfWeek: slotDay,
        period: periodNum,
        subject: slotSubject.trim(),
        className: slotClass.trim() || null,
        notes: slotNotes.trim() || null,
      });
      triggerSuccessHaptic();
      showToast('已新增课表安排并同步', 'success');
      setAddOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存课表失败', 'error');
    }
  };

  const handleSaveCalendar = async () => {
    if (!calName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(calDate.trim())) {
      triggerErrorHaptic();
      showToast('请填写事项名称与 YYYY-MM-DD 日期', 'warning');
      return;
    }
    try {
      await addCalendarMutation.mutateAsync({
        name: calName.trim(),
        date: calDate.trim(),
        type: calType.trim() || '教学安排',
        notes: calNotes.trim() || null,
      });
      triggerSuccessHaptic();
      showToast('已新增校历安排并同步', 'success');
      setAddOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存校历失败', 'error');
    }
  };

  return (
    <Screen
      title="日程"
      eyebrow={`周课表 ${timetable.length} 节 · 校历 ${calendar.length} 项`}
      background="plain"
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
      }}
      headerRight={
        <>
          <IconButton
            icon="plus"
            accessibilityLabel={mode === 'timetable' ? '新增课节' : '新增校历'}
            variant="accent"
            size={30}
            onPress={openAddSheet}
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
      <SegmentedControl
        value={mode}
        onChange={setMode}
        options={[
          { value: 'timetable', label: '周课表', badge: timetable.length },
          { value: 'calendar', label: '校历安排', badge: calendar.length },
        ]}
      />

      {query.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
        </View>
      ) : mode === 'timetable' ? (
        groupedTimetable.length > 0 ? (
          <View style={{ gap: spacing.lg }}>
            {groupedTimetable.map((group) => (
              <View key={group.day} style={{ gap: spacing.xs }}>
                <SectionHeader
                  title={group.day === todayWeekday ? `${group.label} · 今天` : group.label}
                />
                <GroupedList variant="flat">
                  {group.slots.map((slot) => (
                    <Row
                      key={slot.id}
                      title={slot.subject || '课程'}
                      subtitle={slot.notes || undefined}
                      leading={
                        <Text style={[typography.caption1, styles.leftCol, { color: colors.textDim }]}>
                          {formatPeriodLabel(slot.period) || '课节'}
                        </Text>
                      }
                      trailing={
                        slot.class_name ? <Pill label={slot.class_name} tone="neutral" /> : null
                      }
                    />
                  ))}
                </GroupedList>
              </View>
            ))}
          </View>
        ) : (
          <EmptyState
            icon="calendar.badge.clock"
            title="暂无周课表"
            actionLabel="新增课节"
            onAction={openAddSheet}
          />
        )
      ) : calendar.length > 0 ? (
        <GroupedList variant="flat">
          {calendar.map((item) => (
            <Row
              key={item.id}
              title={item.name}
              subtitle={item.notes || formatDateRange(item.date, item.end_date) || undefined}
              subtitleLines={1}
              leading={
                <Text style={[typography.caption1, styles.leftCol, { color: colors.textMuted }]}>
                  {formatCompactMonthDay(item.date)}
                </Text>
              }
              trailing={item.type ? <Pill label={item.type} tone="neutral" /> : null}
              onPress={() => setSelectedCalendar(item)}
            />
          ))}
        </GroupedList>
      ) : (
        <EmptyState
          icon="calendar"
          title="暂无校历安排"
          actionLabel="新增校历"
          onAction={openAddSheet}
        />
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      <Sheet
        visible={addOpen}
        title={mode === 'timetable' ? '新增课表课节' : '新增校历安排'}
        onClose={() => setAddOpen(false)}>
        {mode === 'timetable' ? (
          <View style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                星期
              </Text>
              <View style={styles.weekdayRow}>
                {WEEKDAY_ORDER.map((day) => {
                  const active = slotDay === day;
                  return (
                    <Pressable
                      key={day}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setSlotDay(day);
                      }}
                      style={[
                        styles.dayChip,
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
                        {formatWeekdayLabel(day)?.replace('周', '') || String(day)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ width: 96, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  第几节
                </Text>
                <TextInput
                  value={slotPeriod}
                  onChangeText={setSlotPeriod}
                  keyboardType="number-pad"
                  placeholder="1"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  学科 / 课程名
                </Text>
                <TextInput
                  value={slotSubject}
                  onChangeText={setSlotSubject}
                  placeholder="例如：数学"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                班级
              </Text>
              <TextInput
                value={slotClass}
                onChangeText={setSlotClass}
                placeholder="例如：初二（1）班"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                备课备注
              </Text>
              <TextInput
                value={slotNotes}
                onChangeText={setSlotNotes}
                placeholder="教学重点或随堂安排（可选）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <Button
              title={addTimetableMutation.isPending ? '正在保存…' : '保存课节'}
              onPress={() => void handleSaveTimetable()}
              loading={addTimetableMutation.isPending}
              disabled={!slotSubject.trim() || addTimetableMutation.isPending}
              fullWidth
              size="lg"
            />
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                事项名称
              </Text>
              <TextInput
                value={calName}
                onChangeText={setCalName}
                placeholder="例如：期中数学教研复盘"
                placeholderTextColor={colors.textDim}
                autoFocus
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  日期
                </Text>
                <TextInput
                  value={calDate}
                  onChangeText={setCalDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numbers-and-punctuation"
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  类型
                </Text>
                <TextInput
                  value={calType}
                  onChangeText={setCalType}
                  placeholder="教学安排 / 考试 / 活动"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                备注
              </Text>
              <TextInput
                value={calNotes}
                onChangeText={setCalNotes}
                placeholder="补充说明（可选）"
                placeholderTextColor={colors.textDim}
                multiline
                textAlignVertical="top"
                style={[
                  typography.body,
                  styles.textArea,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <Button
              title={addCalendarMutation.isPending ? '正在保存…' : '保存校历'}
              onPress={() => void handleSaveCalendar()}
              loading={addCalendarMutation.isPending}
              disabled={!calName.trim() || addCalendarMutation.isPending}
              fullWidth
              size="lg"
            />
          </View>
        )}
      </Sheet>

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
    </Screen>
  );
}

const styles = StyleSheet.create({
  leftCol: {
    width: 46,
    fontVariant: ['tabular-nums'],
  },
  weekdayRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dayChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 84,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
