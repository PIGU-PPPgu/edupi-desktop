// Visual 2D Weekly Timetable Grid (M43)
// Mon–Fri (auto-expands to Sat/Sun if weekend classes exist) x Periods matrix:
// - Soft editorial subject-color coding (both Light & Dark harmonious)
// - Today column highlight + live BreathingDot on active class
// - Tap occupied cell -> edit/bind/prep; tap empty cell -> quick-add slot at exact day & period
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MobileTimetableItem } from '@/api';
import { useClassBellSettings } from '@/state/classBellStore';
import { useTheme } from '@/theme';
import { BreathingDot, Card, SymbolIcon, triggerLightHaptic } from '@/ui';
import { getIsoWeekday } from '@/utils/date';
import {
  computeTodaySlotHighlights,
  formatPeriodStartTime,
  resolveSubjectEditorialTone,
} from '@/utils/timetableVisualHelpers';

const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
};

export interface WeeklyTimetableGridProps {
  timetable: MobileTimetableItem[];
  onSelectSlot: (slot: MobileTimetableItem) => void;
  onQuickAddAt?: (dayOfWeek: number, period: number) => void;
}

export function WeeklyTimetableGrid({
  timetable,
  onSelectSlot,
  onQuickAddAt,
}: WeeklyTimetableGridProps) {
  const { colors, isDark, radii, typography } = useTheme();
  const { settings: bellSettings } = useClassBellSettings();
  const todayWeekday = getIsoWeekday();

  const { liveSlotId, nextSlotId } = useMemo(() => {
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    return computeTodaySlotHighlights(timetable, todayWeekday, nowMins, bellSettings);
  }, [bellSettings, timetable, todayWeekday]);

  const { days, periods, cellMap } = useMemo(() => {
    const hasWeekend = timetable.some((s) => (s.day_of_week ?? 1) >= 6);
    const dayList = hasWeekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
    let maxP = 6;
    const map = new Map<string, MobileTimetableItem[]>();
    for (const slot of timetable) {
      const d = slot.day_of_week ?? 1;
      const p = slot.period ?? 1;
      if (p > maxP && p <= 12) maxP = p;
      const key = `${d}-${p}`;
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    const periodList = Array.from({ length: maxP }, (_, idx) => idx + 1);
    return { days: dayList, periods: periodList, cellMap: map };
  }, [timetable]);

  const colWidth = days.length > 5 ? 70 : 62;

  return (
    <Card variant="surface" padding="sm">
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ minWidth: 38 + days.length * colWidth }}>
          {/* Day Headers */}
          <View style={[styles.row, { borderBottomColor: colors.separator, paddingBottom: 6 }]}>
            <View style={styles.periodCol}>
              <Text style={[typography.caption2, { color: colors.textDim }]}>节次</Text>
            </View>
            {days.map((d) => {
              const isToday = d === todayWeekday;
              return (
                <View
                  key={d}
                  style={[
                    styles.dayHeaderCell,
                    {
                      width: colWidth,
                      backgroundColor: isToday ? colors.accentSoft : 'transparent',
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      {
                        color: isToday ? colors.accent : colors.textMuted,
                        fontWeight: isToday ? '700' : '600',
                      },
                    ]}>
                    {DAY_LABELS[d]}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Period Rows */}
          <View style={{ gap: 5, marginTop: 6 }}>
            {periods.map((p) => (
              <View key={p} style={styles.row}>
                <View style={styles.periodCol}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                    {p}
                  </Text>
                  {formatPeriodStartTime(p, bellSettings) ? (
                    <Text
                      style={{
                        fontSize: 8.5,
                        color: colors.textDim,
                        opacity: 0.78,
                        fontVariant: ['tabular-nums'],
                      }}>
                      {formatPeriodStartTime(p, bellSettings)}
                    </Text>
                  ) : null}
                </View>
                {days.map((d) => {
                  const slots = cellMap.get(`${d}-${p}`) ?? [];
                  const isToday = d === todayWeekday;
                  const first = slots[0] ?? null;

                  if (!first) {
                    return (
                      <Pressable
                        key={`${d}-${p}`}
                        accessibilityRole="button"
                        accessibilityLabel={`在${DAY_LABELS[d]}第${p}节添加课程`}
                        onPress={() => {
                          if (!onQuickAddAt) return;
                          triggerLightHaptic();
                          onQuickAddAt(d, p);
                        }}
                        style={[
                          styles.emptyCell,
                          {
                            width: colWidth - 4,
                            marginHorizontal: 2,
                            backgroundColor: isToday ? colors.surfaceSoft : 'transparent',
                            borderColor: colors.separator,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        {onQuickAddAt ? (
                          <SymbolIcon name="plus" size={10} color={colors.borderStrong} />
                        ) : null}
                      </Pressable>
                    );
                  }

                  const tone = resolveSubjectEditorialTone(first.subject || first.class_name, isDark);
                  const isLive = first.id === liveSlotId;
                  const isNext = !isLive && first.id === nextSlotId;
                  const hasOverride = Boolean(first.notes?.startsWith('['));

                  return (
                    <Pressable
                      key={`${d}-${p}`}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        onSelectSlot(first);
                      }}
                      style={({ pressed }) => [
                        styles.courseCell,
                        {
                          width: colWidth - 4,
                          marginHorizontal: 2,
                          backgroundColor: tone.bg,
                          borderColor: isLive
                            ? colors.accent
                            : isNext
                              ? colors.accentBorder
                              : tone.border,
                          borderWidth: isLive ? 1.5 : isNext ? 1 : StyleSheet.hairlineWidth,
                          borderRadius: radii.sm,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}>
                      <View style={styles.cellTopRow}>
                        <Text
                          numberOfLines={1}
                          style={[typography.caption2, { color: tone.fg, fontWeight: '600', flex: 1 }]}>
                          {first.subject || '课程'}
                        </Text>
                        {isLive ? (
                          <BreathingDot size={6} color={colors.accent} />
                        ) : hasOverride ? (
                          <View
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: 2.5,
                              backgroundColor: colors.warning,
                            }}
                          />
                        ) : null}
                      </View>
                      {first.class_name ? (
                        <Text
                          numberOfLines={1}
                          style={[styles.classTag, { color: tone.fg, opacity: 0.85 }]}>
                          {isNext ? `下节·${first.class_name}` : first.class_name}
                        </Text>
                      ) : isNext ? (
                        <Text
                          numberOfLines={1}
                          style={[styles.classTag, { color: colors.accent, fontWeight: '700' }]}>
                          下一节
                        </Text>
                      ) : null}
                      {slots.length > 1 ? (
                        <Text style={[styles.conflictTag, { color: colors.danger }]}>
                          +{slots.length - 1} 冲突
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 0,
  },
  periodCol: {
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dayHeaderCell: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  emptyCell: {
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  courseCell: {
    minHeight: 48,
    paddingHorizontal: 6,
    paddingVertical: 6,
    justifyContent: 'space-between',
    gap: 2,
  },
  cellTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  classTag: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '500',
  },
  conflictTag: {
    fontSize: 9,
    fontWeight: '700',
  },
});
