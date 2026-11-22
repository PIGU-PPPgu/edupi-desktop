import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  subtitle?: string;
  style?: ViewStyle;
}

export function BrandMark({ size = 38, withWordmark = false, subtitle, style }: BrandMarkProps) {
  const { colors, fonts, typography } = useTheme();
  const radius = Math.round(size * 0.27);

  return (
    <View style={[styles.row, style]}>
      <View
        style={[
          styles.badge,
          {
            width: size,
            height: size,
            borderRadius: radius,
            backgroundColor: colors.brand,
          },
        ]}>
        <Text
          allowFontScaling={false}
          style={[
            styles.glyph,
            {
              fontFamily: fonts.serif,
              fontSize: Math.round(size * 0.62),
            },
          ]}>
          π
        </Text>
      </View>
      {withWordmark ? (
        <View style={styles.wordmarkBlock}>
          <Text
            style={[
              typography.title2,
              {
                color: colors.text,
                fontFamily: fonts.serif,
                fontWeight: '700',
                letterSpacing: -0.4,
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
  },
  glyph: {
    color: '#FFFFFF',
    fontWeight: '700',
    lineHeight: undefined,
    includeFontPadding: false,
    marginTop: -2,
  },
  wordmarkBlock: {
    gap: 1,
  },
});
