import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type MobileCalendarItem, type MobileTimetableItem } from '@/api';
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
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
} from '@/ui';
import { formatDateRange, formatPeriodLabel, formatWeekdayLabel } from '@/utils/date';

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
  const { colors, spacing, typography } = useTheme();
  const { query, timetable, calendar } = useDashboardData();

  const [mode, setMode] = useState<'timetable' | 'calendar'>('timetable');
  const [accountOpen, setAccountOpen] = useState(false);
  const [selectedCalendar, setSelectedCalendar] = useState<MobileCalendarItem | null>(null);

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
        <IconButton
          icon="ellipsis"
          accessibilityLabel="账户与设置"
          variant="ghost"
          size={34}
          onPress={() => setAccountOpen(true)}
        />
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
          <EmptyState icon="calendar.badge.clock" title="暂无周课表" />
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
        <EmptyState icon="calendar" title="暂无校历安排" />
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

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
});
