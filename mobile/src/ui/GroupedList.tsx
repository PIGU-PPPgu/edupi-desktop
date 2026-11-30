import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { usePressFeedback } from './motionHooks';
import { SwipeableRow } from './SwipeableRow';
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
                  backgroundColor: colors.surface,
                  borderRadius: radii.md,
                  borderColor: colors.border,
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
  strikethrough?: boolean;
  muted?: boolean;
  onPress?: () => void;
  swipeActionLabel?: string;
  swipeActionIcon?: SFSymbol;
  swipeActionTone?: 'success' | 'warning' | 'accent' | 'danger';
  onSwipeAction?: () => void;
  rightSwipeActionLabel?: string;
  rightSwipeActionIcon?: SFSymbol;
  rightSwipeActionTone?: 'success' | 'warning' | 'accent' | 'danger';
  onRightSwipeAction?: () => void;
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
  strikethrough = false,
  muted = false,
  onPress,
  swipeActionLabel,
  swipeActionIcon,
  swipeActionTone = 'success',
  onSwipeAction,
  rightSwipeActionLabel,
  rightSwipeActionIcon,
  rightSwipeActionTone = 'warning',
  onRightSwipeAction,
  accessibilityLabel,
  subtitleLines = 2,
}: RowProps) {
  const { colors, typography } = useTheme();
  const { animatedStyle: rowPressStyle, pressHandlers } = usePressFeedback({
    scale: 0.988,
    disabled: disabled || !onPress,
  });

  const iconPalette = {
    neutral: { fg: colors.textMuted, bg: colors.surfaceSoft },
    accent: { fg: colors.accent, bg: colors.accentSoft },
    success: { fg: colors.success, bg: colors.successSoft },
    warning: { fg: colors.warning, bg: colors.warningSoft },
    danger: { fg: colors.danger, bg: colors.dangerSoft },
    purple: { fg: colors.purple, bg: colors.purpleSoft },
  }[iconTone];

  const inner = (
    <View style={styles.row}>
      {leading}
      {!leading && icon ? (
        <View style={[styles.iconSlot, { backgroundColor: iconPalette.bg }]}>
          <SymbolIcon name={icon} size={15} color={iconPalette.fg} weight="medium" />
        </View>
      ) : null}

      <View style={styles.rowCenter}>
        <Text
          numberOfLines={2}
          style={[
            typography.body,
            {
              color: destructive ? colors.danger : muted ? colors.textDim : colors.text,
              fontWeight: muted ? '400' : '500',
              textDecorationLine: strikethrough ? 'line-through' : 'none',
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
                lineHeight: 18,
              },
            ]}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View style={styles.rowRight}>
        {value ? (
          <Text
            numberOfLines={1}
            style={[
              typography.footnote,
              { color: colors.textDim, fontVariant: ['tabular-nums'] },
            ]}>
            {value}
          </Text>
        ) : null}
        {trailing}
        {chevron ? (
          <SymbolIcon name="chevron.right" size={11} color={colors.textDim} weight="semibold" />
        ) : null}
      </View>
    </View>
  );

  const content = !onPress ? (
    inner
  ) : (
    <RNAnimated.View style={rowPressStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || title}
        disabled={disabled}
        onPress={() => {
          triggerLightHaptic();
          onPress();
        }}
        onPressIn={pressHandlers.onPressIn}
        onPressOut={pressHandlers.onPressOut}
        style={({ pressed }) => [
          {
            opacity: disabled ? 0.42 : 1,
            backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
            borderRadius: 12,
          },
        ]}>
        {inner}
      </Pressable>
    </RNAnimated.View>
  );

  if (!onSwipeAction && !onRightSwipeAction) {
    return content;
  }

  return (
    <SwipeableRow
      disabled={disabled}
      leftSwipeAction={
        onSwipeAction
          ? {
              label: swipeActionLabel || '完成',
              icon: swipeActionIcon || 'checkmark',
              tone: swipeActionTone,
              onTrigger: onSwipeAction,
            }
          : undefined
      }
      rightSwipeAction={
        onRightSwipeAction
          ? {
              label: rightSwipeActionLabel || '顺延',
              icon: rightSwipeActionIcon || 'clock.arrow.circlepath',
              tone: rightSwipeActionTone,
              onTrigger: onRightSwipeAction,
            }
          : undefined
      }>
      {content}
    </SwipeableRow>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 3,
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
    minHeight: 52,
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  iconSlot: {
    width: 32,
    height: 32,
    borderRadius: 9,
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
