/*!
 * Native React Native SVG port of LeiBox's ai-generating dot-matrix breathing loader.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';

interface DotMatrixLoaderProps {
  size?: number;
  grid?: number;
  style?: ViewStyle;
}

export function DotMatrixLoader({ size = 44, grid = 7, style }: DotMatrixLoaderProps) {
  const { colors } = useTheme();
  const [tick, setTick] = useState(0);

  const points = useMemo(() => {
    const out: { gx: number; gy: number; x: number; y: number }[] = [];
    const step = size / (grid + 1);
    const half = (grid - 1) / 2;
    for (let r = 0; r < grid; r += 1) {
      for (let c = 0; c < grid; c += 1) {
        out.push({
          gx: c - half,
          gy: r - half,
          x: (c + 1) * step,
          y: (r + 1) * step,
        });
      }
    }
    return out;
  }, [grid, size]);

  useEffect(() => {
    let rafId = 0;
    let skip = 0;
    const start = Date.now();
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      skip = (skip + 1) % 3;
      if (skip === 0) {
        setTick((Date.now() - start) * 0.0018);
      }
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const half = (grid - 1) / 2;
  const radius = half * 1.15;
  const focus1 = { x: Math.sin(tick * 0.9) * (half * 0.72), y: Math.cos(tick * 1.25) * (half * 0.65) };
  const focus2 = { x: Math.sin(-tick * 1.3 + 2.1) * (half * 0.62), y: Math.cos(tick * 0.85 + 1.4) * (half * 0.75) };
  const w2 = (Math.sin(tick * 0.55) + 1) / 2;
  const maxR = (size / (grid + 1)) * 0.36;
  const minR = maxR * 0.36;

  return (
    <View style={[styles.host, { width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {points.map((pt, idx) => {
          const d1 = Math.hypot(focus1.x - pt.gx, focus1.y - pt.gy);
          const d2 = Math.hypot(focus2.x - pt.gx, focus2.y - pt.gy);
          const i1 = d1 < radius ? Math.pow(1 - d1 / radius, 1.4) : 0;
          const i2 = d2 < radius ? Math.pow(1 - d2 / radius, 1.4) * w2 : 0;
          const intensity = Math.min(1, i1 + i2);
          const r = minR + (maxR - minR) * intensity;
          const isHot = intensity > 0.45;
          return (
            <Circle
              key={idx}
              cx={pt.x}
              cy={pt.y}
              r={r}
              fill={isHot ? colors.accent : colors.text}
              opacity={0.18 + 0.82 * intensity}
            />
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
