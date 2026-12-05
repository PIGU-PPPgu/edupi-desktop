import { Platform } from 'react-native';

export type EduPiAppearancePreference = 'system' | 'light' | 'dark';

export type EduPiAccentPreset =
  | 'default'
  | 'terracotta'
  | 'ocean'
  | 'forest'
  | 'amber'
  | 'plum'
  | 'rose';

export interface EduPiAccentOption {
  id: EduPiAccentPreset;
  label: string;
  swatchLight: string;
  swatchDark: string;
  light: {
    accent: string;
    accentHover: string;
    accentContrast: string;
    accentSoft: string;
    accentBorder: string;
  };
  dark: {
    accent: string;
    accentHover: string;
    accentContrast: string;
    accentSoft: string;
    accentBorder: string;
  };
}

export const ACCENT_PRESET_OPTIONS: readonly EduPiAccentOption[] = [
  {
    id: 'default',
    label: '默认',
    swatchLight: '#D9541E',
    swatchDark: '#2F6BFF',
    light: {
      accent: '#D9541E',
      accentHover: '#BF4616',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(217, 84, 30, 0.10)',
      accentBorder: 'rgba(217, 84, 30, 0.26)',
    },
    dark: {
      accent: '#2F6BFF',
      accentHover: '#4A80FF',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(47, 107, 255, 0.15)',
      accentBorder: 'rgba(47, 107, 255, 0.34)',
    },
  },
  {
    id: 'terracotta',
    label: '陶土橙',
    swatchLight: '#D9541E',
    swatchDark: '#F07340',
    light: {
      accent: '#D9541E',
      accentHover: '#BF4616',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(217, 84, 30, 0.10)',
      accentBorder: 'rgba(217, 84, 30, 0.28)',
    },
    dark: {
      accent: '#F07340',
      accentHover: '#FF8A5B',
      accentContrast: '#141413',
      accentSoft: 'rgba(240, 115, 64, 0.16)',
      accentBorder: 'rgba(240, 115, 64, 0.36)',
    },
  },
  {
    id: 'ocean',
    label: '海洋蓝',
    swatchLight: '#1D63ED',
    swatchDark: '#4A8BFF',
    light: {
      accent: '#1D63ED',
      accentHover: '#154FC4',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(29, 99, 237, 0.10)',
      accentBorder: 'rgba(29, 99, 237, 0.26)',
    },
    dark: {
      accent: '#4A8BFF',
      accentHover: '#6AA0FF',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(74, 139, 255, 0.16)',
      accentBorder: 'rgba(74, 139, 255, 0.36)',
    },
  },
  {
    id: 'forest',
    label: '松林绿',
    swatchLight: '#2E6F4E',
    swatchDark: '#52B788',
    light: {
      accent: '#2E6F4E',
      accentHover: '#23583D',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(46, 111, 78, 0.11)',
      accentBorder: 'rgba(46, 111, 78, 0.28)',
    },
    dark: {
      accent: '#52B788',
      accentHover: '#6EC89E',
      accentContrast: '#141413',
      accentSoft: 'rgba(82, 183, 136, 0.16)',
      accentBorder: 'rgba(82, 183, 136, 0.36)',
    },
  },
  {
    id: 'amber',
    label: '琥珀金',
    swatchLight: '#B45309',
    swatchDark: '#E5A93C',
    light: {
      accent: '#B45309',
      accentHover: '#92400E',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(180, 83, 9, 0.11)',
      accentBorder: 'rgba(180, 83, 9, 0.28)',
    },
    dark: {
      accent: '#E5A93C',
      accentHover: '#F0BE62',
      accentContrast: '#141413',
      accentSoft: 'rgba(229, 169, 60, 0.16)',
      accentBorder: 'rgba(229, 169, 60, 0.36)',
    },
  },
  {
    id: 'plum',
    label: '丁香紫',
    swatchLight: '#7C3AED',
    swatchDark: '#A78BFA',
    light: {
      accent: '#7C3AED',
      accentHover: '#6D28D9',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(124, 58, 237, 0.10)',
      accentBorder: 'rgba(124, 58, 237, 0.28)',
    },
    dark: {
      accent: '#A78BFA',
      accentHover: '#C4B5FD',
      accentContrast: '#141413',
      accentSoft: 'rgba(167, 139, 250, 0.16)',
      accentBorder: 'rgba(167, 139, 250, 0.36)',
    },
  },
  {
    id: 'rose',
    label: '蔷薇红',
    swatchLight: '#C8325B',
    swatchDark: '#F472B6',
    light: {
      accent: '#C8325B',
      accentHover: '#A82448',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(200, 50, 91, 0.10)',
      accentBorder: 'rgba(200, 50, 91, 0.28)',
    },
    dark: {
      accent: '#F472B6',
      accentHover: '#F9A8D4',
      accentContrast: '#141413',
      accentSoft: 'rgba(244, 114, 182, 0.16)',
      accentBorder: 'rgba(244, 114, 182, 0.36)',
    },
  },
];

