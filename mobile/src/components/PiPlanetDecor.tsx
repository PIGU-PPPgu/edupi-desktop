import React, { useEffect, useState } from 'react';
import {
  Animated as RNAnimated,
  Image,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';
import { ASTRYX_EASING, useReducedMotion } from '@/ui';

export const PI_PLANET_ASSETS = {
  emblemPerch: require('../../assets/images/pi-planet/pi-emblem-perch.png') as ImageSourcePropType,
  rocketCorner: require('../../assets/images/pi-planet/pi-rocket-corner.png') as ImageSourcePropType,
  painterCorner: require('../../assets/images/pi-planet/pi-painter-corner.png') as ImageSourcePropType,
  waveFooter: require('../../assets/images/pi-planet/pi-wave-footer.png') as ImageSourcePropType,
} as const;

/**
 * Playful chunky 3D electric-purple & yellow pop-doodle π emblem perched cleanly
 * on the top-right edge of a Hero card or AI Composer box (pointerEvents="none").
 */
export function PiPlanetEmblemPerch({
  size = 48,
  right = 16,
  topOffset,
  style,
}: {
  size?: number;
  right?: number;
  topOffset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const height = Math.round(size * (374 / 380));
  const resolvedTop = topOffset ?? -Math.round(height * 0.62);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.emblemWrap,
        {
          right,
          top: resolvedTop,
          width: size,
          height,
        },
        style,
      ]}>
      <Image
        source={PI_PLANET_ASSETS.emblemPerch}
        style={{ width: size, height }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/**
 * Scheme C top corner framing artwork: ringed purple π-planet + explorer riding π pencil rocket
 * on the top-left, joyful kid painter splashing lavender ribbon on the top-right.
 * Reserves a clean open stage so the centered title below never collides with artwork.
 */
export function PiPlanetHeaderStage({
  compact = false,
  style,
}: {
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const stageHeight = compact ? 92 : 126;
  const rocketW = compact ? 114 : 154;
  const rocketH = Math.round(rocketW * (606 / 680));
  const painterW = compact ? 84 : 112;
  const painterH = Math.round(painterW * (629 / 560));

  return (
    <View
      pointerEvents="none"
      style={[styles.headerStage, { height: stageHeight }, style]}>
      <Image
        source={PI_PLANET_ASSETS.rocketCorner}
        style={[
          styles.rocketCorner,
          {
            width: rocketW,
            height: rocketH,
            top: compact ? -6 : -4,
            left: compact ? -4 : -2,
          },
        ]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <Image
        source={PI_PLANET_ASSETS.painterCorner}
        style={[
          styles.painterCorner,
          {
            width: painterW,
            height: painterH,
            top: compact ? -4 : 0,
            right: compact ? -4 : -2,
          },
        ]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/**
 * Scheme C bottom scenic ribbon wave (cobalt wave + leaping star-tee kid + smiling yellow flower +
 * lightbulb flower + π charm). Smoothly fades out when keyboard opens or content grows.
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
 * Crisp Scheme C editorial badge pill (e.g. "π 星球洞察" / "今日小派建议 1/3").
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
 * Scheme C pastel layered deck colors for ProactivePulseDeck peeking cards.
 */
export const PI_PLANET_DECK_LAYERS = {
  back1Bg: '#EEE5FF',
  back1Border: '#D5C2FF',
  back2Bg: '#FFF0C7',
  back2Border: '#F7DC8C',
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
  rocketCorner: {
    position: 'absolute',
  },
  painterCorner: {
    position: 'absolute',
  },
  footerWaveHost: {
    width: '100%',
    overflow: 'hidden',
  },
  footerWaveImg: {
    width: '100%',
    aspectRatio: 1180 / 385,
  },
  pillBadge: {
    alignSelf: 'center',
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
