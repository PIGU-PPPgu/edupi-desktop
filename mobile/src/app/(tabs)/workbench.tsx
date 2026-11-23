import React, { useState } from 'react';
import { Text, View } from 'react-native';

import { AccountSheet } from '@/components/AccountSheet';
import { useDashboardData, useResourcesQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonCard,
  useToast,
} from '@/ui';

type ResourceShelfKind = 'materials' | 'memories';

export default function WorkbenchScreen() {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { accountLabel, activeWorkspace } = useSession();
  const { query, tasks, reviewTasks, calendar, timetable } = useDashboardData();

  const [accountOpen, setAccountOpen] = useState(false);
  const [resourceShelf, setResourceShelf] = useState<ResourceShelfKind | null>(null);
  const resourcesQuery = useResourcesQuery(resourceShelf ?? 'materials', resourceShelf !== null);

  const notifyPlanned = (name: string) => {
    showToast(`${name}将在下一阶段接入`, 'info');
  };

  return (
    <Screen
      title="工作台"
      eyebrow="全模块视图"
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
      }}
      headerRight={
        <IconButton
          icon="person.crop.circle"
          accessibilityLabel="账户与设置"
          variant="surface"
          size={36}
          onPress={() => setAccountOpen(true)}
        />
      }>
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="教师工作" />
        <GroupedList>
          <Row
            title="任务看板"
            subtitle="待办、推进与截止日期"
            icon="checklist"
            iconTone="accent"
            value={`${tasks.length}`}
            chevron
            onPress={() => notifyPlanned('任务编辑与流转')}
          />
          <Row
            title="校历与课表"
            subtitle="学期安排与周课表"
            icon="calendar"
            iconTone="neutral"
            value={`${calendar.length + timetable.length}`}
            chevron
            onPress={() => notifyPlanned('校历与课表管理')}
          />
          <Row
            title="教学与课前准备"
            subtitle="备课方案与课堂练习"
            icon="book.closed"
            iconTone="neutral"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('课前准备')}
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="长期积累" />
        <GroupedList>
          <Row
            title="教育记忆"
            subtitle="教学偏好与长期上下文"
            icon="brain.head.profile"
            iconTone="success"
            chevron
            onPress={() => setResourceShelf('memories')}
          />
          <Row
            title="洞察分析"
            subtitle="班级共性趋势与学情"
            icon="chart.bar.xaxis"
            iconTone="neutral"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('洞察分析')}
          />
          <Row
            title="成长档案"
            subtitle="学生阶段成长对比"
            icon="sparkles"
            iconTone="neutral"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('成长档案')}
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="控制与资源" />
        <GroupedList>
          <Row
            title="材料库"
            subtitle="讲义、试卷与参考材料"
            icon="folder"
            iconTone="accent"
            chevron
            onPress={() => setResourceShelf('materials')}
          />
          <Row
            title="待审核"
            subtitle="AI 提取事实与待确认事项"
            icon="checkmark.shield"
            iconTone={reviewTasks.length > 0 ? 'warning' : 'neutral'}
            trailing={
              reviewTasks.length > 0 ? (
                <Pill label={`${reviewTasks.length}`} tone="warning" />
              ) : (
                <Pill label="即将推出" tone="neutral" />
              )
            }
            onPress={() => notifyPlanned('审核中心')}
          />
          <Row
            title="提醒中心"
            subtitle="事项到期与通知续聊"
            icon="bell"
            iconTone="neutral"
            trailing={<Pill label="即将推出" tone="neutral" />}
            onPress={() => notifyPlanned('提醒中心')}
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="账户" />
        <GroupedList>
          <Row
            title={accountLabel || '账户设置'}
            subtitle={
              activeWorkspace
                ? `当前工作区 · ${activeWorkspace.id.slice(0, 8).toUpperCase()}`
                : '未选择工作区'
            }
            icon="person.crop.circle"
            iconTone="neutral"
            chevron
            onPress={() => setAccountOpen(true)}
          />
        </GroupedList>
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
            icon="exclamationmark.triangle"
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
                icon={resourceShelf === 'memories' ? 'brain.head.profile' : 'doc.text'}
                iconTone={resourceShelf === 'memories' ? 'success' : 'accent'}
              />
            ))}
          </GroupedList>
        ) : (
          <EmptyState
            icon={resourceShelf === 'memories' ? 'brain.head.profile' : 'folder'}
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
