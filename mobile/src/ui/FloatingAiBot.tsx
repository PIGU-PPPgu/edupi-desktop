import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  AppState,
  Dimensions,
  Easing,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerMediumHaptic } from './haptics';
import { SPRING_CONFIGS, useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

export type FloatingBotStatusMode = 'idle' | 'listening' | 'working' | 'completed' | 'reminder';

interface FloatingAiBotProps {
  /** Called when the user taps the floating bot to open AI Chat or active notification. */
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
  /** M44 Ambient breathing light state: idle / listening / working / completed (emerald) / reminder (amber). */
  statusMode?: FloatingBotStatusMode;
  /** Optional numeric badge (e.g. pending reminders or completed tasks). */
  badgeCount?: number;
  /** Optional living dynamic avatar slot (e.g. BotAvatarCanvas) replacing the legacy SVG robot. */
  avatarSlot?: React.ReactNode;
  /** Bottom clearance above the custom tab bar. */
  bottomOffset?: number;
  /** Top clearance below the nav bar. */
  topOffset?: number;
}

const BOT_SIZE = 60;
const EDGE_MARGIN = 16;
const LONG_PRESS_MS = 300;
const CANCEL_SWIPE_UP_PX = -64;

/**
 * Minimalist draggable AI assistant medallion (zero UI-thread worklets for 100% Fabric stability).
 * - Renders living dynamic BotAvatarCanvas via `avatarSlot` (or fallback SVG eyes)
 * - 5-state ambient breathing halo: idle / listening / working / completed (emerald) / reminder (amber-orange)
 * - Tap: opens AI Chat / Completed result / Reminder card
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
  statusMode,
  badgeCount = 0,
  avatarSlot,
  bottomOffset = 104,
  topOffset = 110,
}: FloatingAiBotProps) {
  const { colors, isDark, shadows } = useTheme();
  const reduced = useReducedMotion();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [smiling, setSmiling] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => sub.remove();
  }, []);

  const effectiveMode: FloatingBotStatusMode =
    statusMode ?? (isListening ? 'listening' : isWorking ? 'working' : 'idle');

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
  const [haloScale] = useState(() => new RNAnimated.Value(1));
  const [haloOpacity] = useState(() => new RNAnimated.Value(0));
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

  // Calm resting anchor in idle (zero perpetual bobbing or pulse); animate pulse only when active
  useEffect(() => {
    breathY.setValue(0);
    if (
      reduced ||
      !appActive ||
      effectiveMode === 'idle' ||
      (avatarSlot && effectiveMode !== 'working')
    ) {
      pulseOpacity.setValue(0.95);
      return;
    }
    const pulseAnim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(pulseOpacity, { toValue: 0.42, duration: 1500, useNativeDriver: true }),
        RNAnimated.timing(pulseOpacity, { toValue: 1, duration: 1500, useNativeDriver: true }),
      ]),
    );
    pulseAnim.start();
    return () => {
      pulseAnim.stop();
    };
  }, [appActive, avatarSlot, breathY, effectiveMode, pulseOpacity, reduced]);

  // Natural autonomous blinking (only when fallback SVG eyes are rendered)
  useEffect(() => {
    if (avatarSlot || reduced || !appActive) {
      blinkScale.setValue(1);
      return;
    }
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
  }, [appActive, avatarSlot, blinkScale, reduced]);

  // Multi-state ambient breathing light animation (emerald on completed, double-beat amber on reminder, etc.)
  useEffect(() => {
    if (effectiveMode === 'idle' || reduced || !appActive) {
      haloScale.setValue(1);
      haloOpacity.setValue(0);
      return;
    }
    const isDoubleBeat = effectiveMode === 'reminder';
    const isFast = effectiveMode === 'listening' || effectiveMode === 'working';
    const peakScale =
      effectiveMode === 'listening'
        ? 1.38
        : effectiveMode === 'completed'
          ? 1.32
          : effectiveMode === 'reminder'
            ? 1.3
            : 1.24;
    const peakOpacity =
      effectiveMode === 'listening' ? 0.52 : effectiveMode === 'completed' ? 0.48 : 0.44;
    const dur = isFast ? 720 : 1250;

    const anim = isDoubleBeat
      ? RNAnimated.loop(
          RNAnimated.sequence([
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, {
                toValue: peakScale,
                duration: 460,
                easing: Easing.out(Easing.ease),
                useNativeDriver: true,
              }),
              RNAnimated.timing(haloOpacity, {
                toValue: peakOpacity,
                duration: 460,
                useNativeDriver: true,
              }),
            ]),
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, { toValue: 1.04, duration: 240, useNativeDriver: true }),
              RNAnimated.timing(haloOpacity, { toValue: 0.14, duration: 240, useNativeDriver: true }),
            ]),
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, {
                toValue: peakScale * 0.96,
                duration: 420,
                easing: Easing.out(Easing.ease),
                useNativeDriver: true,
              }),
              RNAnimated.timing(haloOpacity, {
                toValue: peakOpacity * 0.86,
                duration: 420,
                useNativeDriver: true,
              }),
            ]),
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, { toValue: 1, duration: 920, useNativeDriver: true }),
              RNAnimated.timing(haloOpacity, { toValue: 0.06, duration: 920, useNativeDriver: true }),
            ]),
          ]),
        )
      : RNAnimated.loop(
          RNAnimated.sequence([
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, {
                toValue: peakScale,
                duration: dur,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
              RNAnimated.timing(haloOpacity, {
                toValue: peakOpacity,
                duration: dur,
                useNativeDriver: true,
              }),
            ]),
            RNAnimated.parallel([
              RNAnimated.timing(haloScale, {
                toValue: 1,
                duration: dur,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
              RNAnimated.timing(haloOpacity, {
                toValue: 0.1,
                duration: dur,
                useNativeDriver: true,
              }),
            ]),
          ]),
        );

    anim.start();
    return () => anim.stop();
  }, [appActive, effectiveMode, haloOpacity, haloScale, reduced]);

  const haloColor =
    effectiveMode === 'completed'
      ? colors.success
      : effectiveMode === 'reminder'
        ? colors.warning
        : effectiveMode === 'listening'
          ? colors.success
          : colors.accent;

  const shellBg =
    avatarSlot
      ? isDark
        ? 'rgba(28, 28, 26, 0.92)'
        : 'rgba(255, 253, 248, 0.96)'
      : effectiveMode === 'listening'
        ? colors.success
        : effectiveMode === 'working'
          ? colors.accent
          : isDark
            ? '#D8CBB3'
            : '#111111';
  const visorBg = isDark ? '#181816' : '#090908';
  const eyeColor = '#F3EEE3';
  const accentColor =
    effectiveMode === 'listening' || effectiveMode === 'completed'
      ? colors.success
      : effectiveMode === 'reminder'
        ? colors.warning
        : effectiveMode === 'working'
          ? colors.accent
          : colors.accent;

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
        if (!reduced) {
          RNAnimated.spring(pressScale, {
            toValue: 0.93,
            ...SPRING_CONFIGS.pressIn,
          }).start();
        }

        if (onLongPressStart) {
          longPressTimerRef.current = setTimeout(() => {
            if (!isDragging.current) {
              isLongPressing.current = true;
              triggerMediumHaptic();
              if (!reduced) {
                RNAnimated.spring(pressScale, {
                  toValue: 1.12,
                  ...SPRING_CONFIGS.snappy,
                }).start();
              }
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
          if (!reduced) {
            RNAnimated.spring(pressScale, {
              toValue: 1.05,
              ...SPRING_CONFIGS.snappy,
            }).start();
          }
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
        if (reduced) {
          pressScale.setValue(1);
          eyeX.setValue(0);
          eyeY.setValue(0);
        } else {
          RNAnimated.spring(pressScale, {
            toValue: 1,
            ...SPRING_CONFIGS.pressOut,
          }).start();
          RNAnimated.spring(eyeX, { toValue: 0, ...SPRING_CONFIGS.snappy }).start();
          RNAnimated.spring(eyeY, { toValue: 0, ...SPRING_CONFIGS.snappy }).start();
        }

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

        if (reduced) {
          posX.setValue(targetX);
          posY.setValue(targetY);
        } else {
          RNAnimated.parallel([
            RNAnimated.spring(posX, {
              toValue: targetX,
              ...SPRING_CONFIGS.gentle,
            }),
            RNAnimated.spring(posY, {
              toValue: targetY,
              ...SPRING_CONFIGS.gentle,
            }),
          ]).start();
        }
        triggerLightHaptic();
      }}
      onResponderTerminate={() => {
        clearLongPressTimer();
        if (isLongPressing.current) {
          isLongPressing.current = false;
          onLongPressEnd?.(true);
        }
        if (reduced) {
          pressScale.setValue(1);
          eyeX.setValue(0);
          eyeY.setValue(0);
        } else {
          RNAnimated.spring(pressScale, { toValue: 1, ...SPRING_CONFIGS.pressOut }).start();
          RNAnimated.spring(eyeX, { toValue: 0, ...SPRING_CONFIGS.snappy }).start();
          RNAnimated.spring(eyeY, { toValue: 0, ...SPRING_CONFIGS.snappy }).start();
        }
      }}
      accessible
      accessibilityRole="button"
      accessibilityLabel="轻点打开小派对话，长按开启课间语音对讲机"
      style={[
        styles.host,
        shadows.lg,
        {
          shadowColor: effectiveMode === 'idle' ? shadows.lg.shadowColor : haloColor,
          shadowOpacity: effectiveMode === 'idle' ? shadows.lg.shadowOpacity : 0.36,
          transform: [
            { translateX: posX },
            { translateY: RNAnimated.add(posY, breathY) },
            { scale: pressScale },
          ],
        },
      ]}>
      {/* Outer Ambient Breathing Light Halo */}
      {effectiveMode !== 'idle' ? (
        <RNAnimated.View
          pointerEvents="none"
          style={[
            styles.breathingHalo,
            {
              backgroundColor: haloColor,
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />
      ) : null}

      <View
        style={[
          avatarSlot ? styles.livingCapsule : styles.capsule,
          {
            backgroundColor: shellBg,
            borderColor:
              effectiveMode !== 'idle'
                ? haloColor
                : isDark
                  ? 'rgba(216, 203, 179, 0.32)'
                  : 'rgba(17, 17, 17, 0.12)',
            borderWidth: effectiveMode !== 'idle' ? 2 : 1,
          },
        ]}>
        {avatarSlot ? (
          <View pointerEvents="none" style={styles.avatarSlotWrap}>
            {avatarSlot}
          </View>
        ) : (
          <>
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
          </>
        )}
      </View>

      {/* Corner Breathing Status Indicator / Numeric Badge */}
      {effectiveMode === 'completed' ? (
        <View pointerEvents="none" style={[styles.statusBadge, { backgroundColor: colors.success }]}>
          <SymbolIcon name="checkmark" size={10} color="#FFFFFF" weight="bold" />
        </View>
      ) : effectiveMode === 'reminder' && badgeCount > 0 ? (
        <View pointerEvents="none" style={[styles.statusBadge, { backgroundColor: colors.warning }]}>
          <Text style={styles.statusBadgeText}>{badgeCount > 9 ? '9+' : String(badgeCount)}</Text>
        </View>
      ) : effectiveMode === 'working' ? (
        <RNAnimated.View
          pointerEvents="none"
          style={[
            styles.statusDotCorner,
            { backgroundColor: colors.accent, opacity: pulseOpacity },
          ]}
        />
      ) : null}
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
    borderRadius: BOT_SIZE / 2,
    zIndex: 40,
    shadowOpacity: 0.24,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  breathingHalo: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: (BOT_SIZE + 8) / 2,
  },
  livingCapsule: {
    flex: 1,
    borderRadius: BOT_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarSlotWrap: {
    width: BOT_SIZE,
    height: BOT_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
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
  statusBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  statusBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
  },
  statusDotCorner: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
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
