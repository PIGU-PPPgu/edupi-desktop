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
import Svg, { Ellipse, Rect } from 'react-native-svg';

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
  /** Enable tap-to-boop wing-flap, leap & gilded pixel sparks. */
  interactive?: boolean;
  /** Show twinkling gold & phosphor-teal pixel stars around the owl. */
  sparkles?: boolean;
  onBoop?: () => void;
  style?: ViewStyle;
}

const PIXEL_PALETTE: Record<string, string> = {
  K: '#23160E', // crisp dark outline
  G: '#F3C14B', // bright Hermes gold feather
  M: '#DC9626', // mid antique amber
  D: '#A86114', // deep bronze shade
  C: '#FFF2CE', // warm cornsilk face & belly
  W: '#FFFFFF', // specular highlight
  B: '#F27D24', // beak / feet accent
  T: '#2DD4BF', // phosphor teal π & wingtips
  L: '#8CF7E8', // luminous teal highlight
  S: '#115E59', // deep teal outline
};

// 20x19 core body pixel matrix (wings are animated independently on left & right!)
const OWL_BODY_GRID = [
  '....KK........KK....',
  '...KDK........KDK...',
  '...KGMKKKKKKKKMGK...',
  '..KGGGGGGGGGGGGGGK..',
  '..KGGCCCCCCCCCCGGK..',
  '.KGGCCWWWWWWCCCCGGK.',
  '.KGCCCWWWWWWCCCCCGK.',
  '.KGCCCCCCCCCCCCCGK..',
  '.KGGCCCCBBBBCCCCGGK.',
  '.KMGGCCCCBBCCCCGGMK.',
  '.KMMGCCCCCCCCCCGMMK.',
  '.KDMGCSTTTTTTSCGMDK.',
  '.KDMGCSLTTTLLSCGMDK.',
  '..KDGC.ST.TS.SCGDK..',
  '..KMGCCST.TSCCGGMK..',
  '...KMGCS..TSCGMMK...',
  '...KDMGCCCCCGMDK....',
  '....KKBBKKKKBBKK....',
  '.....KKK....KKK.....',
];

// Left wing (8x10) - golden shoulder fading to phosphor-teal tips
const LEFT_WING_GRID = [
  'KK......',
  'KLTK....',
  'KLLTK...',
  '.KTTGK..',
  '.KTGGMK.',
  '..KGGMMK',
  '..KTGMDK',
  '...KTTDK',
  '....KKK.',
];

// Right wing (8x10) - mirrored
const RIGHT_WING_GRID = [
  '......KK',
  '....KTLK',
  '...KTLLK',
  '..KGTTK.',
  '.KMGGTK.',
  'KMMGGK..',
  'KDMGTK..',
  'KDTTK...',
  '.KKK....',
];

function renderPixelGrid(grid: readonly string[], offsetX: number, offsetY: number, cell = 4) {
  const rects: React.ReactNode[] = [];
  for (let row = 0; row < grid.length; row += 1) {
    const line = grid[row];
    for (let col = 0; col < line.length; col += 1) {
      const ch = line[col];
      const fill = PIXEL_PALETTE[ch];
      if (!fill) continue;
      rects.push(
        <Rect
          key={`${row}-${col}`}
          x={offsetX + col * cell}
          y={offsetY + row * cell}
          width={cell + 0.25}
          height={cell + 0.25}
          fill={fill}
        />,
      );
    }
  }
  return rects;
}

