import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { avatarTones, useTheme } from '@/theme';

interface AvatarProps {
  name: string;
  seed?: string;
  size?: number;
  shape?: 'circle' | 'rounded';
  ringColor?: string;
  style?: ViewStyle;
}

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function formatInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const hasCjk = /[\u4e00-\u9fff]/.test(trimmed);
  if (hasCjk) {
    return trimmed.length >= 3 ? trimmed.slice(-2) : trimmed.slice(0, 2);
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function Avatar({ name, seed, size = 40, shape = 'rounded', ringColor, style }: AvatarProps) {
  const { isDark } = useTheme();
  const tone = avatarTones[hashSeed(seed || name) % avatarTones.length];
  const bg = isDark ? tone.bgDark : tone.bgLight;
  const fg = isDark ? tone.textDark : tone.textLight;
  const initials = formatInitials(name);
  const fontSize = initials.length >= 2 ? Math.round(size * 0.34) : Math.round(size * 0.42);
  const borderRadius = shape === 'circle' ? size / 2 : Math.round(size * 0.24);

  return (
    <View
      accessible={false}
      style={[
        styles.root,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor: bg,
          ...(ringColor ? { borderWidth: 1.5, borderColor: ringColor } : undefined),
        },
        style,
      ]}>
      <Text
        allowFontScaling={false}
        style={[
          styles.label,
          {
            color: fg,
            fontSize,
          },
        ]}>
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  label: {
    fontWeight: '600',
    letterSpacing: -0.2,
  },
});
