import React, { useEffect, useRef, useState } from 'react';
import { Animated as RNAnimated, Dimensions, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerMediumHaptic } from './haptics';

interface FloatingAiBotProps {
  /** Called when the user taps the floating bot to open AI Chat. */
  onPress: () => void;
  /** Called when the user holds the floating bot (~300ms) to activate recess walkie-talkie. */
  onLongPressStart?: () => void;
  /** Called continuously while holding so slide-up-to-cancel can provide live visual feedback. */
  onLongPressMove?: (deltaY: number) => void;
  /** Called when the user releases a walkie-talkie hold; `cancelled` is true if swiped up. */
  onLongPressEnd?: (cancelled: boolean) => void;
  /** Visual highlight when walkie-talkie is actively recording. */
  isListening?: boolean;
  /** Visual working halo when one or more background AI tasks are running. */
  isWorking?: boolean;
  /** Bottom clearance above the custom tab bar. */
  bottomOffset?: number;
  /** Top clearance below the nav bar. */
  topOffset?: number;
}

const BOT_SIZE = 54;
const EDGE_MARGIN = 18;
const LONG_PRESS_MS = 300;
const CANCEL_SWIPE_UP_PX = -64;

/**
 * Minimalist draggable AI assistant capsule (zero UI-thread worklets for 100% Fabric stability).
 * - Tap: opens AI Chat
 * - Long-press (~300ms): instant recess walkie-talkie (hold to speak, slide up to cancel, release to execute)
 * - Drag: magnetically snaps to left or right edge on release with spring physics
 */
