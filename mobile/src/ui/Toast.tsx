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
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const iconForTone: Record<ToastTone, { name: SFSymbol; color: string }> = {
    info: { name: 'info.circle.fill', color: colors.accent },
    success: { name: 'checkmark.circle.fill', color: colors.success },
    warning: { name: 'exclamationmark.triangle.fill', color: colors.warning },
    error: { name: 'xmark.octagon.fill', color: colors.danger },
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={[styles.host, { top: insets.top + 8 }]}>
          <Animated.View
            key={toast.id}
            entering={FadeInUp.duration(200)}
            exiting={FadeOutUp.duration(160)}
            style={[
              styles.pill,
              {
                borderRadius: radii.pill,
                borderColor: colors.border,
                backgroundColor: isDark ? 'rgba(32, 32, 32, 0.94)' : 'rgba(255, 255, 255, 0.94)',
                shadowColor: colors.shadowColor,
              },
            ]}>
            <BlurView
              intensity={65}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <SymbolIcon
              name={iconForTone[toast.tone].name}
              size={15}
              color={iconForTone[toast.tone].color}
              weight="semibold"
            />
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
    paddingHorizontal: 14,
    paddingVertical: 9,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    maxWidth: 400,
  },
  text: {
    fontWeight: '500',
    flexShrink: 1,
  },
});
