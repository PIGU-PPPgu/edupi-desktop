import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import { useTheme } from '@/theme';
import { triggerSelectionHaptic } from '@/ui';
import type { ScoreSparklinePoint } from '@/utils/studentDossierHelpers';

export function StudentScoreSparkline({ points }: { points: readonly ScoreSparklinePoint[] }) {
  const { chartPalette, colors, radii, typography } = useTheme();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  if (points.length < 2) return null;

  const width = 260;
  const height = 60;
  const padX = 12;
  const padY = 11;

  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const range = Math.max(8, maxVal - minVal);
  const low = Math.max(0, minVal - range * 0.15);
  const high = maxVal + range * 0.15;
  const span = Math.max(1, high - low);

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (p.value - low) / span) * (height - padY * 2);
    return { x, y, point: p };
  });

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const latestIdx = points.length - 1;
  const activeIdx =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < points.length
      ? selectedIndex
      : latestIdx;
  const isInspecting = selectedIndex !== null && selectedIndex !== latestIdx;
  const activePoint = points[activeIdx];
  const prevPoint = activeIdx > 0 ? points[activeIdx - 1] : null;
  const delta = prevPoint ? Math.round((activePoint.value - prevPoint.value) * 10) / 10 : null;
  const deltaLabel =
    delta === null ? '首测' : delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '持平';
  const deltaColor =
    delta === null
      ? colors.textMuted
      : delta > 0
        ? colors.success
        : delta < 0
          ? colors.danger
          : colors.textMuted;
  const activeCoord = coords[activeIdx];
  const latest = points[latestIdx];

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.separator,
          borderRadius: radii.md,
        },
      ]}>
      <View style={styles.headRow}>
        <Text
          numberOfLines={1}
          style={[typography.caption1, { color: colors.text, fontWeight: '700', flex: 1 }]}>
          {isInspecting
            ? `${activePoint.label || activePoint.date || `第 ${activeIdx + 1} 次`}`
            : `历次成绩走势（近 ${points.length} 次）`}
        </Text>
        <View style={styles.metricRight}>
          <Text
            style={[
              typography.caption1,
              { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
            ]}>
            {isInspecting ? `第${activeIdx + 1}次 ${activePoint.value}` : `最新 ${activePoint.value}`}
          </Text>
          <Text
            style={[
              typography.caption2,
              { color: deltaColor, fontWeight: '700', fontVariant: ['tabular-nums'] },
            ]}>
            ({deltaLabel})
          </Text>
        </View>
      </View>

      <View style={styles.chartHost}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          <Line
            x1={padX}
            y1={height - padY}
            x2={width - padX}
            y2={height - padY}
            stroke={chartPalette.grid}
            strokeWidth={1}
            strokeDasharray="3,3"
          />
          {activeCoord ? (
            <Line
              x1={activeCoord.x}
              y1={padY - 2}
              x2={activeCoord.x}
              y2={height - padY}
              stroke={colors.accent}
              strokeWidth={1}
              strokeDasharray="2,2"
              opacity={0.45}
            />
          ) : null}
          <Polyline
            points={polylineStr}
            fill="none"
            stroke={colors.accent}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coords.map((c, idx) => {
            const isSelected = idx === activeIdx;
            return (
              <React.Fragment key={`${c.point.date}-${idx}`}>
                {isSelected ? (
                  <Circle cx={c.x} cy={c.y} r={7.5} fill={colors.accent} opacity={0.18} />
                ) : null}
                <Circle
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? 4.3 : 2.8}
                  fill={isSelected ? colors.accent : colors.canvasPlain}
                  stroke={colors.accent}
                  strokeWidth={isSelected ? 2 : 1.7}
                />
              </React.Fragment>
            );
          })}
        </Svg>

        {/* Full-height segmented touch targets so mobile taps snap cleanly to each exam point */}
        <View style={styles.touchLayer}>
          {points.map((pt, idx) => (
            <Pressable
              key={`hit-${pt.date}-${idx}`}
              accessibilityRole="button"
              accessibilityLabel={`查看 ${pt.label || pt.date || `第 ${idx + 1} 次`} 成绩 ${pt.value}`}
              onPress={() => {
                triggerSelectionHaptic();
                setSelectedIndex((prev) => (prev === idx ? null : idx));
              }}
              style={styles.touchColumn}
            />
          ))}
        </View>
      </View>

      <View style={styles.axisRow}>
        <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
          {points[0].date || points[0].label} ({points[0].value})
        </Text>
        <Text
          numberOfLines={1}
          style={[
            typography.caption2,
            { color: isInspecting ? colors.accent : colors.textDim, fontWeight: isInspecting ? '600' : '400' },
          ]}>
          {isInspecting ? `${activePoint.date || activePoint.label} · 再点复原` : '点折点看单次'}
        </Text>
        <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
          {latest.date || latest.label} ({latest.value})
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 4,
    marginTop: 10,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metricRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chartHost: {
    position: 'relative',
    width: '100%',
  },
  touchLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  touchColumn: {
    flex: 1,
    height: '100%',
  },
  axisRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
