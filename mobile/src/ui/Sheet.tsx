import { BlurView } from 'expo-blur';
import React, { useRef } from 'react';
import {
  Modal,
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
  subtitle?: string;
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
  subtitle,
  onClose,
  children,
  trailingLabel,
  onTrailingPress,
  trailingDisabled = false,
  scrollable = true,
}: SheetProps) {
  const { colors, isDark, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(rootRef);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <View
        ref={rootRef}
        collapsable={false}
        style={[
          styles.root,
          {
            backgroundColor: colors.canvas,
            paddingBottom: keyboardOverlap,
          },
        ]}>
        <SheetToastOverlay />
        <View
          style={[
            styles.header,
            {
              borderBottomColor: colors.separator,
              backgroundColor: colors.glassTint,
            },
          ]}>
          <BlurView
            intensity={60}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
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
              style={({ pressed }) => [
                styles.closePill,
                {
                  backgroundColor: colors.surfaceSoft,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}>
              <SymbolIcon name="xmark" size={13} color={colors.textMuted} weight="semibold" />
            </Pressable>

            <View style={styles.titleBlock}>
              <Text
                numberOfLines={1}
                style={[typography.headline, styles.title, { color: colors.text }]}>
                {title}
              </Text>
              {subtitle ? (
                <Text
                  numberOfLines={1}
                  style={[typography.caption2, { color: colors.textMuted, textAlign: 'center' }]}>
                  {subtitle}
                </Text>
              ) : null}
            </View>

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
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  grabberRow: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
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
    height: 48,
    gap: 12,
  },
  closePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  title: {
    textAlign: 'center',
  },
  trailingSlot: {
    minWidth: 32,
    alignItems: 'flex-end',
  },
  body: {
    flex: 1,
  },
});
