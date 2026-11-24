/**
 * Adapted from LeiBox `reasoning-effort-slider` / `galaxy-effort-slider` (MIT / LeiBox catalog)
 * Native React Native Animated + SVG port (zero Reanimated worklets).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Animated as RNAnimated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerSelectionHaptic } from './haptics';
import { useReducedMotion } from './motionHooks';

export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high';

const EFFORT_STOPS: readonly { value: ThinkingEffort; label: string; hint: string }[] = [
  { value: 'off', label: '关闭', hint: '快速响应' },
  { value: 'low', label: '轻量', hint: '简短推理' },
  { value: 'medium', label: '均衡', hint: '推荐深度' },
  { value: 'high', label: '深度', hint: '严密推演' },
];

interface StarDot {
  id: number;
  xRatio: number;
  yRatio: number;
  r: number;
  phase: number;
}

function buildStars(): StarDot[] {
  const dots: StarDot[] = [];
  for (let i = 0; i < 24; i += 1) {
    // Deterministic Halton-like scatter (pure, no Math.random in render)
    const xRatio = ((i * 0.6180339887) % 1) * 0.92 + 0.04;
    const yRatio = ((i * 0.3819660113 + 0.17) % 1) * 0.72 + 0.14;
    const r = 0.8 + (i % 3) * 0.45;
    dots.push({ id: i, xRatio, yRatio, r, phase: i * 0.55 });
  }
  return dots;
}

const STARS = buildStars();

interface ReasoningEffortSliderProps {
  value: ThinkingEffort;
  onChange: (next: ThinkingEffort) => void;
  disabled?: boolean;
}

export function ReasoningEffortSlider({
  value,
  onChange,
  disabled = false,
}: ReasoningEffortSliderProps) {
  const { colors, radii, typography } = useTheme();
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const [phase, setPhase] = useState(0);

  const activeIdx = Math.max(
    0,
    EFFORT_STOPS.findIndex((s) => s.value === value),
  );

  const [pillX] = useState(() => new RNAnimated.Value(0));
  const [jellyScaleX] = useState(() => new RNAnimated.Value(1));

  const slotW = trackWidth > 0 ? (trackWidth - 8) / EFFORT_STOPS.length : 0;

  useEffect(() => {
    if (slotW <= 0) return;
    if (reduced) {
      pillX.setValue(activeIdx * slotW);
      return;
    }
    RNAnimated.parallel([
      RNAnimated.spring(pillX, {
        toValue: activeIdx * slotW,
        useNativeDriver: true,
        tension: 210,
        friction: 19,
      }),
      RNAnimated.sequence([
        RNAnimated.timing(jellyScaleX, {
          toValue: 1.07,
          duration: 95,
          useNativeDriver: true,
        }),
        RNAnimated.spring(jellyScaleX, {
          toValue: 1,
          useNativeDriver: true,
          tension: 240,
          friction: 14,
        }),
      ]),
    ]).start();
  }, [activeIdx, jellyScaleX, pillX, reduced, slotW]);

  // Subtle starfield shimmer when reasoning is active
  useEffect(() => {
    if (reduced || value === 'off') return;
    let rafId = 0;
    let last = Date.now();
    const speed = value === 'high' ? 2.6 : value === 'medium' ? 1.8 : 1.1;
    const tick = () => {
      const now = Date.now();
      if (now - last >= 55) {
        last = now;
        setPhase((p) => (p + 0.08 * speed) % (Math.PI * 2));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reduced, value]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: (_evt, gs) => !disabled && Math.abs(gs.dx) > 4,
        onPanResponderMove: (evt) => {
          if (trackWidth <= 0) return;
          const x = Math.max(0, Math.min(trackWidth - 1, evt.nativeEvent.locationX));
          const idx = Math.min(
            EFFORT_STOPS.length - 1,
            Math.max(0, Math.floor((x / trackWidth) * EFFORT_STOPS.length)),
          );
          if (idx !== activeIdx) {
            triggerSelectionHaptic();
            onChange(EFFORT_STOPS[idx].value);
          }
        },
      }),
    [activeIdx, disabled, onChange, trackWidth],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    setTrackWidth(e.nativeEvent.layout.width);
  };

  const fillWidth =
    trackWidth > 0 && activeIdx > 0
      ? Math.min(trackWidth, 4 + (activeIdx + 1) * slotW)
      : 0;
  const activeStop = EFFORT_STOPS[activeIdx];

  return (
    <View style={{ gap: 6, opacity: disabled ? 0.45 : 1 }}>
      <View style={styles.headerRow}>
        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
          模型思考强度
        </Text>
        <Text style={[typography.caption1, { color: value === 'off' ? colors.textDim : colors.accent, fontWeight: '600' }]}>
          {activeStop.label} · {activeStop.hint}
        </Text>
      </View>

      <View
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={[
          styles.track,
          {
            backgroundColor: colors.surfaceSoft,
            borderColor: colors.border,
            borderRadius: radii.lg,
          },
        ]}>
        {/* Flowing starfield energy fill behind active stops */}
        {fillWidth > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.starFill,
              {
                width: fillWidth,
                backgroundColor: colors.accentSoft,
                borderRadius: radii.lg - 1,
              },
            ]}>
            <Svg width={fillWidth} height={44}>
              {STARS.map((star) => {
                const sx = star.xRatio * fillWidth;
                const sy = star.yRatio * 44;
                const op = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(phase + star.phase));
                return (
                  <Circle
                    key={star.id}
                    cx={sx}
                    cy={sy}
                    r={star.r}
                    fill={colors.accent}
                    fillOpacity={op}
                  />
                );
              })}
            </Svg>
          </View>
        ) : null}

        {/* Sliding magnetic jelly pill */}
        {slotW > 0 ? (
          <RNAnimated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                width: slotW,
                borderRadius: radii.md,
                backgroundColor: value === 'off' ? colors.surface : colors.accent,
                borderColor: value === 'off' ? colors.border : colors.accent,
                transform: [{ translateX: pillX }, { scaleX: jellyScaleX }],
              },
            ]}
          />
        ) : null}

        {EFFORT_STOPS.map((stop) => {
          const active = stop.value === value;
          return (
            <Pressable
              key={stop.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              disabled={disabled}
              onPress={() => {
                if (stop.value !== value) {
                  triggerSelectionHaptic();
                  onChange(stop.value);
                }
              }}
              style={styles.stopBtn}>
              <Text
                style={[
                  typography.footnote,
                  {
                    color: active
                      ? value === 'off'
                        ? colors.text
                        : colors.accentContrast
                      : colors.textMuted,
                    fontWeight: active ? '700' : '500',
                  },
                ]}>
                {stop.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  track: {
    height: 44,
    padding: 4,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  starFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  thumb: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stopBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
});
