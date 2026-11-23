import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import {
  type EduPiPalette,
  type EduPiSkinPreference,
  fontFamilies,
  motion,
  obsidianPalette,
  parchmentPalette,
  radii,
  type ResolvedEduPiSkin,
  spacing,
  typography,
} from './tokens';

const SKIN_STORE_KEY = 'edupi_theme_skin_pref_v1';

export interface EduPiTheme {
  colors: EduPiPalette;
  isDark: boolean;
  skin: ResolvedEduPiSkin;
  skinPreference: EduPiSkinPreference;
  setSkinPreference: (next: EduPiSkinPreference) => void;
  radii: typeof radii;
  spacing: typeof spacing;
  typography: typeof typography;
  fonts: typeof fontFamilies;
  motion: typeof motion;
}

interface SkinContextValue {
  skinPreference: EduPiSkinPreference;
  setSkinPreference: (next: EduPiSkinPreference) => void;
}

const SkinContext = createContext<SkinContextValue>({
  skinPreference: 'obsidian',
  setSkinPreference: () => {},
});

export function ThemeSkinProvider({ children }: { children: React.ReactNode }) {
  // Default to Hermes Agent signature Obsidian & Antique Gold dark skin,
  // with optional dev override for deterministic screenshot capture.
  const [skinPreference, setSkinPreferenceState] = useState<EduPiSkinPreference>(() => {
    if (__DEV__) {
      const devSkin = process.env.EXPO_PUBLIC_DEV_SKIN?.trim();
      if (devSkin === 'obsidian' || devSkin === 'parchment' || devSkin === 'system') {
        return devSkin;
      }
    }
    return 'obsidian';
  });

  useEffect(() => {
    if (__DEV__ && process.env.EXPO_PUBLIC_DEV_SKIN?.trim()) {
      return;
    }
    let mounted = true;
    void SecureStore.getItemAsync(SKIN_STORE_KEY)
      .then((stored) => {
        if (!mounted) return;
        if (stored === 'obsidian' || stored === 'parchment' || stored === 'system') {
          setSkinPreferenceState(stored);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const setSkinPreference = useCallback((next: EduPiSkinPreference) => {
    setSkinPreferenceState(next);
    void SecureStore.setItemAsync(SKIN_STORE_KEY, next).catch(() => {});
  }, []);

  // Sync iOS native chrome (Liquid Glass NativeTabs, keyboard, sheets) with active Hermes skin
  useEffect(() => {
    try {
      if (skinPreference === 'obsidian') {
        Appearance.setColorScheme('dark');
      } else if (skinPreference === 'parchment') {
        Appearance.setColorScheme('light');
      } else {
        Appearance.setColorScheme('unspecified');
      }
    } catch {
      // ignore if unsupported
    }
  }, [skinPreference]);

  const value = useMemo(
    () => ({ skinPreference, setSkinPreference }),
    [setSkinPreference, skinPreference],
  );

  return <SkinContext.Provider value={value}>{children}</SkinContext.Provider>;
}

export function useTheme(): EduPiTheme {
  const systemScheme = useColorScheme();
  const { skinPreference, setSkinPreference } = useContext(SkinContext);

  const skin: ResolvedEduPiSkin =
    skinPreference === 'system'
      ? systemScheme === 'light'
        ? 'parchment'
        : 'obsidian'
      : skinPreference;

  const isDark = skin === 'obsidian';

  return useMemo(
    () => ({
      colors: isDark ? obsidianPalette : parchmentPalette,
      isDark,
      skin,
      skinPreference,
      setSkinPreference,
      radii,
      spacing,
      typography,
      fonts: fontFamilies,
      motion,
    }),
    [isDark, setSkinPreference, skin, skinPreference],
  );
}
