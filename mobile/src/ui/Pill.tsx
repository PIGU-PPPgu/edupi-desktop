import { type SFSymbol } from 'expo-symbols';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { SymbolIcon } from './SymbolIcon';

export type PillTone =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'sky'
  | 'peach'
  | 'honey'
  | 'mint'
  | 'berry'
  | 'sakura';

interface PillProps {
  label: string;
  tone?: PillTone;
  icon?: SFSymbol;
  dot?: boolean;
  pulse?: boolean;
  size?: 'sm' | 'md';
  style?: ViewStyle;
}

function PulsingDot({ color, pulse }: { color: string; pulse: boolean }) {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!pulse) return;
    scale.set(
      withRepeat(
        withSequence(
          withTiming(1.35, { duration: 900, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.95, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    opacity.set(
      withRepeat(
        withSequence(
          withTiming(0.6, { duration: 900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [opacity, pulse, scale]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return <Animated.View style={[styles.dot, { backgroundColor: color }, animStyle]} />;
}

export function Pill({
  label,
  tone = 'neutral',
  icon,
  dot = false,
  pulse = false,
  size = 'sm',
  style,
}: PillProps) {
  const { colors, radii, typography } = useTheme();

  const palette = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted, border: colors.border },
    accent: { bg: colors.candy.sky.soft, fg: colors.candy.sky.fg, border: colors.candy.sky.border },
    success: { bg: colors.candy.mint.soft, fg: colors.candy.mint.fg, border: colors.candy.mint.border },
    warning: { bg: colors.candy.honey.soft, fg: colors.candy.honey.fg, border: colors.candy.honey.border },
    danger: { bg: colors.dangerSoft, fg: colors.danger, border: colors.dangerSoft },
    sky: { bg: colors.candy.sky.soft, fg: colors.candy.sky.fg, border: colors.candy.sky.border },
    peach: { bg: colors.candy.peach.soft, fg: colors.candy.peach.fg, border: colors.candy.peach.border },
    honey: { bg: colors.candy.honey.soft, fg: colors.candy.honey.fg, border: colors.candy.honey.border },
    mint: { bg: colors.candy.mint.soft, fg: colors.candy.mint.fg, border: colors.candy.mint.border },
    berry: { bg: colors.candy.berry.soft, fg: colors.candy.berry.fg, border: colors.candy.berry.border },
    sakura: { bg: colors.candy.sakura.soft, fg: colors.candy.sakura.fg, border: colors.candy.sakura.border },
  }[tone];

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: radii.pill,
          paddingHorizontal: size === 'sm' ? 10 : 13,
          paddingVertical: size === 'sm' ? 4 : 6,
        },
        style,
      ]}>
      {dot ? <PulsingDot color={palette.fg} pulse={pulse} /> : null}
      {icon ? (
        <SymbolIcon
          name={icon}
          size={size === 'sm' ? 12 : 14}
          color={palette.fg}
          weight="bold"
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          size === 'sm' ? typography.caption1 : typography.footnote,
          {
            color: palette.fg,
            fontWeight: '700',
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
    borderWidth: 1.25,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
});
