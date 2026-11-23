import { Platform } from 'react-native';

export type EduPiSkinPreference = 'obsidian' | 'parchment' | 'system';
export type ResolvedEduPiSkin = 'obsidian' | 'parchment';

export interface CandyTone {
  bg: string;
  soft: string;
  lip: string;
  border: string;
  fg: string;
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
  cardLip: string;
  accent: string;
  accentHover: string;
  accentLip: string;
  accentContrast: string;
  accentSoft: string;
  accentBorder: string;
  actionBg: string;
  actionLip: string;
  actionContrast: string;
  brand: string;
  brandOrbit: string;
  success: string;
  successSoft: string;
  successLip: string;
  warning: string;
  warningSoft: string;
  warningLip: string;
  danger: string;
  dangerSoft: string;
  dangerLip: string;
  mint: string;
  coral: string;
  honey: string;
  berry: string;
  sakura: string;
  bronze: string;
  teal: string;
  glassTint: string;
  shadowColor: string;
  candy: {
    sky: CandyTone;
    peach: CandyTone;
    honey: CandyTone;
    mint: CandyTone;
    berry: CandyTone;
    sakura: CandyTone;
  };
}

/**
 * Hermes Agent signature Obsidian & Antique Gold dark palette.
 */
export const obsidianPalette: EduPiPalette = {
  canvas: '#0D0F18',
  canvasPlain: '#10121D',
  surface: '#161926',
  surfaceSoft: '#1D2133',
  surfaceElevated: '#23283D',
  text: '#F7F0DF',
  textMuted: '#B0A690',
  textDim: '#746D5E',
  textMeta: '#8F8775',
  separator: 'rgba(214, 169, 92, 0.14)',
  border: 'rgba(214, 169, 92, 0.28)',
  borderStrong: 'rgba(242, 193, 78, 0.54)',
  cardLip: '#080910',
  accent: '#F2C14E',
  accentHover: '#FFD670',
  accentLip: '#B07F1E',
  accentContrast: '#15120A',
  accentSoft: 'rgba(242, 193, 78, 0.13)',
  accentBorder: 'rgba(242, 193, 78, 0.42)',
  actionBg: '#F2C14E',
  actionLip: '#A8781B',
  actionContrast: '#15120A',
  brand: '#F2C14E',
  brandOrbit: 'rgba(45, 212, 191, 0.28)',
  success: '#2DD4BF',
  successSoft: 'rgba(45, 212, 191, 0.13)',
  successLip: '#158A7B',
  warning: '#F59E42',
  warningSoft: 'rgba(245, 158, 66, 0.14)',
  warningLip: '#B36619',
  danger: '#F06868',
  dangerSoft: 'rgba(240, 104, 104, 0.15)',
  dangerLip: '#A83232',
  mint: '#2DD4BF',
  coral: '#F59E42',
  honey: '#F2C14E',
  berry: '#A78BFA',
  sakura: '#E883A8',
  bronze: '#B8893A',
  teal: '#2DD4BF',
  glassTint: 'rgba(13, 15, 24, 0.86)',
  shadowColor: '#04050A',
  candy: {
    sky: {
      bg: '#2DD4BF',
      soft: 'rgba(45, 212, 191, 0.11)',
      lip: '#0A1A1D',
      border: 'rgba(45, 212, 191, 0.34)',
      fg: '#5EEAD4',
    },
    peach: {
      bg: '#F59E42',
      soft: 'rgba(245, 158, 66, 0.12)',
      lip: '#1F150C',
      border: 'rgba(245, 158, 66, 0.36)',
      fg: '#FBBF77',
    },
    honey: {
      bg: '#F2C14E',
      soft: 'rgba(242, 193, 78, 0.12)',
      lip: '#1D170B',
      border: 'rgba(242, 193, 78, 0.38)',
      fg: '#F6D072',
    },
    mint: {
      bg: '#2DD4BF',
      soft: 'rgba(45, 212, 191, 0.11)',
      lip: '#0B1A19',
      border: 'rgba(45, 212, 191, 0.34)',
      fg: '#5EEAD4',
    },
    berry: {
      bg: '#A78BFA',
      soft: 'rgba(167, 139, 250, 0.12)',
      lip: '#171226',
      border: 'rgba(167, 139, 250, 0.34)',
      fg: '#C4B5FD',
    },
    sakura: {
      bg: '#E883A8',
      soft: 'rgba(232, 131, 168, 0.12)',
      lip: '#21111B',
      border: 'rgba(232, 131, 168, 0.34)',
      fg: '#F3A8C4',
    },
  },
};

