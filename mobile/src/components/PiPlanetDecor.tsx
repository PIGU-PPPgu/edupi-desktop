import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  AppState,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';
import {
  ASTRYX_EASING,
  SPRING_CONFIGS,
  triggerLightHaptic,
  useReducedMotion,
} from '@/ui';

export type PiEmblemVariant = 'candy' | 'ribbon' | 'pencil' | 'badge' | 'memphis' | 'plane';

export const PI_EMBLEM_ORDER: readonly PiEmblemVariant[] = [
  'pencil',
  'plane',
  'badge',
  'memphis',
  'candy',
  'ribbon',
];

export const PI_EMBLEM_META: Record<
  PiEmblemVariant,
  { source: ImageSourcePropType; aspect: number; label: string }
> = {
  candy: {
    source: require('../../assets/images/pi-planet/pi-emblem-candy.png') as ImageSourcePropType,
    aspect: 354 / 360,
    label: '立体糖果 π',
  },
  ribbon: {
    source: require('../../assets/images/pi-planet/pi-emblem-ribbon.png') as ImageSourcePropType,
    aspect: 280 / 268,
    label: '彩带波普 π',
  },
  pencil: {
    source: require('../../assets/images/pi-planet/pi-emblem-pencil.png') as ImageSourcePropType,
    aspect: 243 / 289,
    label: '铅笔星环 π',
  },
  badge: {
    source: require('../../assets/images/pi-planet/pi-emblem-badge.png') as ImageSourcePropType,
    aspect: 298 / 296,
    label: '搪瓷贴纸 π',
  },
  memphis: {
    source: require('../../assets/images/pi-planet/pi-emblem-memphis.png') as ImageSourcePropType,
    aspect: 271 / 275,
    label: '孟菲斯几何 π',
  },
  plane: {
    source: require('../../assets/images/pi-planet/pi-emblem-plane.png') as ImageSourcePropType,
    aspect: 285 / 286,
    label: '纸飞机星光 π',
  },
};

export const PI_PLANET_ASSETS = {
  origamiCorner: require('../../assets/images/pi-planet/pi-stage-origami.png') as ImageSourcePropType,
  chalkCorner: require('../../assets/images/pi-planet/pi-stage-chalk.png') as ImageSourcePropType,
  waveFooter: require('../../assets/images/pi-planet/pi-stage-wave.png') as ImageSourcePropType,
} as const;

/**
 * Shared native GPU-driven micro-float & interactive spring-poke hook (zero Reanimated worklets).
 * Respects system Reduce Motion and pauses automatically when app is backgrounded.
 */
function useLivelyPiMotion(floating: boolean, reduced: boolean) {
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [floatAnim] = useState(() => new RNAnimated.Value(0));
  const [pokeScale] = useState(() => new RNAnimated.Value(1));
  const [pokeTilt] = useState(() => new RNAnimated.Value(0));
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const sub = AppState.addEventListener('change', (st) => {
      if (mountedRef.current) setAppActive(st === 'active');
    });
    return () => {
      mountedRef.current = false;
      sub.remove();
    };
  }, []);

  // Gentle entrance settle pop
  useEffect(() => {
    if (reduced) {
      pokeScale.setValue(1);
      return;
    }
    pokeScale.setValue(0.86);
    RNAnimated.spring(pokeScale, {
      toValue: 1,
      ...SPRING_CONFIGS.pressOut,
    }).start();
  }, [pokeScale, reduced]);

  // Whisper-soft breathing micro-float (100% native driver, zero JS thread load)
  useEffect(() => {
    if (!floating || reduced || !appActive) {
      floatAnim.setValue(0);
      return;
    }
    const loop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(floatAnim, {
          toValue: 1,
          duration: 1850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        RNAnimated.timing(floatAnim, {
          toValue: 0,
          duration: 1850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [appActive, floatAnim, floating, reduced]);

  const triggerPoke = () => {
    if (reduced) return;
    pokeScale.stopAnimation();
    pokeTilt.stopAnimation();
    RNAnimated.parallel([
      RNAnimated.sequence([
        RNAnimated.timing(pokeScale, {
          toValue: 1.16,
          duration: 95,
          easing: ASTRYX_EASING.entrance,
          useNativeDriver: true,
        }),
        RNAnimated.spring(pokeScale, {
          toValue: 1,
          ...SPRING_CONFIGS.snappy,
        }),
      ]),
      RNAnimated.sequence([
        RNAnimated.timing(pokeTilt, {
          toValue: 1,
          duration: 85,
          easing: ASTRYX_EASING.entrance,
          useNativeDriver: true,
        }),
        RNAnimated.timing(pokeTilt, {
          toValue: -0.7,
          duration: 110,
          easing: ASTRYX_EASING.standard,
          useNativeDriver: true,
        }),
        RNAnimated.spring(pokeTilt, {
          toValue: 0,
          ...SPRING_CONFIGS.snappy,
        }),
      ]),
    ]).start();
  };

  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -3.5],
  });
  const floatRotate = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['-2deg', '2deg'],
  });
  const pokeRotate = pokeTilt.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-13deg', '0deg', '13deg'],
  });

  return {
    animatedStyle: reduced
      ? undefined
      : {
          transform: [
            { translateY },
            { rotate: floatRotate },
            { rotate: pokeRotate },
            { scale: pokeScale },
          ],
        },
    triggerPoke,
  };
}

