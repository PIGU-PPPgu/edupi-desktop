import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import {
  darkPalette,
  type EduPiAccentPreset,
  type EduPiAppearancePreference,
  type EduPiPalette,
  fontFamilies,
  isValidAccentPreset,
  lightPalette,
  motion,
  radii,
  resolvePaletteWithAccent,
  spacing,
  typography,
} from './tokens';

const APPEARANCE_STORE_KEY = 'edupi_appearance_pref_v1';
const ACCENT_STORE_KEY = 'edupi_accent_preset_v1';

// Module-level reactive bridge so AppControl (voice/text agent) can read & mutate theme instantly
interface ThemePrefsState {
  appearancePreference: EduPiAppearancePreference;
  accentPreset: EduPiAccentPreset;
}

let cachedThemePrefs: ThemePrefsState = {
  appearancePreference: 'system',
  accentPreset: 'default',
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
  ])
    .then(([storedApp, storedAccent]) => {
      if (themeMutationEpoch === startEpoch) {
        const nextApp: EduPiAppearancePreference =
          storedApp === 'light' || storedApp === 'dark' || storedApp === 'system'
            ? storedApp
            : cachedThemePrefs.appearancePreference;
        const nextAccent: EduPiAccentPreset = isValidAccentPreset(storedAccent)
          ? storedAccent
          : cachedThemePrefs.accentPreset;
        cachedThemePrefs = { appearancePreference: nextApp, accentPreset: nextAccent };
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
  void SecureStore.setItemAsync(ACCENT_STORE_KEY, next).catch(() => {});
}

export interface EduPiTheme {
  colors: EduPiPalette;
  isDark: boolean;
  appearancePreference: EduPiAppearancePreference;
  setAppearancePreference: (next: EduPiAppearancePreference) => void;
  accentPreset: EduPiAccentPreset;
  setAccentPreset: (next: EduPiAccentPreset) => void;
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
}

const AppearanceContext = createContext<AppearanceContextValue>({
  appearancePreference: 'system',
  setAppearancePreference: () => {},
  accentPreset: 'default',
  setAccentPreset: () => {},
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
    }),
    [prefs.accentPreset, prefs.appearancePreference, setAccentPreset, setAppearancePreference],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useTheme(): EduPiTheme {
  const systemScheme = useColorScheme();
  const { appearancePreference, setAppearancePreference, accentPreset, setAccentPreset } =
    useContext(AppearanceContext);

  const isDark =
    appearancePreference === 'system'
      ? systemScheme === 'dark'
      : appearancePreference === 'dark';

  const colors = useMemo(
    () => resolvePaletteWithAccent(isDark ? darkPalette : lightPalette, isDark, accentPreset),
    [accentPreset, isDark],
  );

  return useMemo(
    () => ({
      colors,
      isDark,
      appearancePreference,
      setAppearancePreference,
      accentPreset,
      setAccentPreset,
      radii,
      spacing,
      typography,
      fonts: fontFamilies,
      motion,
    }),
    [
      accentPreset,
      appearancePreference,
      colors,
      isDark,
      setAccentPreset,
      setAppearancePreference,
    ],
  );
}
