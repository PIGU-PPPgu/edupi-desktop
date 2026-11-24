import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated as RNAnimated,
  Easing,
} from 'react-native';

import { motion } from '@/theme/tokens';

/**
 * Astryx easing curves:
 * - standard / entrance / move: cubic-bezier(0.24, 1, 0.4, 1)
 * - exit: cubic-bezier(0.3, 0, 0.6, 0.6)
 */
export const ASTRYX_EASING = {
  standard: Easing.bezier(0.24, 1, 0.4, 1),
  entrance: Easing.bezier(0.24, 1, 0.4, 1),
  move: Easing.bezier(0.24, 1, 0.4, 1),
  exit: Easing.bezier(0.3, 0, 0.6, 0.6),
};

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((val) => {
        if (active) setReduced(Boolean(val));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (val) => {
      setReduced(Boolean(val));
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  return reduced;
}

export type EntryPreset = 'slideUp' | 'slideDown' | 'fadeIn' | 'scaleIn';

/**
 * Astryx-inspired useEntryAnimation hook built on native RN Animated (zero Reanimated worklets).
 */
export function useAstryxEntry(options?: {
  preset?: EntryPreset;
  delay?: number;
  distance?: number;
  enabled?: boolean;
}) {
  const preset = options?.preset ?? 'slideUp';
  const delay = options?.delay ?? 0;
  const distance = options?.distance ?? 10;
  const enabled = options?.enabled ?? true;
  const reduced = useReducedMotion();

  const [progress] = useState(() => new RNAnimated.Value(enabled ? 0 : 1));

  useEffect(() => {
    if (!enabled) {
      progress.setValue(1);
      return;
    }
    const duration = reduced
      ? Math.min(motion.durationFast, motion.reduceMotionCap)
      : motion.durationMedium;
    const anim = RNAnimated.timing(progress, {
      toValue: 1,
      duration,
      delay: reduced ? 0 : delay,
      easing: ASTRYX_EASING.entrance,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [delay, enabled, progress, reduced]);

  const opacity = progress;
  if (reduced || preset === 'fadeIn') {
    return { opacity };
  }
  if (preset === 'scaleIn') {
    const scale = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0.95, 1],
    });
    return { opacity, transform: [{ scale }] };
  }
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [preset === 'slideDown' ? -distance : distance, 0],
  });
  return { opacity, transform: [{ translateY }] };
}

/**
 * Astryx-inspired usePressFeedback hook with subtle spring depth and Reduce Motion support.
 */
export function usePressFeedback(options?: { scale?: number; disabled?: boolean }) {
  const targetScale = options?.scale ?? motion.pressScale;
  const disabled = options?.disabled ?? false;
  const reduced = useReducedMotion();
  const [scale] = useState(() => new RNAnimated.Value(1));

  const onPressIn = () => {
    if (disabled || reduced) return;
    RNAnimated.spring(scale, {
      toValue: targetScale,
      useNativeDriver: true,
      speed: 38,
      bounciness: 3,
    }).start();
  };

  const onPressOut = () => {
    if (reduced) {
      scale.setValue(1);
      return;
    }
    RNAnimated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 32,
      bounciness: 5,
    }).start();
  };

  return {
    animatedStyle: { transform: [{ scale }] },
    pressHandlers: { onPressIn, onPressOut },
  };
}
