import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  ScrollView,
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
  /** Pigou `motion-tabs` scrollable auto-width mode for 4+ variable-length tabs */
  scrollable?: boolean;
  style?: ViewStyle;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  scrollable = false,
  style,
}: SegmentedControlProps<T>) {
  const { colors, isDark, radii, shadows, typography } = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const hasMeasuredRef = useRef(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const [itemLayouts, setItemLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const hasScrollMeasuredRef = useRef(false);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  // Nested radius math: outer radii.md (12) = inner radii.sm (8) + trackPadding (4)
  const trackPadding = 4;
  const innerWidth = Math.max(0, width - trackPadding * 2);
  const thumbWidth = options.length > 0 ? innerWidth / options.length : 0;

  const [translateX] = useState(() => new RNAnimated.Value(0));
  const [scrollThumbLeft] = useState(() => new RNAnimated.Value(0));
  const [scrollThumbWidth] = useState(() => new RNAnimated.Value(0));

  useEffect(() => {
    if (scrollable || thumbWidth <= 0) return;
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
  }, [reduced, scrollable, selectedIndex, thumbWidth, translateX]);

  const activeLayout = itemLayouts[value];
  useEffect(() => {
    if (!scrollable || !activeLayout) return;
    if (!hasScrollMeasuredRef.current || reduced) {
      hasScrollMeasuredRef.current = true;
      scrollThumbLeft.setValue(activeLayout.x);
      scrollThumbWidth.setValue(activeLayout.width);
      return;
    }
    RNAnimated.parallel([
      RNAnimated.spring(scrollThumbLeft, {
        toValue: activeLayout.x,
        stiffness: 380,
        damping: 28,
        mass: 0.82,
        useNativeDriver: false,
      }),
      RNAnimated.spring(scrollThumbWidth, {
        toValue: activeLayout.width,
        stiffness: 380,
        damping: 28,
        mass: 0.82,
        useNativeDriver: false,
      }),
    ]).start();
    scrollRef.current?.scrollTo({
      x: Math.max(0, activeLayout.x - 40),
      animated: !reduced,
    });
  }, [activeLayout, reduced, scrollThumbLeft, scrollThumbWidth, scrollable]);

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  if (scrollable) {
    return (
      <View
        accessibilityRole="tablist"
        style={[
          styles.trackScrollWrap,
          {
            backgroundColor: colors.surfaceSoft,
            borderRadius: radii.md,
            borderColor: colors.separator,
          },
          style,
        ]}>
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.scrollContent, { padding: trackPadding }]}>
          {activeLayout ? (
            <RNAnimated.View
              pointerEvents="none"
              style={[
                styles.scrollThumb,
                {
                  left: scrollThumbLeft,
                  width: scrollThumbWidth,
                  backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
                  borderRadius: radii.sm,
                  borderColor: isDark ? colors.border : colors.separator,
                },
                shadows.sm,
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
                onLayout={(e) => {
                  const { x, width: w } = e.nativeEvent.layout;
                  setItemLayouts((prev) => {
                    const existing = prev[option.value];
                    if (existing && Math.abs(existing.x - x) < 0.5 && Math.abs(existing.width - w) < 0.5) {
                      return prev;
                    }
                    return { ...prev, [option.value]: { x, width: w } };
                  });
                }}
                onPress={() => {
                  if (!active) {
                    triggerSelectionHaptic();
                    onChange(option.value);
                  }
                }}
                style={styles.scrollSegment}>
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
                  {typeof option.badge === 'number' && option.badge > 0 ? ` ${option.badge}` : ''}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    );
  }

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
              transform: [{ translateX }],
            },
            shadows.sm,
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
  trackScrollWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 40,
    overflow: 'hidden',
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    gap: 2,
  },
  scrollThumb: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 0,
  },
  scrollSegment: {
    minHeight: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
});
