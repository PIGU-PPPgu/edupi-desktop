import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import {
  darkChartPalette,
  darkPalette,
  type EduPiAccentPreset,
  type EduPiAppearancePreference,
  type EduPiChartPalette,
  type EduPiPalette,
  type EduPiShadows,
  fontFamilies,
  isValidAccentPreset,
  lightChartPalette,
  lightPalette,
  motion,
  radii,
  resolvePaletteWithAccent,
  resolveShadows,
  spacing,
  typography,
} from './tokens';
import {
  type EduPiFontScalePreset,
  isValidFontScalePreset,
  resolveScaledTypography,
} from '@/utils/typographyScale';

const APPEARANCE_STORE_KEY = 'edupi_appearance_pref_v1';
const ACCENT_STORE_KEY = 'edupi_accent_preset_v1';
const FONT_SCALE_STORE_KEY = 'edupi_font_scale_preset_v1';
const PI_PLANET_DEFAULT_MIGRATED_KEY = 'edupi_pi_planet_default_migrated_v1';

// Module-level reactive bridge so AppControl (voice/text agent) can read & mutate theme instantly
interface ThemePrefsState {
  appearancePreference: EduPiAppearancePreference;
  accentPreset: EduPiAccentPreset;
  fontScalePreset: EduPiFontScalePreset;
}

let cachedThemePrefs: ThemePrefsState = {
  appearancePreference: 'system',
  accentPreset: 'pi_planet',
  fontScalePreset: 'standard',
};
let themeHydrated = false;
let themeMutationEpoch = 0;
let themeHydratePromise: Promise<ThemePrefsState> | null = null;
const themeListeners = new Set<(next: ThemePrefsState) => void>();

function emitThemePrefs() {
  for (const fn of themeListeners) {
    try {
      fn(cachedThemePrefs);
    } catch {
      // ignore listener errors
    }
  }
}

export async function hydrateThemePrefs(): Promise<ThemePrefsState> {
  if (themeHydrated) return cachedThemePrefs;
  if (themeHydratePromise) return themeHydratePromise;
  const startEpoch = themeMutationEpoch;
  themeHydratePromise = Promise.all([
    SecureStore.getItemAsync(APPEARANCE_STORE_KEY).catch(() => null),
    SecureStore.getItemAsync(ACCENT_STORE_KEY).catch(() => null),
    SecureStore.getItemAsync(FONT_SCALE_STORE_KEY).catch(() => null),
    SecureStore.getItemAsync(PI_PLANET_DEFAULT_MIGRATED_KEY).catch(() => null),
  ])
    .then(([storedApp, storedAccent, storedFontScale, migratedPiPlanet]) => {
      if (themeMutationEpoch === startEpoch) {
        const nextApp: EduPiAppearancePreference =
          storedApp === 'light' || storedApp === 'dark' || storedApp === 'system'
            ? storedApp
            : cachedThemePrefs.appearancePreference;
        let nextAccent: EduPiAccentPreset = isValidAccentPreset(storedAccent)
          ? storedAccent
          : cachedThemePrefs.accentPreset;
        // One-time upgrade for existing installs whose legacy default was stored as 'default'.
        // Users can still switch back to 'default' (暖纸经典) afterward and it will be remembered.
        if (!migratedPiPlanet) {
          void SecureStore.setItemAsync(PI_PLANET_DEFAULT_MIGRATED_KEY, '1').catch(() => {});
          if (!storedAccent || storedAccent === 'default') {
            nextAccent = 'pi_planet';
            void SecureStore.setItemAsync(ACCENT_STORE_KEY, 'pi_planet').catch(() => {});
          }
        }
        const nextFontScale: EduPiFontScalePreset = isValidFontScalePreset(storedFontScale)
          ? storedFontScale
          : cachedThemePrefs.fontScalePreset;
        cachedThemePrefs = {
          appearancePreference: nextApp,
          accentPreset: nextAccent,
          fontScalePreset: nextFontScale,
        };
        emitThemePrefs();
      }
      themeHydrated = true;
      return cachedThemePrefs;
    })
    .finally(() => {
      themeHydratePromise = null;
    });
  return themeHydratePromise;
}

export function getThemePrefsSnapshot(): ThemePrefsState & { isDark: boolean } {
  const sys = Appearance.getColorScheme();
  const isDark =
    cachedThemePrefs.appearancePreference === 'system'
      ? sys === 'dark'
      : cachedThemePrefs.appearancePreference === 'dark';
  return {
    ...cachedThemePrefs,
    isDark,
  };
}

export function setAppearancePreferenceGlobal(next: EduPiAppearancePreference): void {
  if (next !== 'system' && next !== 'light' && next !== 'dark') return;
  themeMutationEpoch += 1;
  themeHydrated = true;
  cachedThemePrefs = { ...cachedThemePrefs, appearancePreference: next };
  emitThemePrefs();
  void SecureStore.setItemAsync(APPEARANCE_STORE_KEY, next).catch(() => {});
}

export function setAccentPresetGlobal(next: EduPiAccentPreset): void {
  if (!isValidAccentPreset(next)) return;
  themeMutationEpoch += 1;
  themeHydrated = true;
  cachedThemePrefs = { ...cachedThemePrefs, accentPreset: next };
  emitThemePrefs();
  void SecureStore.setItemAsync(PI_PLANET_DEFAULT_MIGRATED_KEY, '1').catch(() => {});
  void SecureStore.setItemAsync(ACCENT_STORE_KEY, next).catch(() => {});
}

