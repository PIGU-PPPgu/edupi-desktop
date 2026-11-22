import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Button } from './Button';
import { PiMascot, type PiMood } from './PiMascot';

interface EmptyStateProps {
  icon?: SFSymbol;
  mood?: PiMood;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export function EmptyState({
  mood = 'sleepy',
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
          borderBottomColor: colors.cardLip,
          borderRadius: radii.lg,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.lg,
          gap: spacing.xs,
        },
        style,
      ]}>
      <View
        style={[
          styles.halo,
          {
            backgroundColor: colors.candy.sky.soft,
            borderRadius: radii.pill,
          },
        ]}>
        <PiMascot size={78} mood={mood} sparkles />
      </View>

      <Text style={[typography.headline, { color: colors.text, textAlign: 'center', marginTop: 2 }]}>
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            typography.footnote,
            { color: colors.textMuted, textAlign: 'center', maxWidth: 270 },
          ]}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button
          title={actionLabel}
          onPress={onAction}
          variant="primary"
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
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
  },
  halo: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
