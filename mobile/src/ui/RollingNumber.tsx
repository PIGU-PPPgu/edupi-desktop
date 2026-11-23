import React, { useEffect } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function RollingDigit({
  digit,
  lineHeight,
  delay,
  textStyle,
}: {
  digit: number;
  lineHeight: number;
  delay: number;
  textStyle: TextStyle;
}) {
  const offset = useSharedValue(digit === 0 ? 0 : -Math.max(0, digit - 1) * lineHeight);

  useEffect(() => {
    offset.set(
      withDelay(
        delay,
        withSpring(-digit * lineHeight, {
          damping: 17,
          stiffness: 240,
          mass: 0.8,
        }),
      ),
    );
  }, [delay, digit, lineHeight, offset]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }],
  }));

  return (
    <View style={{ height: lineHeight, overflow: 'hidden' }}>
      <Animated.View style={animatedStyle}>
        {DIGITS.map((d) => (
          <Text
            key={d}
            allowFontScaling={false}
            style={[
              textStyle,
              {
                height: lineHeight,
                lineHeight,
                fontVariant: ['tabular-nums'],
                textAlign: 'center',
              },
            ]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

interface RollingNumberProps {
  value: number;
  /** Zero-pad digits (e.g., 2 renders 02, 03, 01 in Hermes terminal style). */
  padDigits?: number;
  style?: TextStyle;
  lineHeight?: number;
}

export function RollingNumber({
  value,
  padDigits = 0,
  style,
  lineHeight = 36,
}: RollingNumberProps) {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const formatted = padDigits > 0 ? String(safe).padStart(padDigits, '0') : String(safe);
  const chars = formatted.split('');

  return (
    <View style={styles.row} accessibilityLabel={formatted}>
      {chars.map((char, idx) => {
        const digit = Number.parseInt(char, 10);
        if (Number.isNaN(digit)) {
          return (
            <Text key={`c-${idx}`} style={[style, { lineHeight }]}>
              {char}
            </Text>
          );
        }
        return (
          <RollingDigit
            key={`d-${chars.length - idx}`}
            digit={digit}
            lineHeight={lineHeight}
            delay={idx * 55}
            textStyle={style ?? {}}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
