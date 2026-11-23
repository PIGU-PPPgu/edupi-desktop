import { BlurView } from 'expo-blur';
import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { GildedShimmer } from './GildedShimmer';
import { triggerLightHaptic, triggerMediumHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?:
    | 'primary'
    | 'accent'
    | 'coral'
    | 'mint'
    | 'berry'
    | 'secondary'
    | 'plain'
    | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  icon?: SFSymbol;
  trailingIcon?: SFSymbol;
  fullWidth?: boolean;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  trailingIcon,
  fullWidth = false,
  loading = false,
  disabled = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const { colors, isDark, motion, radii, typography } = useTheme();
  const pressed = useSharedValue(0);

  const isPlain = variant === 'plain';
  const lipHeight = isPlain ? 0 : size === 'sm' ? 2.5 : 3.5;

  const faceStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: pressed.value * lipHeight },
      { scale: 1 - pressed.value * 0.015 },
    ],
  }));

  const isDisabled = disabled || loading;

  const styleMap = {
    primary: {
      bg: colors.actionBg,
      lip: colors.actionLip,
      fg: colors.actionContrast,
      border: isDark ? 'rgba(255, 232, 163, 0.35)' : 'rgba(184, 129, 30, 0.45)',
      shimmer: true,
    },
    accent: {
      bg: colors.accent,
      lip: colors.accentLip,
      fg: colors.accentContrast,
      border: 'rgba(255, 232, 163, 0.32)',
      shimmer: true,
    },
    coral: {
      bg: colors.warning,
      lip: colors.warningLip,
      fg: '#15120A',
      border: 'transparent',
      shimmer: false,
    },
    mint: {
      bg: colors.teal,
      lip: colors.successLip,
      fg: '#0B1716',
      border: 'transparent',
      shimmer: false,
    },
    berry: {
      bg: colors.berry,
      lip: isDark ? '#5C44AD' : '#4E388F',
      fg: '#FFFFFF',
      border: 'transparent',
      shimmer: false,
    },
    secondary: {
      bg: colors.surface,
      lip: colors.cardLip,
      fg: colors.text,
      border: colors.border,
      shimmer: false,
    },
    plain: {
      bg: 'transparent',
      lip: 'transparent',
      fg: colors.accent,
      border: 'transparent',
      shimmer: false,
    },
    destructive: {
      bg: colors.dangerSoft,
      lip: isDark ? '#4F1818' : '#E8B8B8',
      fg: colors.danger,
      border: isDark ? 'rgba(240, 104, 104, 0.36)' : 'rgba(200, 62, 62, 0.28)',
      shimmer: false,
    },
  }[variant];

  const minHeight = size === 'sm' ? 38 : size === 'lg' ? 54 : 46;
  const paddingHorizontal = isPlain ? 8 : size === 'sm' ? 14 : 20;
  const borderRadius = size === 'sm' ? radii.sm : radii.md;
  const textStyle = size === 'sm' ? typography.footnote : typography.headline;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={() => {
        if (size === 'lg' && !isPlain) {
          triggerMediumHaptic();
        } else {
          triggerLightHaptic();
        }
        onPress();
      }}
      onPressIn={() => {
        if (!isDisabled) {
          pressed.set(withSpring(1, motion.springSnappy));
        }
      }}
      onPressOut={() => {
        pressed.set(withSpring(0, motion.springBouncy));
      }}
      style={[
        styles.outer,
        {
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          paddingBottom: lipHeight,
          opacity: isDisabled ? 0.48 : 1,
        },
        style,
      ]}>
      {!isPlain ? (
        <View
          pointerEvents="none"
          style={[
            styles.lipBase,
            {
              top: lipHeight,
              borderRadius,
              backgroundColor: styleMap.lip,
            },
          ]}
        />
      ) : null}

      <Animated.View
        style={[
          styles.button,
          {
            minHeight,
            paddingHorizontal,
            borderRadius,
            backgroundColor: styleMap.bg,
            borderColor: styleMap.border,
            borderWidth: styleMap.border === 'transparent' ? 0 : 1.2,
          },
          faceStyle,
        ]}>
        {styleMap.shimmer && !isDisabled ? <GildedShimmer intervalMs={4000} bandWidth={90} /> : null}

        {loading ? (
          <ActivityIndicator size="small" color={styleMap.fg} />
        ) : (
          <View style={styles.content}>
            {icon ? (
              <SymbolIcon name={icon} size={16} color={styleMap.fg} weight="bold" />
            ) : null}
            <Text
              numberOfLines={1}
              style={[
                textStyle,
                {
                  color: styleMap.fg,
                  fontWeight: '700',
                },
              ]}>
              {title}
            </Text>
            {trailingIcon ? (
              <SymbolIcon name={trailingIcon} size={14} color={styleMap.fg} weight="bold" />
            ) : null}
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

interface IconButtonProps {
  icon: SFSymbol;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  variant?: 'surface' | 'glass' | 'accent' | 'coral' | 'ghost';
  badgeCount?: number;
  disabled?: boolean;
  style?: ViewStyle;
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 38,
  variant = 'surface',
  badgeCount,
  disabled = false,
  style,
}: IconButtonProps) {
  const { colors, isDark, motion } = useTheme();
  const scale = useSharedValue(1);
  const translateY = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  const fg =
    variant === 'accent'
      ? colors.accentContrast
      : variant === 'coral'
        ? colors.accent
        : colors.text;
  const bg =
    variant === 'accent'
      ? colors.accent
      : variant === 'coral'
        ? colors.accentSoft
        : variant === 'ghost' || variant === 'glass'
          ? 'transparent'
          : colors.surface;
  const borderColor =
    variant === 'accent'
      ? colors.accentLip
      : variant === 'coral'
        ? colors.borderStrong
        : variant === 'ghost'
          ? 'transparent'
          : colors.border;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => {
        triggerLightHaptic();
        onPress();
      }}
      onPressIn={() => {
        if (!disabled) {
          scale.set(withSpring(0.9, motion.springSnappy));
          translateY.set(withSpring(1.5, motion.springSnappy));
        }
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.springBouncy));
        translateY.set(withSpring(0, motion.springBouncy));
      }}
      style={[
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'ghost' ? 0 : 1.2,
          opacity: disabled ? 0.45 : 1,
        },
        animatedStyle,
        style,
      ]}>
      {variant === 'glass' ? (
        <BlurView
          intensity={60}
          tint={isDark ? 'dark' : 'light'}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: size / 2, overflow: 'hidden' },
          ]}
        />
      ) : null}
      <SymbolIcon name={icon} size={Math.round(size * 0.44)} color={fg} weight="semibold" />
      {typeof badgeCount === 'number' && badgeCount > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.danger }]}>
          <Text allowFontScaling={false} style={styles.badgeText}>
            {badgeCount > 99 ? '99+' : badgeCount}
          </Text>
        </View>
      ) : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'relative',
  },
  lipBase: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