export function setFontScalePresetGlobal(next: EduPiFontScalePreset): void {
  if (!isValidFontScalePreset(next)) return;
  themeMutationEpoch += 1;
  themeHydrated = true;
  cachedThemePrefs = { ...cachedThemePrefs, fontScalePreset: next };
  emitThemePrefs();
  void SecureStore.setItemAsync(FONT_SCALE_STORE_KEY, next).catch(() => {});
}

export interface EduPiTheme {
  colors: EduPiPalette;
  chartPalette: EduPiChartPalette;
  shadows: EduPiShadows;
  isDark: boolean;
  /** True when the playful Scheme C "π 星球" doodle skin is active */
  isPiPlanet: boolean;
  appearancePreference: EduPiAppearancePreference;
  setAppearancePreference: (next: EduPiAppearancePreference) => void;
  accentPreset: EduPiAccentPreset;
  setAccentPreset: (next: EduPiAccentPreset) => void;
  fontScalePreset: EduPiFontScalePreset;
  setFontScalePreset: (next: EduPiFontScalePreset) => void;
  radii: typeof radii;
  spacing: typeof spacing;
  typography: typeof typography;
  fonts: typeof fontFamilies;
  motion: typeof motion;
}

interface AppearanceContextValue {
  appearancePreference: EduPiAppearancePreference;
  setAppearancePreference: (next: EduPiAppearancePreference) => void;
  accentPreset: EduPiAccentPreset;
  setAccentPreset: (next: EduPiAccentPreset) => void;
  fontScalePreset: EduPiFontScalePreset;
  setFontScalePreset: (next: EduPiFontScalePreset) => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
  appearancePreference: 'system',
  setAppearancePreference: () => {},
  accentPreset: 'pi_planet',
  setAccentPreset: () => {},
  fontScalePreset: 'standard',
  setFontScalePreset: () => {},
});

export function ThemeSkinProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<ThemePrefsState>(() => cachedThemePrefs);

  useEffect(() => {
    let mounted = true;
    const listener = (next: ThemePrefsState) => {
      if (mounted) setPrefs(next);
    };
    themeListeners.add(listener);
    void hydrateThemePrefs().then((loaded) => {
      if (mounted) setPrefs(loaded);
    });
    return () => {
      mounted = false;
      themeListeners.delete(listener);
    };
  }, []);

  const setAppearancePreference = useCallback((next: EduPiAppearancePreference) => {
    setAppearancePreferenceGlobal(next);
  }, []);

  const setAccentPreset = useCallback((next: EduPiAccentPreset) => {
    setAccentPresetGlobal(next);
  }, []);

  const setFontScalePreset = useCallback((next: EduPiFontScalePreset) => {
    setFontScalePresetGlobal(next);
  }, []);

  useEffect(() => {
    try {
      if (prefs.appearancePreference === 'dark') {
        Appearance.setColorScheme('dark');
      } else if (prefs.appearancePreference === 'light') {
        Appearance.setColorScheme('light');
      } else {
        Appearance.setColorScheme('unspecified');
      }
    } catch {
      // ignore
    }
  }, [prefs.appearancePreference]);

  const value = useMemo(
    () => ({
      appearancePreference: prefs.appearancePreference,
      setAppearancePreference,
      accentPreset: prefs.accentPreset,
      setAccentPreset,
      fontScalePreset: prefs.fontScalePreset,
      setFontScalePreset,
    }),
    [
      prefs.accentPreset,
      prefs.appearancePreference,
      prefs.fontScalePreset,
      setAccentPreset,
      setAppearancePreference,
      setFontScalePreset,
    ],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useTheme(): EduPiTheme {
  const systemScheme = useColorScheme();
  const {
    appearancePreference,
    setAppearancePreference,
    accentPreset,
    setAccentPreset,
    fontScalePreset,
    setFontScalePreset,
  } = useContext(AppearanceContext);

  const isDark =
    appearancePreference === 'system'
      ? systemScheme === 'dark'
      : appearancePreference === 'dark';

  const colors = useMemo(
    () => resolvePaletteWithAccent(isDark ? darkPalette : lightPalette, isDark, accentPreset),
    [accentPreset, isDark],
  );

  const chartPalette = isDark ? darkChartPalette : lightChartPalette;

  const shadows = useMemo(
    () => resolveShadows(isDark, colors.shadowColor),
    [colors.shadowColor, isDark],
  );

  const scaledTypography = useMemo(
    () => resolveScaledTypography(typography, fontScalePreset),
    [fontScalePreset],
  );

  const isPiPlanet = accentPreset === 'pi_planet';

  return useMemo(
    () => ({
      colors,
      chartPalette,
      shadows,
      isDark,
      isPiPlanet,
      appearancePreference,
      setAppearancePreference,
      accentPreset,
      setAccentPreset,
      fontScalePreset,
      setFontScalePreset,
      radii,
      spacing,
      typography: scaledTypography,
      fonts: fontFamilies,
      motion,
    }),
    [
      accentPreset,
      appearancePreference,
      chartPalette,
      colors,
      fontScalePreset,
      isDark,
      isPiPlanet,
      scaledTypography,
      setAccentPreset,
      setAppearancePreference,
      setFontScalePreset,
      shadows,
    ],
  );
}
