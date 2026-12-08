import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  fetchConnectorHealthApi,
  type SourceHealthItem,
  type SourceHealthStatus,
} from '@/api/sourceHealth';
import { useTheme } from '@/theme';
import { Card, Pill, SymbolIcon, triggerLightHaptic } from '@/ui';

interface SourceHealthCardProps {
  workspaceId: string | null;
}

export function SourceHealthCard({ workspaceId }: SourceHealthCardProps) {
  const router = useRouter();
  const { colors, radii, spacing, typography } = useTheme();
  const [manualToggle, setManualToggle] = useState<boolean | null>(null);

  const healthQuery = useQuery({
    queryKey: ['connector-health', workspaceId],
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    queryFn: () => fetchConnectorHealthApi(workspaceId!),
  });

  const data = healthQuery.data;
  if (!workspaceId || !data) return null;

  const hasIssues = data.issues_count > 0;
  const expanded = manualToggle !== null ? manualToggle : hasIssues;

  const statusColor = (st: SourceHealthStatus): string => {
    if (st === 'ok') return colors.success;
    if (st === 'needs_reauth') return colors.danger;
    if (st === 'stale') return colors.warning;
    if (st === 'partial') return colors.accent;
    return colors.textMuted;
  };

  const handleAction = (item: SourceHealthItem) => {
    if (!item.action_route) return;
    triggerLightHaptic();
    router.push(item.action_route as Href);
  };

  const okCount = data.items.filter((it) => it.status === 'ok').length;

  return (
    <Card variant="surface" padding="md">
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          triggerLightHaptic();
          setManualToggle(!expanded);
        }}
        style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View
            style={[
              styles.dot,
              { backgroundColor: hasIssues ? colors.warning : colors.success },
            ]}
          />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            数据源连接状态
          </Text>
          {hasIssues ? (
            <Pill label={`${data.issues_count} 项需处理`} tone="warning" />
          ) : (
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              {okCount} 项正常
            </Text>
          )}
        </View>
        <SymbolIcon
          name={expanded ? 'chevron.up' : 'chevron.down'}
          size={14}
          color={colors.textMuted}
        />
      </Pressable>

      {expanded ? (
        <View style={[styles.listWrap, { marginTop: spacing.sm, borderTopColor: colors.separator }]}>
          {data.items.map((item) => {
            const dotColor = statusColor(item.status);
            return (
              <View
                key={item.id}
                style={[styles.itemRow, { borderBottomColor: colors.separator }]}>
                <View style={styles.itemLeft}>
                  <View style={[styles.itemDot, { backgroundColor: dotColor }]} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.titleRow}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        {item.label}
                      </Text>
                      <Text style={[typography.caption2, { color: dotColor, fontWeight: '600' }]}>
                        {item.status_label}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={2}
                      style={[typography.caption1, { color: colors.textMuted }]}>
                      {item.detail}
                    </Text>
                  </View>
                </View>

                {item.action_label && item.action_route ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleAction(item)}
                    style={({ pressed }) => [
                      styles.actionBtn,
                      {
                        borderRadius: radii.pill,
                        backgroundColor: item.needs_action
                          ? colors.accentSoft
                          : colors.surfaceSoft,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: item.needs_action ? colors.accent : colors.textMuted,
                          fontWeight: '600',
                        },
                      ]}>
                      {item.action_label}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  listWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    flex: 1,
  },
  itemDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginTop: 5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
});
