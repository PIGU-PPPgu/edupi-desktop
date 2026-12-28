import { Platform } from 'react-native';

export type EduPiAppearancePreference = 'system' | 'light' | 'dark';

export type EduPiAccentPreset =
  | 'default'
  | 'pi_planet'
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
    id: 'pi_planet',
    label: 'π 极简',
    swatchLight: '#6E3AFF',
    swatchDark: '#8B5CF6',
    light: {
      accent: '#6E3AFF',
      accentHover: '#5B2BE6',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(110, 58, 255, 0.08)',
      accentBorder: 'rgba(110, 58, 255, 0.20)',
    },
    dark: {
      accent: '#8B5CF6',
      accentHover: '#A178FF',
      accentContrast: '#FFFFFF',
      accentSoft: 'rgba(139, 92, 246, 0.14)',
      accentBorder: 'rgba(139, 92, 246, 0.30)',
    },
  },
  {
    id: 'default',
    label: '暖纸经典',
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
  if (accentPreset === 'pi_planet') {
    if (isDark) {
      // Apple Native × Linear Dark: true obsidian canvas + crisp 3-step graphite elevation
      return {
        ...base,
        ...tint,
        canvas: '#0A0A0C',
        canvasPlain: '#0A0A0C',
        surface: '#141417',
        surfaceSoft: '#1E1E24',
        surfaceElevated: '#1A1A1F',
        text: '#F4F4F6',
        textMuted: '#9A9AA4',
        textDim: '#686872',
        textMeta: '#80808A',
        border: 'rgba(255, 255, 255, 0.08)',
        borderStrong: 'rgba(255, 255, 255, 0.15)',
        separator: 'rgba(255, 255, 255, 0.06)',
        actionBg: '#F4F4F6',
        actionContrast: '#111113',
        brand: '#F4F4F6',
        brandContrast: '#111113',
        glassTint: 'rgba(10, 10, 12, 0.84)',
        shadowColor: '#000000',
        track: '#25252C',
        focusRing: tint.accentBorder,
      };
    }
    // Apple Native × Things 3 × Linear Light: serene mist-gray canvas + borderless pure-white cards
    // 90% calm monochrome ink/graphite + crisp obsidian primary CTA + restrained electric-violet focus
    return {
      ...base,
      ...tint,
      canvas: '#F4F4F6',
      canvasPlain: '#F4F4F6',
      surface: '#FFFFFF',
      surfaceSoft: '#EBEBEF',
      surfaceElevated: '#FFFFFF',
      text: '#111113',
      textMuted: '#63636A',
      textDim: '#9898A0',
      textMeta: '#7C7C85',
      separator: 'rgba(17, 17, 19, 0.055)',
      border: 'rgba(17, 17, 19, 0.065)',
      borderStrong: 'rgba(17, 17, 19, 0.13)',
      actionBg: '#18181B',
      actionContrast: '#FFFFFF',
      brand: '#18181B',
      brandContrast: '#FFFFFF',
      glassTint: 'rgba(244, 244, 246, 0.86)',
      shadowColor: '#09090B',
      track: '#E6E6EB',
      focusRing: 'rgba(110, 58, 255, 0.24)',
    };
  }
  return {
    ...base,
    ...tint,
    focusRing: tint.accentBorder,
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
  /** Semantic track color aligned with Pigou UI `--pg-track` */
  track: string;
  /** Semantic focus ring color aligned with Pigou UI `--pg-ring` */
  focusRing: string;
}

export interface EduPiChartPalette {
  terracotta: string;
  pine: string;
  slate: string;
  ochre: string;
  plum: string;
  teal: string;
  warmGray: string;
  track: string;
  grid: string;
  /** 5-level heatmap scale (0 = empty, 1..4 = rising intensity, 5 = peak accent) */
  heatmapScale: readonly [string, string, string, string, string, string];
}

export interface EduPiShadowStyle {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
}

export interface EduPiShadows {
  none: EduPiShadowStyle;
  sm: EduPiShadowStyle;
  md: EduPiShadowStyle;
  lg: EduPiShadowStyle;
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
  track: '#E6DFD1',
  focusRing: 'rgba(217, 84, 30, 0.36)',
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
  track: '#2B2B28',
  focusRing: 'rgba(47, 107, 255, 0.42)',
};

export const lightChartPalette: EduPiChartPalette = {
  terracotta: '#C45A3B',
  pine: '#2E6F5E',
  slate: '#3D5A80',
  ochre: '#C68B2C',
  plum: '#6E5A8A',
  teal: '#3A7D8C',
  warmGray: '#6B655B',
  track: '#EAE4D8',
  grid: '#D4CBB9',
  heatmapScale: ['#EAE3D5', '#E7D5C4', '#E4B799', '#DE9468', '#D96D3B', '#B42318'],
};

export const darkChartPalette: EduPiChartPalette = {
  terracotta: '#E07A5B',
  pine: '#4EA68E',
  slate: '#6E90B8',
  ochre: '#DFAD55',
  plum: '#9B85BA',
  teal: '#5FA3B3',
  warmGray: '#8C887F',
  track: '#272A32',
  grid: '#3B3F4A',
  heatmapScale: ['#252522', '#2E2B29', '#4A362B', '#73452E', '#A85734', '#F0756E'],
};

/**
 * Three-step elevation shadows translated natively from Pigou UI `--pg-shadow-1/2/3`
 * for iOS/Android while keeping dark-mode contrast calm and crisp.
 */
export function resolveShadows(isDark: boolean, shadowColor: string): EduPiShadows {
  return {
    none: {
      shadowColor: 'transparent',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    },
    sm: {
      shadowColor,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: isDark ? 0.22 : 0.032,
      shadowRadius: isDark ? 4 : 6,
      elevation: isDark ? 2 : 1,
    },
    md: {
      shadowColor,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0.3 : 0.052,
      shadowRadius: 14,
      elevation: isDark ? 4 : 3,
    },
    lg: {
      shadowColor,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.38 : 0.085,
      shadowRadius: 22,
      elevation: isDark ? 8 : 6,
    },
  };
}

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
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700' as const,
    letterSpacing: -0.5,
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
  // Crisp Apple / Pigou press-feedback rebound on press-out
  pressOut: { stiffness: 420, damping: 26, mass: 0.78, useNativeDriver: true },
  // SegmentedControl thumb, Tab indicator, Toast, Capsule entrance
  snappy: { stiffness: 380, damping: 26, mass: 0.82, useNativeDriver: true },
  // CardDeck swipe-to-cycle, Launch wordmark, FloatingAiBot edge snap, RollingNumber
  gentle: { stiffness: 260, damping: 26, mass: 0.92, useNativeDriver: true },
} as const;

export const motion = {
  pressScale: 0.968,
  rowPressScale: 0.988,
  /** Pigou UI aligned three-band durations (140ms / 260ms / 560ms) */
  durationFastMin: 110,
  durationFast: 140,
  durationFastMax: 200,
  durationMediumMin: 220,
  durationMedium: 260,
  durationMediumMax: 380,
  durationSlowMin: 480,
  durationSlow: 560,
  durationSlowMax: 840,
  durationExit: 150,
  reduceMotionCap: 140,
  springSnappy: {
    damping: 26,
    stiffness: 380,
    mass: 0.82,
  },
  springGentle: {
    damping: 26,
    stiffness: 260,
    mass: 0.92,
  },
  fast: 140,
  normal: 260,
  slow: 560,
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
