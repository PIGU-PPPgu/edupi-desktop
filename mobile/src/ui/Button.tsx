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
  const lipHeight = isPlain ? 0 : size === 'sm' ? 3 : 4;

  const faceStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: pressed.value * lipHeight },
      { scale: 1 - pressed.value * 0.018 },
    ],
  }));

  const isDisabled = disabled || loading;

  const styleMap = {
    primary: {
      bg: colors.actionBg,
      lip: colors.actionLip,
      fg: colors.actionContrast,
      border: 'transparent',
      sheen: true,
    },
    accent: {
      bg: colors.accent,
      lip: colors.accentLip,
      fg: colors.accentContrast,
      border: 'transparent',
      sheen: true,
    },
    coral: {
      bg: colors.candy.peach.bg,
      lip: isDark ? '#A64632' : '#D95436',
      fg: '#FFFFFF',
      border: 'transparent',
      sheen: true,
    },
    mint: {
      bg: colors.candy.mint.bg,
      lip: colors.successLip,
      fg: '#FFFFFF',
      border: 'transparent',
      sheen: true,
    },
    berry: {
      bg: colors.candy.berry.bg,
      lip: isDark ? '#5C38BD' : '#6A3CE0',
      fg: '#FFFFFF',
      border: 'transparent',
      sheen: true,
    },
    secondary: {
      bg: colors.surface,
      lip: colors.cardLip,
      fg: colors.text,
      border: colors.border,
      sheen: false,
    },
    plain: {
      bg: 'transparent',
      lip: 'transparent',
      fg: colors.accent,
      border: 'transparent',
      sheen: false,
    },
    destructive: {
      bg: colors.dangerSoft,
      lip: isDark ? '#5E1B28' : '#FAC7D0',
      fg: colors.danger,
      border: isDark ? 'rgba(255, 112, 133, 0.28)' : '#FCD6DD',
      sheen: false,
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
          opacity: isDisabled ? 0.5 : 1,
        },
        style,
      ]}>
      {/* 3D physical bottom lip */}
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
            borderWidth: styleMap.border === 'transparent' ? 0 : 1.5,
          },
          faceStyle,
        ]}>
        {/* Glossy candy top highlight */}
        {styleMap.sheen ? (
          <View
            pointerEvents="none"
            style={[
              styles.sheen,
              {
                borderTopLeftRadius: borderRadius,
                borderTopRightRadius: borderRadius,
              },
            ]}
          />
        ) : null}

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
  size = 40,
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
        ? '#FFFFFF'
        : colors.text;
  const bg =
    variant === 'accent'
      ? colors.accent
      : variant === 'coral'
        ? colors.coral
        : variant === 'ghost' || variant === 'glass'
          ? 'transparent'
          : colors.surface;
  const borderColor =
    variant === 'accent'
      ? colors.accentLip
      : variant === 'coral'
        ? isDark
          ? '#A64632'
          : '#D95436'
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
          translateY.set(withSpring(2, motion.springSnappy));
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
          borderRadius: Math.round(size * 0.38),
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'ghost' ? 0 : 1.5,
          borderBottomWidth: variant === 'ghost' ? 0 : 3,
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
            { borderRadius: Math.round(size * 0.36), overflow: 'hidden' },
          ]}
        />
      ) : null}
      <SymbolIcon name={icon} size={Math.round(size * 0.45)} color={fg} weight="bold" />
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
  sheen: {
    position: 'absolute',
    top: 3,
    left: 10,
    right: 10,
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 6,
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
