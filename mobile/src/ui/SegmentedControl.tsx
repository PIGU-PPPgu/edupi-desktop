import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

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
  const trackPadding = 4;
  const innerWidth = Math.max(0, width - trackPadding * 2);
  const thumbWidth = options.length > 0 ? innerWidth / options.length : 0;

  const translateX = useSharedValue(0);
  const animatedThumbWidth = useSharedValue(0);
  const stretchX = useSharedValue(1);

  useEffect(() => {
    animatedThumbWidth.set(thumbWidth);
    translateX.set(withSpring(selectedIndex * thumbWidth, motion.springBouncy));
    if (thumbWidth > 0) {
      stretchX.set(
        withSequence(
          withTiming(1.09, { duration: 95 }),
          withSpring(1, motion.springJelly),
        ),
      );
    }
  }, [
    animatedThumbWidth,
    motion.springBouncy,
    motion.springJelly,
    selectedIndex,
    stretchX,
    thumbWidth,
    translateX,
  ]);

  const thumbStyle = useAnimatedStyle(() => {
    return {
      width: animatedThumbWidth.value,
      transform: [{ translateX: translateX.value }, { scaleX: stretchX.value }],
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
          borderRadius: radii.pill,
          padding: trackPadding,
          borderColor: colors.border,
        },
        style,
      ]}>
      {thumbWidth > 0 ? (
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
              borderRadius: radii.pill,
              borderColor: isDark ? colors.borderStrong : colors.border,
              borderBottomColor: isDark ? colors.cardLip : colors.cardLip,
              shadowColor: colors.shadowColor,
              shadowOpacity: isDark ? 0.35 : 0.08,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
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
                  fontWeight: active ? '700' : '600',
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
    minHeight: 42,
    borderWidth: 1.5,
  },
  thumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 4,
    borderWidth: 1,
    borderBottomWidth: 2.5,
  },
  segment: {
    flex: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    zIndex: 1,
  },
});
