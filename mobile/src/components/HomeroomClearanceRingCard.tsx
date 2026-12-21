// M116: Apple-Fitness-inspired Calm Editorial Daily Clearance Ring for Homeroom
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';
import { SymbolIcon, triggerLightHaptic } from '@/ui';
import { PiPlanetMiniEmblem } from '@/components/PiPlanetDecor';
import type {
  HomeroomClearanceKey,
  HomeroomDailyClearance,
} from '@/utils/homeroomCloseoutMetrics';

interface HomeroomClearanceRingCardProps {
  clearance: HomeroomDailyClearance;
  onPressItem: (id: HomeroomClearanceKey) => void;
}

export function HomeroomClearanceRingCard({
  clearance,
  onPressItem,
}: HomeroomClearanceRingCardProps) {
  const { colors, isDark, isPiPlanet, radii, shadows, typography } = useTheme();
  const size = 46;
  const strokeWidth = 4;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - Math.max(0.08, clearance.ratio));

  return (
    <View
      style={[
        styles.card,
        shadows.sm,
        {
          backgroundColor: colors.surface,
          borderColor: clearance.allClear ? colors.success : colors.border,
          borderRadius: radii.lg,
        },
      ]}>
      <View style={styles.topRow}>
        <View style={styles.ringWrap}>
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
              stroke={clearance.allClear ? colors.success : colors.accent}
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
                  color: clearance.allClear ? colors.success : colors.text,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                },
              ]}>
              {`${clearance.doneCount}/${clearance.totalCount}`}
            </Text>
          </View>
        </View>

        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
            {clearance.allClear ? '今日班务已全部清零' : '今日班务清零进度'}
          </Text>
          <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
            {clearance.allClear
              ? '考勤、值日与班级跟进均无积压，安心下班'
              : '轻点下方未完成胶囊，直达对应处理界面'}
          </Text>
        </View>
        {isPiPlanet && !isDark && clearance.allClear ? (
          <PiPlanetMiniEmblem variant="badge" size={34} />
        ) : null}
      </View>

      <View style={styles.grid}>
        {clearance.items.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}：${item.statusText}`}
            onPress={() => {
              triggerLightHaptic();
              onPressItem(item.id);
            }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: item.done
                  ? colors.surfaceSoft
                  : pressed
                    ? colors.accentSoft
                    : colors.canvas,
                borderColor: item.done ? colors.separator : colors.accentBorder,
                borderRadius: radii.md,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}>
            <SymbolIcon
              name={item.done ? 'checkmark.circle.fill' : 'circle.dashed'}
              size={13}
              color={item.done ? colors.success : colors.accent}
              weight="semibold"
            />
            <Text
              numberOfLines={1}
              style={[
                typography.caption1,
                {
                  color: item.done ? colors.textMuted : colors.text,
                  fontWeight: '600',
                },
              ]}>
              {item.label}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                typography.caption2,
                {
                  color: item.done ? colors.success : colors.accent,
                  marginLeft: 'auto',
                  fontVariant: ['tabular-nums'],
                },
              ]}>
              {item.statusText}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
