/**
 * Dual-tone ambient voice aurora driven 100% by native RN Animated (`useNativeDriver: true`, zero JS re-renders).
 */
import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, Easing, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { ASTRYX_EASING, useReducedMotion } from './motionHooks';

interface VoiceGlowBarProps {
  active: boolean;
  /** Optional normalized audio energy 0..1 */
  level?: number;
  height?: number;
}

export function VoiceGlowBar({ active, level, height = 52 }: VoiceGlowBarProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [mountOpacity] = useState(() => new RNAnimated.Value(active ? 1 : 0));
  const [drift] = useState(() => new RNAnimated.Value(0));
  const [energyScale] = useState(() => new RNAnimated.Value(1));

  useEffect(() => {
    RNAnimated.timing(mountOpacity, {
      toValue: active ? 1 : 0,
      duration: active ? 180 : 160,
      easing: active ? ASTRYX_EASING.entrance : ASTRYX_EASING.exit,
      useNativeDriver: true,
    }).start();
  }, [active, mountOpacity]);

  useEffect(() => {
    if (!active || reduced) {
      drift.setValue(0);
      return;
    }
    const loop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(drift, {
          toValue: 1,
          duration: 1600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        RNAnimated.timing(drift, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, drift, reduced]);

  useEffect(() => {
    if (!active || typeof level !== 'number') return;
    const clamped = Math.max(0.2, Math.min(1, level));
    RNAnimated.timing(energyScale, {
      toValue: 0.85 + clamped * 0.45,
      duration: 120,
      useNativeDriver: true,
    }).start();
  }, [active, energyScale, level]);

  const leftShift = drift.interpolate({ inputRange: [0, 1], outputRange: [-18, 22] });
  const rightShift = drift.interpolate({ inputRange: [0, 1], outputRange: [18, -22] });

  return (
    <RNAnimated.View
      pointerEvents="none"
      style={[styles.wrap, { height: active ? height : 0, opacity: mountOpacity }]}>
      <View
        style={[
          styles.baseWash,
          { backgroundColor: colors.accent, opacity: 0.1 },
        ]}
      />
      <RNAnimated.View
        style={[
          styles.orb,
          styles.orbLeft,
          {
            backgroundColor: colors.accent,
            transform: [{ translateX: leftShift }, { scaleX: energyScale }, { scaleY: energyScale }],
          },
        ]}
      />
      <RNAnimated.View
        style={[
          styles.orb,
          styles.orbRight,
          {
            backgroundColor: colors.text,
            opacity: 0.14,
            transform: [{ translateX: rightShift }, { scaleX: energyScale }],
          },
        ]}
      />
    </RNAnimated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  baseWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 28,
  },
  orb: {
    position: 'absolute',
    bottom: -24,
    width: 180,
    height: 48,
    borderRadius: 90,
  },
  orbLeft: {
    left: '10%',
    opacity: 0.24,
  },
  orbRight: {
    right: '10%',
  },
});
