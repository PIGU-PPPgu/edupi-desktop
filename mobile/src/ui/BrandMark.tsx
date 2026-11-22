import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { PiMascot, type PiMood } from './PiMascot';

interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  subtitle?: string;
  mood?: PiMood;
  style?: ViewStyle;
}

export function BrandMark({
  size = 56,
  withWordmark = false,
  subtitle,
  mood = 'happy',
  style,
}: BrandMarkProps) {
  const { colors, typography } = useTheme();

  return (
    <View style={[styles.row, style]}>
      <PiMascot size={size} mood={mood} sparkles={size >= 52} interactive={false} />
      {withWordmark ? (
        <View style={styles.wordmarkBlock}>
          <View style={styles.titleRow}>
            <Text
              style={[
                typography.title1,
                {
                  color: colors.text,
                  letterSpacing: -0.6,
                },
              ]}>
              EduPi
            </Text>
            <View style={[styles.coralDot, { backgroundColor: colors.coral }]} />
          </View>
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
    gap: 10,
  },
  wordmarkBlock: {
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  coralDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginBottom: 2,
  },
});
