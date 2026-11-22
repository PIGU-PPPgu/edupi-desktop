import { Platform } from 'react-native';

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

export const lightPalette: EduPiPalette = {
  canvas: '#FFFBF4',
  canvasPlain: '#FFFDF9',
  surface: '#FFFFFF',
  surfaceSoft: '#F8F1E7',
  surfaceElevated: '#FFFFFF',
  text: '#23203A',
  textMuted: '#6A6582',
  textDim: '#9A94B0',
  textMeta: '#857F9C',
  separator: '#F1E8DC',
  border: '#ECE1D3',
  borderStrong: '#DFD1BE',
  cardLip: '#E5D8C5',
  accent: '#4B7BFF',
  accentHover: '#3868EE',
  accentLip: '#2C56D6',
  accentContrast: '#FFFFFF',
  accentSoft: '#EAF1FF',
  accentBorder: '#C7DAFF',
  actionBg: '#4B7BFF',
  actionLip: '#2C56D6',
  actionContrast: '#FFFFFF',
  brand: '#4B7BFF',
  brandOrbit: '#CFE4FF',
  success: '#17A974',
  successSoft: '#E4F9F0',
  successLip: '#0F8258',
  warning: '#E68A00',
  warningSoft: '#FFF4DA',
  warningLip: '#C07200',
  danger: '#EE4D65',
  dangerSoft: '#FFECEF',
  dangerLip: '#C73249',
  mint: '#22C58B',
  coral: '#FF785A',
  honey: '#FFB020',
  berry: '#8C5CFF',
  sakura: '#FF6B9E',
  glassTint: 'rgba(255, 251, 244, 0.84)',
  shadowColor: '#5B4938',
  candy: {
    sky: {
      bg: '#4B7BFF',
      soft: '#EAF2FF',
      lip: '#C8DCFF',
      border: '#D5E4FF',
      fg: '#2B5CE0',
    },
    peach: {
      bg: '#FF785A',
      soft: '#FFF0EA',
      lip: '#FFD1BF',
      border: '#FFDCD0',
      fg: '#D94F30',
    },
    honey: {
      bg: '#FFA91F',
      soft: '#FFF6DD',
      lip: '#FFE09B',
      border: '#FFE8B3',
      fg: '#BD7200',
    },
    mint: {
      bg: '#1EC28B',
      soft: '#E5FAF2',
      lip: '#B8EED8',
      border: '#C8F3E2',
      fg: '#0E8B60',
    },
    berry: {
      bg: '#8C5CFF',
      soft: '#F2ECFF',
      lip: '#D7C4FF',
      border: '#E1D2FF',
      fg: '#6A3CE0',
    },
    sakura: {
      bg: '#FF6B9E',
      soft: '#FFEDF4',
      lip: '#FFC4DA',
      border: '#FFD3E3',
      fg: '#D43F75',
    },
  },
};

export const darkPalette: EduPiPalette = {
  canvas: '#151428',
  canvasPlain: '#18162D',
  surface: '#211F3B',
  surfaceSoft: '#2A2749',
  surfaceElevated: '#2D2A52',
  text: '#F7F5FF',
  textMuted: '#B3ADD0',
  textDim: '#7F79A3',
  textMeta: '#958FB8',
  separator: 'rgba(220, 212, 255, 0.11)',
  border: 'rgba(220, 212, 255, 0.16)',
  borderStrong: 'rgba(220, 212, 255, 0.28)',
  cardLip: '#121024',
  accent: '#6F9BFF',
  accentHover: '#8FB2FF',
  accentLip: '#3E65CC',
  accentContrast: '#0F1633',
  accentSoft: 'rgba(111, 155, 255, 0.18)',
  accentBorder: 'rgba(111, 155, 255, 0.36)',
  actionBg: '#6F9BFF',
  actionLip: '#426CD4',
  actionContrast: '#0E1530',
  brand: '#6F9BFF',
  brandOrbit: '#344675',
  success: '#34D99B',
  successSoft: 'rgba(52, 217, 155, 0.16)',
  successLip: '#1B8F63',
  warning: '#FFC04D',
  warningSoft: 'rgba(255, 192, 77, 0.17)',
  warningLip: '#B87C14',
  danger: '#FF7085',
  dangerSoft: 'rgba(255, 112, 133, 0.18)',
  dangerLip: '#B83449',
  mint: '#34D99B',
  coral: '#FF8A6E',
  honey: '#FFC24A',
  berry: '#A782FF',
  sakura: '#FF85B0',
  glassTint: 'rgba(21, 20, 40, 0.82)',
  shadowColor: '#070612',
  candy: {
    sky: {
      bg: '#6F9BFF',
      soft: 'rgba(111, 155, 255, 0.18)',
      lip: '#131A38',
      border: 'rgba(111, 155, 255, 0.30)',
      fg: '#96B8FF',
    },
    peach: {
      bg: '#FF8A6E',
      soft: 'rgba(255, 138, 110, 0.18)',
      lip: '#2D1619',
      border: 'rgba(255, 138, 110, 0.30)',
      fg: '#FFA48E',
    },
    honey: {
      bg: '#FFC24A',
      soft: 'rgba(255, 194, 74, 0.17)',
      lip: '#2D2212',
      border: 'rgba(255, 194, 74, 0.30)',
      fg: '#FFD175',
    },
    mint: {
      bg: '#34D99B',
      soft: 'rgba(52, 217, 155, 0.16)',
      lip: '#112922',
      border: 'rgba(52, 217, 155, 0.28)',
      fg: '#62E5B4',
    },
    berry: {
      bg: '#A782FF',
      soft: 'rgba(167, 130, 255, 0.18)',
      lip: '#1E163B',
      border: 'rgba(167, 130, 255, 0.30)',
      fg: '#C4AAFF',
    },
    sakura: {
      bg: '#FF85B0',
      soft: 'rgba(255, 133, 176, 0.17)',
      lip: '#2D1625',
      border: 'rgba(255, 133, 176, 0.30)',
      fg: '#FFA6C5',
    },
  },
};

