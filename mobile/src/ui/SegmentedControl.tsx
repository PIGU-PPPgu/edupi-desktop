import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerSelectionHaptic } from './haptics';
import { SPRING_CONFIGS, useReducedMotion } from './motionHooks';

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
  const { colors, isDark, radii, typography } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const hasMeasuredRef = useRef(false);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  // Nested radius math: outer radii.md (12) = inner radii.sm (8) + trackPadding (4)
  const trackPadding = 4;
  const innerWidth = Math.max(0, width - trackPadding * 2);
  const thumbWidth = options.length > 0 ? innerWidth / options.length : 0;

  const [translateX] = useState(() => new RNAnimated.Value(0));

  useEffect(() => {
    if (thumbWidth <= 0) return;
    const target = selectedIndex * thumbWidth;
    if (!hasMeasuredRef.current || reduced) {
      hasMeasuredRef.current = true;
      translateX.setValue(target);
      return;
    }
    RNAnimated.spring(translateX, {
      toValue: target,
      ...SPRING_CONFIGS.snappy,
    }).start();
  }, [reduced, selectedIndex, thumbWidth, translateX]);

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
          borderRadius: radii.md,
          padding: trackPadding,
          borderColor: colors.separator,
        },
        style,
      ]}>
      {thumbWidth > 0 ? (
        <RNAnimated.View
          style={[
            styles.thumb,
            {
              width: thumbWidth,
              backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
              borderRadius: radii.sm,
              borderColor: isDark ? colors.border : colors.separator,
              shadowColor: colors.shadowColor,
              shadowOpacity: isDark ? 0.24 : 0.06,
              shadowRadius: 3,
              shadowOffset: { width: 0, height: 1 },
              transform: [{ translateX }],
            },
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
                  fontVariant: ['tabular-nums'],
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
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segment: {
    flex: 1,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    zIndex: 1,
  },
});
