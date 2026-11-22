import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Button } from './Button';
import { SymbolIcon } from './SymbolIcon';

interface EmptyStateProps {
  icon: SFSymbol;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export function EmptyState({
  icon,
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
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radii.lg,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.xl,
          gap: spacing.xs,
        },
        style,
      ]}>
      <View
        style={[
          styles.medallion,
          {
            backgroundColor: colors.surfaceSoft,
            borderRadius: radii.md,
          },
        ]}>
        <SymbolIcon name={icon} size={22} color={colors.textMuted} weight="medium" />
      </View>
      <Text style={[typography.headline, { color: colors.text, textAlign: 'center', marginTop: 4 }]}>
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            typography.subheadline,
            { color: colors.textMuted, textAlign: 'center', maxWidth: 280 },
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
          style={{ marginTop: spacing.xs }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  medallion: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
