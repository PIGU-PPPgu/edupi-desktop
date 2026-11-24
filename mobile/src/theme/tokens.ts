import { Platform } from 'react-native';

export type EduPiAppearancePreference = 'system' | 'light' | 'dark';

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
 * Editorial Light Palette:
 * Two calm neutrals (Cream #F3EEE3 + Ink #111111) + one deliberate accent (Burnt Orange #D9541E)
 * reserved strictly for primary actions, active focus bar, and urgent attention markers.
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
  separator: 'rgba(17, 17, 17, 0.09)',
  border: 'rgba(17, 17, 17, 0.13)',
  borderStrong: 'rgba(17, 17, 17, 0.25)',
  accent: '#D9541E',
  accentHover: '#BF4616',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(217, 84, 30, 0.11)',
  accentBorder: 'rgba(217, 84, 30, 0.28)',
  actionBg: '#D9541E',
  actionContrast: '#FFFFFF',
  brand: '#111111',
  brandContrast: '#F3EEE3',
  success: '#2E5240',
  successSoft: '#E5E2D6',
  warning: '#D9541E',
  warningSoft: 'rgba(217, 84, 30, 0.11)',
  danger: '#B42318',
  dangerSoft: 'rgba(180, 35, 24, 0.10)',
  purple: '#5A564E',
  purpleSoft: '#EAE3D5',
  glassTint: 'rgba(243, 238, 227, 0.90)',
  shadowColor: '#111111',
};

/**
 * Editorial Dark Palette:
 * Two calm neutrals (Charcoal #1E1E1C + Warm Sand #D8CBB3) + one deliberate accent (Electric Blue #2F6BFF)
 * reserved strictly for primary actions, active focus bar, and urgent attention markers.
 */
export const darkPalette: EduPiPalette = {
  canvas: '#1E1E1C',
  canvasPlain: '#1E1E1C',
  surface: '#262623',
  surfaceSoft: '#292926',
  surfaceElevated: '#30302C',
  text: '#D8CBB3',
  textMuted: '#9E9482',
  textDim: '#6F685B',
  textMeta: '#877F70',
  separator: 'rgba(216, 203, 179, 0.10)',
  border: 'rgba(216, 203, 179, 0.15)',
  borderStrong: 'rgba(216, 203, 179, 0.28)',
  accent: '#2F6BFF',
  accentHover: '#4A80FF',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(47, 107, 255, 0.16)',
  accentBorder: 'rgba(47, 107, 255, 0.36)',
  actionBg: '#2F6BFF',
  actionContrast: '#FFFFFF',
  brand: '#D8CBB3',
  brandContrast: '#1E1E1C',
  success: '#84B89B',
  successSoft: 'rgba(132, 184, 155, 0.14)',
  warning: '#2F6BFF',
  warningSoft: 'rgba(47, 107, 255, 0.16)',
  danger: '#F0756E',
  dangerSoft: 'rgba(240, 117, 110, 0.15)',
  purple: '#9E9482',
  purpleSoft: '#292926',
  glassTint: 'rgba(30, 30, 28, 0.90)',
  shadowColor: '#000000',
};

export const radii = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 14,
  xl: 18,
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
    letterSpacing: -0.5,
  },
  title1: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700' as const,
    letterSpacing: -0.35,
  },
  title2: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600' as const,
    letterSpacing: -0.25,
  },
  title3: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600' as const,
    letterSpacing: -0.15,
  },
  headline: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600' as const,
    letterSpacing: -0.1,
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
    fontWeight: '600' as const,
    letterSpacing: 0.2,
  },
} as const;

/**
 * Astryx-aligned three-band Motion Tokens + tactile spring physics.
 * Durations obey Reduce Motion (clamped <= 200ms in motionHooks.ts).
 */
export const motion = {
  pressScale: 0.975,
  rowPressScale: 0.988,
  durationFastMin: 130,
  durationFast: 175,
  durationFastMax: 230,
  durationMediumMin: 310,
  durationMedium: 410,
  durationMediumMax: 550,
  durationSlowMin: 730,
  durationSlow: 975,
  durationSlowMax: 1300,
  durationExit: 175,
  reduceMotionCap: 200,
  springSnappy: {
    damping: 24,
    stiffness: 360,
    mass: 0.85,
  },
  springGentle: {
    damping: 26,
    stiffness: 240,
    mass: 0.95,
  },
  fast: 175,
  surface: 220,
} as const;

/**
 * Monochrome editorial warm stone / charcoal tones for avatars (zero rainbow clutter).
 */
export const avatarTones = [
  { bgLight: '#E7E0D2', textLight: '#111111', bgDark: '#2C2B28', textDark: '#D8CBB3' },
  { bgLight: '#E1D9C9', textLight: '#292622', bgDark: '#32302B', textDark: '#E2D6C0' },
  { bgLight: '#EAE3D5', textLight: '#3D3932', bgDark: '#282825', textDark: '#C9BC9F' },
  { bgLight: '#DCD3C2', textLight: '#111111', bgDark: '#36332D', textDark: '#D8CBB3' },
] as const;
