import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
      <Text accessibilityRole="header" style={[typography.title3, { color: colors.text }]}>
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
            <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '600' }]}>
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
  style?: ViewStyle;
}

export function GroupedList({ children, footer, style }: GroupedListProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View style={style}>
      <View
        style={[
          styles.group,
          {
            backgroundColor: colors.surface,
            borderRadius: radii.lg,
            borderColor: colors.border,
          },
          !isDark
            ? {
                shadowColor: colors.shadowColor,
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.035,
                shadowRadius: 8,
              }
            : null,
        ]}>
        {items.map((child, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 ? (
              <View
                style={[
                  styles.divider,
                  {
                    backgroundColor: colors.separator,
                    marginLeft: spacing.md,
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
            typography.footnote,
            {
              color: colors.textMuted,
              paddingHorizontal: spacing.md,
              paddingTop: spacing.xs,
            },
          ]}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

interface RowProps {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: SFSymbol;
  iconTone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  onPress?: () => void;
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
  const { colors, motion, radii, spacing, typography } = useTheme();
  const scale = useSharedValue(1);
  const pressedBg = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const iconColors = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted },
    accent: { bg: colors.accentSoft, fg: colors.accent },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
  }[iconTone];

  const inner = (
    <View style={[styles.row, { paddingHorizontal: spacing.md, paddingVertical: 12 }]}>
      {leading}
      {!leading && icon ? (
        <View
          style={[
            styles.iconSquircle,
            {
              backgroundColor: iconColors.bg,
              borderRadius: radii.sm,
            },
          ]}>
          <SymbolIcon name={icon} size={17} color={iconColors.fg} weight="semibold" />
        </View>
      ) : null}

      <View style={styles.rowCenter}>
        <Text
          numberOfLines={2}
          style={[
            typography.body,
            {
              color: destructive ? colors.danger : colors.text,
              fontWeight: '500',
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
          <Text numberOfLines={1} style={[typography.subheadline, { color: colors.textMuted }]}>
            {value}
          </Text>
        ) : null}
        {trailing}
        {chevron ? (
          <SymbolIcon name="chevron.right" size={13} color={colors.textDim} weight="semibold" />
        ) : null}
      </View>
    </View>
  );

  if (!onPress) {
    return inner;
  }

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      disabled={disabled}
      onPress={() => {
        triggerLightHaptic();
        onPress();
      }}
      onPressIn={() => {
        if (!disabled) {
          scale.value = withSpring(motion.rowPressScale, motion.springSnappy);
          pressedBg.value = 1;
        }
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.springSnappy);
        pressedBg.value = 0;
      }}
      style={[
        { opacity: disabled ? 0.45 : 1 },
        animatedStyle,
      ]}>
      {inner}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  group: {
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
  },
  iconSquircle: {
    width: 34,
    height: 34,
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
    gap: 6,
    flexShrink: 0,
  },
});
