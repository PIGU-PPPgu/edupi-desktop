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
    RNAnimated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      tension: 180,
      friction: 22,
    }).start();
  };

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
            <SymbolIcon name={rightSwipeAction.icon} size={15} color="#FFFFFF" weight="semibold" />
            <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
              {rightSwipeAction.label}
            </Text>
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
            <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
              {leftSwipeAction.label}
            </Text>
            <SymbolIcon name={leftSwipeAction.icon} size={15} color="#FFFFFF" weight="semibold" />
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
          const clamped = Math.max(-MAX_TRAVEL, Math.min(MAX_TRAVEL, dx));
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
    paddingHorizontal: 18,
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
