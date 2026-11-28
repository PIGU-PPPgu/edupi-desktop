// Visual 2D Weekly Timetable Grid (M43)
// Mon–Fri (auto-expands to Sat/Sun if weekend classes exist) x Periods matrix:
// - Soft editorial subject-color coding (both Light & Dark harmonious)
// - Today column highlight + live BreathingDot on active class
// - Tap occupied cell -> edit/bind/prep; tap empty cell -> quick-add slot at exact day & period
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MobileTimetableItem } from '@/api';
import { useTheme } from '@/theme';
import { BreathingDot, Card, SymbolIcon, triggerLightHaptic } from '@/ui';
import { getIsoWeekday } from '@/utils/date';

const PERIOD_START_MINUTES: Record<number, number> = {
  1: 8 * 60,
  2: 8 * 60 + 55,
  3: 10 * 60,
  4: 10 * 60 + 55,
  5: 14 * 60,
  6: 14 * 60 + 55,
  7: 15 * 60 + 50,
  8: 16 * 60 + 45,
};

const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
};

const LIGHT_SUBJECT_TONES = [
  { bg: 'rgba(217, 84, 30, 0.12)', border: 'rgba(217, 84, 30, 0.30)', fg: '#A63A10' },
  { bg: 'rgba(46, 82, 64, 0.12)', border: 'rgba(46, 82, 64, 0.28)', fg: '#234232' },
  { bg: 'rgba(37, 99, 235, 0.10)', border: 'rgba(37, 99, 235, 0.25)', fg: '#1D4ED8' },
  { bg: 'rgba(124, 58, 237, 0.10)', border: 'rgba(124, 58, 237, 0.25)', fg: '#6D28D9' },
  { bg: 'rgba(180, 83, 9, 0.11)', border: 'rgba(180, 83, 9, 0.28)', fg: '#92400E' },
  { bg: 'rgba(15, 118, 110, 0.11)', border: 'rgba(15, 118, 110, 0.28)', fg: '#115E59' },
];

const DARK_SUBJECT_TONES = [
  { bg: 'rgba(47, 107, 255, 0.18)', border: 'rgba(47, 107, 255, 0.40)', fg: '#93B8FF' },
  { bg: 'rgba(132, 184, 155, 0.16)', border: 'rgba(132, 184, 155, 0.36)', fg: '#A3D4B8' },
  { bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.36)', fg: '#FCD34D' },
  { bg: 'rgba(167, 139, 250, 0.16)', border: 'rgba(167, 139, 250, 0.36)', fg: '#C4B5FD' },
  { bg: 'rgba(244, 114, 182, 0.15)', border: 'rgba(244, 114, 182, 0.34)', fg: '#F9A8D4' },
  { bg: 'rgba(45, 212, 191, 0.15)', border: 'rgba(45, 212, 191, 0.34)', fg: '#5EEAD4' },
];

function subjectHash(subject: string): number {
  let h = 0;
  for (let i = 0; i < subject.length; i += 1) {
    h = (h * 31 + subject.charCodeAt(i)) >>> 0;
  }
  return h;
}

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
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const todayWeekday = getIsoWeekday();

  const liveSlotId = useMemo(() => {
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    for (const s of timetable) {
      if ((s.day_of_week ?? 0) !== todayWeekday) continue;
      const p = Number(s.period ?? 0);
      const start = PERIOD_START_MINUTES[p];
      if (typeof start === 'number' && nowMins >= start && nowMins < start + 45) {
        return s.id;
      }
    }
    return null;
  }, [timetable, todayWeekday]);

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

  const tones = isDark ? DARK_SUBJECT_TONES : LIGHT_SUBJECT_TONES;
  const colWidth = days.length > 5 ? 70 : 62;

  return (
    <Card variant="surface" padding="sm">
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ minWidth: 34 + days.length * colWidth }}>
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
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                    {p}
                  </Text>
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

                  const tone = tones[subjectHash(first.subject || first.class_name || '课') % tones.length];
                  const isLive = first.id === liveSlotId;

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
                          borderColor: isLive ? colors.accent : tone.border,
                          borderWidth: isLive ? 1.5 : StyleSheet.hairlineWidth,
                          borderRadius: radii.sm,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}>
                      <View style={styles.cellTopRow}>
                        <Text
                          numberOfLines={1}
                          style={[typography.caption2, { color: tone.fg, fontWeight: '700', flex: 1 }]}>
                          {first.subject || '课程'}
                        </Text>
                        {isLive ? <BreathingDot size={6} color={colors.accent} /> : null}
                      </View>
                      {first.class_name ? (
                        <Text
                          numberOfLines={1}
                          style={[styles.classTag, { color: tone.fg, opacity: 0.85 }]}>
                          {first.class_name}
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
      <Text
        style={[
          typography.caption2,
          { color: colors.textDim, marginTop: spacing.xs, textAlign: 'center' },
        ]}>
        轻点课程格查看/编辑或一键备课 · 轻点空格快速加课
      </Text>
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
    width: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayHeaderCell: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
  },
  emptyCell: {
    minHeight: 46,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  courseCell: {
    minHeight: 46,
    paddingHorizontal: 5,
    paddingVertical: 5,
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
