/*!
 * Native React Native SVG port of LeiBox's BorderBeam (border-beam, MIT License).
 * Glides a razor-thin luminous accent beam smoothly around a hairline card border.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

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
  const { colors } = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!active || box.width <= 0 || box.height <= 0) return;
    let rafId = 0;
    let skip = 0;
    const start = Date.now();
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      skip = (skip + 1) % 2;
      if (skip === 0) {
        setPhase(((Date.now() - start) % 5200) / 5200);
      }
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [active, box.height, box.width]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (Math.abs(width - box.width) > 1 || Math.abs(height - box.height) > 1) {
      setBox({ width, height });
    }
  };

  const perimeter =
    box.width > 0 && box.height > 0
      ? 2 * (box.width + box.height - 4 * radius) + 2 * Math.PI * radius
      : 0;
  const beamLen = Math.max(48, perimeter * 0.18);
  const dashOffset = -phase * perimeter;

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.root,
        {
          borderRadius: radius,
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        style,
      ]}>
      {children}
      {active && perimeter > 0 ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={box.width} height={box.height}>
            <Rect
              x={1}
              y={1}
              width={Math.max(0, box.width - 2)}
              height={Math.max(0, box.height - 2)}
              rx={Math.max(0, radius - 1)}
              ry={Math.max(0, radius - 1)}
              fill="none"
              stroke={colors.accent}
              strokeWidth={1.6}
              strokeOpacity={0.78}
              strokeLinecap="round"
              strokeDasharray={`${beamLen} ${Math.max(1, perimeter - beamLen)}`}
              strokeDashoffset={dashOffset}
            />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: 'hidden',
  },
});
