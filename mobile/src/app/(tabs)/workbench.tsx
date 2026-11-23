import { type SFSymbol } from 'expo-symbols';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AccountSheet } from '@/components/AccountSheet';
import { useDashboardData, useResourcesQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { type EduPiSkinPreference, useTheme } from '@/theme';
import {
  Avatar,
  Card,
  type CardTone,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  useToast,
} from '@/ui';

type ResourceShelfKind = 'materials' | 'memories';

interface BentoTileSpec {
  id: string;
  title: string;
  subtitle: string;
  icon: SFSymbol;
  tone: Exclude<CardTone, 'surface'>;
  count?: number;
  badge?: string;
  onPress: () => void;
}

export default function WorkbenchScreen() {
  const { colors, fonts, skinPreference, setSkinPreference, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { accountLabel, activeWorkspace, session } = useSession();
  const { query, tasks, reviewTasks, calendar, timetable } = useDashboardData();

  const [accountOpen, setAccountOpen] = useState(false);
  const [resourceShelf, setResourceShelf] = useState<ResourceShelfKind | null>(null);
  const resourcesQuery = useResourcesQuery(resourceShelf ?? 'materials', resourceShelf !== null);

  const notifyPlanned = (name: string) => {
    showToast(`${name}将在下一阶段接入`, 'info');
  };

  const handleSkinChange = (next: EduPiSkinPreference) => {
    setSkinPreference(next);
    const label = next === 'obsidian' ? '曜石黑金' : next === 'parchment' ? '羊皮古纸' : '跟随系统';
    showToast(`皮肤已切换：${label}`, 'info');
  };

  const featuredTiles: BentoTileSpec[] = [
    {
      id: 'tasks',
      title: '任务看板',
      subtitle: '待办与进度',
      icon: 'checklist',
      tone: 'peach',
      count: tasks.length,
      onPress: () => notifyPlanned('任务编辑与流转'),
    },
    {
      id: 'calendar',
      title: '校历课表',
      subtitle: '学期与周课表',
      icon: 'calendar',
      tone: 'honey',
      count: calendar.length + timetable.length,
      onPress: () => notifyPlanned('校历与课表管理'),
    },
    {
      id: 'memories',
      title: '教育记忆',
      subtitle: '长期教学上下文',
      icon: 'brain.head.profile',
      tone: 'mint',
      badge: '可浏览',
      onPress: () => setResourceShelf('memories'),
    },
    {
      id: 'materials',
      title: '材料库',
      subtitle: '讲义与参考卷',
      icon: 'folder.fill',
      tone: 'honey',
      badge: '可浏览',
      onPress: () => setResourceShelf('materials'),
    },
    {
      id: 'review',
      title: '待审核',
      subtitle: 'AI 提取事实',
      icon: 'checkmark.shield.fill',
      tone: 'berry',
      count: reviewTasks.length > 0 ? reviewTasks.length : undefined,
      badge: reviewTasks.length === 0 ? '即将推出' : undefined,
      onPress: () => notifyPlanned('审核中心'),
    },
    {
      id: 'teaching',
      title: '课前准备',
      subtitle: '备课与课堂练',
      icon: 'book.closed.fill',
      tone: 'sakura',
      badge: '即将推出',
      onPress: () => notifyPlanned('课前准备'),
    },
  ];

  return (
    <Screen
      title="工作台"
      eyebrow="MODULES · WORKBENCH"
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
      }}
      headerRight={
        <IconButton
          icon="person.crop.circle"
          accessibilityLabel="账户与皮肤"
          variant="surface"
          size={36}
          onPress={() => setAccountOpen(true)}
        />
      }>
      {/* 2-Column Hermes Framed Bento Modules */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader title="核心模块" />
        <View style={styles.bentoGrid}>
          {featuredTiles.map((tile, index) => {
            const palette = colors.candy[tile.tone];
            return (
              <View key={tile.id} style={styles.bentoCell}>
                <Card
                  tone={tile.tone}
                  padding="md"
                  enteringDelay={35 + index * 40}
                  onPress={tile.onPress}
                  style={styles.bentoCard}>
                  <View style={styles.bentoTopRow}>
                    <View
                      style={[
                        styles.bentoIcon,
                        { backgroundColor: palette.soft, borderColor: palette.border },
                      ]}>
                      <SymbolIcon name={tile.icon} size={18} color={palette.fg} weight="semibold" />
                    </View>
                    {typeof tile.count === 'number' ? (
                      <RollingNumber
                        value={tile.count}
                        padDigits={2}
                        lineHeight={26}
                        style={{
                          fontFamily: fonts.mono,
                          fontSize: 22,
                          fontWeight: '700',
                          color: palette.fg,
                        }}
                      />
                    ) : tile.badge ? (
                      <Pill label={tile.badge} tone={tile.tone} />
                    ) : null}
                  </View>

                  <View style={{ marginTop: 14, gap: 2 }}>
                    <Text style={[typography.headline, { color: colors.text }]}>{tile.title}</Text>
                    <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                      {tile.subtitle}
                    </Text>
                  </View>
                </Card>
              </View>
            );
          })}
        </View>
      </View>

      {/* Hermes Built-in Skin Switcher */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader title="皮肤引擎 · /skin" />
        <Card padding="md">
          <SegmentedControl<EduPiSkinPreference>
            value={skinPreference}
            onChange={handleSkinChange}
            options={[
              { value: 'obsidian', label: '曜石黑金' },
              { value: 'parchment', label: '羊皮古纸' },
              { value: 'system', label: '跟随系统' },
            ]}
          />
        </Card>
      </View>

      {/* Secondary Modules */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader title="成长与洞察" />
        <GroupedList>
          <Row
            title="洞察分析"
            subtitle="班级共性趋势与学情"
            icon="chart.bar.xaxis"
            iconTone="mint"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('洞察分析')}
          />
          <Row
            title="成长档案"
            subtitle="学生阶段成长对比"
            icon="sparkles"
            iconTone="honey"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('成长档案')}
          />
          <Row
            title="提醒中心"
            subtitle="事项到期与通知续聊"
            icon="bell.fill"
            iconTone="peach"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('提醒中心')}
          />
        </GroupedList>
      </View>

      {/* Teacher Account Card */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader title="账户与工作区" />
        <Card padding="md" onPress={() => setAccountOpen(true)}>
          <View style={styles.accountRow}>
            <Avatar name={accountLabel || '老师'} seed={session?.user.id} size={46} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[typography.headline, { color: colors.text }]}>
                {accountLabel || '账户设置'}
              </Text>
              <Text
                numberOfLines={1}
                style={[typography.footnote, { color: colors.textMuted, fontFamily: fonts.mono }]}>
                {activeWorkspace
                  ? `WS · ${activeWorkspace.id.slice(0, 8).toUpperCase()}`
                  : '未选择工作区'}
              </Text>
            </View>
            <Pill label="管理" tone="honey" />
          </View>
        </Card>
      </View>

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      <Sheet
        visible={resourceShelf !== null}
        title={resourceShelf === 'memories' ? '教育记忆' : '材料库'}
        onClose={() => setResourceShelf(null)}>
        {resourcesQuery.isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </View>
        ) : resourcesQuery.error ? (
          <EmptyState
            mood="dizzy"
            title="读取失败"
            message={
              resourcesQuery.error instanceof Error
                ? resourcesQuery.error.message
                : '请稍后重试。'
            }
            actionLabel="重试"
            onAction={() => {
              void resourcesQuery.refetch();
            }}
          />
        ) : (resourcesQuery.data?.length ?? 0) > 0 ? (
          <GroupedList>
            {resourcesQuery.data!.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                subtitle={item.detail || undefined}
                subtitleLines={2}
                icon={resourceShelf === 'memories' ? 'brain.head.profile' : 'doc.text.fill'}
                iconTone={resourceShelf === 'memories' ? 'mint' : 'honey'}
              />
            ))}
          </GroupedList>
        ) : (
          <EmptyState
            mood="sleepy"
            title={resourceShelf === 'memories' ? '暂无教育记忆' : '暂无已接收材料'}
          />
        )}
        <Text style={[typography.caption1, { color: colors.textDim, textAlign: 'center' }]}>
          只读列表
        </Text>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bentoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -5,
  },
  bentoCell: {
    width: '50%',
    padding: 5,
  },
  bentoCard: {
    minHeight: 112,
    justifyContent: 'space-between',
  },
  bentoTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bentoIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