export function FloatingAiBot({
  onPress,
  onLongPressStart,
  onLongPressMove,
  onLongPressEnd,
  isListening = false,
  isWorking = false,
  bottomOffset = 104,
  topOffset = 110,
}: FloatingAiBotProps) {
  const { colors, isDark } = useTheme();
  const [smiling, setSmiling] = useState(false);

  const screen = Dimensions.get('window');
  const minX = EDGE_MARGIN;
  const maxX = Math.max(EDGE_MARGIN, screen.width - BOT_SIZE - EDGE_MARGIN);
  const minY = topOffset;
  const maxY = Math.max(topOffset, screen.height - BOT_SIZE - bottomOffset);

  const [posX] = useState(() => new RNAnimated.Value(maxX));
  const [posY] = useState(() => new RNAnimated.Value(maxY));
  const [pressScale] = useState(() => new RNAnimated.Value(1));
  const [breathY] = useState(() => new RNAnimated.Value(0));
  const [blinkScale] = useState(() => new RNAnimated.Value(1));
  const [pulseOpacity] = useState(() => new RNAnimated.Value(0.95));
  const [eyeX] = useState(() => new RNAnimated.Value(0));
  const [eyeY] = useState(() => new RNAnimated.Value(0));

  const curPos = useRef({ x: maxX, y: maxY });
  const dragOrigin = useRef({ x: maxX, y: maxY, touchX: 0, touchY: 0, lastX: 0, lastY: 0 });
  const isDragging = useRef(false);
  const isLongPressing = useRef(false);
  const lastDeltaY = useRef(0);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  // Subtle idle breathing & status dot pulse
  useEffect(() => {
    const breathAnim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(breathY, { toValue: -2.5, duration: 1900, useNativeDriver: true }),
        RNAnimated.timing(breathY, { toValue: 1.5, duration: 1900, useNativeDriver: true }),
      ]),
    );
    const pulseAnim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(pulseOpacity, { toValue: 0.42, duration: 1600, useNativeDriver: true }),
        RNAnimated.timing(pulseOpacity, { toValue: 1, duration: 1600, useNativeDriver: true }),
      ]),
    );
    breathAnim.start();
    pulseAnim.start();
    return () => {
      breathAnim.stop();
      pulseAnim.stop();
    };
  }, [breathY, pulseOpacity]);

  // Natural autonomous blinking
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = 2800 + Math.round(Math.random() * 2400);
      timer = setTimeout(() => {
        if (!active) return;
        RNAnimated.sequence([
          RNAnimated.timing(blinkScale, { toValue: 0.1, duration: 65, useNativeDriver: true }),
          RNAnimated.timing(blinkScale, { toValue: 1, duration: 115, useNativeDriver: true }),
        ]).start();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [blinkScale]);

  const shellBg = isListening ? colors.success : isWorking ? colors.accent : isDark ? '#D8CBB3' : '#111111';
  const visorBg = isDark ? '#181816' : '#090908';
  const eyeColor = '#F3EEE3';
  const accentColor = isListening ? '#34D399' : isWorking ? '#FBBF24' : colors.accent;

  return (
    <RNAnimated.View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(evt) => {
        isDragging.current = false;
        isLongPressing.current = false;
        lastDeltaY.current = 0;
        clearLongPressTimer();

        const { pageX, pageY } = evt.nativeEvent;
        dragOrigin.current = {
          x: curPos.current.x,
          y: curPos.current.y,
          touchX: pageX,
          touchY: pageY,
          lastX: pageX,
          lastY: pageY,
        };
        RNAnimated.spring(pressScale, {
          toValue: 0.92,
          useNativeDriver: true,
          bounciness: 6,
          speed: 24,
        }).start();

        if (onLongPressStart) {
          longPressTimerRef.current = setTimeout(() => {
            if (!isDragging.current) {
              isLongPressing.current = true;
              triggerMediumHaptic();
              RNAnimated.spring(pressScale, {
                toValue: 1.14,
                useNativeDriver: true,
                bounciness: 8,
                speed: 20,
              }).start();
              onLongPressStart();
            }
          }, LONG_PRESS_MS);
        }
      }}
      onResponderMove={(evt) => {
        const { pageX, pageY } = evt.nativeEvent;
        const dx = pageX - dragOrigin.current.touchX;
        const dy = pageY - dragOrigin.current.touchY;
        const stepX = pageX - dragOrigin.current.lastX;
        const stepY = pageY - dragOrigin.current.lastY;
        dragOrigin.current.lastX = pageX;
        dragOrigin.current.lastY = pageY;

        if (isLongPressing.current) {
          lastDeltaY.current = dy;
          onLongPressMove?.(dy);
          return;
        }

        if (!isDragging.current && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
          clearLongPressTimer();
          isDragging.current = true;
          RNAnimated.spring(pressScale, {
            toValue: 1.06,
            useNativeDriver: true,
            bounciness: 6,
            speed: 22,
          }).start();
        }
        if (isDragging.current) {
          const nextX = Math.max(minX - 6, Math.min(maxX + 6, dragOrigin.current.x + dx));
          const nextY = Math.max(minY, Math.min(maxY, dragOrigin.current.y + dy));
          curPos.current = { x: nextX, y: nextY };
          posX.setValue(nextX);
          posY.setValue(nextY);
          eyeX.setValue(Math.max(-3, Math.min(3, stepX * 0.4)));
          eyeY.setValue(Math.max(-2, Math.min(2, stepY * 0.4)));
        }
      }}
      onResponderRelease={() => {
        clearLongPressTimer();
        RNAnimated.spring(pressScale, {
          toValue: 1,
          useNativeDriver: true,
          bounciness: 8,
          speed: 22,
        }).start();
        RNAnimated.spring(eyeX, { toValue: 0, useNativeDriver: true }).start();
        RNAnimated.spring(eyeY, { toValue: 0, useNativeDriver: true }).start();

        if (isLongPressing.current) {
          isLongPressing.current = false;
          const cancelled = lastDeltaY.current < CANCEL_SWIPE_UP_PX;
          onLongPressEnd?.(cancelled);
          return;
        }

        if (!isDragging.current) {
          triggerMediumHaptic();
          setSmiling(true);
          setTimeout(() => setSmiling(false), 420);
          onPress();
          return;
        }

        const midX = (minX + maxX) / 2;
        const targetX = curPos.current.x < midX ? minX : maxX;
        const targetY = Math.max(minY, Math.min(maxY, curPos.current.y));
        curPos.current = { x: targetX, y: targetY };

        RNAnimated.parallel([
          RNAnimated.spring(posX, {
            toValue: targetX,
            useNativeDriver: true,
            tension: 120,
            friction: 14,
          }),
          RNAnimated.spring(posY, {
            toValue: targetY,
            useNativeDriver: true,
            tension: 120,
            friction: 14,
          }),
        ]).start();
        triggerLightHaptic();
      }}
      onResponderTerminate={() => {
        clearLongPressTimer();
        if (isLongPressing.current) {
          isLongPressing.current = false;
          onLongPressEnd?.(true);
        }
        RNAnimated.spring(pressScale, { toValue: 1, useNativeDriver: true }).start();
        RNAnimated.spring(eyeX, { toValue: 0, useNativeDriver: true }).start();
        RNAnimated.spring(eyeY, { toValue: 0, useNativeDriver: true }).start();
      }}
      accessible
      accessibilityRole="button"
      accessibilityLabel="轻点打开小派对话，长按开启课间语音对讲机"
      style={[
        styles.host,
        {
          backgroundColor: shellBg,
          shadowColor: colors.shadowColor,
          transform: [
            { translateX: posX },
            { translateY: RNAnimated.add(posY, breathY) },
            { scale: pressScale },
          ],
        },
      ]}>
      <View
        style={[
          styles.capsule,
          {
            backgroundColor: shellBg,
            borderColor: isWorking
              ? 'rgba(255, 255, 255, 0.72)'
              : isDark
                ? 'rgba(216, 203, 179, 0.45)'
                : 'rgba(243, 238, 227, 0.14)',
            borderWidth: isWorking ? 2 : 1,
          },
        ]}>
        {isWorking ? (
          <RNAnimated.View
            pointerEvents="none"
            style={[
              styles.workingRing,
              {
                borderColor: colors.accent,
                opacity: pulseOpacity,
              },
            ]}
          />
        ) : null}
        <RNAnimated.View
          style={[styles.antennaDot, { backgroundColor: accentColor, opacity: pulseOpacity }]}
        />

        <View style={[styles.visor, { backgroundColor: visorBg }]}>
          <RNAnimated.View
            style={[
              styles.eyesHost,
              {
                transform: [{ translateX: eyeX }, { translateY: eyeY }, { scaleY: blinkScale }],
              },
            ]}>
            <Svg width={34} height={18} viewBox="0 0 34 18">
              {smiling ? (
                <>
                  <Path
                    d="M7 11 Q10.5 6.5 14 11"
                    stroke={eyeColor}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <Path
                    d="M20 11 Q23.5 6.5 27 11"
                    stroke={eyeColor}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    fill="none"
                  />
                </>
              ) : (
                <>
                  <Rect x="8" y="5" width="5.5" height="8" rx="2.75" fill={eyeColor} />
                  <Rect x="20.5" y="5" width="5.5" height="8" rx="2.75" fill={eyeColor} />
                  <Circle cx="9.6" cy="7.2" r="1" fill={accentColor} opacity={0.9} />
                  <Circle cx="22.1" cy="7.2" r="1" fill={accentColor} opacity={0.9} />
                </>
              )}
            </Svg>
          </RNAnimated.View>
        </View>
      </View>
    </RNAnimated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: BOT_SIZE,
    height: BOT_SIZE,
    borderRadius: 18,
    zIndex: 40,
    shadowOpacity: 0.24,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  capsule: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 5,
    paddingBottom: 6,
    paddingHorizontal: 6,
    gap: 4,
  },
  antennaDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  workingRing: {
    position: 'absolute',
    top: -5,
    left: -5,
    right: -5,
    bottom: -5,
    borderRadius: 22,
    borderWidth: 2,
  },
  visor: {
    width: 40,
    height: 24,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  eyesHost: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
