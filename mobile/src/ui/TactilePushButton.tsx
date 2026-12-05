/**
 * Adapted from LeiBox `tactile-push-button` (MIT / LeiBox catalog)
 * Physical keycap press depth + spring rebound + haptics (zero Reanimated worklets).
 */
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
import { useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

interface TactilePushButtonProps {
  title: string;
  subtitle?: string;
  icon?: SFSymbol;
  tone?: 'accent' | 'neutral';
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: ViewStyle;
}

export function TactilePushButton({
  title,
  subtitle,
  icon,
  tone = 'accent',
  loading = false,
  disabled = false,
  onPress,
  style,
}: TactilePushButtonProps) {
  const { colors, isDark, radii, typography } = useTheme();
  const reduced = useReducedMotion();
  const [pressY] = useState(() => new RNAnimated.Value(0));
  const isDisabled = disabled || loading;

  const faceBg = tone === 'accent' ? colors.accent : colors.surfaceElevated;
  const faceFg = tone === 'accent' ? colors.accentContrast : colors.text;
  const ledgeBg =
    tone === 'accent'
      ? isDark
        ? '#1C47B5'
        : '#A63A12'
      : isDark
        ? '#141412'
        : '#D2C8B6';

  const onPressIn = () => {
    if (isDisabled || reduced) return;
    RNAnimated.spring(pressY, {
      toValue: 3.5,
      useNativeDriver: true,
      speed: 45,
      bounciness: 0,
    }).start();
  };

  const onPressOut = () => {
    if (reduced) {
      pressY.setValue(0);
      return;
    }
    RNAnimated.spring(pressY, {
      toValue: 0,
      useNativeDriver: true,
      speed: 30,
      bounciness: 8,
    }).start();
  };

  return (
    <View style={[styles.shell, { opacity: isDisabled ? 0.45 : 1 }, style]}>
      <View
        pointerEvents="none"
        style={[
          styles.ledge,
          {
            borderRadius: radii.md,
            backgroundColor: ledgeBg,
          },
        ]}
      />
      <RNAnimated.View style={{ transform: [{ translateY: pressY }] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          disabled={isDisabled}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onPress={() => {
            triggerLightHaptic();
            onPress();
          }}
          style={[
            styles.face,
            {
              borderRadius: radii.md,
              backgroundColor: faceBg,
              borderColor: tone === 'accent' ? 'transparent' : colors.borderStrong,
            },
          ]}>
          {loading ? (
            <ActivityIndicator size="small" color={faceFg} />
          ) : (
            <View style={styles.inner}>
              {icon ? <SymbolIcon name={icon} size={16} color={faceFg} weight="semibold" /> : null}
              <View style={{ alignItems: 'center' }}>
                <Text style={[typography.headline, { color: faceFg, fontWeight: '600' }]}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[
                      typography.caption2,
                      { color: tone === 'accent' ? 'rgba(255,255,255,0.82)' : colors.textMuted },
                    ]}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>
          )}
        </Pressable>
      </RNAnimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    position: 'relative',
    paddingBottom: 4,
  },
  ledge: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 4,
    bottom: 0,
  },
  face: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
