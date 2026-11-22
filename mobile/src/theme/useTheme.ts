import { useColorScheme } from 'react-native';

import {
  darkPalette,
  fontFamilies,
  lightPalette,
  motion,
  radii,
  spacing,
  typography,
} from './tokens';

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const isDark = scheme === 'dark';
  const colors = isDark ? darkPalette : lightPalette;

  return {
    scheme,
    isDark,
    colors,
    radii,
    spacing,
    typography,
    fonts: fontFamilies,
    motion,
  };
}

export type EduPiTheme = ReturnType<typeof useTheme>;
