/**
 * Native React Native translation of Pigou UI `description-list`.
 * Displays structured key-value rows with explicit missing-value fallbacks (`待补充`).
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

export interface DescriptionListItem {
  key?: string;
  label: string;
  value?: string | number | null;
  emptyText?: string;
  accent?: boolean;
  onPress?: () => void;
}

interface DescriptionListProps {
  items: readonly DescriptionListItem[];
  variant?: 'card' | 'flat';
  style?: StyleProp<ViewStyle>;
}

export function DescriptionList({ items, variant = 'card', style }: DescriptionListProps) {
  const { colors, radii, spacing, typography } = useTheme();
  if (items.length === 0) return null;

  return (
    <View
      style={[
        variant === 'card'
          ? [
              styles.cardWrap,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]
          : [
              styles.flatWrap,
              {
                borderTopColor: colors.separator,
                borderBottomColor: colors.separator,
              },
            ],
        style,
      ]}>
      {items.map((item, idx) => {
        const hasVal =
          item.value !== undefined && item.value !== null && String(item.value).trim().length > 0;
        const displayVal = hasVal ? String(item.value) : item.emptyText || '待补充';

        const rowInner = (
          <View
            style={[
              styles.row,
              { paddingHorizontal: variant === 'card' ? spacing.md : 4 },
            ]}>
            <Text
              numberOfLines={1}
              style={[typography.footnote, styles.label, { color: colors.textMuted }]}>
              {item.label}
            </Text>
            <View style={styles.valueSlot}>
              <Text
                numberOfLines={2}
                style={[
                  typography.footnote,
                  styles.valueText,
                  {
                    color: !hasVal
                      ? colors.textDim
                      : item.accent
                        ? colors.accent
                        : colors.text,
                    fontWeight: hasVal ? '600' : '400',
                    fontVariant: ['tabular-nums'],
                  },
                ]}>
                {displayVal}
              </Text>
              {item.onPress ? (
                <SymbolIcon name="chevron.right" size={10} color={colors.textDim} weight="semibold" />
              ) : null}
            </View>
          </View>
        );

        return (
          <React.Fragment key={item.key || `${item.label}-${idx}`}>
            {idx > 0 ? (
              <View
                style={[
                  styles.divider,
                  {
                    backgroundColor: colors.separator,
                    marginLeft: variant === 'card' ? spacing.md : 0,
                  },
                ]}
              />
            ) : null}
            {item.onPress ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.label}：${displayVal}`}
                onPress={() => {
                  triggerLightHaptic();
                  item.onPress?.();
                }}
                style={({ pressed }) => ({
                  backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                })}>
                {rowInner}
              </Pressable>
            ) : (
              rowInner
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  flatWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 42,
    paddingVertical: 10,
  },
  label: {
    flexShrink: 0,
    maxWidth: '42%',
  },
  valueSlot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  valueText: {
    textAlign: 'right',
    flexShrink: 1,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
});
