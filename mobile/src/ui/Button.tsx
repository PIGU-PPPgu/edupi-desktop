import { BlurView } from 'expo-blur';
import { type SFSymbol } from 'expo-symbols';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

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
  const [scale] = useState(() => new RNAnimated.Value(1));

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
      bg: colors.surface,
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

  const minHeight = size === 'sm' ? 34 : size === 'lg' ? 48 : 42;
  const paddingHorizontal = variant === 'plain' ? 8 : size === 'sm' ? 12 : 16;
  const textStyle = size === 'sm' ? typography.footnote : typography.headline;

  return (
    <RNAnimated.View
      style={[
        {
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          transform: [{ scale }],
        },
        style,
      ]}>
      <Pressable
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
            RNAnimated.spring(scale, {
              toValue: motion.pressScale,
              useNativeDriver: true,
              speed: 36,
              bounciness: 4,
            }).start();
          }
        }}
        onPressOut={() => {
          RNAnimated.spring(scale, {
            toValue: 1,
            useNativeDriver: true,
            speed: 32,
            bounciness: 6,
          }).start();
        }}
        style={[
          styles.button,
          {
            minHeight,
            paddingHorizontal,
            borderRadius: radii.md,
            backgroundColor: styleMap.bg,
            borderColor: styleMap.border,
            borderWidth: styleMap.border === 'transparent' ? 0 : StyleSheet.hairlineWidth * 1.5,
            opacity: isDisabled ? 0.42 : 1,
          },
        ]}>
        {loading ? (
          <ActivityIndicator size="small" color={styleMap.fg} />
        ) : (
          <View style={styles.content}>
            {icon ? (
              <SymbolIcon name={icon} size={15} color={styleMap.fg} weight="semibold" />
            ) : null}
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
              <SymbolIcon name={trailingIcon} size={13} color={styleMap.fg} weight="semibold" />
            ) : null}
          </View>
        )}
      </Pressable>
    </RNAnimated.View>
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
  size = 36,
  variant = 'surface',
  badgeCount,
  disabled = false,
  style,
}: IconButtonProps) {
  const { colors, isDark } = useTheme();
  const [scale] = useState(() => new RNAnimated.Value(1));

  const fg = variant === 'accent' ? colors.accentContrast : colors.text;
  const bg =
    variant === 'accent'
      ? colors.accent
      : variant === 'ghost' || variant === 'glass'
        ? 'transparent'
        : colors.surface;

  return (
    <RNAnimated.View style={[{ transform: [{ scale }] }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onPress={() => {
          triggerLightHaptic();
          onPress();
        }}
        onPressIn={() => {
          if (!disabled) {
            RNAnimated.spring(scale, {
              toValue: 0.92,
              useNativeDriver: true,
              speed: 40,
              bounciness: 4,
            }).start();
          }
        }}
        onPressOut={() => {
          RNAnimated.spring(scale, {
            toValue: 1,
            useNativeDriver: true,
            speed: 32,
            bounciness: 6,
          }).start();
        }}
        style={[
          styles.iconButton,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: bg,
            borderColor:
              variant === 'ghost' || variant === 'accent' ? 'transparent' : colors.border,
            borderWidth:
              variant === 'ghost' || variant === 'accent' ? 0 : StyleSheet.hairlineWidth * 1.5,
            opacity: disabled ? 0.42 : 1,
          },
        ]}>
        {variant === 'glass' ? (
          <BlurView
            intensity={55}
            tint={isDark ? 'dark' : 'light'}
            style={[StyleSheet.absoluteFill, { borderRadius: size / 2, overflow: 'hidden' }]}
          />
        ) : null}
        <SymbolIcon name={icon} size={Math.round(size * 0.44)} color={fg} weight="medium" />
        {typeof badgeCount === 'number' && badgeCount > 0 ? (
          <View style={[styles.badge, { backgroundColor: colors.danger }]}>
            <Text allowFontScaling={false} style={styles.badgeText}>
              {badgeCount > 99 ? '99+' : badgeCount}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </RNAnimated.View>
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
    gap: 7,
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