export function isValidAccentPreset(raw: unknown): raw is EduPiAccentPreset {
  return (
    typeof raw === 'string' &&
    ACCENT_PRESET_OPTIONS.some((opt) => opt.id === raw)
  );
}

export function resolvePaletteWithAccent(
  base: EduPiPalette,
  isDark: boolean,
  accentPreset: EduPiAccentPreset,
): EduPiPalette {
  if (accentPreset === 'default') return base;
  const opt = ACCENT_PRESET_OPTIONS.find((item) => item.id === accentPreset);
  if (!opt) return base;
  const tint = isDark ? opt.dark : opt.light;
  return {
    ...base,
    ...tint,
  };
}

export interface SemanticTone {
  bg: string;
  fg: string;
  border: string;
}

export interface EduPiPalette {
  canvas: string;
  canvasPlain: string;
  surface: string;
  surfaceSoft: string;
  surfaceElevated: string;
  text: string;
  textMuted: string;
  textDim: string;
  textMeta: string;
  separator: string;
  border: string;
  borderStrong: string;
  accent: string;
  accentHover: string;
  accentContrast: string;
  accentSoft: string;
  accentBorder: string;
  actionBg: string;
  actionContrast: string;
  brand: string;
  brandContrast: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  purple: string;
  purpleSoft: string;
  glassTint: string;
  shadowColor: string;
}

/**
 * Editorial Light Palette (Warm Oak & Paper Desk):
 * 92% serene Warm Paper (#F3EEE3) + Ink (#111111); one focal Terracotta (#D9541E)
 * reserved strictly for the single primary beacon or urgent state per screen.
 */
export const lightPalette: EduPiPalette = {
  canvas: '#F3EEE3',
  canvasPlain: '#F3EEE3',
  surface: '#FAF7F0',
  surfaceSoft: '#EAE3D5',
  surfaceElevated: '#FCF9F4',
  text: '#111111',
  textMuted: '#5A564E',
  textDim: '#8C867A',
  textMeta: '#6E6960',
  separator: 'rgba(17, 17, 17, 0.08)',
  border: 'rgba(17, 17, 17, 0.12)',
  borderStrong: 'rgba(17, 17, 17, 0.24)',
  accent: '#D9541E',
  accentHover: '#BF4616',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(217, 84, 30, 0.10)',
  accentBorder: 'rgba(217, 84, 30, 0.26)',
  // Primary buttons use calm editorial Ink; reserve variant="accent" for the single focal CTA
  actionBg: '#111111',
  actionContrast: '#FAF7F0',
  brand: '#111111',
  brandContrast: '#F3EEE3',
  success: '#2E5240',
  successSoft: 'rgba(46, 82, 64, 0.11)',
  warning: '#B45309',
  warningSoft: 'rgba(180, 83, 9, 0.11)',
  danger: '#B42318',
  dangerSoft: 'rgba(180, 35, 24, 0.10)',
  purple: '#5A564E',
  purpleSoft: '#EAE3D5',
  glassTint: 'rgba(243, 238, 227, 0.80)',
  shadowColor: '#111111',
};

/**
 * Editorial Dark Palette (Calm Deep Charcoal):
 * True deep charcoal (#141413) with crisp 3-step surface elevation (#1C1C1A -> #252522 -> #2D2D29),
 * Warm Sand ink (#D8CBB3), editorial Amber warning (#E5A93C), and Electric Blue (#2F6BFF) focal accent.
 */
