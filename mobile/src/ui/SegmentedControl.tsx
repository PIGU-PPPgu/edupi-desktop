import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { triggerSelectionHaptic } from './haptics';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  badge?: number;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  style?: ViewStyle;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  const { colors, isDark, motion, radii, typography } = useTheme();
  const [width, setWidth] = useState(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const trackPadding = 3;
  const innerWidth = Math.max(0, width - trackPadding * 2);
  const thumbWidth = options.length > 0 ? innerWidth / options.length : 0;

  const translateX = useSharedValue(0);
  const animatedThumbWidth = useSharedValue(0);

  useEffect(() => {
    animatedThumbWidth.set(thumbWidth);
    translateX.set(withSpring(selectedIndex * thumbWidth, motion.springSnappy));
  }, [animatedThumbWidth, motion.springSnappy, selectedIndex, thumbWidth, translateX]);

  const thumbStyle = useAnimatedStyle(() => {
    return {
      width: animatedThumbWidth.value,
      transform: [{ translateX: translateX.value }],
    };
  });

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  return (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
      style={[
        styles.track,
        {
          backgroundColor: colors.surfaceSoft,
          borderRadius: radii.sm + 2,
          padding: trackPadding,
          borderColor: colors.separator,
        },
        style,
      ]}>
      {thumbWidth > 0 ? (
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
              borderRadius: radii.sm,
              borderColor: isDark ? colors.border : 'rgba(55, 53, 47, 0.06)',
              shadowColor: colors.shadowColor,
              shadowOpacity: isDark ? 0.28 : 0.06,
              shadowRadius: 3,
              shadowOffset: { width: 0, height: 1 },
            },
            thumbStyle,
          ]}
        />
      ) : null}
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                triggerSelectionHaptic();
                onChange(option.value);
              }
            }}
            style={styles.segment}>
            <Text
              numberOfLines={1}
              style={[
                typography.footnote,
                {
                  color: active ? colors.text : colors.textMuted,
                  fontWeight: active ? '600' : '400',
                },
              ]}>
              {option.label}
              {typeof option.badge === 'number' && option.badge > 0 ? ` (${option.badge})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    minHeight: 36,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segment: {
    flex: 1,
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    zIndex: 1,
  },
});