/**
 * Hermes companion Warm Parchment & Burnished Bronze light palette.
 */
export const parchmentPalette: EduPiPalette = {
  canvas: '#F5EFE2',
  canvasPlain: '#FAF5EA',
  surface: '#FDFBF5',
  surfaceSoft: '#EFE7D6',
  surfaceElevated: '#FFFFFF',
  text: '#1C1915',
  textMuted: '#635B4C',
  textDim: '#918775',
  textMeta: '#7A7160',
  separator: 'rgba(155, 118, 56, 0.18)',
  border: 'rgba(166, 124, 55, 0.30)',
  borderStrong: 'rgba(166, 124, 55, 0.56)',
  cardLip: '#DFD2B8',
  accent: '#B8811E',
  accentHover: '#9A6912',
  accentLip: '#82570D',
  accentContrast: '#FFFBF2',
  accentSoft: 'rgba(184, 129, 30, 0.12)',
  accentBorder: 'rgba(184, 129, 30, 0.36)',
  actionBg: '#1D1B18',
  actionLip: '#090806',
  actionContrast: '#F7E7B8',
  brand: '#B8811E',
  brandOrbit: 'rgba(15, 140, 122, 0.22)',
  success: '#0F8C7A',
  successSoft: 'rgba(15, 140, 122, 0.11)',
  successLip: '#0A6154',
  warning: '#C86A22',
  warningSoft: 'rgba(200, 106, 34, 0.12)',
  warningLip: '#944C14',
  danger: '#C83E3E',
  dangerSoft: 'rgba(200, 62, 62, 0.11)',
  dangerLip: '#912525',
  mint: '#0F8C7A',
  coral: '#C86A22',
  honey: '#B8811E',
  berry: '#6D52B8',
  sakura: '#B54873',
  bronze: '#A67C37',
  teal: '#0F8C7A',
  glassTint: 'rgba(245, 239, 226, 0.88)',
  shadowColor: '#4A3C28',
  candy: {
    sky: {
      bg: '#0F8C7A',
      soft: '#E7F5F2',
      lip: '#B8DFD8',
      border: '#C2E4DE',
      fg: '#0B6F61',
    },
    peach: {
      bg: '#C86A22',
      soft: '#FBF0E4',
      lip: '#E8CBB0',
      border: '#EDD4BC',
      fg: '#A15116',
    },
    honey: {
      bg: '#B8811E',
      soft: '#FAF2DF',
      lip: '#E5CFA2',
      border: '#EBD9B2',
      fg: '#8C6010',
    },
    mint: {
      bg: '#0F8C7A',
      soft: '#E7F5F2',
      lip: '#B8DFD8',
      border: '#C2E4DE',
      fg: '#0B6F61',
    },
    berry: {
      bg: '#6D52B8',
      soft: '#F1ECFA',
      lip: '#D2C5EB',
      border: '#DDD3F0',
      fg: '#553D99',
    },
    sakura: {
      bg: '#B54873',
      soft: '#FAEBF1',
      lip: '#E8C1D1',
      border: '#EED0DC',
      fg: '#913358',
    },
  },
};

export const lightPalette = parchmentPalette;
export const darkPalette = obsidianPalette;

export const radii = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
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
  rounded: Platform.select({ ios: 'System', default: 'System' }),
  serif: Platform.select({ ios: 'Georgia', default: 'serif' }),
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};

