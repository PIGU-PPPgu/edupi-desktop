/**
 * Serene Editorial Focus Card (M39 · Zero rotating border lines, zero 30fps JS re-renders).
 * Keeps a crisp Apple/Linear hairline border and smoothly illuminates its edge tint on focus/active state
 * using 100% native-driver Animated opacity.
 */
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

interface BorderBeamCardProps {
  children: React.ReactNode;
  radius?: number;
  active?: boolean;
  style?: ViewStyle;
}

export function BorderBeamCard({
  children,
  radius = 16,
  active = true,
  style,
}: BorderBeamCardProps) {
  const { colors, isDark } = useTheme();
  const [highlightOpacity] = useState(() => new Animated.Value(active ? 1 : 0));

  useEffect(() => {
    Animated.timing(highlightOpacity, {
      toValue: active ? 1 : 0,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [active, highlightOpacity]);

  return (
    <View
      style={[
        styles.root,
        {
          borderRadius: radius,
          backgroundColor: colors.surface,
          borderColor: colors.border,
          shadowColor: colors.shadowColor,
          shadowOpacity: active ? (isDark ? 0.22 : 0.06) : 0,
          shadowRadius: active ? 10 : 0,
          shadowOffset: { width: 0, height: 3 },
        },
        style,
      ]}>
      {children}
      {/* Crisp static focus perimeter — fades smoothly with native driver (zero running dash line) */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.focusOverlay,
          {
            borderRadius: radius,
            borderColor: colors.accentBorder,
            opacity: highlightOpacity,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: 'hidden',
  },
  focusOverlay: {
    borderWidth: 1.25,
  },
});
