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
  const { colors, typography } = useTheme();

  return (
    <View style={[styles.sectionHeader, style]}>
      <Text
        accessibilityRole="header"
        style={[
          typography.footnote,
          {
            color: colors.textMuted,
            fontWeight: '600',
            letterSpacing: 0.2,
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
            <Text style={[typography.footnote, { color: colors.textMuted, fontWeight: '500' }]}>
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
  const { colors, radii, spacing, typography } = useTheme();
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
            typography.caption1,
            {
              color: colors.textDim,
              paddingHorizontal: spacing.xs,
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
  swipeActionLabel,
  swipeActionIcon = 'arrow.up.right',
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
    opacity: interpolate(swipeX.value, [8, 46], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(swipeX.value, [8, 56], [0.85, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  const iconColors = {
    neutral: { bg: colors.surfaceSoft, fg: colors.textMuted },
    accent: { bg: colors.accentSoft, fg: colors.accent },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
  }[iconTone];

  const inner = (
    <View style={[styles.row, { paddingHorizontal: spacing.md, paddingVertical: 12 }]}>
      {leading}
      {!leading && icon ? (
        <View
          style={[
            styles.iconTile,
            {
              backgroundColor: iconColors.bg,
              borderRadius: radii.sm,
            },
          ]}>
          <SymbolIcon name={icon} size={15} color={iconColors.fg} weight="medium" />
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
          <Text numberOfLines={1} style={[typography.subheadline, { color: colors.textDim }]}>
            {value}
          </Text>
        ) : null}
        {trailing}
        {chevron ? (
          <SymbolIcon name="chevron.right" size={12} color={colors.textDim} weight="semibold" />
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
        scale.set(withSpring(1, motion.springSnappy));
      }}
      style={[
        { opacity: disabled ? 0.42 : 1, backgroundColor: colors.surface },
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
      const clamped = Math.max(0, Math.min(84, event.translationX * 0.68));
      swipeX.set(clamped);
      if (clamped >= 52 && !thresholdCrossed.value) {
        thresholdCrossed.set(true);
        runOnJS(triggerMediumHaptic)();
      } else if (clamped < 52 && thresholdCrossed.value) {
        thresholdCrossed.set(false);
      }
    })
    .onEnd(() => {
      const triggered = thresholdCrossed.value;
      thresholdCrossed.set(false);
      swipeX.set(withSpring(0, motion.springSnappy));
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
          { backgroundColor: colors.surfaceSoft },
        ]}>
        <Animated.View style={[styles.swipeBadge, swipeRevealStyle]}>
          <SymbolIcon name={swipeActionIcon} size={13} color={colors.textMuted} weight="semibold" />
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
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
    paddingHorizontal: 4,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  group: {
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: 'hidden',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
  },
  iconTile: {
    width: 30,
    height: 30,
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
    paddingLeft: 16,
  },
  swipeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
