import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerBoopHaptic } from './haptics';
import { SparkleBurst } from './SparkleBurst';

export type PiMood =
  | 'happy'
  | 'waving'
  | 'shy'
  | 'peeking'
  | 'excited'
  | 'sleepy'
  | 'thinking'
  | 'dizzy';

interface PiMascotProps {
  size?: number;
  mood?: PiMood;
  /** Horizontal eye-tracking normalized from -1 (left) to 1 (right). */
  lookX?: number;
  /** Enable tap-to-boop squash-stretch, giggle & confetti burst. */
  interactive?: boolean;
  /** Show soft twinkling stars beside the mascot. */
  sparkles?: boolean;
  onBoop?: () => void;
  style?: ViewStyle;
}

export function PiMascot({
  size = 112,
  mood = 'happy',
  lookX = 0,
  interactive = true,
  sparkles = true,
  onBoop,
  style,
}: PiMascotProps) {
  const { isDark } = useTheme();
  const [giggling, setGiggling] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const giggleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const floatY = useSharedValue(0);
  const breathX = useSharedValue(1);
  const breathY = useSharedValue(1);
  const boopX = useSharedValue(1);
  const boopY = useSharedValue(1);
  const boopJump = useSharedValue(0);
  const shakeX = useSharedValue(0);
  const crownTilt = useSharedValue(0);
  const blinkScale = useSharedValue(1);
  const gazeX = useSharedValue(0);
  const leftPawY = useSharedValue(34);
  const rightPawY = useSharedValue(34);
  const leftPawOpacity = useSharedValue(0);
  const rightPawOpacity = useSharedValue(0);
  const waveAngle = useSharedValue(0);
  const starPulse = useSharedValue(0.75);

  const effectiveMood: PiMood = giggling ? 'excited' : mood;

  // Idle gentle marshmallow float & breathing
  useEffect(() => {
    floatY.set(
      withRepeat(
        withSequence(
          withTiming(-5, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(2, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    breathX.set(
      withRepeat(
        withSequence(
          withTiming(1.028, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.985, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    breathY.set(
      withRepeat(
        withSequence(
          withTiming(0.978, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.02, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    starPulse.set(
      withRepeat(
        withSequence(
          withTiming(1.15, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.72, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [breathX, breathY, floatY, starPulse]);

  // Autonomous natural blinking
  useEffect(() => {
    let active = true;
    const scheduleBlink = () => {
      const wait = 2600 + Math.round(Math.random() * 2200);
      return setTimeout(() => {
        if (!active) return;
        blinkScale.set(
          withSequence(
            withTiming(0.08, { duration: 75, easing: Easing.out(Easing.quad) }),
            withTiming(1, { duration: 130, easing: Easing.out(Easing.back(1.4)) }),
          ),
        );
        timer = scheduleBlink();
      }, wait);
    };
    let timer = scheduleBlink();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [blinkScale]);

  // Horizontal eye tracking
  useEffect(() => {
    const clamped = Math.max(-1, Math.min(1, lookX));
    gazeX.set(withSpring(clamped * 5.2, { damping: 18, stiffness: 260 }));
  }, [gazeX, lookX]);

  // Mood-driven paw, wave, crown & dizzy animations
  useEffect(() => {
    if (effectiveMood === 'shy') {
      leftPawOpacity.set(withTiming(1, { duration: 150 }));
      rightPawOpacity.set(withTiming(1, { duration: 150 }));
      leftPawY.set(withSpring(0, { damping: 14, stiffness: 260 }));
      rightPawY.set(withSpring(0, { damping: 14, stiffness: 260 }));
      crownTilt.set(withSpring(-6, { damping: 12, stiffness: 220 }));
    } else if (effectiveMood === 'peeking') {
      leftPawOpacity.set(withTiming(1, { duration: 150 }));
      rightPawOpacity.set(withTiming(1, { duration: 150 }));
      leftPawY.set(withSpring(0, { damping: 14, stiffness: 260 }));
      rightPawY.set(withSpring(22, { damping: 13, stiffness: 240 }));
      crownTilt.set(withSpring(8, { damping: 12, stiffness: 220 }));
    } else {
      leftPawY.set(withSpring(34, { damping: 16, stiffness: 240 }));
      rightPawY.set(withSpring(34, { damping: 16, stiffness: 240 }));
      leftPawOpacity.set(withTiming(0, { duration: 180 }));
      rightPawOpacity.set(withTiming(0, { duration: 180 }));
      crownTilt.set(withSpring(0, { damping: 14, stiffness: 220 }));
    }

    if (effectiveMood === 'waving') {
      waveAngle.set(
        withRepeat(
          withSequence(
            withTiming(-20, { duration: 280, easing: Easing.inOut(Easing.sin) }),
            withTiming(16, { duration: 280, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          true,
        ),
      );
    } else {
      waveAngle.set(withSpring(0, { damping: 16, stiffness: 220 }));
    }

    if (effectiveMood === 'dizzy') {
      shakeX.set(
        withSequence(
          withTiming(-9, { duration: 60 }),
          withTiming(9, { duration: 60 }),
          withTiming(-7, { duration: 60 }),
          withTiming(7, { duration: 60 }),
          withTiming(-3, { duration: 60 }),
          withTiming(0, { duration: 90 }),
        ),
      );
    }
  }, [
    crownTilt,
    effectiveMood,
    leftPawOpacity,
    leftPawY,
    rightPawOpacity,
    rightPawY,
    shakeX,
    waveAngle,
  ]);

  useEffect(() => {
    return () => {
      if (giggleTimerRef.current) clearTimeout(giggleTimerRef.current);
    };
  }, []);

  const handleBoop = () => {
    if (!interactive) return;
    triggerBoopHaptic();
    setBurstKey((prev) => prev + 1);
    setGiggling(true);
    if (giggleTimerRef.current) clearTimeout(giggleTimerRef.current);
    giggleTimerRef.current = setTimeout(() => {
      setGiggling(false);
    }, 900);

    // Jelly squash-and-stretch + joyful jump + crown wiggle
    boopX.set(
      withSequence(
        withTiming(1.18, { duration: 85, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 9, stiffness: 260, mass: 0.65 }),
      ),
    );
    boopY.set(
      withSequence(
        withTiming(0.82, { duration: 85, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 9, stiffness: 260, mass: 0.65 }),
      ),
    );
    boopJump.set(
      withSequence(
        withTiming(4, { duration: 80 }),
        withSpring(-12, { damping: 11, stiffness: 280 }),
        withDelay(90, withSpring(0, { damping: 13, stiffness: 240 })),
      ),
    );
    crownTilt.set(
      withSequence(
        withTiming(-16, { duration: 90 }),
        withSpring(14, { damping: 9, stiffness: 260 }),
        withSpring(0, { damping: 11, stiffness: 220 }),
      ),
    );

    onBoop?.();
  };

  const bodyAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: shakeX.value },
      { translateY: floatY.value + boopJump.value },
      { scaleX: breathX.value * boopX.value },
      { scaleY: breathY.value * boopY.value },
    ],
  }));

  const crownAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${crownTilt.value}deg` }],
  }));

  const eyesAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: gazeX.value }, { scaleY: blinkScale.value }],
  }));

  const leftPawStyle = useAnimatedStyle(() => ({
    opacity: leftPawOpacity.value,
    transform: [{ translateY: leftPawY.value }, { rotate: '-10deg' }],
  }));

  const rightPawStyle = useAnimatedStyle(() => ({
    opacity: rightPawOpacity.value,
    transform: [{ translateY: rightPawY.value }, { rotate: '10deg' }],
  }));

  const wavePawStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${waveAngle.value}deg` }],
  }));

  const sparkleStyle = useAnimatedStyle(() => ({
    opacity: 0.65 + (starPulse.value - 0.72) * 0.8,
    transform: [{ scale: starPulse.value }],
  }));

  const s = size / 140;

  const content = (
    <View style={[styles.stage, { width: size, height: size }, style]}>
      {sparkles ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, sparkleStyle]}>
          <Svg width={size} height={size} viewBox="0 0 140 140">
            {/* Top-right warm sparkle */}
            <Path
              d="M118 22 L120.8 29.2 L128 32 L120.8 34.8 L118 42 L115.2 34.8 L108 32 L115.2 29.2 Z"
              fill={isDark ? '#FFE48F' : '#FFD45E'}
            />
            {/* Top-left mini sparkle */}
            <Path
              d="M20 34 L21.9 38.6 L26.5 40.5 L21.9 42.4 L20 47 L18.1 42.4 L13.5 40.5 L18.1 38.6 Z"
              fill={isDark ? '#A5C4FF' : '#7CB0FF'}
            />
            {/* Bottom-left tiny dot */}
            <Circle cx="16" cy="98" r="3.4" fill={isDark ? '#FF98B9' : '#FFA6C2'} />
          </Svg>
        </Animated.View>
      ) : null}

      <Animated.View style={[styles.bodyLayer, bodyAnimatedStyle]}>
        {/* Bouncy π crown perched on head */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.crownLayer,
            {
              width: size,
              height: size,
            },
            crownAnimatedStyle,
          ]}>
          <Svg width={size} height={size} viewBox="0 0 140 140">
            <Defs>
              <SvgLinearGradient id="piCrownGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#FF7A59" />
                <Stop offset="52%" stopColor="#FF9B42" />
                <Stop offset="100%" stopColor="#FFC83D" />
              </SvgLinearGradient>
            </Defs>
            {/* Chubby glossy π symbol */}
            <Path
              d="M52 24 C57 18, 74 17, 88 18 C92 18.2, 94.5 20.5, 94 23.6 C93.5 26.8, 90.5 28.4, 86.8 28.4 L82.2 28.4 L82.2 44.5 C82.2 47.2, 83.6 48.4, 86.2 47.6 C89.2 46.8, 92.2 48.2, 92.4 51 C92.6 54.4, 88.8 57.2, 83 57.2 C76 57.2, 72.8 53, 72.8 45.8 L72.8 28.4 L65.2 28.4 C64.8 39.2, 62.5 49.4, 58.6 55.2 C56.8 57.8, 53.2 58.2, 50.8 56.4 C48.4 54.5, 48.4 51, 50.2 48.4 C53 44.2, 54.6 36.4, 55 28.6 C52.8 29.4, 51.4 31, 50 32.8 C48.2 35, 45.2 34.8, 43.8 32.6 C42.4 30.2, 43.4 26.8, 46.2 25.2 C48.4 24, 50.2 24.4, 52 24 Z"
              fill="url(#piCrownGrad)"
            />
            {/* Soft candy highlight on top bar of π */}
            <Path
              d="M54 22.8 C62 20.4, 75 20.4, 86 21"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="2.8"
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </Animated.View>

        {/* Cloud speech-bubble marshmallow body */}
        <Svg width={size} height={size} viewBox="0 0 140 140">
          <Defs>
            <RadialGradient id="cloudBody" cx="38%" cy="30%" r="68%">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="72%" stopColor={isDark ? '#F6F3FF' : '#FFFDF9'} />
              <Stop offset="100%" stopColor={isDark ? '#DFD8F5' : '#F4E8DD'} />
            </RadialGradient>
          </Defs>

          {/* Soft ambient shadow under cloud */}
          <Ellipse
            cx="70"
            cy="125"
            rx="38"
            ry="6.5"
            fill={isDark ? 'rgba(6, 5, 18, 0.45)' : 'rgba(91, 73, 56, 0.10)'}
          />

          {/* Fluffy cloud speech-bubble shape with bottom-right cute tail */}
          <Path
            d="M42 56 C46 43, 60 39, 70 43 C81 39, 95 44, 99 57 C113 59, 123 70, 122 85 C121 98, 111 108, 98 110 C100 115, 103 119, 106 122 C100 123, 92 120, 86 114 C80 116, 75 117, 70 117 C57 117, 46 113, 39 107 C26 105, 18 95, 18 82 C18 68, 28 58, 42 56 Z"
            fill="url(#cloudBody)"
            stroke={isDark ? 'rgba(218, 210, 255, 0.35)' : '#EBDDD0'}
            strokeWidth="2.4"
          />

          {/* Glossy upper-left marshmallow highlight */}
          <Path
            d="M32 72 C34 64, 41 59, 49 58"
            stroke="rgba(255,255,255,0.9)"
            strokeWidth="4.2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Rosy peach blush cheeks */}
          <Ellipse cx="44" cy="91" rx="9.5" ry="5.6" fill="#FF9C84" opacity={0.62} />
          <Ellipse cx="96" cy="91" rx="9.5" ry="5.6" fill="#FF9C84" opacity={0.62} />

          {/* Mouth expression */}
          {effectiveMood === 'excited' ? (
            <Path
              d="M63 87 Q70 98 77 87 Z"
              fill="#3B2B4A"
              stroke="#3B2B4A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          ) : effectiveMood === 'sleepy' ? (
            <Circle cx="70" cy="91" r="3.4" fill="#3B2B4A" />
          ) : effectiveMood === 'dizzy' ? (
            <Path
              d="M63 91 Q66.5 87.5 70 91 Q73.5 94.5 77 91"
              stroke="#3B2B4A"
              strokeWidth="2.6"
              strokeLinecap="round"
              fill="none"
            />
          ) : effectiveMood === 'thinking' ? (
            <Path
              d="M66 89 Q70 92.5 74.5 89.5"
              stroke="#3B2B4A"
              strokeWidth="2.8"
              strokeLinecap="round"
              fill="none"
            />
          ) : (
            <Path
              d="M64.5 87.5 Q70 94 75.5 87.5"
              stroke="#3B2B4A"
              strokeWidth="3.2"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </Svg>

        {/* Animated Eyes Layer (blink + cursor gaze tracking) */}
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            eyesAnimatedStyle,
          ]}>
          <Svg width={size} height={size} viewBox="0 0 140 140">
            {effectiveMood === 'excited' ? (
              <>
                <Path
                  d="M44 82 Q51 73 58 82"
                  stroke="#1E2952"
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  fill="none"
                />
                <Path
                  d="M82 82 Q89 73 96 82"
                  stroke="#1E2952"
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            ) : effectiveMood === 'sleepy' ? (
              <>
                <Path
                  d="M44 81 Q51 87 58 81"
                  stroke="#1E2952"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  fill="none"
                />
                <Path
                  d="M82 81 Q89 87 96 81"
                  stroke="#1E2952"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            ) : effectiveMood === 'dizzy' ? (
              <>
                <Path
                  d="M45 75 L56 81 L45 86"
                  stroke="#1E2952"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <Path
                  d="M95 75 L84 81 L95 86"
                  stroke="#1E2952"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </>
            ) : (
              <>
                {/* Left sparkling glossy eye */}
                <Circle
                  cx="51"
                  cy={effectiveMood === 'thinking' ? '77' : '80'}
                  r="8.6"
                  fill="#1E2952"
                />
                <Circle
                  cx={effectiveMood === 'thinking' ? '53.4' : '48.2'}
                  cy={effectiveMood === 'thinking' ? '74.2' : '77.2'}
                  r="3.2"
                  fill="#FFFFFF"
                />
                <Circle
                  cx={effectiveMood === 'thinking' ? '48.5' : '54.2'}
                  cy={effectiveMood === 'thinking' ? '80.6' : '83.2'}
                  r="1.5"
                  fill="rgba(255,255,255,0.85)"
                />

                {/* Right sparkling glossy eye */}
                <Circle
                  cx="89"
                  cy={effectiveMood === 'thinking' ? '77' : '80'}
                  r="8.6"
                  fill="#1E2952"
                />
                <Circle
                  cx={effectiveMood === 'thinking' ? '91.4' : '86.2'}
                  cy={effectiveMood === 'thinking' ? '74.2' : '77.2'}
                  r="3.2"
                  fill="#FFFFFF"
                />
                <Circle
                  cx={effectiveMood === 'thinking' ? '86.5' : '92.2'}
                  cy={effectiveMood === 'thinking' ? '80.6' : '83.2'}
                  r="1.5"
                  fill="rgba(255,255,255,0.85)"
                />
              </>
            )}
          </Svg>
        </Animated.View>

        {/* Waving stubby marshmallow arm for greeting */}
        {effectiveMood === 'waving' ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.waveArm,
              {
                right: 2 * s,
                top: 66 * s,
                width: 24 * s,
                height: 24 * s,
              },
              wavePawStyle,
            ]}>
            <Svg width={24 * s} height={24 * s} viewBox="0 0 28 28">
              <Ellipse
                cx="14"
                cy="14"
                rx="10"
                ry="8.5"
                fill="#FFFFFF"
                stroke={isDark ? 'rgba(218, 210, 255, 0.35)' : '#EBDDD0'}
                strokeWidth="2.2"
              />
            </Svg>
          </Animated.View>
        ) : null}

        {/* Peekaboo paws for shy / peeking password interaction */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.paw,
            {
              left: 34 * s,
              top: 66 * s,
              width: 30 * s,
              height: 28 * s,
            },
            leftPawStyle,
          ]}>
          <Svg width={30 * s} height={28 * s} viewBox="0 0 34 30">
            <Ellipse
              cx="17"
              cy="15"
              rx="14"
              ry="12"
              fill="#FFFFFF"
              stroke={isDark ? '#C9C0F0' : '#E5D6C7'}
              strokeWidth="2.6"
            />
            <Circle cx="13" cy="14" r="2.2" fill="#FFAE98" opacity={0.7} />
            <Circle cx="20" cy="14" r="2.2" fill="#FFAE98" opacity={0.7} />
          </Svg>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[
            styles.paw,
            {
              right: 34 * s,
              top: 66 * s,
              width: 30 * s,
              height: 28 * s,
            },
            rightPawStyle,
          ]}>
          <Svg width={30 * s} height={28 * s} viewBox="0 0 34 30">
            <Ellipse
              cx="17"
              cy="15"
              rx="14"
              ry="12"
              fill="#FFFFFF"
              stroke={isDark ? '#C9C0F0' : '#E5D6C7'}
              strokeWidth="2.6"
            />
            <Circle cx="14" cy="14" r="2.2" fill="#FFAE98" opacity={0.7} />
            <Circle cx="21" cy="14" r="2.2" fill="#FFAE98" opacity={0.7} />
          </Svg>
        </Animated.View>
      </Animated.View>

      <SparkleBurst burstKey={burstKey} />
    </View>
  );

  if (!interactive) {
    return content;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="小派吉祥物"
      onPress={handleBoop}
      hitSlop={8}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  bodyLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  crownLayer: {
    position: 'absolute',
    top: -6,
    left: 0,
  },
  paw: {
    position: 'absolute',
  },
  waveArm: {
    position: 'absolute',
  },
});
