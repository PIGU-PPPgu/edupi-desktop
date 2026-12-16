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
  pageSize: number;
  startIndex: number;
  endIndex: number;
  remainingCount: number;
  nextStep: number;
  hasMore: boolean;
  canCollapse: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  currentPage: number;
  totalPages: number;
  goToPage: (page: number) => void;
  nextPage: () => void;
  prevPage: () => void;
  /** Backwards-compatible alias mapped to `nextPage()` so all lists use real page turns. */
  loadMore: () => void;
  /** Backwards-compatible alias mapped to `prevPage()` so all lists use real page turns. */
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
  const scopeKey = `${initialSize}:${pageSize}:${String(options?.resetKey ?? '')}`;

  const [state, setState] = useState<{ key: string; page: number }>({
    key: scopeKey,
    page: 1,
  });

  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const rawPage = state.key === scopeKey ? state.page : 1;
  const currentPage = Math.min(totalPages, Math.max(1, rawPage));

  const startOffset = (currentPage - 1) * pageSize;
  const endOffset = Math.min(totalCount, startOffset + pageSize);
  const visibleItems = useMemo(
    () => items.slice(startOffset, endOffset),
    [endOffset, items, startOffset],
  );

  const hasPrev = currentPage > 1;
  const hasNext = currentPage < totalPages;
  const remainingCount = Math.max(0, totalCount - endOffset);
  const nextStep = Math.min(pageSize, remainingCount);

  const goToPage = useCallback(
    (target: number) => {
      const clamped = Math.min(totalPages, Math.max(1, Math.trunc(target)));
      if (clamped === currentPage) return;
      triggerLightHaptic();
      setState({ key: scopeKey, page: clamped });
    },
    [currentPage, scopeKey, totalPages],
  );

  const nextPage = useCallback(() => {
    if (currentPage >= totalPages) return;
    triggerLightHaptic();
    setState({ key: scopeKey, page: currentPage + 1 });
  }, [currentPage, scopeKey, totalPages]);

  const prevPage = useCallback(() => {
    if (currentPage <= 1) return;
    triggerLightHaptic();
    setState({ key: scopeKey, page: currentPage - 1 });
  }, [currentPage, scopeKey]);

  return {
    visibleItems,
    totalCount,
    visibleCount: visibleItems.length,
    initialSize: pageSize,
    pageSize,
    startIndex: totalCount === 0 ? 0 : startOffset + 1,
    endIndex: endOffset,
    remainingCount,
    nextStep,
    hasMore: hasNext,
    canCollapse: hasPrev,
    hasPrev,
    hasNext,
    currentPage,
    totalPages,
    goToPage,
    nextPage,
    prevPage,
    loadMore: nextPage,
    collapse: prevPage,
  };
}

function buildCompactPages(currentPage: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (currentPage <= 2) return [1, 2, 3, 'ellipsis', totalPages];
  if (currentPage >= totalPages - 1) return [1, 'ellipsis', totalPages - 2, totalPages - 1, totalPages];
  return [1, 'ellipsis', currentPage, 'ellipsis', totalPages];
}

interface ListFoldFooterProps {
  visibleCount?: number;
  totalCount: number;
  initialSize: number;
  nextStep?: number;
  hasMore?: boolean;
  canCollapse?: boolean;
  currentPage?: number;
  totalPages?: number;
  unitLabel?: string;
  onLoadMore?: () => void;
  onCollapse?: () => void;
  onPageChange?: (page: number) => void;
}

