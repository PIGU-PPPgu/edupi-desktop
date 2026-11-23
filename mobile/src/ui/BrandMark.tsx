import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  subtitle?: string;
  style?: ViewStyle;
}

/**
 * Luxury architectural geometric π monolith + single glowing precision orb,
 * matching the EduPi app icon 1:1 in both Light (Burnt Orange) and Dark (Electric Blue) themes.
 */
export function BrandMark({
  size = 44,
  withWordmark = false,
  subtitle,
  style,
}: BrandMarkProps) {
  const { colors, isDark, typography } = useTheme();
  const radius = Math.round(size * 0.24);

  const plateBg = isDark ? '#141412' : '#161614';
  const plateBorder = isDark ? 'rgba(216, 203, 179, 0.22)' : 'rgba(17, 17, 17, 0.12)';
  const monolithTop = isDark ? '#EAE0CC' : '#F6F1E7';
  const monolithBottom = isDark ? '#C5B69A' : '#DDD4C3';
  const orbColor = colors.accent;

  return (
    <View style={[styles.row, style]}>
      <View
        style={[
          styles.badge,
          {
            width: size,
            height: size,
            borderRadius: radius,
            backgroundColor: plateBg,
            borderColor: plateBorder,
          },
        ]}>
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Defs>
            <LinearGradient id="edupiMonolith" x1="0" y1="0" x2="0.4" y2="1">
              <Stop offset="0" stopColor={monolithTop} />
              <Stop offset="1" stopColor={monolithBottom} />
            </LinearGradient>
          </Defs>

          {/* Subtle architectural top bevel bar */}
          <Rect x="15" y="17" width="34" height="6.8" rx="3.4" fill="url(#edupiMonolith)" />

          {/* Left clean pillar */}
          <Rect x="21.5" y="23.2" width="6.6" height="24.3" rx="3.3" fill="url(#edupiMonolith)" />

          {/* Right sculpted pillar with subtle editorial curve */}
          <Path
            d="M36.5 23.2 H43.1 V41.2 C43.1 44.6 45.2 46.2 47.6 46.2 C48.4 46.2 49 46.8 49 47.5 C49 48.8 47.4 49.6 45.2 49.6 C40.1 49.6 36.5 46.2 36.5 40.6 Z"
            fill="url(#edupiMonolith)"
          />

          {/* Soft ambient halo behind the precision orb */}
          <Circle cx="46.5" cy="17.5" r="7.4" fill={orbColor} opacity={0.26} />
          {/* Single precision accent orb (5% highlight rule) */}
          <Circle cx="46.5" cy="17.5" r="4.1" fill={orbColor} />
          {/* Specular micro-dot */}
          <Circle cx="45.2" cy="16.2" r="1.15" fill="#FFFFFF" opacity={0.65} />
        </Svg>
      </View>

      {withWordmark ? (
        <View style={styles.wordmarkBlock}>
          <Text
            style={[
              typography.title2,
              {
                color: colors.text,
                fontWeight: '700',
                letterSpacing: -0.5,
              },
            ]}>
            EduPi
          </Text>
          {subtitle ? (
            <Text style={[typography.footnote, { color: colors.textMuted }]}>{subtitle}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  wordmarkBlock: {
    gap: 1,
  },
});