/**
 * Playful chunky pop-doodle pure π emblem perched on the top-right corner of a Hero card
 * or AI Composer box. Supports gentle breathing micro-float & tap-to-wiggle/cycle surprise!
 */
export function PiPlanetEmblemPerch({
  variant = 'candy',
  size = 48,
  right = 16,
  topOffset,
  floating = true,
  interactive = true,
  cycleOnTap = true,
  style,
}: {
  variant?: PiEmblemVariant;
  size?: number;
  right?: number;
  topOffset?: number;
  floating?: boolean;
  interactive?: boolean;
  cycleOnTap?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [tapSteps, setTapSteps] = useState(0);
  const { animatedStyle, triggerPoke } = useLivelyPiMotion(floating, reduced);

  const baseIdx = Math.max(0, PI_EMBLEM_ORDER.indexOf(variant));
  const activeVariant = PI_EMBLEM_ORDER[(baseIdx + tapSteps) % PI_EMBLEM_ORDER.length];
  const meta = PI_EMBLEM_META[activeVariant];
  const height = Math.round(size * meta.aspect);
  const resolvedTop = topOffset ?? -Math.round(height * 0.62);

  const handlePress = () => {
    triggerLightHaptic();
    triggerPoke();
    if (cycleOnTap) {
      setTapSteps((prev) => prev + 1);
    }
  };

  const visual = (
    <RNAnimated.View style={animatedStyle}>
      <Image
        source={meta.source}
        style={{ width: size, height }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </RNAnimated.View>
  );

  if (!interactive) {
    return (
      <View
        pointerEvents="none"
        style={[styles.emblemWrap, { right, top: resolvedTop, width: size, height }, style]}>
        {visual}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${meta.label}，轻点互动切换样式`}
      hitSlop={6}
      onPress={handlePress}
      style={[styles.emblemWrap, { right, top: resolvedTop, width: size, height }, style]}>
      {visual}
    </Pressable>
  );
}

/**
 * Compact inline pure π emblem for dense tab headers, clearance celebration badges, and empty states.
 */
export function PiPlanetMiniEmblem({
  variant = 'candy',
  size = 30,
  floating = true,
  cycleOnTap = true,
  style,
}: {
  variant?: PiEmblemVariant;
  size?: number;
  floating?: boolean;
  cycleOnTap?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [tapSteps, setTapSteps] = useState(0);
  const { animatedStyle, triggerPoke } = useLivelyPiMotion(floating, reduced);

  const baseIdx = Math.max(0, PI_EMBLEM_ORDER.indexOf(variant));
  const activeVariant = PI_EMBLEM_ORDER[(baseIdx + tapSteps) % PI_EMBLEM_ORDER.length];
  const meta = PI_EMBLEM_META[activeVariant];
  const height = Math.round(size * meta.aspect);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${meta.label}，轻点切换`}
      hitSlop={6}
      onPress={() => {
        triggerLightHaptic();
        triggerPoke();
        if (cycleOnTap) {
          setTapSteps((prev) => prev + 1);
        }
      }}
      style={[{ width: size, height, alignItems: 'center', justifyContent: 'center' }, style]}>
      <RNAnimated.View style={animatedStyle}>
        <Image
          source={meta.source}
          style={{ width: size, height }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </RNAnimated.View>
    </Pressable>
  );
}

/**
 * Original EduPi classroom stationery & geometry top-corner framing artwork:
 * electric-purple origami starship + yellow set-square + compass + ringed planet on the top-left,
 * A+ merit note + grading pen + purple/mint chalk + π charm on the top-right (zero characters).
 */
export function PiPlanetHeaderStage({
  compact = false,
  style,
}: {
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const stageHeight = compact ? 92 : 126;
  const origamiW = compact ? 114 : 148;
  const origamiH = Math.round(origamiW * (558 / 626));
  const chalkW = compact ? 86 : 112;
  const chalkH = Math.round(chalkW * (621 / 542));

  return (
    <View
      pointerEvents="none"
      style={[styles.headerStage, { height: stageHeight }, style]}>
      <Image
        source={PI_PLANET_ASSETS.origamiCorner}
        style={[
          styles.origamiCorner,
          {
            width: origamiW,
            height: origamiH,
            top: compact ? -6 : -4,
            left: compact ? -2 : 0,
          },
        ]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <Image
        source={PI_PLANET_ASSETS.chalkCorner}
        style={[
          styles.chalkCorner,
          {
            width: chalkW,
            height: chalkH,
            top: compact ? -4 : -2,
            right: compact ? -2 : 2,
          },
        ]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/**
 * Original EduPi mathematical sine-wave & open textbook footer ribbon (electric-purple & mint
 * intertwined waves + open textbook + protractor + pencil cup + launching paper plane + π charm).
 * Smoothly fades out when keyboard opens or content grows.
 */
export function PiPlanetFooterWave({
  visible = true,
  opacity = 1,
  style,
}: {
  visible?: boolean;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [anim] = useState(() => new RNAnimated.Value(visible ? opacity : 0));

  useEffect(() => {
    const target = visible ? opacity : 0;
    if (reduced) {
      anim.setValue(target);
      return;
    }
    RNAnimated.timing(anim, {
      toValue: target,
      duration: 180,
      easing: ASTRYX_EASING.standard,
      useNativeDriver: true,
    }).start();
  }, [anim, opacity, reduced, visible]);

  return (
    <RNAnimated.View
      pointerEvents="none"
      style={[styles.footerWaveHost, { opacity: anim }, style]}>
      <Image
        source={PI_PLANET_ASSETS.waveFooter}
        style={styles.footerWaveImg}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </RNAnimated.View>
  );
}

/**
 * Crisp Scheme C editorial badge pill (e.g. "π 星球洞察 · 1/3").
 */
export function PiPlanetPillBadge({
  label,
  tone = 'lavender',
}: {
  label: string;
  tone?: 'lavender' | 'ink';
}) {
  const { colors, radii, typography } = useTheme();
  return (
    <View
      style={[
        styles.pillBadge,
        {
          backgroundColor: tone === 'lavender' ? colors.surfaceSoft : colors.surface,
          borderColor: tone === 'lavender' ? colors.accentBorder : colors.border,
          borderRadius: radii.pill,
        },
      ]}>
      <Text
        numberOfLines={1}
        style={[
          typography.caption2,
          {
            color: tone === 'lavender' ? colors.accent : colors.textMuted,
            fontWeight: '700',
          },
        ]}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Scheme C pastel layered deck colors for ProactivePulseDeck peeking cards (light & dark).
 */
export const PI_PLANET_DECK_LAYERS = {
  back1Bg: '#EEE5FF',
  back1Border: '#D5C2FF',
  back2Bg: '#FFF0C7',
  back2Border: '#F7DC8C',
} as const;

export const PI_PLANET_DECK_LAYERS_DARK = {
  back1Bg: '#272044',
  back1Border: '#463878',
  back2Bg: '#322940',
  back2Border: '#574672',
} as const;

const styles = StyleSheet.create({
  emblemWrap: {
    position: 'absolute',
    zIndex: 8,
  },
  headerStage: {
    position: 'relative',
    width: '100%',
    overflow: 'visible',
  },
  origamiCorner: {
    position: 'absolute',
  },
  chalkCorner: {
    position: 'absolute',
  },
  footerWaveHost: {
    width: '100%',
    overflow: 'hidden',
  },
  footerWaveImg: {
    width: '100%',
    aspectRatio: 1180 / 309,
  },
  pillBadge: {
    alignSelf: 'center',
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
