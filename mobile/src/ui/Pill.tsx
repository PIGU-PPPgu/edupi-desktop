import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { SymbolIcon } from './SymbolIcon';

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

interface PillProps {
  label: string;
  tone?: PillTone;
  icon?: SFSymbol;
  dot?: boolean;
  size?: 'sm' | 'md';
  style?: ViewStyle;
}

export function Pill({
  label,
  tone = 'neutral',
  icon,
  dot = false,
  size = 'sm',
  style,
}: PillProps) {
  const { colors, radii, typography } = useTheme();

  const palette = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted, border: colors.separator },
    accent: { bg: colors.accentSoft, fg: colors.accent, border: colors.accentBorder },
    success: { bg: colors.successSoft, fg: colors.success, border: 'transparent' },
    warning: { bg: colors.warningSoft, fg: colors.warning, border: 'transparent' },
    danger: { bg: colors.dangerSoft, fg: colors.danger, border: 'transparent' },
  }[tone];

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: radii.pill,
          paddingHorizontal: size === 'sm' ? 9 : 12,
          paddingVertical: size === 'sm' ? 4 : 6,
        },
        style,
      ]}>
      {dot ? <View style={[styles.dot, { backgroundColor: palette.fg }]} /> : null}
      {icon ? <SymbolIcon name={icon} size={size === 'sm' ? 12 : 14} color={palette.fg} weight="semibold" /> : null}
      <Text
        numberOfLines={1}
        style={[
          size === 'sm' ? typography.caption1 : typography.footnote,
          {
            color: palette.fg,
            fontWeight: '600',
          },
        ]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