export const radii = {
  xs: 10,
  sm: 14,
  md: 18,
  lg: 24,
  xl: 30,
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
    fontWeight: '800' as const,
    letterSpacing: -0.6,
  },
  title1: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800' as const,
    letterSpacing: -0.4,
  },
  title2: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700' as const,
    letterSpacing: -0.25,
  },
  title3: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '700' as const,
    letterSpacing: -0.15,
  },
  headline: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.1,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500' as const,
    letterSpacing: -0.05,
  },
  callout: {
    fontSize: 16,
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
    letterSpacing: 0.2,
  },
} as const;

export const motion = {
  pressScale: 0.965,
  rowPressScale: 0.98,
  springSnappy: {
    damping: 18,
    stiffness: 360,
    mass: 0.78,
  },
  springBouncy: {
    damping: 13,
    stiffness: 320,
    mass: 0.72,
  },
  springJelly: {
    damping: 11,
    stiffness: 240,
    mass: 0.65,
  },
  springGentle: {
    damping: 24,
    stiffness: 210,
    mass: 0.95,
  },
  fast: 150,
  surface: 260,
} as const;

export const avatarTones = [
  {
    bgLight: '#FFE9D6',
    lipLight: '#F7C9A2',
    bodyLight: '#FF9A5C',
    earLight: '#FF8440',
    textLight: '#B84A14',
    bgDark: '#3A2824',
    lipDark: '#261815',
    bodyDark: '#FF9E66',
    earDark: '#E67A3D',
    textDark: '#FFC49E',
    animal: 'cat',
  },
  {
    bgLight: '#FFF2CC',
    lipLight: '#F2D485',
    bodyLight: '#E8A856',
    earLight: '#D48F3A',
    textLight: '#8E560C',
    bgDark: '#382E1E',
    lipDark: '#241D12',
    bodyDark: '#F0B665',
    earDark: '#C98936',
    textDark: '#FFE09E',
    animal: 'bear',
  },
  {
    bgLight: '#FFE6F0',
    lipLight: '#F7BBD4',
    bodyLight: '#FFFFFF',
    earLight: '#FF8AB5',
    textLight: '#BD346B',
    bgDark: '#3A2232',
    lipDark: '#261420',
    bodyDark: '#FFF2F7',
    earDark: '#FF8AB5',
    textDark: '#FFB5D0',
    animal: 'bunny',
  },
  {
    bgLight: '#E4F7EE',
    lipLight: '#B2E4CE',
    bodyLight: '#5BD49B',
    earLight: '#35BA7D',
    textLight: '#10764D',
    bgDark: '#1C362D',
    lipDark: '#10241D',
    bodyDark: '#5FDCA0',
    earDark: '#38B87D',
    textDark: '#9DF0C8',
    animal: 'frog',
  },
  {
    bgLight: '#EAF0FF',
    lipLight: '#C2D4FF',
    bodyLight: '#FFFFFF',
    earLight: '#3D4466',
    textLight: '#3154B8',
    bgDark: '#222C4A',
    lipDark: '#141B30',
    bodyDark: '#F5F7FF',
    earDark: '#47507A',
    textDark: '#A8C4FF',
    animal: 'panda',
  },
  {
    bgLight: '#F1EAFF',
    lipLight: '#D3C0FF',
    bodyLight: '#FF9052',
    earLight: '#E36729',
    textLight: '#6838CC',
    bgDark: '#2D2447',
    lipDark: '#1B152E',
    bodyDark: '#FF9B63',
    earDark: '#E06B31',
    textDark: '#D0BAFF',
    animal: 'fox',
  },
  {
    bgLight: '#FFF6CC',
    lipLight: '#F7DE7E',
    bodyLight: '#FFD24C',
    earLight: '#FFA629',
    textLight: '#9C6B00',
    bgDark: '#3A321C',
    lipDark: '#241E0F',
    bodyDark: '#FFD85C',
    earDark: '#F59F27',
    textDark: '#FFE899',
    animal: 'chick',
  },
  {
    bgLight: '#E4F5FA',
    lipLight: '#B5E2F0',
    bodyLight: '#F2B96E',
    earLight: '#D99442',
    textLight: '#146E85',
    bgDark: '#1D333D',
    lipDark: '#112026',
    bodyDark: '#F5C27D',
    earDark: '#CF8B3C',
    textDark: '#9AE3F5',
    animal: 'shiba',
  },
] as const;
