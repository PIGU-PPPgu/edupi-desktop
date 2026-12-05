/**
 * Adapted from LeiBox `transfer-glow` (MIT / LeiBox catalog)
 * Luminous confirmation sweep overlay when a teacher confirms a real homeroom write.
 */
import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { ASTRYX_EASING, useReducedMotion } from './motionHooks';

interface TransferGlowOverlayProps {
  /** Increment or flip true when a confirmed write completes */
  active: boolean;
}

export function TransferGlowOverlay({ active }: TransferGlowOverlayProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(320);
  const [sweep] = useState(() => new RNAnimated.Value(0));
  const [opacity] = useState(() => new RNAnimated.Value(0));

  useEffect(() => {
    if (!active) return;
    if (reduced) {
      opacity.setValue(0.16);
      RNAnimated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
      return;
    }
    sweep.setValue(-1);
    opacity.setValue(0);
    RNAnimated.parallel([
      RNAnimated.timing(sweep, {
        toValue: 1.4,
        duration: 720,
        easing: ASTRYX_EASING.move,
        useNativeDriver: true,
      }),
      RNAnimated.sequence([
        RNAnimated.timing(opacity, {
          toValue: 0.28,
          duration: 180,
          useNativeDriver: true,
        }),
        RNAnimated.timing(opacity, {
          toValue: 0,
          duration: 540,
          easing: ASTRYX_EASING.exit,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [active, opacity, reduced, sweep]);

  if (!active) return null;

  const translateX = sweep.interpolate({
    inputRange: [-1, 1.4],
    outputRange: [-Math.max(120, width * 0.45), Math.max(240, width + 120)],
  });

  return (
    <View
      pointerEvents="none"
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - width) > 2) setWidth(w);
      }}
      style={[StyleSheet.absoluteFill, styles.clip]}>
      <RNAnimated.View
        style={[
          styles.beam,
          {
            backgroundColor: colors.accent,
            opacity,
            transform: [{ translateX }, { skewX: '-18deg' }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  beam: {
    position: 'absolute',
    top: -20,
    bottom: -20,
    width: 96,
  },
});
