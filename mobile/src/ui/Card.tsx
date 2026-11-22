import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';

interface CardProps {
  children: React.ReactNode;
  variant?: 'surface' | 'elevated' | 'soft' | 'tinted';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  accentStripeColor?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Card({
  children,
  variant = 'surface',
  padding = 'md',
  accentStripeColor,
  onPress,
  accessibilityLabel,
  style,
}: CardProps) {
  const { colors, isDark, motion, radii, spacing } = useTheme();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const backgroundColor =
    variant === 'soft'
      ? colors.surfaceSoft
      : variant === 'elevated'
        ? colors.surfaceElevated
        : variant === 'tinted'
          ? colors.accentSoft
          : colors.surface;

  const borderColor = variant === 'tinted' ? colors.accentBorder : colors.border;

  const padValue =
    padding === 'none'
      ? 0
      : padding === 'sm'
        ? spacing.sm
        : padding === 'lg'
          ? spacing.lg
          : spacing.md;

  const shadowStyle: ViewStyle =
    !isDark && variant !== 'soft'
      ? {
          shadowColor: colors.shadowColor,
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: variant === 'elevated' ? 0.07 : 0.04,
          shadowRadius: variant === 'elevated' ? 14 : 10,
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
      {children}
    </>
  );

  if (onPress) {
    return (
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          triggerLightHaptic();
          onPress();
        }}
        onPressIn={() => {
          scale.value = withSpring(motion.rowPressScale, motion.springSnappy);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, motion.springSnappy);
        }}
        style={[containerStyle, animatedStyle]}>
        {inner}
      </AnimatedPressable>
    );
  }

  return <View style={containerStyle}>{inner}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  stripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
  },
});
