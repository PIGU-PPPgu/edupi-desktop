import React, { useEffect, useState } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerMediumHaptic } from './haptics';

interface FloatingAiBotProps {
  /** Called when the user taps the floating bot to open AI Chat. */
  onPress: () => void;
  /** Bottom clearance above the custom tab bar. */
  bottomOffset?: number;
  /** Top clearance below the nav bar. */
  topOffset?: number;
}

const BOT_SIZE = 54;
const EDGE_MARGIN = 18;

/**
 * Minimalist draggable Notion/hardware-inspired AI assistant robot.
 * - Gently breathes & blinks autonomously
 * - Eyes subtly track drag direction in real time
 * - Magnetically snaps to left or right edge on release with spring physics
 * - Tap squishes with happy eyes and launches AI Chat
 */
export function FloatingAiBot({
  onPress,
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

  const posX = useSharedValue(maxX);
  const posY = useSharedValue(maxY);
  const startX = useSharedValue(maxX);
  const startY = useSharedValue(maxY);
  const dragging = useSharedValue(0);
  const pressScale = useSharedValue(1);
  const eyeX = useSharedValue(0);
  const eyeY = useSharedValue(0);
  const breathY = useSharedValue(0);
  const blinkScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.95);

  // Subtle idle breathing & status dot pulse
  useEffect(() => {
    breathY.set(
      withRepeat(
        withSequence(
          withTiming(-2.5, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.5, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    pulseOpacity.set(
      withRepeat(
        withSequence(
          withTiming(0.45, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
          withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [breathY, pulseOpacity]);

  // Natural autonomous blinking
  useEffect(() => {
    let active = true;
    const schedule = () => {
      const delay = 2800 + Math.round(Math.random() * 2400);
      return setTimeout(() => {
        if (!active) return;
        blinkScale.set(
          withSequence(
            withTiming(0.1, { duration: 65, easing: Easing.out(Easing.quad) }),
            withTiming(1, { duration: 115, easing: Easing.out(Easing.quad) }),
          ),
        );
        timer = schedule();
      }, delay);
    };
    let timer = schedule();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [blinkScale]);

  const handleOpen = () => {
    triggerMediumHaptic();
    setSmiling(true);
    setTimeout(() => setSmiling(false), 420);
    onPress();
  };

  const panGesture = Gesture.Pan()
    .minDistance(4)
    .onBegin(() => {
      startX.set(posX.value);
      startY.set(posY.value);
      dragging.set(1);
      pressScale.set(withSpring(1.06, { damping: 18, stiffness: 360 }));
    })
    .onUpdate((event) => {
      const nextX = Math.max(minX - 6, Math.min(maxX + 6, startX.value + event.translationX));
      const nextY = Math.max(minY, Math.min(maxY, startY.value + event.translationY));
      posX.set(nextX);
      posY.set(nextY);
      // Eyes look subtly in drag velocity direction
      eyeX.set(Math.max(-3, Math.min(3, event.velocityX / 260)));
      eyeY.set(Math.max(-2, Math.min(2, event.velocityY / 260)));
    })
    .onEnd((event) => {
      dragging.set(0);
      pressScale.set(withSpring(1, { damping: 16, stiffness: 320 }));
      eyeX.set(withSpring(0, { damping: 16, stiffness: 260 }));
      eyeY.set(withSpring(0, { damping: 16, stiffness: 260 }));

      // Magnetic snap to nearest horizontal edge with velocity bias
      const projectedX = posX.value + event.velocityX * 0.12;
      const midX = (minX + maxX) / 2;
      const targetX = projectedX < midX ? minX : maxX;
      const targetY = Math.max(minY, Math.min(maxY, posY.value + event.velocityY * 0.08));

      posX.set(withSpring(targetX, { damping: 19, stiffness: 280, mass: 0.85 }));
      posY.set(withSpring(targetY, { damping: 20, stiffness: 280, mass: 0.85 }));
      runOnJS(triggerLightHaptic)();
    });

  const tapGesture = Gesture.Tap()
    .maxDistance(8)
    .onBegin(() => {
      pressScale.set(withSpring(0.9, { damping: 18, stiffness: 400 }));
    })
    .onEnd(() => {
      pressScale.set(withSpring(1, { damping: 14, stiffness: 320 }));
      runOnJS(handleOpen)();
    })
    .onFinalize(() => {
      pressScale.set(withSpring(1, { damping: 16, stiffness: 320 }));
    });

  const gesture = Gesture.Exclusive(panGesture, tapGesture);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: posX.value },
      { translateY: posY.value + (dragging.value > 0 ? 0 : breathY.value) },
      { scale: pressScale.value },
    ],
  }));

  const eyesStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: eyeX.value },
      { translateY: eyeY.value },
      { scaleY: blinkScale.value },
    ],
  }));

  const statusDotStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
  }));

  // Editorial two-tone + single-accent capsule:
  // Light: Ink #111111 shell + Burnt Orange #D9541E signal
  // Dark: Warm Sand #D8CBB3 shell + Electric Blue #2F6BFF signal
  const shellBg = isDark ? '#D8CBB3' : '#111111';
  const visorBg = isDark ? '#181816' : '#090908';
  const eyeColor = isDark ? '#F3EEE3' : '#F3EEE3';
  const accentColor = colors.accent;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel="打开小派 AI 对话（可拖动）"
        style={[
          styles.host,
          {
            backgroundColor: shellBg,
            shadowColor: colors.shadowColor,
          },
          containerStyle,
        ]}>
        {/* Minimalist tactile robot capsule */}
        <View
          style={[
            styles.capsule,
            {
              backgroundColor: shellBg,
              borderColor: isDark ? 'rgba(216, 203, 179, 0.45)' : 'rgba(243, 238, 227, 0.14)',
            },
          ]}>
          {/* Subtle top antenna pulse dot */}
          <Animated.View
            style={[
              styles.antennaDot,
              { backgroundColor: accentColor },
              statusDotStyle,
            ]}
          />

          {/* Recessed matte visor */}
          <View style={[styles.visor, { backgroundColor: visorBg }]}>
            <Animated.View style={[styles.eyesHost, eyesStyle]}>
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
                    <Circle cx="9.6" cy="7.2" r="1" fill={accentColor} opacity={0.85} />
                    <Circle cx="22.1" cy="7.2" r="1" fill={accentColor} opacity={0.85} />
                  </>
                )}
              </Svg>
            </Animated.View>
          </View>
        </View>
      </Animated.View>
    </GestureDetector>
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
    zIndex: 90,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
  },
  capsule: {
    width: BOT_SIZE,
    height: BOT_SIZE,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  antennaDot: {
    position: 'absolute',
    top: 6,
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  visor: {
    width: 38,
    height: 22,
    borderRadius: 9,
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  eyesHost: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
