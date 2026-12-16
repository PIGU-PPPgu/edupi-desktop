import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import { useTheme } from '@/theme';
import type { ScoreSparklinePoint } from '@/utils/studentDossierHelpers';

export function StudentScoreSparkline({ points }: { points: readonly ScoreSparklinePoint[] }) {
  const { colors, radii, typography } = useTheme();
  if (points.length < 2) return null;

  const width = 260;
  const height = 56;
  const padX = 12;
  const padY = 10;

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
  const latest = points[points.length - 1];
  const prev = points[points.length - 2];
  const delta = Math.round((latest.value - prev.value) * 10) / 10;
  const deltaLabel = delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '持平';
  const deltaColor = delta > 0 ? colors.success : delta < 0 ? colors.danger : colors.textMuted;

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
        <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
          历次成绩走势（近 {points.length} 次）
        </Text>
        <View style={styles.metricRight}>
          <Text
            style={[
              typography.caption1,
              { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
            ]}>
            最新 {latest.value}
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

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke={colors.separator}
          strokeWidth={1}
          strokeDasharray="3,3"
        />
        <Polyline
          points={polylineStr}
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, idx) => (
          <Circle
            key={`${c.point.date}-${idx}`}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4 : 2.8}
            fill={idx === coords.length - 1 ? colors.accent : colors.canvasPlain}
            stroke={colors.accent}
            strokeWidth={1.8}
          />
        ))}
      </Svg>

      <View style={styles.axisRow}>
        <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
          {points[0].date || points[0].label} ({points[0].value})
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
  axisRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
