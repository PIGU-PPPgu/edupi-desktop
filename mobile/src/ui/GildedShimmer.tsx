import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

interface GildedShimmerProps {
  /** Period between sweeps in ms. */
  intervalMs?: number;
  /** Width of the sheen strip. */
  bandWidth?: number;
  style?: ViewStyle;
}

/**
 * Subtle antique-gold metallic light sheen that sweeps across featured cards and CTAs.
 */
export function GildedShimmer({
  intervalMs = 4600,
  bandWidth = 110,
  style,
}: GildedShimmerProps) {
  const { isDark } = useTheme();
  const translateX = useSharedValue(-180);

  useEffect(() => {
    translateX.set(
      withRepeat(
        withSequence(
          withTiming(-180, { duration: 10 }),
          withDelay(
            intervalMs,
            withTiming(460, { duration: 1150, easing: Easing.inOut(Easing.cubic) }),
          ),
        ),
        -1,
        false,
      ),
    );
  }, [intervalMs, translateX]);

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { skewX: '-22deg' }],
  }));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, style]}>
      <Animated.View style={[styles.band, { width: bandWidth }, sweepStyle]}>
        <LinearGradient
          colors={
            isDark
              ? [
                  'rgba(242, 193, 78, 0)',
                  'rgba(242, 193, 78, 0.14)',
                  'rgba(45, 212, 191, 0.08)',
                  'rgba(242, 193, 78, 0)',
                ]
              : [
                  'rgba(255, 255, 255, 0)',
                  'rgba(255, 248, 224, 0.55)',
                  'rgba(242, 193, 78, 0.18)',
                  'rgba(255, 255, 255, 0)',
                ]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  band: {
    position: 'absolute',
    top: -16,
    bottom: -16,
    left: 0,
  },
});
