import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import {
  darkPalette,
  type EduPiAppearancePreference,
  type EduPiPalette,
  fontFamilies,
  lightPalette,
  motion,
  radii,
  spacing,
  typography,
} from './tokens';

const APPEARANCE_STORE_KEY = 'edupi_appearance_pref_v1';

export interface EduPiTheme {
  colors: EduPiPalette;
  isDark: boolean;
  appearancePreference: EduPiAppearancePreference;
  setAppearancePreference: (next: EduPiAppearancePreference) => void;
  radii: typeof radii;
  spacing: typeof spacing;
  typography: typeof typography;
  fonts: typeof fontFamilies;
  motion: typeof motion;
}

interface AppearanceContextValue {
  appearancePreference: EduPiAppearancePreference;
  setAppearancePreference: (next: EduPiAppearancePreference) => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
  appearancePreference: 'system',
  setAppearancePreference: () => {},
});

export function ThemeSkinProvider({ children }: { children: React.ReactNode }) {
  const [appearancePreference, setPreferenceState] = useState<EduPiAppearancePreference>(() => {
    if (__DEV__) {
      const devMode = process.env.EXPO_PUBLIC_DEV_SKIN?.trim();
      if (devMode === 'light' || devMode === 'dark' || devMode === 'system') {
        return devMode;
      }
    }
    return 'system';
  });

  useEffect(() => {
    if (__DEV__ && process.env.EXPO_PUBLIC_DEV_SKIN?.trim()) {
      return;
    }
    let mounted = true;
    void SecureStore.getItemAsync(APPEARANCE_STORE_KEY)
      .then((stored) => {
        if (!mounted) return;
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
          setPreferenceState(stored);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const setAppearancePreference = useCallback((next: EduPiAppearancePreference) => {
    setPreferenceState(next);
    void SecureStore.setItemAsync(APPEARANCE_STORE_KEY, next).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      if (appearancePreference === 'dark') {
        Appearance.setColorScheme('dark');
      } else if (appearancePreference === 'light') {
        Appearance.setColorScheme('light');
      } else {
        Appearance.setColorScheme('unspecified');
      }
    } catch {
      // ignore
    }
  }, [appearancePreference]);

  const value = useMemo(
    () => ({ appearancePreference, setAppearancePreference }),
    [appearancePreference, setAppearancePreference],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useTheme(): EduPiTheme {
  const systemScheme = useColorScheme();
  const { appearancePreference, setAppearancePreference } = useContext(AppearanceContext);

  const isDark =
    appearancePreference === 'system'
      ? systemScheme === 'dark'
      : appearancePreference === 'dark';

  return useMemo(
    () => ({
      colors: isDark ? darkPalette : lightPalette,
      isDark,
      appearancePreference,
      setAppearancePreference,
      radii,
      spacing,
      typography,
      fonts: fontFamilies,
      motion,
    }),
    [appearancePreference, isDark, setAppearancePreference],
  );
}
