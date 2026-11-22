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
  /** Optional staggered spring entrance delay in ms. */
  enteringDelay?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Card({
  children,
  variant = 'surface',
  tone = 'surface',
  padding = 'md',
  accentStripeColor,
  enteringDelay,
  onPress,
  accessibilityLabel,
  style,
}: CardProps) {
  const { colors, isDark, motion, radii, spacing } = useTheme();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: pressed.value * 2.5 },
      { scale: 1 - pressed.value * 0.02 },
    ],
  }));

  const candyTone = tone !== 'surface' ? colors.candy[tone] : null;

  const backgroundColor = candyTone
    ? candyTone.soft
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

  const lipColor = candyTone
    ? candyTone.lip
    : variant === 'tinted'
      ? colors.accentBorder
      : colors.cardLip;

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
          shadowOffset: { width: 0, height: 5 },
          shadowOpacity: variant === 'elevated' ? 0.08 : 0.05,
          shadowRadius: variant === 'elevated' ? 16 : 12,
        }
      : {};

  const containerStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      backgroundColor,
      borderColor,
      borderBottomColor: lipColor,
      borderRadius: radii.lg,
      padding: padValue,
    },
    shadowStyle,
    style,
  ];

  const entering =
    typeof enteringDelay === 'number'
      ? FadeInDown.delay(enteringDelay).springify().damping(16).stiffness(220)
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
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    overflow: 'hidden',
  },
  stripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
});
