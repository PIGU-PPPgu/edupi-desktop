import { Platform } from 'react-native';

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
  brandOrbit: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  mint: string;
  coral: string;
  glassTint: string;
  shadowColor: string;
}

export const lightPalette: EduPiPalette = {
  canvas: '#F5F6F8',
  canvasPlain: '#FCFCFD',
  surface: '#FFFFFF',
  surfaceSoft: '#F1F3F7',
  surfaceElevated: '#FFFFFF',
  text: '#242735',
  textMuted: '#676E7E',
  textDim: '#7E8594',
  textMeta: '#777E8E',
  separator: '#E9ECF2',
  border: '#E4E7ED',
  borderStrong: '#D2D8E3',
  accent: '#3F6EE8',
  accentHover: '#315FCF',
  accentContrast: '#FFFFFF',
  accentSoft: 'rgba(63, 110, 232, 0.10)',
  accentBorder: 'rgba(63, 110, 232, 0.28)',
  actionBg: '#25283B',
  actionContrast: '#FFFFFF',
  brand: '#5E85BB',
  brandOrbit: '#D9F3F4',
  success: '#177A55',
  successSoft: '#EAF6F0',
  warning: '#A76308',
  warningSoft: '#FFF3DF',
  danger: '#D92D20',
  dangerSoft: '#FFEDF0',
  mint: '#C5EABD',
  coral: '#EE8892',
  glassTint: 'rgba(252, 252, 253, 0.78)',
  shadowColor: '#0F172A',
};

export const darkPalette: EduPiPalette = {
  canvas: '#11151E',
  canvasPlain: '#141821',
  surface: '#1C2230',
  surfaceSoft: '#171C27',
  surfaceElevated: '#252C3D',
  text: '#F5F5F7',
  textMuted: 'rgba(235, 235, 245, 0.68)',
  textDim: 'rgba(235, 235, 245, 0.42)',
  textMeta: 'rgba(235, 235, 245, 0.48)',
  separator: 'rgba(235, 235, 245, 0.10)',
  border: 'rgba(235, 235, 245, 0.15)',
  borderStrong: 'rgba(235, 235, 245, 0.24)',
  accent: '#7DA7FF',
  accentHover: '#A9C4FF',
  accentContrast: '#10234E',
  accentSoft: 'rgba(125, 167, 255, 0.16)',
  accentBorder: 'rgba(125, 167, 255, 0.36)',
  actionBg: '#E6EAF5',
  actionContrast: '#1B2030',
  brand: '#45658D',
  brandOrbit: '#A7DCDF',
  success: '#30D158',
  successSoft: 'rgba(48, 209, 88, 0.16)',
  warning: '#EFB35F',
  warningSoft: 'rgba(239, 179, 95, 0.16)',
  danger: '#FF6961',
  dangerSoft: 'rgba(255, 105, 97, 0.16)',
  mint: '#2B5342',
  coral: '#8D3D48',
  glassTint: 'rgba(20, 24, 33, 0.78)',
  shadowColor: '#000000',
};

export const radii = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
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
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700' as const,
    letterSpacing: -0.5,
  },
  title1: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    letterSpacing: -0.35,
  },
  title2: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600' as const,
    letterSpacing: -0.25,
  },
  title3: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '600' as const,
    letterSpacing: -0.15,
  },
  headline: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600' as const,
    letterSpacing: -0.1,
  },
  body: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '400' as const,
    letterSpacing: -0.1,
  },
  callout: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '400' as const,
  },
  subheadline: {
    fontSize: 15,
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
  pressScale: 0.975,
  rowPressScale: 0.985,
  springSnappy: {
    damping: 22,
    stiffness: 320,
    mass: 0.85,
  },
  springGentle: {
    damping: 26,
    stiffness: 220,
    mass: 1,
  },
  fast: 160,
  surface: 260,
} as const;

export const avatarTones = [
  { bgLight: '#E8EFFC', textLight: '#3559B5', bgDark: '#243554', textDark: '#95B7FF' },
  { bgLight: '#E6F5EE', textLight: '#177A55', bgDark: '#1E3C31', textDark: '#69C69B' },
  { bgLight: '#F3ECF9', textLight: '#6A42A8', bgDark: '#33284A', textDark: '#C2A3F5' },
  { bgLight: '#FFF2DC', textLight: '#9C5B08', bgDark: '#443520', textDark: '#EFB35F' },
  { bgLight: '#FCEBEF', textLight: '#A8384A', bgDark: '#46262E', textDark: '#F29CA8' },
  { bgLight: '#E5F4F6', textLight: '#196C7E', bgDark: '#1F3B42', textDark: '#7AD0E0' },
] as const;
