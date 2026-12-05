import { BlurView } from 'expo-blur';
import { type SFSymbol } from 'expo-symbols';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated as RNAnimated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { ASTRYX_EASING, SPRING_CONFIGS, useReducedMotion } from './motionHooks';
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

function AnimatedToastPill({
  toast,
  topOffset,
  opacity,
  translateY,
  scale,
}: {
  toast: ToastState;
  topOffset: number;
  opacity: RNAnimated.Value;
  translateY: RNAnimated.Value;
  scale: RNAnimated.Value;
}) {
  const { colors, isDark, radii, typography } = useTheme();
  const iconForTone: Record<ToastTone, { name: SFSymbol; color: string }> = {
    info: { name: 'info.circle.fill', color: colors.accent },
    success: { name: 'checkmark.circle.fill', color: colors.success },
    warning: { name: 'exclamationmark.triangle.fill', color: colors.warning },
    error: { name: 'xmark.octagon.fill', color: colors.danger },
  };
  return (
    <View pointerEvents="none" style={[styles.host, { top: topOffset }]}>
      <RNAnimated.View
        style={[
          styles.pill,
          {
            borderRadius: radii.pill,
            borderColor: colors.border,
            backgroundColor: colors.glassTint,
            shadowColor: colors.shadowColor,
            opacity,
            transform: [{ translateY }, { scale }],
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
  );
}

/** Renders the active toast with smooth spring entrance inside iOS Modal sheets so alerts/errors are never hidden. */
export function SheetToastOverlay() {
  const { activeToast } = useContext(ToastContext);
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new RNAnimated.Value(0));
  const [translateY] = useState(() => new RNAnimated.Value(-12));
  const [scale] = useState(() => new RNAnimated.Value(0.95));

  useEffect(() => {
    if (!activeToast) return;
    opacity.stopAnimation();
    translateY.stopAnimation();
    scale.stopAnimation();
    if (reduced) {
      opacity.setValue(1);
      translateY.setValue(0);
      scale.setValue(1);
      return;
    }
    opacity.setValue(0);
    translateY.setValue(-12);
    scale.setValue(0.95);
    RNAnimated.parallel([
      RNAnimated.timing(opacity, {
        toValue: 1,
        duration: 160,
        easing: ASTRYX_EASING.entrance,
        useNativeDriver: true,
      }),
      RNAnimated.spring(translateY, { toValue: 0, ...SPRING_CONFIGS.snappy }),
      RNAnimated.spring(scale, { toValue: 1, ...SPRING_CONFIGS.snappy }),
    ]).start();
  }, [activeToast, opacity, reduced, scale, translateY]);

  if (!activeToast) return null;
  return (
    <AnimatedToastPill
      toast={activeToast}
      topOffset={14}
      opacity={opacity}
      translateY={translateY}
      scale={scale}
    />
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [opacity] = useState(() => new RNAnimated.Value(0));
  const [translateY] = useState(() => new RNAnimated.Value(-12));
  const [scale] = useState(() => new RNAnimated.Value(0.95));

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      if (timerRef.current) clearTimeout(timerRef.current);
      opacity.stopAnimation();
      translateY.stopAnimation();
      scale.stopAnimation();

      const id = Date.now();
      setToast({ id, message, tone });

      if (reduced) {
        opacity.setValue(1);
        translateY.setValue(0);
        scale.setValue(1);
      } else {
        opacity.setValue(0);
        translateY.setValue(-12);
        scale.setValue(0.95);
        RNAnimated.parallel([
          RNAnimated.timing(opacity, {
            toValue: 1,
            duration: 160,
            easing: ASTRYX_EASING.entrance,
            useNativeDriver: true,
          }),
          RNAnimated.spring(translateY, { toValue: 0, ...SPRING_CONFIGS.snappy }),
          RNAnimated.spring(scale, { toValue: 1, ...SPRING_CONFIGS.snappy }),
        ]).start();
      }

      timerRef.current = setTimeout(() => {
        RNAnimated.parallel([
          RNAnimated.timing(opacity, {
            toValue: 0,
            duration: 160,
            easing: ASTRYX_EASING.exit,
            useNativeDriver: true,
          }),
          ...(reduced
            ? []
            : [
                RNAnimated.timing(translateY, {
                  toValue: -8,
                  duration: 160,
                  easing: ASTRYX_EASING.exit,
                  useNativeDriver: true,
                }),
                RNAnimated.timing(scale, {
                  toValue: 0.96,
                  duration: 160,
                  easing: ASTRYX_EASING.exit,
                  useNativeDriver: true,
                }),
              ]),
        ]).start(() => {
          setToast((current) => (current?.id === id ? null : current));
        });
      }, 2600);
    },
    [opacity, reduced, scale, translateY],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, activeToast: toast }}>
      {children}
      {toast ? (
        <AnimatedToastPill
          toast={toast}
          topOffset={insets.top + 8}
          opacity={opacity}
          translateY={translateY}
          scale={scale}
        />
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
    paddingHorizontal: 16,
    paddingVertical: 10,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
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