export const darkPalette: EduPiPalette = {
  canvas: '#141413',
  canvasPlain: '#141413',
  surface: '#1C1C1A',
  surfaceSoft: '#252522',
  surfaceElevated: '#2D2D29',
  text: '#E0D5C0',
  textMuted: '#A19785',
  textDim: '#736C5F',
  textMeta: '#8B8374',
  separator: 'rgba(224, 213, 192, 0.09)',
  border: 'rgba(224, 213, 192, 0.14)',
  borderStrong: 'rgba(224, 213, 192, 0.26)',
  accent: '#2F6BFF',
  accentHover: '#4A80FF',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(47, 107, 255, 0.15)',
  accentBorder: 'rgba(47, 107, 255, 0.34)',
  actionBg: '#E0D5C0',
  actionContrast: '#141413',
  brand: '#E0D5C0',
  brandContrast: '#141413',
  success: '#7EB896',
  successSoft: 'rgba(126, 184, 150, 0.14)',
  warning: '#E5A93C',
  warningSoft: 'rgba(229, 169, 60, 0.14)',
  danger: '#F0756E',
  dangerSoft: 'rgba(240, 117, 110, 0.14)',
  purple: '#A19785',
  purpleSoft: '#252522',
  glassTint: 'rgba(20, 20, 19, 0.80)',
  shadowColor: '#000000',
};

// Strict 4px radius scale matching nested radius math (outer = inner + padding)
export const radii = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const fontFamilies = {
  sans: Platform.select({ ios: 'System', default: 'System' }),
  serif: Platform.select({ ios: 'Georgia', default: 'serif' }),
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};

export const typography = {
  largeTitle: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700' as const,
    letterSpacing: -0.35,
  },
  title1: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700' as const,
    letterSpacing: -0.2,
  },
  title2: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600' as const,
    letterSpacing: 0,
  },
  title3: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600' as const,
    letterSpacing: 0,
  },
  headline: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600' as const,
    letterSpacing: 0,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
  },
  callout: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '400' as const,
  },
  subheadline: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400' as const,
  },
  footnote: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400' as const,
  },
  caption1: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500' as const,
  },
  caption2: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500' as const,
    letterSpacing: 0.15,
  },
} as const;

/**
 * Unified Apple-craft Spring Physics & Three-Band Motion Tokens.
 * All native springs strictly run with `useNativeDriver: true` (zero Reanimated).
 */
export const SPRING_CONFIGS = {
  // Critically damped press-in: taut, zero wobble
  pressIn: { stiffness: 500, damping: 38, mass: 0.7, useNativeDriver: true },
  // Crisp Apple rebound on press-out
  pressOut: { stiffness: 380, damping: 26, mass: 0.8, useNativeDriver: true },
  // SegmentedControl thumb, Tab indicator, Toast, Capsule entrance
  snappy: { stiffness: 360, damping: 26, mass: 0.85, useNativeDriver: true },
  // Launch wordmark, Login π handoff, FloatingAiBot edge snap, RollingNumber
  gentle: { stiffness: 250, damping: 26, mass: 0.95, useNativeDriver: true },
} as const;

export const motion = {
  pressScale: 0.975,
  rowPressScale: 0.988,
  durationFastMin: 130,
  durationFast: 175,
  durationFastMax: 230,
  durationMediumMin: 280,
  durationMedium: 360,
  durationMediumMax: 480,
  durationSlowMin: 680,
  durationSlow: 920,
  durationSlowMax: 1200,
  durationExit: 170,
  reduceMotionCap: 180,
  springSnappy: {
    damping: 26,
    stiffness: 360,
    mass: 0.85,
  },
  springGentle: {
    damping: 26,
    stiffness: 250,
    mass: 0.95,
  },
  fast: 175,
  surface: 220,
} as const;

/**
 * Monochrome editorial warm stone / charcoal tones for avatars (zero rainbow clutter).
 */
export const avatarTones = [
  { bgLight: '#E7E0D2', textLight: '#111111', bgDark: '#2A2926', textDark: '#E0D5C0' },
  { bgLight: '#E1D9C9', textLight: '#292622', bgDark: '#302E29', textDark: '#E6DBC6' },
  { bgLight: '#EAE3D5', textLight: '#3D3932', bgDark: '#252522', textDark: '#CFC3A9' },
  { bgLight: '#DCD3C2', textLight: '#111111', bgDark: '#35322C', textDark: '#E0D5C0' },
] as const;
