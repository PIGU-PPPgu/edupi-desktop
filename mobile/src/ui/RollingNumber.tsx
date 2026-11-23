import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, StyleSheet, Text, View, type TextStyle } from 'react-native';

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
  const [offset] = useState(
    () => new RNAnimated.Value(digit === 0 ? 0 : -Math.max(0, digit - 1) * lineHeight),
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      RNAnimated.spring(offset, {
        toValue: -digit * lineHeight,
        useNativeDriver: true,
        tension: 120,
        friction: 16,
      }).start();
    }, delay);
    return () => clearTimeout(timer);
  }, [delay, digit, lineHeight, offset]);

  return (
    <View style={{ height: lineHeight, overflow: 'hidden' }}>
      <RNAnimated.View style={{ transform: [{ translateY: offset }] }}>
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
      </RNAnimated.View>
    </View>
  );
}

interface RollingNumberProps {
  value: number;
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
            delay={idx * 45}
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
