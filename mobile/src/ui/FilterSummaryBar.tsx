/**
 * Native React Native translation of Pigou UI `filter-bar` for mobile screens.
 * Compresses multi-row filter controls into a single crisp summary bar with progressive disclosure.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic, triggerSelectionHaptic } from './haptics';
import { configureSpringLayout, useReducedMotion } from './motionHooks';
import { SymbolIcon } from './SymbolIcon';

export interface FilterSummaryBarProps {
  /** Concise readout of active filters (e.g. "全部 · 按学号 · 舒适") */
  summary: string;
  /** Number of non-default active filters */
  activeCount?: number;
  /** Controls inline collapsible filter tray when `children` is provided */
  expanded?: boolean;
  onToggleExpand?: () => void;
  toggleLabel?: string;
  collapsedLabel?: string;
  /** Optional trailing controls (e.g. quick sort or batch toggle) */
  trailing?: React.ReactNode;
  /** Explicit reset action when activeCount > 0 */
  onReset?: () => void;
  /** Optional collapsible filter drawer content rendered directly beneath the summary row */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function FilterSummaryBar({
  summary,
  activeCount = 0,
  expanded = false,
  onToggleExpand,
  toggleLabel = '收起筛选',
  collapsedLabel = '筛选',
  trailing,
  onReset,
  children,
  style,
}: FilterSummaryBarProps) {
  const { colors, radii, typography } = useTheme();
  const reduced = useReducedMotion();
  const hasActive = activeCount > 0;

  return (
    <View style={[styles.wrap, style]}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: hasActive ? colors.surface : colors.surfaceSoft,
            borderColor: hasActive ? colors.accentBorder : colors.separator,
            borderRadius: radii.md,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? toggleLabel : collapsedLabel}
          onPress={() => {
            if (!onToggleExpand) return;
            triggerSelectionHaptic();
            configureSpringLayout(reduced, 220);
            onToggleExpand();
          }}
          style={styles.summaryTap}>
          <SymbolIcon
            name="line.3.horizontal.decrease.circle"
            size={14}
            color={hasActive ? colors.accent : colors.textMuted}
            weight={hasActive ? 'semibold' : 'regular'}
          />
          <Text
            numberOfLines={1}
            style={[
              typography.caption1,
              {
                color: hasActive ? colors.text : colors.textMuted,
                fontWeight: hasActive ? '600' : '500',
                flex: 1,
                fontVariant: ['tabular-nums'],
              },
            ]}>
            {summary}
          </Text>
          {hasActive ? (
            <View style={[styles.countDot, { backgroundColor: colors.accent }]}>
              <Text style={styles.countText}>{activeCount}</Text>
            </View>
          ) : null}
        </Pressable>

        {hasActive && onReset ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重置筛选"
            hitSlop={6}
            onPress={() => {
              triggerLightHaptic();
              onReset();
            }}
            style={({ pressed }) => [
              styles.actionChip,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.pill,
                opacity: pressed ? 0.7 : 1,
              },
            ]}>
            <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
              重置
            </Text>
          </Pressable>
        ) : null}

        {trailing}

        {onToggleExpand ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? toggleLabel : collapsedLabel}
            hitSlop={6}
            onPress={() => {
              triggerSelectionHaptic();
              configureSpringLayout(reduced, 220);
              onToggleExpand();
            }}
            style={({ pressed }) => [
              styles.actionChip,
              {
                backgroundColor: expanded ? colors.text : hasActive ? colors.accentSoft : colors.surface,
                borderColor: expanded ? colors.text : hasActive ? colors.accentBorder : colors.border,
                borderRadius: radii.pill,
                opacity: pressed ? 0.76 : 1,
              },
            ]}>
            <Text
              style={[
                typography.caption2,
                {
                  color: expanded ? colors.canvas : hasActive ? colors.accent : colors.text,
                  fontWeight: '600',
                },
              ]}>
              {expanded ? toggleLabel : collapsedLabel}
            </Text>
            <SymbolIcon
              name={expanded ? 'chevron.up' : 'chevron.down'}
              size={9}
              color={expanded ? colors.canvas : hasActive ? colors.accent : colors.textMuted}
              weight="semibold"
            />
          </Pressable>
        ) : null}
      </View>

      {expanded && children ? (
        <View
          style={[
            styles.tray,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  summaryTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  countDot: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tray: {
    padding: 12,
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
