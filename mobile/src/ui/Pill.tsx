import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { SymbolIcon } from './SymbolIcon';

export type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'purple';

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
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted },
    accent: { bg: colors.accentSoft, fg: colors.accent },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
  }[tone];

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          borderColor: tone === 'accent' ? colors.accentBorder : 'transparent',
          borderWidth: tone === 'accent' ? StyleSheet.hairlineWidth : 0,
          borderRadius: radii.sm,
          paddingHorizontal: size === 'sm' ? 8 : 10,
          paddingVertical: size === 'sm' ? 3 : 5,
        },
        style,
      ]}>
      {dot ? <View style={[styles.dot, { backgroundColor: palette.fg }]} /> : null}
      {icon ? (
        <SymbolIcon
          name={icon}
          size={size === 'sm' ? 11 : 13}
          color={palette.fg}
          weight="medium"
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          size === 'sm' ? typography.caption1 : typography.footnote,
          {
            color: palette.fg,
            fontWeight: '600',
            fontVariant: ['tabular-nums'],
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
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
