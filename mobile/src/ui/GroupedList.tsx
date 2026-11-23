import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  trailing?: React.ReactNode;
  style?: ViewStyle;
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
  trailing,
  style,
}: SectionHeaderProps) {
  const { colors, typography } = useTheme();

  return (
    <View style={[styles.sectionHeader, style]}>
      <Text
        accessibilityRole="header"
        style={[
          typography.caption1,
          {
            color: colors.textDim,
            fontWeight: '600',
            letterSpacing: 0.4,
          },
        ]}>
        {title}
      </Text>
      <View style={styles.sectionHeaderRight}>
        {trailing}
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              triggerLightHaptic();
              onAction();
            }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

interface GroupedListProps {
  children: React.ReactNode;
  footer?: string;
  /** 'flat' renders Notion edge-to-edge hairline rows; 'card' renders subtle bordered block. */
  variant?: 'flat' | 'card';
  style?: ViewStyle;
}

export function GroupedList({ children, footer, variant = 'flat', style }: GroupedListProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View style={style}>
      <View
        style={[
          variant === 'card'
            ? [
                styles.groupCard,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderRadius: radii.md,
                  borderColor: colors.separator,
                },
              ]
            : [
                styles.groupFlat,
                {
                  borderTopColor: colors.separator,
                  borderBottomColor: colors.separator,
                },
              ],
        ]}>
        {items.map((child, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 ? (
              <View
                style={[
                  styles.divider,
                  {
                    backgroundColor: colors.separator,
                    marginLeft: variant === 'card' ? spacing.md : 0,
                  },
                ]}
              />
            ) : null}
            {child}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <Text
          style={[
            typography.caption1,
            {
              color: colors.textDim,
              paddingHorizontal: 2,
              paddingTop: spacing.xs,
            },
          ]}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export type RowIconTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'purple';

interface RowProps {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: SFSymbol;
  iconTone?: RowIconTone;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  swipeActionLabel?: string;
  swipeActionIcon?: SFSymbol;
  onSwipeAction?: () => void;
  accessibilityLabel?: string;
  subtitleLines?: number;
}

export function Row({
  title,
  subtitle,
  value,
  icon,
  iconTone = 'neutral',
  leading,
  trailing,
  chevron = false,
  destructive = false,
  disabled = false,
  onPress,
  accessibilityLabel,
  subtitleLines = 2,
}: RowProps) {
  const { colors, typography } = useTheme();

  const iconFg = {
    neutral: colors.textMuted,
    accent: colors.accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    purple: colors.purple,
  }[iconTone];

  const inner = (
    <View style={styles.row}>
      {leading}
      {!leading && icon ? (
        <View style={styles.iconSlot}>
          <SymbolIcon name={icon} size={17} color={iconFg} weight="regular" />
        </View>
      ) : null}

      <View style={styles.rowCenter}>
        <Text
          numberOfLines={2}
          style={[
            typography.body,
            {
              color: destructive ? colors.danger : colors.text,
              fontWeight: '400',
            },
          ]}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={subtitleLines}
            style={[
              typography.footnote,
              {
                color: colors.textMuted,
              },
            ]}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={styles.rowRight}>
        {value ? (
          <Text numberOfLines={1} style={[typography.footnote, { color: colors.textDim }]}>
            {value}
          </Text>
        ) : null}
        {trailing}
        {chevron ? (
          <SymbolIcon name="chevron.right" size={11} color={colors.textDim} weight="medium" />
        ) : null}
      </View>
    </View>
  );

  if (!onPress) {
    return inner;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      disabled={disabled}
      onPress={() => {
        triggerLightHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        {
          opacity: disabled ? 0.42 : 1,
          backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
          borderRadius: 6,
        },
      ]}>
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 2,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  groupFlat: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupCard: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 11,
    paddingHorizontal: 4,
  },
  iconSlot: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowCenter: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
});
