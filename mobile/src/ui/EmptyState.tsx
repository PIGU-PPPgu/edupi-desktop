import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Button } from './Button';
import { SymbolIcon } from './SymbolIcon';

interface EmptyStateProps {
  icon?: SFSymbol;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export function EmptyState({
  icon = 'tray',
  title,
  message,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.separator,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: radii.lg,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.xl,
          gap: spacing.xs,
        },
        style,
      ]}>
      {/* M119: Subtle Editorial Double-Ring Medallion */}
      <View
        style={[
          styles.medallionHalo,
          {
            backgroundColor: colors.accentSoft,
            borderRadius: radii.lg,
          },
        ]}>
        <View
          style={[
            styles.medallion,
            {
              backgroundColor: colors.surface,
              borderColor: colors.accentBorder,
              borderWidth: StyleSheet.hairlineWidth,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon name={icon} size={20} color={colors.accent} weight="medium" />
        </View>
      </View>

      <Text style={[typography.headline, { color: colors.text, textAlign: 'center', marginTop: 6 }]}>
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            typography.footnote,
            { color: colors.textMuted, textAlign: 'center', maxWidth: 276 },
          ]}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button
          title={actionLabel}
          onPress={onAction}
          variant="secondary"
          size="sm"
          style={{ marginTop: spacing.sm }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionHalo: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallion: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