export function ListFoldFooter({
  totalCount,
  initialSize,
  hasMore,
  canCollapse,
  currentPage: propCurrentPage,
  totalPages: propTotalPages,
  unitLabel = '条',
  onLoadMore,
  onCollapse,
  onPageChange,
}: ListFoldFooterProps) {
  const { colors, radii, typography } = useTheme();

  const pageSize = Math.max(1, initialSize || 8);
  const totalPages = Math.max(1, propTotalPages ?? Math.ceil(totalCount / pageSize));
  if (totalCount <= pageSize || totalPages <= 1) {
    return null;
  }

  const currentPage = Math.min(totalPages, Math.max(1, propCurrentPage ?? 1));
  const hasPrev = canCollapse ?? currentPage > 1;
  const hasNext = hasMore ?? currentPage < totalPages;
  const startNum = (currentPage - 1) * pageSize + 1;
  const endNum = Math.min(totalCount, currentPage * pageSize);

  const handlePrev = () => {
    if (!hasPrev) return;
    if (onPageChange) onPageChange(currentPage - 1);
    else onCollapse?.();
  };

  const handleNext = () => {
    if (!hasNext) return;
    if (onPageChange) onPageChange(currentPage + 1);
    else onLoadMore?.();
  };

  const pageTokens = onPageChange ? buildCompactPages(currentPage, totalPages) : null;
  const progressPercent = Math.min(100, Math.max(4, Math.round((endNum / Math.max(1, totalCount)) * 100)));

  return (
    <View style={[styles.outerWrap, { borderTopColor: colors.separator }]}>
      {/* M119: Delicate Reading Progress Indicator */}
      <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSoft }]}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${progressPercent}%`,
              backgroundColor: colors.accent,
            },
          ]}
        />
      </View>
      <View style={styles.wrap}>
        <Text style={[typography.caption1, { color: colors.textDim, fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
          {startNum}–{endNum} / 共 {totalCount} {unitLabel}
        </Text>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="上一页"
          disabled={!hasPrev}
          onPress={handlePrev}
          style={({ pressed }) => [
            styles.navBtn,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.pill,
              opacity: !hasPrev ? 0.36 : pressed ? 0.72 : 1,
            },
          ]}>
          <SymbolIcon name="chevron.left" size={11} color={colors.textMuted} weight="semibold" />
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            上一页
          </Text>
        </Pressable>

        {pageTokens ? (
          <View style={styles.pageNumbers}>
            {pageTokens.map((tok, idx) =>
              tok === 'ellipsis' ? (
                <Text
                  key={`e-${idx}`}
                  style={[typography.caption2, { color: colors.textDim, paddingHorizontal: 2 }]}>
                  …
                </Text>
              ) : (
                <Pressable
                  key={tok}
                  accessibilityRole="button"
                  accessibilityLabel={`第 ${tok} 页`}
                  onPress={() => onPageChange?.(tok)}
                  style={({ pressed }) => [
                    styles.pageChip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: tok === currentPage ? colors.accent : 'transparent',
                      borderColor: tok === currentPage ? colors.accent : colors.border,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: tok === currentPage ? '#FFFFFF' : colors.textMuted,
                        fontWeight: tok === currentPage ? '700' : '500',
                      },
                    ]}>
                    {tok}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
        ) : (
          <View
            style={[
              styles.pageBadge,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.pill },
            ]}>
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              {currentPage} / {totalPages}
            </Text>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="下一页"
          disabled={!hasNext}
          onPress={handleNext}
          style={({ pressed }) => [
            styles.navBtn,
            {
              backgroundColor: hasNext ? colors.accentSoft : colors.surfaceSoft,
              borderColor: hasNext ? colors.accent : colors.border,
              borderRadius: radii.pill,
              opacity: !hasNext ? 0.36 : pressed ? 0.78 : 1,
            },
          ]}>
          <Text
            style={[
              typography.caption1,
              { color: hasNext ? colors.accent : colors.textMuted, fontWeight: '700' },
            ]}>
            下一页
          </Text>
          <SymbolIcon
            name="chevron.right"
            size={11}
            color={hasNext ? colors.accent : colors.textMuted}
            weight="semibold"
          />
        </Pressable>
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    paddingTop: 10,
    paddingBottom: 2,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  progressTrack: {
    height: 2.5,
    borderRadius: 999,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pageBadge: {
    minWidth: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pageNumbers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  pageChip: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
