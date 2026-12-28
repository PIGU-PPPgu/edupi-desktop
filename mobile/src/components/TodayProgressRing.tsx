// Minimal Linear/Things-3 inline progress bar for Home Hero (zero nested card-inside-card clutter)
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { triggerLightHaptic } from '@/ui';
import type { TodayRhythmMetrics } from '@/utils/todayRhythmMetrics';

interface TodayProgressRingProps {
  metrics: TodayRhythmMetrics;
  onPressClasses?: () => void;
  onPressTasks?: () => void;
}

export function TodayProgressRing({
  metrics,
  onPressClasses,
  onPressTasks,
}: TodayProgressRingProps) {
  const { colors, typography } = useTheme();
  const pct = Math.max(0, Math.min(100, Math.round(metrics.ringPercent)));
  const fillPct = Math.max(pct > 0 ? 4 : 0, pct);
  const barColor = pct >= 100 ? colors.success : colors.accent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`今日教学进度 ${pct}%，${metrics.summaryText}`}
      onPress={() => {
        triggerLightHaptic();
        if (onPressClasses) onPressClasses();
        else onPressTasks?.();
      }}
      style={({ pressed }) => [styles.wrap, { opacity: pressed ? 0.72 : 1 }]}>
      <View style={styles.labelRow}>
        <Text
          numberOfLines={1}
          style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          {metrics.summaryText}
        </Text>
        <Text
          style={[
            typography.caption1,
            {
              color: pct >= 100 ? colors.success : colors.text,
              fontWeight: '600',
              fontVariant: ['tabular-nums'],
            },
          ]}>
          {`${pct}%`}
        </Text>
      </View>

      <View style={[styles.track, { backgroundColor: colors.track }]}>
        <View
          style={[
            styles.fill,
            {
              width: `${fillPct}%`,
              backgroundColor: barColor,
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 7,
    paddingVertical: 2,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  track: {
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
    width: '100%',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
});
