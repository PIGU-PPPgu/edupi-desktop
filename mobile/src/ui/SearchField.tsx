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
  const { colors, radii, typography } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.surface,
          borderRadius: radii.pill,
          borderColor: focused ? colors.accent : colors.border,
          borderBottomColor: focused ? colors.accent : colors.cardLip,
        },
        style,
      ]}>
      <SymbolIcon
        name="magnifyingglass"
        size={16}
        color={focused ? colors.accent : colors.textDim}
        weight="bold"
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
          <SymbolIcon name="xmark.circle.fill" size={18} color={colors.textDim} weight="regular" />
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
    minHeight: 46,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  input: {
    flex: 1,
    paddingVertical: 10,
  },
});
