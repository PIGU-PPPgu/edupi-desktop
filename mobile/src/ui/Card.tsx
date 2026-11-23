import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';

interface CardProps {
  children: React.ReactNode;
  variant?: 'surface' | 'elevated' | 'soft' | 'tinted';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  accentStripeColor?: string;
  enteringDelay?: number;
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
  enteringDelay,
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
    !isDark && variant === 'elevated'
      ? {
          shadowColor: colors.shadowColor,
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.05,
          shadowRadius: 8,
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
      ? FadeInDown.delay(enteringDelay).duration(220)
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
          scale.set(withSpring(motion.rowPressScale, motion.springSnappy));
        }}
        onPressOut={() => {
          scale.set(withSpring(1, motion.springSnappy));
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
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: 'hidden',
  },
  stripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
});
