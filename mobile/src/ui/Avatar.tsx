import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';

import { avatarTones, useTheme } from '@/theme';

import { triggerBoopHaptic } from './haptics';
import { SparkleBurst } from './SparkleBurst';

interface AvatarProps {
  name: string;
  seed?: string;
  size?: number;
  shape?: 'circle' | 'rounded';
  interactive?: boolean;
  showInitialBadge?: boolean;
  style?: ViewStyle;
}

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function formatShortInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const hasCjk = /[\u4e00-\u9fff]/.test(trimmed);
  if (hasCjk) {
    return trimmed.slice(-1);
  }
  return trimmed.slice(0, 1).toUpperCase();
}

function KawaiiAnimalSvg({
  animal,
  body,
  ear,
  size,
  winking,
}: {
  animal: (typeof avatarTones)[number]['animal'];
  body: string;
  ear: string;
  size: number;
  winking: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {/* Ears per animal */}
      {animal === 'cat' || animal === 'fox' || animal === 'shiba' ? (
        <>
          <Path d="M16 28 L19 12 L30 22 Z" fill={ear} />
          <Path d="M48 28 L45 12 L34 22 Z" fill={ear} />
          <Path d="M19 25 L21 16 L27 22 Z" fill="#FFD1DC" opacity={0.85} />
          <Path d="M45 25 L43 16 L37 22 Z" fill="#FFD1DC" opacity={0.85} />
        </>
      ) : animal === 'bunny' ? (
        <>
          <Ellipse cx="23" cy="17" rx="5.5" ry="12" transform="rotate(-10 23 17)" fill={body} stroke={ear} strokeWidth="2.4" />
          <Ellipse cx="41" cy="17" rx="5.5" ry="12" transform="rotate(10 41 17)" fill={body} stroke={ear} strokeWidth="2.4" />
          <Ellipse cx="23" cy="18" rx="2.6" ry="7" transform="rotate(-10 23 18)" fill={ear} opacity={0.75} />
          <Ellipse cx="41" cy="18" rx="2.6" ry="7" transform="rotate(10 41 18)" fill={ear} opacity={0.75} />
        </>
      ) : animal === 'chick' ? (
        <>
          <Path d="M29 18 C28 11, 34 10, 34 16 C37 11, 41 14, 37 19" fill={ear} />
        </>
      ) : (
        <>
          <Circle cx="19" cy="21" r="7.5" fill={ear} />
          <Circle cx="45" cy="21" r="7.5" fill={ear} />
          {animal === 'bear' ? (
            <>
              <Circle cx="19" cy="21" r="3.6" fill="#FFD6AD" />
              <Circle cx="45" cy="21" r="3.6" fill="#FFD6AD" />
            </>
          ) : null}
        </>
      )}

      {/* Plump head */}
      <Ellipse cx="32" cy="37" rx="19.5" ry="17.5" fill={body} />

      {/* Glossy forehead highlight */}
      <Path
        d="M21 27 C24 23, 29 22, 33 22"
        stroke="rgba(255,255,255,0.55)"
        strokeWidth="2.6"
        strokeLinecap="round"
        fill="none"
      />

      {/* Panda eye patches */}
      {animal === 'panda' ? (
        <>
          <Ellipse cx="24" cy="36" rx="5.2" ry="4.4" transform="rotate(-15 24 36)" fill="#383E5E" />
          <Ellipse cx="40" cy="36" rx="5.2" ry="4.4" transform="rotate(15 40 36)" fill="#383E5E" />
        </>
      ) : null}

      {/* Frog belly/snout or Shiba/Fox cream cheeks */}
      {animal === 'fox' || animal === 'shiba' ? (
        <Path d="M14 40 Q23 36 32 42 Q41 36 50 40 C48 50, 40 54, 32 54 C24 54, 16 50, 14 40 Z" fill="#FFF7EB" />
      ) : null}

      {/* Eyes */}
      {winking ? (
        <>
          <Path d="M21 36 Q24.5 32 28 36" stroke="#1F2442" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          <Path d="M36 36 Q39.5 32 43 36" stroke="#1F2442" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <Circle cx="24.5" cy="36" r="3" fill={animal === 'panda' ? '#FFFFFF' : '#1F2442'} />
          <Circle cx="39.5" cy="36" r="3" fill={animal === 'panda' ? '#FFFFFF' : '#1F2442'} />
          {animal !== 'panda' ? (
            <>
              <Circle cx="23.5" cy="34.9" r="1.1" fill="#FFFFFF" />
              <Circle cx="38.5" cy="34.9" r="1.1" fill="#FFFFFF" />
            </>
          ) : (
            <>
              <Circle cx="24.5" cy="36" r="1.6" fill="#1F2442" />
              <Circle cx="39.5" cy="36" r="1.6" fill="#1F2442" />
            </>
          )}
        </>
      )}

      {/* Rosy blush cheeks */}
      <Ellipse cx="19" cy="41.5" rx="3.8" ry="2.2" fill="#FF8AA4" opacity={0.62} />
      <Ellipse cx="45" cy="41.5" rx="3.8" ry="2.2" fill="#FF8AA4" opacity={0.62} />

      {/* Cute mouth / beak */}
      {animal === 'chick' ? (
        <Path d="M29 39.5 L35 39.5 L32 44 Z" fill="#FF8929" />
      ) : (
        <Path
          d="M28.5 41.2 Q32 44.8 35.5 41.2"
          stroke="#2A2442"
          strokeWidth="2.2"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </Svg>
  );
}

export function Avatar({
  name,
  seed,
  size = 44,
  shape = 'rounded',
  interactive = false,
  showInitialBadge = true,
  style,
}: AvatarProps) {
  const { isDark } = useTheme();
  const [winking, setWinking] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);

  const tone = avatarTones[hashSeed(seed || name) % avatarTones.length];
  const bg = isDark ? tone.bgDark : tone.bgLight;
  const lip = isDark ? tone.lipDark : tone.lipLight;
  const body = isDark ? tone.bodyDark : tone.bodyLight;
  const ear = isDark ? tone.earDark : tone.earLight;
  const fg = isDark ? tone.textDark : tone.textLight;

  const borderRadius = shape === 'circle' ? size / 2 : Math.round(size * 0.34);
  const initial = formatShortInitial(name);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
  }));

  const handleBoop = () => {
    if (!interactive) return;
    triggerBoopHaptic();
    setWinking(true);
    setBurstKey((prev) => prev + 1);
    setTimeout(() => setWinking(false), 700);
    scaleX.set(
      withSequence(
        withTiming(1.16, { duration: 80, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 10, stiffness: 280 }),
      ),
    );
    scaleY.set(
      withSequence(
        withTiming(0.84, { duration: 80, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 10, stiffness: 280 }),
      ),
    );
  };

  const badgeSize = Math.max(16, Math.round(size * 0.34));

  const avatarNode = (
    <Animated.View
      accessible={false}
      style={[
        styles.wrapper,
        { width: size, height: size },
        animatedStyle,
        style,
      ]}>
      <View
        style={[
          styles.frame,
          {
            width: size,
            height: size,
            borderRadius,
            backgroundColor: bg,
            borderColor: lip,
          },
        ]}>
        <KawaiiAnimalSvg
          animal={tone.animal}
          body={body}
          ear={ear}
          size={Math.round(size * 0.92)}
          winking={winking}
        />
      </View>

      {showInitialBadge && size >= 42 ? (
        <View
          style={[
            styles.initialBadge,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
              backgroundColor: isDark ? '#2B284E' : '#FFFFFF',
              borderColor: lip,
            },
          ]}>
          <Text
            allowFontScaling={false}
            style={[
              styles.initialText,
              {
                color: fg,
                fontSize: Math.max(9, Math.round(badgeSize * 0.56)),
              },
            ]}>
            {initial}
          </Text>
        </View>
      ) : null}

      {interactive ? <SparkleBurst burstKey={burstKey} /> : null}
    </Animated.View>
  );

  if (!interactive) {
    return avatarNode;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}头像`}
      onPress={handleBoop}>
      {avatarNode}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexShrink: 0,
    position: 'relative',
    overflow: 'visible',
  },
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderBottomWidth: 3,
    overflow: 'hidden',
  },
  initialBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  initialText: {
    fontWeight: '800',
  },
});