/**
 * Hermes Agent Petdex-inspired Pixel-Art Winged π Owl Companion.
 */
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
  const [celebrating, setCelebrating] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hoverY = useSharedValue(0);
  const boopJump = useSharedValue(0);
  const boopScaleX = useSharedValue(1);
  const boopScaleY = useSharedValue(1);
  const shakeX = useSharedValue(0);
  const leftWingAngle = useSharedValue(0);
  const rightWingAngle = useSharedValue(0);
  const leftShieldX = useSharedValue(0);
  const rightShieldX = useSharedValue(0);
  const blinkScale = useSharedValue(1);
  const gazeX = useSharedValue(0);
  const sparklePulse = useSharedValue(0.8);

  const effectiveMood: PiMood = celebrating ? 'excited' : mood;

  // Hovering flight & gentle ambient sparkle pulse
  useEffect(() => {
    hoverY.set(
      withRepeat(
        withSequence(
          withTiming(-5.5, { duration: 1550, easing: Easing.inOut(Easing.sin) }),
          withTiming(2.5, { duration: 1550, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    sparklePulse.set(
      withRepeat(
        withSequence(
          withTiming(1.18, { duration: 1250, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.68, { duration: 1250, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [hoverY, sparklePulse]);

  // Autonomous natural blinking
  useEffect(() => {
    let active = true;
    const scheduleBlink = () => {
      const wait = 2500 + Math.round(Math.random() * 2300);
      return setTimeout(() => {
        if (!active) return;
        blinkScale.set(
          withSequence(
            withTiming(0.1, { duration: 65, easing: Easing.out(Easing.quad) }),
            withTiming(1, { duration: 120, easing: Easing.out(Easing.quad) }),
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

  // Horizontal gaze tracking
  useEffect(() => {
    const clamped = Math.max(-1, Math.min(1, lookX));
    gazeX.set(withSpring(clamped * 3.8, { damping: 18, stiffness: 280 }));
  }, [gazeX, lookX]);

  // Wing choreography per Hermes Petdex state
  useEffect(() => {
    if (effectiveMood === 'shy') {
      leftWingAngle.set(withSpring(-28, { damping: 15, stiffness: 260 }));
      rightWingAngle.set(withSpring(28, { damping: 15, stiffness: 260 }));
      leftShieldX.set(withSpring(22, { damping: 15, stiffness: 260 }));
      rightShieldX.set(withSpring(-22, { damping: 15, stiffness: 260 }));
    } else if (effectiveMood === 'peeking') {
      leftWingAngle.set(withSpring(-28, { damping: 15, stiffness: 260 }));
      rightWingAngle.set(withSpring(-6, { damping: 14, stiffness: 240 }));
      leftShieldX.set(withSpring(22, { damping: 15, stiffness: 260 }));
      rightShieldX.set(withSpring(-3, { damping: 14, stiffness: 240 }));
    } else if (effectiveMood === 'excited' || effectiveMood === 'waving') {
      leftShieldX.set(withSpring(0, { damping: 15, stiffness: 240 }));
      rightShieldX.set(withSpring(0, { damping: 15, stiffness: 240 }));
      leftWingAngle.set(
        withRepeat(
          withSequence(
            withTiming(-22, { duration: 170, easing: Easing.inOut(Easing.sin) }),
            withTiming(12, { duration: 170, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          true,
        ),
      );
      rightWingAngle.set(
        withRepeat(
          withSequence(
            withTiming(22, { duration: 170, easing: Easing.inOut(Easing.sin) }),
            withTiming(-12, { duration: 170, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          true,
        ),
      );
    } else if (effectiveMood === 'sleepy') {
      leftShieldX.set(withSpring(0, { damping: 16, stiffness: 220 }));
      rightShieldX.set(withSpring(0, { damping: 16, stiffness: 220 }));
      leftWingAngle.set(withSpring(10, { damping: 18, stiffness: 180 }));
      rightWingAngle.set(withSpring(-10, { damping: 18, stiffness: 180 }));
    } else {
      leftShieldX.set(withSpring(0, { damping: 16, stiffness: 220 }));
      rightShieldX.set(withSpring(0, { damping: 16, stiffness: 220 }));
      leftWingAngle.set(
        withRepeat(
          withSequence(
            withTiming(-13, { duration: 750, easing: Easing.inOut(Easing.sin) }),
            withTiming(7, { duration: 750, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          true,
        ),
      );
      rightWingAngle.set(
        withRepeat(
          withSequence(
            withTiming(13, { duration: 750, easing: Easing.inOut(Easing.sin) }),
            withTiming(-7, { duration: 750, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          true,
        ),
      );
    }

    if (effectiveMood === 'dizzy') {
      shakeX.set(
        withSequence(
          withTiming(-8, { duration: 55 }),
          withTiming(8, { duration: 55 }),
          withTiming(-6, { duration: 55 }),
          withTiming(6, { duration: 55 }),
          withTiming(0, { duration: 80 }),
        ),
      );
    }
  }, [effectiveMood, leftShieldX, leftWingAngle, rightShieldX, rightWingAngle, shakeX]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleBoop = () => {
    if (!interactive) return;
    triggerBoopHaptic();
    setBurstKey((prev) => prev + 1);
    setCelebrating(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setCelebrating(false);
    }, 950);

    boopScaleX.set(
      withSequence(
        withTiming(1.14, { duration: 75 }),
        withSpring(1, { damping: 10, stiffness: 280 }),
      ),
    );
    boopScaleY.set(
      withSequence(
        withTiming(0.86, { duration: 75 }),
        withSpring(1, { damping: 10, stiffness: 280 }),
      ),
    );
    boopJump.set(
      withSequence(
        withTiming(3, { duration: 70 }),
        withSpring(-13, { damping: 11, stiffness: 280 }),
        withDelay(110, withSpring(0, { damping: 13, stiffness: 230 })),
      ),
    );

    onBoop?.();
  };

  const bodyAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: shakeX.value },
      { translateY: hoverY.value + boopJump.value },
      { scaleX: boopScaleX.value },
      { scaleY: boopScaleY.value },
    ],
  }));

  const leftWingAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: leftShieldX.value },
      { rotate: `${leftWingAngle.value}deg` },
    ],
  }));

  const rightWingAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: rightShieldX.value },
      { rotate: `${rightWingAngle.value}deg` },
    ],
  }));

  const eyesAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: gazeX.value }, { scaleY: blinkScale.value }],
  }));

  const sparkleAnimStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + (sparklePulse.value - 0.68) * 0.9,
    transform: [{ scale: sparklePulse.value }],
  }));

  const content = (
    <View style={[styles.stage, { width: size, height: size }, style]}>
      {/* Twinkling Hermes pixel stars & glowing phosphor-teal orb */}
      {sparkles ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, sparkleAnimStyle]}>
          <Svg width={size} height={size} viewBox="0 0 144 144">
            {/* Top-right pixel cross star */}
            <Rect x="116" y="14" width="4" height="12" fill="#F2C14E" />
            <Rect x="112" y="18" width="12" height="4" fill="#F2C14E" />
            {/* Mid-left tiny gold star */}
            <Rect x="16" y="34" width="3" height="9" fill="#F2C14E" opacity={0.85} />
            <Rect x="13" y="37" width="9" height="3" fill="#F2C14E" opacity={0.85} />
            {/* Bottom-right floating phosphor-teal orb */}
            <Rect x="122" y="96" width="8" height="8" rx="4" fill="#2DD4BF" />
            <Rect x="124" y="98" width="3" height="3" rx="1.5" fill="#A7FBF0" />
            {/* Tiny amber dust */}
            <Rect x="22" y="100" width="4" height="4" fill="#F59E42" opacity={0.7} />
          </Svg>
        </Animated.View>
      ) : null}

      {/* Ground shadow ellipse */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={size} height={size} viewBox="0 0 144 144">
          <Ellipse
            cx="72"
            cy="128"
            rx="30"
            ry="5"
            fill={isDark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(74, 60, 40, 0.14)'}
          />
        </Svg>
      </View>

      <Animated.View style={[styles.layerBox, { width: size, height: size }, bodyAnimStyle]}>
        {/* Left animated pixel wing */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, leftWingAnimStyle]}>
          <Svg width={size} height={size} viewBox="0 0 144 144">
            {renderPixelGrid(LEFT_WING_GRID, 8, 52, 4)}
          </Svg>
        </Animated.View>

        {/* Right animated pixel wing */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, rightWingAnimStyle]}>
          <Svg width={size} height={size} viewBox="0 0 144 144">
            {renderPixelGrid(RIGHT_WING_GRID, 104, 52, 4)}
          </Svg>
        </Animated.View>

        {/* Core pixel owl body + glowing phosphor-teal π chest emblem */}
        <Svg width={size} height={size} viewBox="0 0 144 144">
          {renderPixelGrid(OWL_BODY_GRID, 32, 34, 4)}
        </Svg>

        {/* Expressive animated pixel eyes */}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, eyesAnimStyle]}>
          <Svg width={size} height={size} viewBox="0 0 144 144">
            {effectiveMood === 'excited' ? (
              <>
                <Rect x="48" y="60" width="4" height="4" fill="#1A120B" />
                <Rect x="52" y="56" width="8" height="4" fill="#1A120B" />
                <Rect x="60" y="60" width="4" height="4" fill="#1A120B" />

                <Rect x="80" y="60" width="4" height="4" fill="#1A120B" />
                <Rect x="84" y="56" width="8" height="4" fill="#1A120B" />
                <Rect x="92" y="60" width="4" height="4" fill="#1A120B" />
              </>
            ) : effectiveMood === 'sleepy' ? (
              <>
                <Rect x="48" y="60" width="14" height="4" fill="#1A120B" />
                <Rect x="82" y="60" width="14" height="4" fill="#1A120B" />
              </>
            ) : effectiveMood === 'dizzy' ? (
              <>
                <Rect x="50" y="55" width="4" height="4" fill="#F06868" />
                <Rect x="58" y="55" width="4" height="4" fill="#F06868" />
                <Rect x="54" y="59" width="4" height="4" fill="#F06868" />
                <Rect x="50" y="63" width="4" height="4" fill="#F06868" />
                <Rect x="58" y="63" width="4" height="4" fill="#F06868" />

                <Rect x="82" y="55" width="4" height="4" fill="#F06868" />
                <Rect x="90" y="55" width="4" height="4" fill="#F06868" />
                <Rect x="86" y="59" width="4" height="4" fill="#F06868" />
                <Rect x="82" y="63" width="4" height="4" fill="#F06868" />
                <Rect x="90" y="63" width="4" height="4" fill="#F06868" />
              </>
            ) : (
              <>
                {/* Crisp round pixel owl eyes with bright catchlights */}
                <Rect x="50" y={effectiveMood === 'thinking' ? '53' : '55'} width="12" height="12" rx="2" fill="#1A1410" />
                <Rect x="52" y={effectiveMood === 'thinking' ? '54' : '56'} width="4" height="4" fill="#FFFFFF" />
                <Rect x="57" y={effectiveMood === 'thinking' ? '60' : '62'} width="2.5" height="2.5" fill="#F2C14E" />

                <Rect x="82" y={effectiveMood === 'thinking' ? '53' : '55'} width="12" height="12" rx="2" fill="#1A1410" />
                <Rect x="84" y={effectiveMood === 'thinking' ? '54' : '56'} width="4" height="4" fill="#FFFFFF" />
                <Rect x="89" y={effectiveMood === 'thinking' ? '60' : '62'} width="2.5" height="2.5" fill="#F2C14E" />
              </>
            )}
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
      accessibilityLabel="小派像素猫头鹰"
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
  layerBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
