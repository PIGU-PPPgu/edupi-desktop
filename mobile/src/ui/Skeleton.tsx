import React, { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: ViewStyle;
}

export function SkeletonBox({ width = '100%', height = 16, radius = 10, style }: SkeletonBoxProps) {
  const { colors } = useTheme();
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.set(
      withRepeat(
        withTiming(0.88, { duration: 820, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceSoft,
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  const { colors, radii, spacing } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderRadius: radii.lg,
          borderColor: colors.border,
          borderBottomColor: colors.cardLip,
          padding: spacing.md,
          gap: spacing.sm,
        },
      ]}>
      <SkeletonBox width="38%" height={14} radius={7} />
      {Array.from({ length: lines }).map((_, idx) => (
        <SkeletonBox
          key={idx}
          width={idx === lines - 1 ? '62%' : '92%'}
          height={16}
          radius={8}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
  },
});
