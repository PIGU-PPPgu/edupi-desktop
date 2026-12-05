import React, { useEffect, useState } from 'react';
import {
  Animated as RNAnimated,
  Easing,
  StyleSheet,
  View,
  type DimensionValue,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { useReducedMotion } from './motionHooks';

// Shared module-level pulse value so sibling SkeletonBoxes breathe in unison
const sharedPulse = new RNAnimated.Value(0.45);
let activeSkeletonCount = 0;
let sharedLoop: RNAnimated.CompositeAnimation | null = null;

function retainSharedSkeletonLoop() {
  activeSkeletonCount += 1;
  if (activeSkeletonCount === 1) {
    sharedPulse.setValue(0.45);
    sharedLoop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(sharedPulse, {
          toValue: 0.85,
          duration: 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        RNAnimated.timing(sharedPulse, {
          toValue: 0.45,
          duration: 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    sharedLoop.start();
  }
}

function releaseSharedSkeletonLoop() {
  activeSkeletonCount = Math.max(0, activeSkeletonCount - 1);
  if (activeSkeletonCount === 0 && sharedLoop) {
    sharedLoop.stop();
    sharedLoop = null;
  }
}

interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: ViewStyle;
}

export function SkeletonBox({ width = '100%', height = 16, radius = 6, style }: SkeletonBoxProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [staticOpacity] = useState(() => new RNAnimated.Value(0.58));

  useEffect(() => {
    if (reduced) return;
    retainSharedSkeletonLoop();
    return () => releaseSharedSkeletonLoop();
  }, [reduced]);

  return (
    <RNAnimated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: colors.surfaceSoft,
          opacity: reduced ? staticOpacity : sharedPulse,
        },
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
          padding: spacing.md,
          gap: spacing.sm,
        },
      ]}>
      <SkeletonBox width="36%" height={12} radius={6} />
      {Array.from({ length: lines }).map((_, idx) => (
        <SkeletonBox
          key={idx}
          width={idx === lines - 1 ? '62%' : '92%'}
          height={14}
          radius={6}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
  },
});
