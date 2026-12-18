import { type SFSymbol } from 'expo-symbols';
import React, { useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerSelectionHaptic, triggerSuccessHaptic } from './haptics';
import { SPRING_CONFIGS, useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

export interface SwipeActionConfig {
  label: string;
  icon: SFSymbol;
  tone?: 'success' | 'warning' | 'accent' | 'danger';
  onTrigger: () => void;
}

interface SwipeableRowProps {
  children: React.ReactNode;
  /** Triggered when swiping left (reveals action on the right edge, e.g. Complete / Ack). */
  leftSwipeAction?: SwipeActionConfig;
  /** Triggered when swiping right (reveals action on the left edge, e.g. Snooze / Defer). */
  rightSwipeAction?: SwipeActionConfig;
  disabled?: boolean;
}

const THRESHOLD = 74;
const MAX_TRAVEL = 112;

/**
 * Pure React Native core `Animated` + responder dual-direction swipe row
 * (zero native worklets for 100% Fabric stability).
 */
export function SwipeableRow({
  children,
  leftSwipeAction,
  rightSwipeAction,
  disabled = false,
}: SwipeableRowProps) {
  const { colors, typography } = useTheme();
  const reduced = useReducedMotion();
  const [translateX] = useState(() => new RNAnimated.Value(0));
  const startRef = useRef({ x: 0, y: 0, active: false });
  const crossedRef = useRef<'left' | 'right' | null>(null);
  const lastDxRef = useRef(0);

  const resolveBg = (tone?: SwipeActionConfig['tone']) => {
    switch (tone) {
      case 'success':
        return colors.success;
      case 'warning':
        return colors.warning;
      case 'danger':
        return colors.danger;
      case 'accent':
      default:
        return colors.accent;
    }
  };

  if (!leftSwipeAction && !rightSwipeAction) {
    return <>{children}</>;
  }

  const resetSpring = () => {
    crossedRef.current = null;
    startRef.current.active = false;
    lastDxRef.current = 0;
    if (reduced) {
      translateX.setValue(0);
      return;
    }
    RNAnimated.spring(translateX, {
      toValue: 0,
      ...SPRING_CONFIGS.snappy,
    }).start();
  };

  const rightActionScale = translateX.interpolate({
    inputRange: [0, THRESHOLD * 0.55, THRESHOLD, MAX_TRAVEL],
    outputRange: [0.84, 0.94, 1.06, 1.09],
    extrapolate: 'clamp',
  });
  const rightActionOpacity = translateX.interpolate({
    inputRange: [0, 18, THRESHOLD * 0.65, THRESHOLD],
    outputRange: [0, 0.45, 0.88, 1],
    extrapolate: 'clamp',
  });
  const leftActionScale = translateX.interpolate({
    inputRange: [-MAX_TRAVEL, -THRESHOLD, -THRESHOLD * 0.55, 0],
    outputRange: [1.09, 1.06, 0.94, 0.84],
    extrapolate: 'clamp',
  });
  const leftActionOpacity = translateX.interpolate({
    inputRange: [-THRESHOLD, -THRESHOLD * 0.65, -18, 0],
    outputRange: [1, 0.88, 0.45, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.container}>
      <View style={styles.underlay} pointerEvents="none">
        {rightSwipeAction ? (
          <View
            style={[
              styles.sideSlot,
              styles.leftSide,
              { backgroundColor: resolveBg(rightSwipeAction.tone || 'warning') },
            ]}>
            <RNAnimated.View
              style={[
                styles.actionInner,
                { opacity: rightActionOpacity, transform: [{ scale: rightActionScale }] },
              ]}>
              <SymbolIcon name={rightSwipeAction.icon} size={15} color="#FFFFFF" weight="semibold" />
              <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
                {rightSwipeAction.label}
              </Text>
            </RNAnimated.View>
          </View>
        ) : (
          <View style={styles.sideSlot} />
        )}

        {leftSwipeAction ? (
          <View
            style={[
              styles.sideSlot,
              styles.rightSide,
              { backgroundColor: resolveBg(leftSwipeAction.tone || 'success') },
            ]}>
            <RNAnimated.View
              style={[
                styles.actionInner,
                { opacity: leftActionOpacity, transform: [{ scale: leftActionScale }] },
              ]}>
              <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
                {leftSwipeAction.label}
              </Text>
              <SymbolIcon name={leftSwipeAction.icon} size={15} color="#FFFFFF" weight="semibold" />
            </RNAnimated.View>
          </View>
        ) : (
          <View style={styles.sideSlot} />
        )}
      </View>

      <RNAnimated.View
        onStartShouldSetResponder={(evt) => {
          startRef.current = {
            x: evt.nativeEvent.pageX,
            y: evt.nativeEvent.pageY,
            active: false,
          };
          return false;
        }}
        onMoveShouldSetResponder={(evt) => {
          if (disabled) return false;
          const dx = evt.nativeEvent.pageX - startRef.current.x;
          const dy = evt.nativeEvent.pageY - startRef.current.y;
          if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.45) return false;
          if (dx < 0 && !leftSwipeAction) return false;
          if (dx > 0 && !rightSwipeAction) return false;
          startRef.current.active = true;
          return true;
        }}
        onResponderTerminationRequest={() => false}
        onResponderMove={(evt) => {
          let dx = evt.nativeEvent.pageX - startRef.current.x;
          if (dx < 0 && !leftSwipeAction) dx = 0;
          if (dx > 0 && !rightSwipeAction) dx = 0;
          // Apple-style rubber-band resistance beyond threshold
          const absDx = Math.abs(dx);
          const damped =
            absDx <= THRESHOLD
              ? dx
              : Math.sign(dx) * (THRESHOLD + (absDx - THRESHOLD) * 0.32);
          const clamped = Math.max(-MAX_TRAVEL, Math.min(MAX_TRAVEL, damped));
          lastDxRef.current = clamped;
          translateX.setValue(clamped);

          if (clamped <= -THRESHOLD && crossedRef.current !== 'left') {
            crossedRef.current = 'left';
            triggerSelectionHaptic();
          } else if (clamped >= THRESHOLD && crossedRef.current !== 'right') {
            crossedRef.current = 'right';
            triggerSelectionHaptic();
          } else if (Math.abs(clamped) < THRESHOLD - 12) {
            crossedRef.current = null;
          }
        }}
        onResponderRelease={() => {
          const finalDx = lastDxRef.current;
          const didLeft = Boolean(leftSwipeAction && finalDx <= -THRESHOLD);
          const didRight = Boolean(rightSwipeAction && finalDx >= THRESHOLD);
          resetSpring();
          if (didLeft && leftSwipeAction) {
            triggerSuccessHaptic();
            leftSwipeAction.onTrigger();
          } else if (didRight && rightSwipeAction) {
            triggerSuccessHaptic();
            rightSwipeAction.onTrigger();
          }
        }}
        onResponderTerminate={resetSpring}
        style={[
          styles.foreground,
          {
            backgroundColor: colors.canvasPlain,
            transform: [{ translateX }],
          },
        ]}>
        {children}
      </RNAnimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  underlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
  },
  sideSlot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
  },
  actionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  leftSide: {
    justifyContent: 'flex-start',
  },
  rightSide: {
    justifyContent: 'flex-end',
  },
  foreground: {
    width: '100%',
  },
});
