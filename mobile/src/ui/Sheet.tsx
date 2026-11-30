import React, { useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';
import { SheetToastOverlay } from './Toast';
import { useKeyboardOverlap } from './useKeyboardOverlap';

interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  trailingLabel?: string;
  onTrailingPress?: () => void;
  trailingDisabled?: boolean;
  scrollable?: boolean;
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
  trailingLabel,
  onTrailingPress,
  trailingDisabled = false,
  scrollable = true,
}: SheetProps) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(rootRef);
  const [dragY] = useState(() => new RNAnimated.Value(0));

  // Astryx-aligned rubber-band grabber pan to dismiss
  const headerPan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gs) => gs.dy > 8 && Math.abs(gs.dy) > Math.abs(gs.dx),
        onPanResponderMove: (_evt, gs) => {
          if (gs.dy > 0) {
            dragY.setValue(gs.dy * 0.72);
          }
        },
        onPanResponderRelease: (_evt, gs) => {
          if (gs.dy > 96 || gs.vy > 0.9) {
            triggerLightHaptic();
            dragY.setValue(0);
            onClose();
          } else {
            RNAnimated.spring(dragY, {
              toValue: 0,
              useNativeDriver: true,
              tension: 210,
              friction: 22,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          RNAnimated.spring(dragY, {
            toValue: 0,
            useNativeDriver: true,
            tension: 210,
            friction: 22,
          }).start();
        },
      }),
    [dragY, onClose],
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <RNAnimated.View
        ref={rootRef}
        collapsable={false}
        style={[
          styles.root,
          {
            backgroundColor: colors.canvas,
            paddingBottom: keyboardOverlap,
            transform: [{ translateY: dragY }],
          },
        ]}>
          <SheetToastOverlay />
          <View
            {...headerPan.panHandlers}
            style={[styles.header, { borderBottomColor: colors.separator }]}>
            <View style={styles.grabberRow}>
              <View style={[styles.grabber, { backgroundColor: colors.borderStrong }]} />
            </View>
            <View style={[styles.bar, { paddingHorizontal: spacing.md }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭"
                hitSlop={10}
                onPress={() => {
                  triggerLightHaptic();
                  onClose();
                }}
                style={[styles.closePill, { backgroundColor: colors.surfaceSoft }]}>
                <SymbolIcon name="xmark" size={13} color={colors.textMuted} weight="semibold" />
              </Pressable>

              <Text
                numberOfLines={1}
                style={[typography.headline, styles.title, { color: colors.text }]}>
                {title}
              </Text>

              <View style={styles.trailingSlot}>
                {trailingLabel && onTrailingPress ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={trailingDisabled}
                    hitSlop={10}
                    onPress={() => {
                      triggerLightHaptic();
                      onTrailingPress();
                    }}>
                    <Text
                      style={[
                        typography.headline,
                        {
                          color: trailingDisabled ? colors.textDim : colors.accent,
                        },
                      ]}>
                      {trailingLabel}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          {scrollable ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{
                padding: spacing.lg,
                paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg,
                gap: spacing.lg,
              }}>
              {children}
            </ScrollView>
          ) : (
            <View
              style={[
                styles.body,
                {
                  padding: spacing.lg,
                  paddingBottom: Math.max(insets.bottom, spacing.lg),
                },
              ]}>
              {children}
            </View>
          )}
      </RNAnimated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grabberRow: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 2,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 46,
    gap: 12,
  },
  closePill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    textAlign: 'center',
  },
  trailingSlot: {
    minWidth: 30,
    alignItems: 'flex-end',
  },
  body: {
    flex: 1,
  },
});
