import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

interface SearchFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  style?: ViewStyle;
}

export function SearchField({
  value,
  onChangeText,
  placeholder = '搜索',
  style,
}: SearchFieldProps) {
  const { colors, isDark, radii, typography } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: focused ? colors.surface : colors.surfaceSoft,
          borderRadius: radii.md,
          borderColor: focused ? colors.accentBorder : isDark ? colors.separator : 'transparent',
          borderWidth: focused || isDark ? StyleSheet.hairlineWidth : 0,
        },
        style,
      ]}>
      <SymbolIcon
        name="magnifyingglass"
        size={15}
        color={focused ? colors.accent : colors.textDim}
        weight={focused ? 'semibold' : 'medium'}
      />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={colors.textDim}
        returnKeyType="search"
        clearButtonMode="never"
        autoCorrect={false}
        style={[
          typography.callout,
          styles.input,
          {
            color: colors.text,
          },
        ]}
      />
      {value.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="清除搜索"
          hitSlop={8}
          onPress={() => {
            triggerLightHaptic();
            onChangeText('');
          }}>
          <SymbolIcon name="xmark.circle.fill" size={16} color={colors.textDim} weight="regular" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    paddingVertical: 8,
  },
});
