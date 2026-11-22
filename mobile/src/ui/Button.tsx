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
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'accent' | 'secondary' | 'plain' | 'destructive';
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
  const { colors, motion, radii, typography } = useTheme();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const isDisabled = disabled || loading;

  const styleMap = {
    primary: {
      bg: colors.actionBg,
      fg: colors.actionContrast,
      border: 'transparent',
    },
    accent: {
      bg: colors.accent,
      fg: colors.accentContrast,
      border: 'transparent',
    },
    secondary: {
      bg: colors.surfaceSoft,
      fg: colors.text,
      border: colors.border,
    },
    plain: {
      bg: 'transparent',
      fg: colors.accent,
      border: 'transparent',
    },
    destructive: {
      bg: colors.dangerSoft,
      fg: colors.danger,
      border: 'transparent',
    },
  }[variant];

  const minHeight = size === 'sm' ? 36 : size === 'lg' ? 52 : 44;
  const paddingHorizontal = variant === 'plain' ? 8 : size === 'sm' ? 12 : 18;
  const textStyle = size === 'sm' ? typography.footnote : typography.headline;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={() => {
        triggerLightHaptic();
        onPress();
      }}
      onPressIn={() => {
        if (!isDisabled) {
          scale.value = withSpring(motion.pressScale, motion.springSnappy);
        }
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.springSnappy);
      }}
      style={[
        styles.button,
        {
          minHeight,
          paddingHorizontal,
          borderRadius: radii.md,
          backgroundColor: styleMap.bg,
          borderColor: styleMap.border,
          borderWidth: styleMap.border === 'transparent' ? 0 : StyleSheet.hairlineWidth,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          opacity: isDisabled ? 0.45 : 1,
        },
        animatedStyle,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={styleMap.fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <SymbolIcon name={icon} size={16} color={styleMap.fg} weight="semibold" /> : null}
          <Text
            numberOfLines={1}
            style={[
              textStyle,
              {
                color: styleMap.fg,
                fontWeight: '600',
              },
            ]}>
            {title}
          </Text>
          {trailingIcon ? (
            <SymbolIcon name={trailingIcon} size={14} color={styleMap.fg} weight="semibold" />
          ) : null}
        </View>
      )}
    </AnimatedPressable>
  );
}

interface IconButtonProps {
  icon: SFSymbol;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  variant?: 'surface' | 'glass' | 'accent' | 'ghost';
  badgeCount?: number;
  disabled?: boolean;
  style?: ViewStyle;
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 40,
  variant = 'surface',
  badgeCount,
  disabled = false,
  style,
}: IconButtonProps) {
  const { colors, isDark, motion } = useTheme();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const fg = variant === 'accent' ? colors.accentContrast : colors.text;
  const bg =
    variant === 'accent'
      ? colors.accent
      : variant === 'ghost'
        ? 'transparent'
        : variant === 'glass'
          ? 'transparent'
          : colors.surface;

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
          scale.value = withSpring(0.92, motion.springSnappy);
        }
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.springSnappy);
      }}
      style={[
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bg,
          borderColor: variant === 'ghost' || variant === 'accent' ? 'transparent' : colors.border,
          borderWidth: variant === 'ghost' || variant === 'accent' ? 0 : StyleSheet.hairlineWidth,
          opacity: disabled ? 0.45 : 1,
        },
        animatedStyle,
        style,
      ]}>
      {variant === 'glass' ? (
        <BlurView
          intensity={55}
          tint={isDark ? 'dark' : 'light'}
          style={[StyleSheet.absoluteFillObject, { borderRadius: size / 2, overflow: 'hidden' }]}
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
  button: {
    alignItems: 'center',
    justifyContent: 'center',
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
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
});
