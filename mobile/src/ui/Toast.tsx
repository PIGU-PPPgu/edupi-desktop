import { BlurView } from 'expo-blur';
import { type SFSymbol } from 'expo-symbols';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { SymbolIcon } from './SymbolIcon';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { colors, isDark, radii, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, tone: ToastTone = 'info') => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const id = Date.now();
    setToast({ id, message, tone });
    timerRef.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const iconForTone: Record<ToastTone, { name: SFSymbol; color: string; bg: string }> = {
    info: { name: 'sparkles', color: colors.accent, bg: colors.candy.sky.soft },
    success: { name: 'checkmark.circle.fill', color: colors.success, bg: colors.candy.mint.soft },
    warning: { name: 'exclamationmark.triangle.fill', color: colors.warning, bg: colors.candy.honey.soft },
    error: { name: 'xmark.octagon.fill', color: colors.danger, bg: colors.dangerSoft },
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={[styles.host, { top: insets.top + 8 }]}>
          <Animated.View
            key={toast.id}
            entering={FadeInUp.springify().damping(15).stiffness(280)}
            exiting={FadeOutUp.duration(180)}
            style={[
              styles.pill,
              {
                borderRadius: radii.pill,
                borderColor: colors.border,
                borderBottomColor: colors.cardLip,
                backgroundColor: isDark ? 'rgba(33, 31, 59, 0.92)' : 'rgba(255, 255, 255, 0.94)',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <BlurView
              intensity={65}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.iconDot,
                { backgroundColor: iconForTone[toast.tone].bg },
              ]}>
              <SymbolIcon
                name={iconForTone[toast.tone].name}
                size={14}
                color={iconForTone[toast.tone].color}
                weight="bold"
              />
            </View>
            <Text numberOfLines={2} style={[typography.footnote, styles.text, { color: colors.text }]}>
              {toast.message}
            </Text>
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 200,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 8,
    paddingRight: 16,
    paddingVertical: 8,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderBottomWidth: 3,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    maxWidth: 420,
  },
  iconDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontWeight: '700',
    flexShrink: 1,
  },
});
