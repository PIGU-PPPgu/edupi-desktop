import { BlurView } from 'expo-blur';
import { type SFSymbol } from 'expo-symbols';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated as RNAnimated, StyleSheet, Text, View } from 'react-native';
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
  activeToast: ToastState | null;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  activeToast: null,
});

function ToastPillView({ toast, topOffset }: { toast: ToastState; topOffset: number }) {
  const { colors, isDark, radii, typography } = useTheme();
  const iconForTone: Record<ToastTone, { name: SFSymbol; color: string }> = {
    info: { name: 'info.circle.fill', color: colors.accent },
    success: { name: 'checkmark.circle.fill', color: colors.success },
    warning: { name: 'exclamationmark.triangle.fill', color: colors.warning },
    error: { name: 'xmark.octagon.fill', color: colors.danger },
  };
  return (
    <View pointerEvents="none" style={[styles.host, { top: topOffset }]}>
      <View
        style={[
          styles.pill,
          {
            borderRadius: radii.pill,
            borderColor: colors.border,
            backgroundColor: colors.glassTint,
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
      </View>
    </View>
  );
}

/** Renders the active toast inside iOS Modal sheets so alerts/errors are never hidden behind pageSheet modals. */
export function SheetToastOverlay() {
  const { activeToast } = useContext(ToastContext);
  if (!activeToast) return null;
  return <ToastPillView toast={activeToast} topOffset={14} />;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { colors, isDark, radii, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [opacity] = useState(() => new RNAnimated.Value(0));
  const [translateY] = useState(() => new RNAnimated.Value(-10));

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const id = Date.now();
      setToast({ id, message, tone });
      opacity.setValue(0);
      translateY.setValue(-10);
      RNAnimated.parallel([
        RNAnimated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        RNAnimated.spring(translateY, { toValue: 0, useNativeDriver: true, speed: 24, bounciness: 4 }),
      ]).start();

      timerRef.current = setTimeout(() => {
        RNAnimated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }).start(() => {
          setToast((current) => (current?.id === id ? null : current));
        });
      }, 2600);
    },
    [opacity, translateY],
  );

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
    <ToastContext.Provider value={{ showToast, activeToast: toast }}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={[styles.host, { top: insets.top + 8 }]}>
          <RNAnimated.View
            style={[
              styles.pill,
              {
                borderRadius: radii.pill,
                borderColor: colors.border,
                backgroundColor: colors.glassTint,
                shadowColor: colors.shadowColor,
                opacity,
                transform: [{ translateY }],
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
          </RNAnimated.View>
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
