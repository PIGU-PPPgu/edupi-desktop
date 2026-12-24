// M113: Calm Editorial SVG Completion Ring + Today Class Timeline Strip for Home Hero
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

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
  const { colors, radii, typography } = useTheme();
  const size = 46;
  const strokeWidth = 4;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - Math.max(0.06, metrics.ringRatio));
  const dotCount = Math.min(8, metrics.totalClasses);

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.separator,
          borderRadius: radii.md,
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`今日完成度 ${metrics.ringPercent}%，查看任务板`}
        onPress={() => {
          triggerLightHaptic();
          onPressTasks?.();
        }}
        style={({ pressed }) => [styles.ringWrap, { opacity: pressed ? 0.78 : 1 }]}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={colors.track}
            strokeWidth={strokeWidth}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={metrics.ringPercent >= 100 ? colors.success : colors.accent}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            fill="none"
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        </Svg>
        <View style={styles.ringCenter} pointerEvents="none">
          <Text
            style={[
              typography.caption2,
              {
                color: colors.text,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
                fontSize: 10,
              },
            ]}>
            {`${metrics.ringPercent}%`}
          </Text>
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="查看今日课表进度"
        onPress={() => {
          triggerLightHaptic();
          onPressClasses?.();
        }}
        style={({ pressed }) => [styles.metaCol, { opacity: pressed ? 0.78 : 1 }]}>
        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
          今日教学进度
        </Text>
        <Text
          numberOfLines={1}
          style={[
            typography.caption2,
            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
          ]}>
          {metrics.summaryText}
        </Text>
        {dotCount > 0 ? (
          <View style={styles.dotRow}>
            {Array.from({ length: dotCount }).map((_, idx) => {
              const done = idx < metrics.completedClasses;
              const active = idx === metrics.activeClassIdx;
              return (
                <View
                  key={`cls-dot-${idx}`}
                  style={[
                    styles.dot,
                    {
                      width: active ? 16 : 7,
                      backgroundColor: done
                        ? colors.success
                        : active
                          ? colors.accent
                          : colors.track,
                    },
                  ]}
                />
              );
            })}
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ringWrap: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCol: {
    flex: 1,
    gap: 3,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  dot: {
    height: 5,
    borderRadius: 3,
  },
});
