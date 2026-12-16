import React from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { useAstryxEntry, usePressFeedback } from './motionHooks';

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
  const { colors, isDark, radii, spacing } = useTheme();
  const { animatedStyle: pressStyle, pressHandlers } = usePressFeedback({
    scale: 0.985,
    disabled: !onPress,
  });
  const entryStyle = useAstryxEntry({
    preset: 'slideUp',
    delay: enteringDelay ?? 0,
    distance: 8,
    enabled: enteringDelay !== undefined,
  });

  const backgroundColor =
    variant === 'soft'
      ? colors.surfaceSoft
      : variant === 'elevated'
        ? colors.surfaceElevated
        : variant === 'tinted'
          ? colors.accentSoft
          : colors.surface;

  const borderColor =
    variant === 'tinted'
      ? colors.accentBorder
      : variant === 'elevated' && isDark
        ? colors.borderStrong
        : colors.border;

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
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.065,
          shadowRadius: 10,
        }
      : isDark && variant === 'elevated'
        ? {
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.28,
            shadowRadius: 10,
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
      <RNAnimated.View style={[enteringDelay !== undefined ? entryStyle : undefined]}>
        <RNAnimated.View style={pressStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={() => {
              triggerLightHaptic();
              onPress();
            }}
            onPressIn={pressHandlers.onPressIn}
            onPressOut={pressHandlers.onPressOut}
            style={containerStyle}>
            {inner}
          </Pressable>
        </RNAnimated.View>
      </RNAnimated.View>
    );
  }

  if (enteringDelay !== undefined) {
    return <RNAnimated.View style={[entryStyle, containerStyle]}>{inner}</RNAnimated.View>;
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
    height: 2,
  },
});
