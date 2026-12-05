import { SymbolView, type SFSymbol, type SymbolWeight } from 'expo-symbols';
import React from 'react';
import { Text } from 'react-native';

interface SymbolIconProps {
  name: SFSymbol;
  size?: number;
  color: string;
  weight?: SymbolWeight;
  fallbackText?: string;
}

export function SymbolIcon({
  name,
  size = 18,
  color,
  weight = 'medium',
  fallbackText = '•',
}: SymbolIconProps) {
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color}
      weight={weight}
      fallback={<Text style={{ color, fontSize: size * 0.85 }}>{fallbackText}</Text>}
    />
  );
}
