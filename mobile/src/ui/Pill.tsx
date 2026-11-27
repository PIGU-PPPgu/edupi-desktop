import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'purple';

interface BreathingDotProps {
  color: string;
  size?: number;
  periodMs?: number;
}

/**
 * Calm Apple-style live breathing indicator (pure native driver, zero JS re-renders).
 * Renders a solid core dot surrounded by a softly expanding & fading translucent halo ring.
 */
export function BreathingDot({ color, size = 7, periodMs = 2200 }: BreathingDotProps) {
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      pulse.setValue(0);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: Math.round(periodMs * 0.62),
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.delay(Math.round(periodMs * 0.38)),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => {
      anim.stop();
    };
  }, [periodMs, pulse, reduced]);

  const haloScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 2.35],
  });
  const haloOpacity = pulse.interpolate({
    inputRange: [0, 0.2, 1],
    outputRange: [0.55, 0.42, 0],
  });
  const coreScale = pulse.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [1, 1.12, 1],
  });

  const box = size + 6;
  return (
    <View
      pointerEvents="none"
      style={{
        width: box,
        height: box,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      {!reduced ? (
        <Animated.View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color,
            opacity: haloOpacity,
            transform: [{ scale: haloScale }],
          }}
        />
      ) : null}
      <Animated.View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          transform: [{ scale: reduced ? 1 : coreScale }],
        }}
      />
    </View>
  );
}

interface PillProps {
  label: string;
  tone?: PillTone;
  icon?: SFSymbol;
  dot?: boolean;
  /** Animated live breathing indicator (e.g., 正在上课 / 进行中 / 静默值守中) */
  pulseDot?: boolean;
  size?: 'sm' | 'md';
  style?: ViewStyle;
}

export function Pill({
  label,
  tone = 'neutral',
  icon,
  dot = false,
  pulseDot = false,
  size = 'sm',
  style,
}: PillProps) {
  const { colors, radii, typography } = useTheme();

  const palette = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted },
    accent: { bg: colors.accentSoft, fg: colors.accent },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
  }[tone];

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          borderColor: tone === 'accent' ? colors.accentBorder : 'transparent',
          borderWidth: tone === 'accent' ? StyleSheet.hairlineWidth : 0,
          borderRadius: radii.sm,
          paddingHorizontal: size === 'sm' ? 8 : 10,
          paddingVertical: size === 'sm' ? 3 : 5,
        },
        style,
      ]}>
      {pulseDot ? (
        <BreathingDot color={palette.fg} size={size === 'sm' ? 6 : 7} />
      ) : dot ? (
        <View style={[styles.dot, { backgroundColor: palette.fg }]} />
      ) : null}
      {icon ? (
        <SymbolIcon
          name={icon}
          size={size === 'sm' ? 11 : 13}
          color={palette.fg}
          weight="medium"
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          size === 'sm' ? typography.caption1 : typography.footnote,
          {
            color: palette.fg,
            fontWeight: '600',
            fontVariant: ['tabular-nums'],
          },
        ]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
