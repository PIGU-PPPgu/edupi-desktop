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
 * Notion-inspired warm neutral light palette.
 */
export const lightPalette: EduPiPalette = {
  canvas: '#F7F6F3',
  canvasPlain: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceSoft: '#F1F0EC',
  surfaceElevated: '#FFFFFF',
  text: '#37352F',
  textMuted: '#6B6A66',
  textDim: '#9B9A97',
  textMeta: '#787774',
  separator: 'rgba(55, 53, 47, 0.08)',
  border: 'rgba(55, 53, 47, 0.11)',
  borderStrong: 'rgba(55, 53, 47, 0.19)',
  accent: '#2383E2',
  accentHover: '#1B6EC2',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(35, 131, 226, 0.09)',
  accentBorder: 'rgba(35, 131, 226, 0.22)',
  actionBg: '#2F2E2B',
  actionContrast: '#FFFFFF',
  brand: '#263B3F',
  success: '#2D6A4F',
  successSoft: '#EDF3EC',
  warning: '#9A6700',
  warningSoft: '#FBF3DB',
  danger: '#C43B3B',
  dangerSoft: '#FDEBEC',
  purple: '#6940A5',
  purpleSoft: '#F4F0F7',
  glassTint: 'rgba(247, 246, 243, 0.86)',
  shadowColor: '#2F2E2B',
};

/**
 * Notion-inspired warm charcoal dark palette.
 */
export const darkPalette: EduPiPalette = {
  canvas: '#191919',
  canvasPlain: '#191919',
  surface: '#202020',
  surfaceSoft: '#262626',
  surfaceElevated: '#2B2B2B',
  text: '#E6E6E3',
  textMuted: '#9B9B98',
  textDim: '#6B6B68',
  textMeta: '#858582',
  separator: 'rgba(255, 255, 255, 0.07)',
  border: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.16)',
  accent: '#529CCA',
  accentHover: '#6EB2DC',
  accentContrast: '#14191F',
  accentSoft: 'rgba(82, 156, 202, 0.15)',
  accentBorder: 'rgba(82, 156, 202, 0.30)',
  actionBg: '#EFEFED',
  actionContrast: '#191919',
  brand: '#2E474C',
  success: '#6EC4B4',
  successSoft: 'rgba(77, 171, 154, 0.15)',
  warning: '#E5A95E',
  warningSoft: 'rgba(255, 163, 68, 0.15)',
  danger: '#EB7D75',
  dangerSoft: 'rgba(255, 115, 105, 0.15)',
  purple: '#B592E8',
  purpleSoft: 'rgba(154, 109, 215, 0.15)',
  glassTint: 'rgba(25, 25, 25, 0.86)',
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

export const motion = {
  pressScale: 0.98,
  rowPressScale: 0.988,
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
  fast: 150,
  surface: 220,
} as const;

/**
 * Restrained Notion-style soft pastel washes for minimalist student avatars.
 */
export const avatarTones = [
  { bgLight: '#ECEAE4', textLight: '#5A5852', bgDark: '#2C2C2A', textDark: '#C4C3BE' },
  { bgLight: '#E7F0F7', textLight: '#285F8F', bgDark: '#202E3B', textDark: '#82B9E0' },
  { bgLight: '#E9F2EC', textLight: '#2B6249', bgDark: '#1F3029', textDark: '#78C2A4' },
  { bgLight: '#F6F0DF', textLight: '#855E12', bgDark: '#332C1D', textDark: '#DFB262' },
  { bgLight: '#F3ECF6', textLight: '#654096', bgDark: '#2D2436', textDark: '#BA98E6' },
  { bgLight: '#F8ECEC', textLight: '#9C3D3D', bgDark: '#362323', textDark: '#E38A8A' },
] as const;
