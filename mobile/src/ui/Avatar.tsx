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
import Svg, { Rect } from 'react-native-svg';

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

// 8 crisp 10x10 retro-pixel Petdex companion sprites (P=primary, S=secondary, E=eye, W=highlight)
const SPRITE_GRIDS: Record<(typeof avatarTones)[number]['sprite'], readonly string[]> = {
  owl: [
    '.P......P.',
    '.PPPPPPPP.',
    'PPWWPPWWPP',
    'PPWEPPWEPP',
    'PPPPSSPPPP',
    'PPSSSSSSPP',
    '.PSSSSSSP.',
    '..PPPPPP..',
    '..S....S..',
  ],
  fox: [
    'P........P',
    'PP......PP',
    'PPP....PPP',
    'PPPPPPPPPP',
    'PPEPPPPEPP',
    'PWWPPPPWWP',
    '.WWWWWWWW.',
    '..WWSSWW..',
    '...WWWW...',
  ],
  cat: [
    '.P......P.',
    '.PP....PP.',
    '.PPPPPPPP.',
    'PPPPPPPPPP',
    'PPEPPPPEPP',
    'PPPPSPPPPP',
    'PPWWWWWPPP',
    '.PPPPPPPP.',
    '..PP..PP..',
  ],
  dragon: [
    '..S....S..',
    '.PPPPPPPP.',
    'PPPEPPPEPP',
    'PPPPPPPPPP',
    '.PPSSSSPP.',
    'SPPPPPPPPS',
    '.PPPPPPPP.',
    '..PP..PP..',
    '..S....S..',
  ],
  bot: [
    '....SS....',
    '....S.....',
    '.PPPPPPPP.',
    'PSSSSSSSSP',
    'PSEWPPWESP',
    'PSSSSSSSSP',
    '.PPPPPPPP.',
    '..P.SS.P..',
    '..P....P..',
  ],
  star: [
    '....PP....',
    '....PP....',
    '..PPPPPP..',
    'PPPPPPPPPP',
    '.PPEPPPEP.',
    '..PPSSPP..',
    '..PPPPPP..',
    '.PP....PP.',
    'P........P',
  ],
  crystal: [
    '....PP....',
    '...PWPP...',
    '..PWWPPP..',
    '.PWPPPPPP.',
    'PPPEPPPEPP',
    '.PPSSSSPP.',
    '..PPPPPP..',
    '...PPPP...',
    '....PP....',
  ],
  crown: [
    'P...PP...P',
    'PP..PP..PP',
    'PPPSPPPSPP',
    'PPPPPPPPPP',
    'PPPEPPPEPP',
    'PPPPSSPPPP',
    'SSSSSSSSSS',
    '.PPPPPPPP.',
    '..PP..PP..',
  ],
};

function PixelCrestSvg({
  sprite,
  primary,
  secondary,
  size,
  winking,
}: {
  sprite: (typeof avatarTones)[number]['sprite'];
  primary: string;
  secondary: string;
  size: number;
  winking: boolean;
}) {
  const grid = SPRITE_GRIDS[sprite];
  const cell = 4.6;
  const offsetX = 9;
  const offsetY = 11;

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {grid.map((line, row) =>
        line.split('').map((ch, col) => {
          if (ch === '.') return null;
          let fill = primary;
          if (ch === 'S') fill = secondary;
          else if (ch === 'W') fill = '#FFF9E8';
          else if (ch === 'E') fill = winking ? secondary : '#12131E';
          return (
            <Rect
              key={`${row}-${col}`}
              x={offsetX + col * cell}
              y={offsetY + row * cell}
              width={cell + 0.2}
              height={cell + 0.2}
              fill={fill}
            />
          );
        }),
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
  const border = isDark ? tone.borderDark : tone.borderLight;
  const fg = isDark ? tone.textDark : tone.textLight;

  const borderRadius = shape === 'circle' ? size / 2 : Math.round(size * 0.28);
  const initial = formatShortInitial(name);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
  }));

  const handleBoop = () => {
    if (!interactive) return;
    triggerBoopHaptic();
    setWinking(true);
    setBurstKey((prev) => prev + 1);
    setTimeout(() => setWinking(false), 680);
    scaleX.set(
      withSequence(
        withTiming(1.13, { duration: 75, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 11, stiffness: 280 }),
      ),
    );
    scaleY.set(
      withSequence(
        withTiming(0.87, { duration: 75, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 11, stiffness: 280 }),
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
            borderColor: border,
          },
        ]}>
        <PixelCrestSvg
          sprite={tone.sprite}
          primary={tone.primary}
          secondary={tone.secondary}
          size={Math.round(size * 0.88)}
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
              borderRadius: Math.round(badgeSize * 0.34),
              backgroundColor: isDark ? '#161926' : '#FDFBF5',
              borderColor: border,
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
      accessibilityLabel={`${name}像素徽章`}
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
    borderWidth: 1.25,
    overflow: 'hidden',
  },
  initialBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.25,
  },
  initialText: {
    fontWeight: '800',
  },
});
