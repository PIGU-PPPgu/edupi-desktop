import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

export interface PaginatedListResult<T> {
  visibleItems: T[];
  totalCount: number;
  visibleCount: number;
  initialSize: number;
  remainingCount: number;
  nextStep: number;
  hasMore: boolean;
  canCollapse: boolean;
  currentPage: number;
  totalPages: number;
  loadMore: () => void;
  collapse: () => void;
}

export function usePaginatedList<T>(
  items: readonly T[],
  options?: {
    initialSize?: number;
    pageSize?: number;
    resetKey?: string | number | boolean;
  },
): PaginatedListResult<T> {
  const initialSize = Math.max(1, options?.initialSize ?? options?.pageSize ?? 8);
  const pageSize = Math.max(1, options?.pageSize ?? initialSize);
  const scopeKey = `${initialSize}:${String(options?.resetKey ?? '')}`;

  const [state, setState] = useState<{ key: string; limit: number }>({
    key: scopeKey,
    limit: initialSize,
  });
  const limit = state.key === scopeKey ? state.limit : initialSize;

  const totalCount = items.length;
  const effectiveCount = Math.min(limit, totalCount);
  const visibleItems = useMemo(
    () => items.slice(0, effectiveCount),
    [effectiveCount, items],
  );
  const remainingCount = Math.max(0, totalCount - effectiveCount);
  const hasMore = remainingCount > 0;
  const canCollapse = totalCount > initialSize && effectiveCount > initialSize;
  const nextStep = Math.min(pageSize, remainingCount);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(totalPages, Math.max(1, Math.ceil(effectiveCount / pageSize)));

  const loadMore = useCallback(() => {
    triggerLightHaptic();
    setState((prev) => ({
      key: scopeKey,
      limit: (prev.key === scopeKey ? prev.limit : initialSize) + pageSize,
    }));
  }, [initialSize, pageSize, scopeKey]);

  const collapse = useCallback(() => {
    triggerLightHaptic();
    setState({ key: scopeKey, limit: initialSize });
  }, [initialSize, scopeKey]);

  return {
    visibleItems,
    totalCount,
    visibleCount: effectiveCount,
    initialSize,
    remainingCount,
    nextStep,
    hasMore,
    canCollapse,
    currentPage,
    totalPages,
    loadMore,
    collapse,
  };
}

interface ListFoldFooterProps {
  visibleCount: number;
  totalCount: number;
  initialSize: number;
  nextStep: number;
  hasMore: boolean;
  canCollapse: boolean;
  currentPage?: number;
  totalPages?: number;
  unitLabel?: string;
  onLoadMore: () => void;
  onCollapse: () => void;
}

export function ListFoldFooter({
  visibleCount,
  totalCount,
  initialSize,
  nextStep,
  hasMore,
  canCollapse,
  currentPage,
  totalPages,
  unitLabel = '条',
  onLoadMore,
  onCollapse,
}: ListFoldFooterProps) {
  const { colors, radii, typography } = useTheme();

  if (totalCount <= initialSize) {
    return null;
  }

  const pageHint =
    totalPages && totalPages > 1 && currentPage
      ? `第 ${currentPage}/${totalPages} 页 · `
      : '';

  return (
    <View style={[styles.wrap, { borderTopColor: colors.separator }]}>
      <Text style={[typography.caption1, { color: colors.textDim }]} numberOfLines={1}>
        {pageHint}已显示 {visibleCount}/{totalCount} {unitLabel}
      </Text>
      <View style={styles.actions}>
        {canCollapse ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="收起列表"
            onPress={onCollapse}
            style={({ pressed }) => [
              styles.pill,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.pill,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              收起
            </Text>
            <SymbolIcon name="chevron.up" size={11} color={colors.textMuted} weight="semibold" />
          </Pressable>
        ) : null}
        {hasMore ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`展开更多 ${nextStep} ${unitLabel}`}
            onPress={onLoadMore}
            style={({ pressed }) => [
              styles.pill,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.accent,
                borderRadius: radii.pill,
                opacity: pressed ? 0.78 : 1,
              },
            ]}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
              展开更多 (+{nextStep})
            </Text>
            <SymbolIcon name="chevron.down" size={11} color={colors.accent} weight="semibold" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 2,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
