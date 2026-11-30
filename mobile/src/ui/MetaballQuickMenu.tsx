/**
 * Adapted from LeiBox `metaball-menu` / `staggered-radial-menu` (MIT / LeiBox catalog)
 * Monochrome/Editorial droplet quick-action menu built with native RN Animated (zero Reanimated).
 */
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerSelectionHaptic } from './haptics';
import { useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

export interface MetaballAction {
  id: string;
  label: string;
  icon: SFSymbol;
  accent?: boolean;
  onPress: () => void;
}

interface MetaballQuickMenuProps {
  actions: MetaballAction[];
  triggerLabel?: string;
}

export function MetaballQuickMenu({
  actions,
  triggerLabel = '快捷速记',
}: MetaballQuickMenuProps) {
  const { colors, isDark, radii, typography } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);

  const [progress] = useState(() => new RNAnimated.Value(0));
  const [itemAnims] = useState(() => actions.map(() => new RNAnimated.Value(0)));

  useEffect(() => {
    if (reduced) {
      progress.setValue(open ? 1 : 0);
      itemAnims.forEach((a) => a.setValue(open ? 1 : 0));
      return;
    }
    RNAnimated.spring(progress, {
      toValue: open ? 1 : 0,
      useNativeDriver: true,
      stiffness: 340,
      damping: 26,
      mass: 0.85,
    }).start();

    const ordered = open ? itemAnims : [...itemAnims].reverse();
    RNAnimated.stagger(
      28,
      ordered.map((anim) =>
        RNAnimated.spring(anim, {
          toValue: open ? 1 : 0,
          useNativeDriver: true,
          stiffness: 340,
          damping: 26,
          mass: 0.85,
        }),
      ),
    ).start(({ finished }) => {
      if (finished && !open) {
        setRendered(false);
      }
    });
  }, [itemAnims, open, progress, reduced]);

  const plusRotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  return (
    <View style={styles.wrap}>
      {rendered ? (
        <View pointerEvents={open ? 'auto' : 'none'} style={styles.dropletsRow}>
          {actions.map((item, idx) => {
            const anim = itemAnims[idx] ?? progress;
            const translateY = anim.interpolate({
              inputRange: [0, 1],
              outputRange: [14, 0],
            });
            const scale = anim.interpolate({
              inputRange: [0, 1],
              outputRange: [0.62, 1],
            });
            return (
              <RNAnimated.View
                key={item.id}
                style={{
                  opacity: anim,
                  transform: [{ translateY }, { scale }],
                }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setOpen(false);
                    item.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.droplet,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: item.accent ? colors.accent : colors.surfaceElevated,
                      borderColor: item.accent ? colors.accent : colors.borderStrong,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}>
                  <SymbolIcon
                    name={item.icon}
                    size={15}
                    color={item.accent ? colors.accentContrast : colors.text}
                    weight="semibold"
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption1,
                      {
                        color: item.accent ? colors.accentContrast : colors.text,
                        fontWeight: '600',
                      },
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              </RNAnimated.View>
            );
          })}
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? '收起快捷菜单' : triggerLabel}
        onPress={() => {
          triggerLightHaptic();
          if (!open) {
            setRendered(true);
            setOpen(true);
          } else {
            setOpen(false);
            if (reduced) setRendered(false);
          }
        }}
        style={({ pressed }) => [
          styles.triggerPill,
          {
            borderRadius: radii.pill,
            backgroundColor: open ? colors.surfaceElevated : colors.brand,
            borderColor: open ? colors.borderStrong : colors.brand,
            shadowColor: colors.shadowColor,
            shadowOpacity: isDark ? 0.3 : 0.14,
            opacity: pressed ? 0.9 : 1,
          },
        ]}>
        <RNAnimated.View style={{ transform: [{ rotate: plusRotate }] }}>
          <SymbolIcon
            name="plus"
            size={15}
            color={open ? colors.text : colors.brandContrast}
            weight="bold"
          />
        </RNAnimated.View>
        <Text
          style={[
            typography.footnote,
            {
              color: open ? colors.text : colors.brandContrast,
              fontWeight: '600',
            },
          ]}>
          {open ? '收起' : triggerLabel}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
    alignItems: 'flex-start',
  },
  dropletsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  droplet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  triggerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
  },
});