export const typography = {
  largeTitle: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700' as const,
    letterSpacing: -0.4,
  },
  title1: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
  },
  title2: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700' as const,
    letterSpacing: -0.2,
  },
  title3: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '700' as const,
    letterSpacing: -0.1,
  },
  headline: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.05,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500' as const,
  },
  callout: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500' as const,
  },
  subheadline: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500' as const,
  },
  footnote: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500' as const,
  },
  caption1: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600' as const,
  },
  caption2: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700' as const,
    letterSpacing: 0.5,
  },
} as const;

export const motion = {
  pressScale: 0.97,
  rowPressScale: 0.985,
  springSnappy: {
    damping: 20,
    stiffness: 380,
    mass: 0.78,
  },
  springBouncy: {
    damping: 14,
    stiffness: 320,
    mass: 0.72,
  },
  springJelly: {
    damping: 12,
    stiffness: 250,
    mass: 0.68,
  },
  springGentle: {
    damping: 24,
    stiffness: 220,
    mass: 0.92,
  },
  fast: 140,
  surface: 260,
} as const;

/**
 * 8 Hermes Petdex retro-pixel emblem palettes for student avatars.
 */
export const avatarTones = [
  {
    bgDark: '#1C2033',
    borderDark: 'rgba(242, 193, 78, 0.45)',
    primary: '#F2C14E',
    secondary: '#2DD4BF',
    bgLight: '#FAF2DF',
    borderLight: 'rgba(184, 129, 30, 0.42)',
    textDark: '#F7D77E',
    textLight: '#8C6010',
    sprite: 'owl',
  },
  {
    bgDark: '#15252A',
    borderDark: 'rgba(45, 212, 191, 0.45)',
    primary: '#2DD4BF',
    secondary: '#F2C14E',
    bgLight: '#E7F5F2',
    borderLight: 'rgba(15, 140, 122, 0.42)',
    textDark: '#5EEAD4',
    textLight: '#0B6F61',
    sprite: 'fox',
  },
  {
    bgDark: '#261D19',
    borderDark: 'rgba(245, 158, 66, 0.45)',
    primary: '#F59E42',
    secondary: '#FFF0C2',
    bgLight: '#FBF0E4',
    borderLight: 'rgba(200, 106, 34, 0.42)',
    textDark: '#FBBF77',
    textLight: '#A15116',
    sprite: 'cat',
  },
  {
    bgDark: '#1E1A30',
    borderDark: 'rgba(167, 139, 250, 0.45)',
    primary: '#A78BFA',
    secondary: '#F2C14E',
    bgLight: '#F1ECFA',
    borderLight: 'rgba(109, 82, 184, 0.42)',
    textDark: '#C4B5FD',
    textLight: '#553D99',
    sprite: 'dragon',
  },
  {
    bgDark: '#172322',
    borderDark: 'rgba(52, 211, 153, 0.45)',
    primary: '#34D399',
    secondary: '#F6D072',
    bgLight: '#E8F6EF',
    borderLight: 'rgba(16, 132, 92, 0.42)',
    textDark: '#6EE7B7',
    textLight: '#0F7452',
    sprite: 'bot',
  },
  {
    bgDark: '#261822',
    borderDark: 'rgba(232, 131, 168, 0.45)',
    primary: '#E883A8',
    secondary: '#F2C14E',
    bgLight: '#FAEBF1',
    borderLight: 'rgba(181, 72, 115, 0.42)',
    textDark: '#F3A8C4',
    textLight: '#913358',
    sprite: 'star',
  },
  {
    bgDark: '#192134',
    borderDark: 'rgba(96, 165, 250, 0.45)',
    primary: '#60A5FA',
    secondary: '#2DD4BF',
    bgLight: '#EAF1FC',
    borderLight: 'rgba(45, 98, 189, 0.42)',
    textDark: '#93C5FD',
    textLight: '#2857A8',
    sprite: 'crystal',
  },
  {
    bgDark: '#252116',
    borderDark: 'rgba(234, 179, 8, 0.45)',
    primary: '#EAB308',
    secondary: '#F59E42',
    bgLight: '#FAF5DF',
    borderLight: 'rgba(161, 120, 12, 0.42)',
    textDark: '#FDE047',
    textLight: '#876308',
    sprite: 'crown',
  },
] as const;
