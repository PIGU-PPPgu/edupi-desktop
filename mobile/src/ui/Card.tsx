import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { GildedShimmer } from './GildedShimmer';
import { triggerLightHaptic } from './haptics';

export type CardTone =
  | 'surface'
  | 'sky'
  | 'peach'
  | 'honey'
  | 'mint'
  | 'berry'
  | 'sakura';

interface CardProps {
  children: React.ReactNode;
  variant?: 'surface' | 'elevated' | 'soft' | 'tinted';
  tone?: CardTone;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  accentStripeColor?: string;
  /** Render signature Hermes 4-corner antique-gold telemetry brackets. */
  brackets?: boolean;
  /** Enable periodic antique-gold metallic sheen sweep. */
  shimmer?: boolean;
  /** Optional staggered spring entrance delay in ms. */
  enteringDelay?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function CornerBrackets({ color }: { color: string }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.corner, styles.cornerTL, { borderColor: color }]} />
      <View style={[styles.corner, styles.cornerTR, { borderColor: color }]} />
      <View style={[styles.corner, styles.cornerBL, { borderColor: color }]} />
      <View style={[styles.corner, styles.cornerBR, { borderColor: color }]} />
    </View>
  );
}

export function Card({
  children,
  variant = 'surface',
  tone = 'surface',
  padding = 'md',
  accentStripeColor,
  brackets = false,
  shimmer = false,
  enteringDelay,
  onPress,
  accessibilityLabel,
  style,
}: CardProps) {
  const { colors, isDark, motion, radii, spacing } = useTheme();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: pressed.value * 1.8 },
      { scale: 1 - pressed.value * 0.018 },
    ],
  }));

  const candyTone = tone !== 'surface' ? colors.candy[tone] : null;

  const backgroundColor = candyTone
    ? isDark
      ? colors.surface
      : candyTone.soft
    : variant === 'soft'
      ? colors.surfaceSoft
      : variant === 'elevated'
        ? colors.surfaceElevated
        : variant === 'tinted'
          ? colors.accentSoft
          : colors.surface;

  const borderColor = candyTone
    ? candyTone.border
    : variant === 'tinted'
      ? colors.accentBorder
      : colors.border;

  const padValue =
    padding === 'none'
      ? 0
      : padding === 'sm'
        ? spacing.sm
        : padding === 'lg'
          ? spacing.lg
          : spacing.md;

  const shadowStyle: ViewStyle = !isDark
    ? {
        shadowColor: colors.shadowColor,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: variant === 'elevated' ? 0.08 : 0.045,
        shadowRadius: 12,
      }
    : {};

  const containerStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      backgroundColor,
      borderColor,
      borderRadius: radii.lg,
      padding: padValue,
    },
    shadowStyle,
    style,
  ];

  const entering =
    typeof enteringDelay === 'number'
      ? FadeInDown.delay(enteringDelay).springify().damping(18).stiffness(240)
      : undefined;

  const inner = (
    <>
      {accentStripeColor ? (
        <View
          style={[
            styles.stripe,
            {
              backgroundColor: accentStripeColor,
              borderTopLeftRadius: radii.lg,
              borderTopRightRadius: radii.lg,
            },
          ]}
        />
      ) : null}
      {brackets ? <CornerBrackets color={colors.borderStrong} /> : null}
      {shimmer ? <GildedShimmer /> : null}
      {children}
    </>
  );

  if (onPress) {
    const pressable = (
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          triggerLightHaptic();
          onPress();
        }}
        onPressIn={() => {
          pressed.set(withSpring(1, motion.springSnappy));
        }}
        onPressOut={() => {
          pressed.set(withSpring(0, motion.springBouncy));
        }}
        style={[containerStyle, animatedStyle]}>
        {inner}
      </AnimatedPressable>
    );
    if (entering) {
      return <Animated.View entering={entering}>{pressable}</Animated.View>;
    }
    return pressable;
  }

  if (entering) {
    return (
      <Animated.View entering={entering} style={containerStyle}>
        {inner}
      </Animated.View>
    );
  }

  return <View style={containerStyle}>{inner}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  stripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2.5,
  },
  corner: {
    position: 'absolute',
    width: 10,
    height: 10,
  },
  cornerTL: {
    top: 7,
    left: 7,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderTopLeftRadius: 3,
  },
  cornerTR: {
    top: 7,
    right: 7,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderTopRightRadius: 3,
  },
  cornerBL: {
    bottom: 7,
    left: 7,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    borderBottomLeftRadius: 3,
  },
  cornerBR: {
    bottom: 7,
    right: 7,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    borderBottomRightRadius: 3,
  },
});
