import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated as RNAnimated,
  Easing,
  LayoutAnimation,
  Platform,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { motion, SPRING_CONFIGS } from '@/theme/tokens';

/**
 * Pigou / Apple-aligned deceleration easing curves:
 * - standard / entrance / move: cubic-bezier(0.22, 1, 0.36, 1) (crisp ease-out, zero tail drag)
 * - exit: cubic-bezier(0.4, 0, 1, 1)
 */
export const ASTRYX_EASING = {
  standard: Easing.bezier(0.22, 1, 0.36, 1),
  entrance: Easing.bezier(0.22, 1, 0.36, 1),
  move: Easing.bezier(0.22, 1, 0.36, 1),
  exit: Easing.bezier(0.4, 0, 1, 1),
};

export { SPRING_CONFIGS };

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

/**
 * Native iOS LayoutAnimation helper for smooth expand/collapse panels (composer trays,
 * thinking cards, phase switches) while respecting Reduce Motion.
 */
export function configureSpringLayout(reduced = false, duration = 220) {
  if (reduced || Platform.OS === 'web') return;
  try {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(
        duration,
        LayoutAnimation.Types.easeInEaseOut,
        LayoutAnimation.Properties.opacity,
      ),
    );
  } catch {
    // ignore on platforms without LayoutAnimation support
  }
}

export type EntryPreset = 'slideUp' | 'slideDown' | 'fadeIn' | 'scaleIn';

/**
 * Entry animation hook built on native RN Animated (zero Reanimated worklets).
 */
export function useAstryxEntry(options?: {
  preset?: EntryPreset;
  delay?: number;
  distance?: number;
  enabled?: boolean;
}) {
  const preset = options?.preset ?? 'slideUp';
  const delay = options?.delay ?? 0;
  const distance = options?.distance ?? 8;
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
      outputRange: [0.96, 1],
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
 * Smooth crossfade wrapper for Skeleton -> loaded content transitions.
 */
export function ContentReveal({
  ready = true,
  delay = 0,
  distance = 6,
  style,
  children,
}: {
  ready?: boolean;
  delay?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const hasRevealedRef = useRef(ready);
  const [progress] = useState(() => new RNAnimated.Value(ready ? 1 : 0));

  useEffect(() => {
    if (!ready) return;
    if (hasRevealedRef.current) {
      progress.setValue(1);
      return;
    }
    hasRevealedRef.current = true;
    const anim = RNAnimated.timing(progress, {
      toValue: 1,
      duration: reduced ? 110 : 200,
      delay: reduced ? 0 : delay,
      easing: ASTRYX_EASING.entrance,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [delay, progress, ready, reduced]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [reduced ? 0 : distance, 0],
  });

  return React.createElement(
    RNAnimated.View,
    { style: [{ opacity: progress, transform: [{ translateY }] }, style] },
    children,
  );
}

/**
 * Tactile spring press feedback using unified critically-damped pressIn & crisp pressOut.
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
      ...SPRING_CONFIGS.pressIn,
    }).start();
  };

  const onPressOut = () => {
    if (reduced) {
      scale.setValue(1);
      return;
    }
    RNAnimated.spring(scale, {
      toValue: 1,
      ...SPRING_CONFIGS.pressOut,
    }).start();
  };

  return {
    animatedStyle: { transform: [{ scale }] },
    pressHandlers: { onPressIn, onPressOut },
  };
}

/**
 * Lightweight tactile micro-bounce for badge/count bumps and threshold confirmations
 * (pure RN core Animated, zero worklets, respects Reduce Motion).
 */
export function useMicroBounce(peakScale = 1.08) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new RNAnimated.Value(1));

  const trigger = () => {
    if (reduced) return;
    scale.stopAnimation();
    RNAnimated.sequence([
      RNAnimated.timing(scale, {
        toValue: peakScale,
        duration: 95,
        easing: ASTRYX_EASING.entrance,
        useNativeDriver: true,
      }),
      RNAnimated.spring(scale, {
        toValue: 1,
        ...SPRING_CONFIGS.pressOut,
      }),
    ]).start();
  };

  return {
    animatedStyle: { transform: [{ scale }] },
    trigger,
  };
}
