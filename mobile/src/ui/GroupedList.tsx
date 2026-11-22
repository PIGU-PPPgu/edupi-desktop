import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerMediumHaptic } from './haptics';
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
  const { colors, radii, typography } = useTheme();

  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={styles.sectionTitleGroup}>
        <View style={[styles.sectionDot, { backgroundColor: colors.coral }]} />
        <Text accessibilityRole="header" style={[typography.title3, { color: colors.text }]}>
          {title}
        </Text>
      </View>
      <View style={styles.sectionHeaderRight}>
        {trailing}
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              triggerLightHaptic();
              onAction();
            }}
            style={[
              styles.actionChip,
              {
                backgroundColor: colors.accentSoft,
                borderRadius: radii.pill,
              },
            ]}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
              {actionLabel}
            </Text>
            <SymbolIcon name="chevron.right" size={10} color={colors.accent} weight="bold" />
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
            borderBottomColor: colors.cardLip,
          },
          !isDark
            ? {
                shadowColor: colors.shadowColor,
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.05,
                shadowRadius: 12,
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
                    marginLeft: spacing.md + 50,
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

export type RowIconTone =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'sky'
  | 'peach'
  | 'honey'
  | 'mint'
  | 'berry'
  | 'sakura';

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
  /** Optional elastic right-swipe quick action (opens detail / quick action). */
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
  swipeActionLabel,
  swipeActionIcon = 'sparkles',
  onSwipeAction,
  accessibilityLabel,
  subtitleLines = 2,
}: RowProps) {
  const { colors, motion, radii, spacing, typography } = useTheme();
  const scale = useSharedValue(1);
  const swipeX = useSharedValue(0);
  const thresholdCrossed = useSharedValue(false);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeX.value }, { scale: scale.value }],
  }));

  const swipeRevealStyle = useAnimatedStyle(() => ({
    opacity: interpolate(swipeX.value, [8, 48], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(swipeX.value, [8, 62], [0.75, 1.04], Extrapolation.CLAMP),
      },
    ],
  }));

  const iconColors = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted, lip: colors.border },
    accent: { bg: colors.candy.sky.soft, fg: colors.candy.sky.fg, lip: colors.candy.sky.lip },
    success: { bg: colors.candy.mint.soft, fg: colors.candy.mint.fg, lip: colors.candy.mint.lip },
    warning: { bg: colors.candy.honey.soft, fg: colors.candy.honey.fg, lip: colors.candy.honey.lip },
    danger: { bg: colors.dangerSoft, fg: colors.danger, lip: colors.dangerSoft },
    sky: { bg: colors.candy.sky.soft, fg: colors.candy.sky.fg, lip: colors.candy.sky.lip },
    peach: { bg: colors.candy.peach.soft, fg: colors.candy.peach.fg, lip: colors.candy.peach.lip },
    honey: { bg: colors.candy.honey.soft, fg: colors.candy.honey.fg, lip: colors.candy.honey.lip },
    mint: { bg: colors.candy.mint.soft, fg: colors.candy.mint.fg, lip: colors.candy.mint.lip },
    berry: { bg: colors.candy.berry.soft, fg: colors.candy.berry.fg, lip: colors.candy.berry.lip },
    sakura: { bg: colors.candy.sakura.soft, fg: colors.candy.sakura.fg, lip: colors.candy.sakura.lip },
  }[iconTone];

  const inner = (
    <View style={[styles.row, { paddingHorizontal: spacing.md, paddingVertical: 13 }]}>
      {leading}
      {!leading && icon ? (
        <View
          style={[
            styles.iconSquircle,
            {
              backgroundColor: iconColors.bg,
              borderColor: iconColors.lip,
              borderRadius: radii.sm,
            },
          ]}>
          <SymbolIcon name={icon} size={18} color={iconColors.fg} weight="bold" />
        </View>
      ) : null}

      <View style={styles.rowCenter}>
        <Text
          numberOfLines={2}
          style={[
            typography.body,
            {
              color: destructive ? colors.danger : colors.text,
              fontWeight: '600',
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
          <Text numberOfLines={1} style={[typography.subheadline, { color: colors.textMuted, fontWeight: '600' }]}>
            {value}
          </Text>
        ) : null}
        {trailing}
        {chevron ? (
          <SymbolIcon name="chevron.right" size={13} color={colors.textDim} weight="bold" />
        ) : null}
      </View>
    </View>
  );

  const rowNode = !onPress ? (
    inner
  ) : (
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
          scale.set(withSpring(motion.rowPressScale, motion.springSnappy));
        }
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.springBouncy));
      }}
      style={[
        { opacity: disabled ? 0.45 : 1, backgroundColor: colors.surface },
        animatedStyle,
      ]}>
      {inner}
    </AnimatedPressable>
  );

  if (!onSwipeAction || disabled) {
    return rowNode;
  }

  const panGesture = Gesture.Pan()
    .activeOffsetX([14, 999])
    .failOffsetY([-12, 12])
    .onUpdate((event) => {
      const clamped = Math.max(0, Math.min(92, event.translationX * 0.72));
      swipeX.set(clamped);
      if (clamped >= 56 && !thresholdCrossed.value) {
        thresholdCrossed.set(true);
        runOnJS(triggerMediumHaptic)();
      } else if (clamped < 56 && thresholdCrossed.value) {
        thresholdCrossed.set(false);
      }
    })
    .onEnd(() => {
      const triggered = thresholdCrossed.value;
      thresholdCrossed.set(false);
      swipeX.set(withSpring(0, motion.springBouncy));
      if (triggered) {
        runOnJS(onSwipeAction)();
      }
    });

  return (
    <View style={styles.swipeContainer}>
      <View
        pointerEvents="none"
        style={[
          styles.swipeUnderlay,
          { backgroundColor: colors.candy.sky.soft },
        ]}>
        <Animated.View style={[styles.swipeBadge, swipeRevealStyle]}>
          <SymbolIcon name={swipeActionIcon} size={15} color={colors.accent} weight="bold" />
          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
            {swipeActionLabel || '查看'}
          </Text>
        </Animated.View>
      </View>
      <GestureDetector gesture={panGesture}>{rowNode}</GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 2,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionDot: {
    width: 7,
    height: 16,
    borderRadius: 4,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  group: {
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    overflow: 'hidden',
  },
  divider: {
    height: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
  },
  iconSquircle: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderBottomWidth: 2.5,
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
  swipeContainer: {
    position: 'relative',
    overflow: 'hidden',
  },
  swipeUnderlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    paddingLeft: 18,
  },
  swipeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
