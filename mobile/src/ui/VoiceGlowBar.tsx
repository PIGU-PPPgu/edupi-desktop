/**
 * Adapted from LeiBox `voice-glow` (MIT / LeiBox catalog)
 * Dual-tone ambient voice aurora modulated by recording level (zero Reanimated worklets).
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

import { useReducedMotion } from './motionHooks';

interface VoiceGlowBarProps {
  active: boolean;
  /** Optional normalized audio energy 0..1 */
  level?: number;
  height?: number;
}

export function VoiceGlowBar({ active, level, height = 56 }: VoiceGlowBarProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active || reduced) return;
    let rafId = 0;
    let last = Date.now();
    const loop = () => {
      const now = Date.now();
      if (now - last >= 45) {
        last = now;
        setTick((t) => (t + 0.14) % (Math.PI * 2));
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [active, reduced]);

  if (!active) return null;

  const wave = reduced ? 0.55 : 0.45 + 0.4 * Math.sin(tick);
  const energy = typeof level === 'number' ? Math.max(0.25, Math.min(1, level)) : wave;
  const cx1 = 26 + Math.sin(tick * 0.9) * 14;
  const cx2 = 74 + Math.cos(tick * 1.1) * 14;
  const rx = 28 + energy * 18;
  const ry = 14 + energy * 12;

  return (
    <View pointerEvents="none" style={[styles.wrap, { height }]}>
      <Svg width="100%" height={height} viewBox="0 0 100 40" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="voiceAuroraGrad" x1="0" y1="1" x2="0" y2="0">
            <Stop offset="0%" stopColor={colors.accent} stopOpacity={0.34 * energy} />
            <Stop offset="65%" stopColor={colors.accent} stopOpacity={0.1 * energy} />
            <Stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="40" fill="url(#voiceAuroraGrad)" />
        <Ellipse
          cx={cx1}
          cy={38}
          rx={rx}
          ry={ry}
          fill={colors.accent}
          fillOpacity={0.22 * energy}
        />
        <Ellipse
          cx={cx2}
          cy={39}
          rx={rx * 0.85}
          ry={ry * 0.85}
          fill={colors.text}
          fillOpacity={0.14 * energy}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
});
