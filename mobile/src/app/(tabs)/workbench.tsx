import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { AccountSheet } from '@/components/AccountSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { SpaceInsightsSheet } from '@/components/SpaceInsightsSheet';
import { SpaceMaterialsSheet } from '@/components/SpaceMaterialsSheet';
import { SpaceMemoriesSheet } from '@/components/SpaceMemoriesSheet';
import {
  useAiModelConfigQuery,
  useDashboardData,
  useFactsQuery,
  useMaterialsQuery,
  useMemoriesQuery,
  useRemindersQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import { GroupedList, IconButton, Pill, Row, Screen, SectionHeader } from '@/ui';

export default function WorkbenchScreen() {
  const { spacing } = useTheme();
  const router = useRouter();
  const { accountLabel, activeWorkspace } = useSession();
  const { query, reviewTasks, students } = useDashboardData();
  const materialsQuery = useMaterialsQuery(true);
  const memoriesQuery = useMemoriesQuery(true);
  const factsQuery = useFactsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);

  const [accountOpen, setAccountOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);

  const materialsCount = materialsQuery.data?.length ?? 0;
  const memoriesCount = memoriesQuery.data?.length ?? 0;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;
  const pendingRemindersCount = (remindersQuery.data ?? []).filter(
    (r) => !r.acknowledged_at,
  ).length;
  const totalReviewBadge = pendingFactsCount + reviewTasks.length;

  const openChatWithPrompt = (prompt: string) => {
    router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
  };

  return (
    <Screen
      title="空间"
      eyebrow="资料、洞察与云端协作"
      background="plain"
      refreshing={
        query.isRefetching ||
        materialsQuery.isRefetching ||
        memoriesQuery.isRefetching ||
        factsQuery.isRefetching ||
        remindersQuery.isRefetching
      }
      onRefresh={() => {
        void query.refetch();
        void materialsQuery.refetch();
        void memoriesQuery.refetch();
        void factsQuery.refetch();
        void remindersQuery.refetch();
        void aiConfigQuery.refetch();
      }}
      headerRight={
        <IconButton
          icon="ellipsis"
          accessibilityLabel="账户与设置"
          variant="ghost"
          size={34}
          onPress={() => setAccountOpen(true)}
        />
      }>
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="资料库" />
        <GroupedList variant="flat">
          <Row
            title="教育记忆"
            subtitle="教学偏好与长期上下文，支持新增与修订"
            icon="brain.head.profile"
            value={memoriesCount > 0 ? `${memoriesCount} 条` : undefined}
            chevron
            onPress={() => setMemoriesOpen(true)}
          />
          <Row
            title="材料库"
            subtitle="讲义、试卷与照片上传及版本恢复"
            icon="folder"
            value={materialsCount > 0 ? `${materialsCount} 份` : undefined}
            chevron
            onPress={() => setMaterialsOpen(true)}
          />
          <Row
            title="班级方案"
            subtitle="成绩分析、座位表与值日安排"
            icon="square.grid.2x2"
            chevron
            onPress={() => setClassroomOpen(true)}
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="洞察、提醒与审核" />
        <GroupedList variant="flat">
          <Row
            title="洞察与成长对比"
            subtitle={`基于当前 ${students.length} 名学生档案的掌握度分布与重点跟进`}
            icon="chart.bar.xaxis"
            chevron
            onPress={() => setInsightsOpen(true)}
          />
          <Row
            title="提醒收件箱"
            subtitle="查看已安排的待办提醒并一键进入 AI 续聊"
            icon="bell"
            iconTone={pendingRemindersCount > 0 ? 'accent' : 'neutral'}
            trailing={
              pendingRemindersCount > 0 ? (
                <Pill label={`${pendingRemindersCount}`} tone="accent" />
              ) : undefined
            }
            chevron
            onPress={() => setRemindersOpen(true)}
          />
          <Row
            title="审核中心"
            subtitle="教学事实采纳、驳回与回收站恢复"
            icon="checkmark.shield"
            iconTone={totalReviewBadge > 0 ? 'accent' : 'neutral'}
            trailing={
              totalReviewBadge > 0 ? (
                <Pill label={`${totalReviewBadge}`} tone="accent" />
              ) : undefined
            }
            chevron
            onPress={() => setFactsOpen(true)}
          />
          <Row
            title="课前准备"
            subtitle="结合今日课表与学情生成教案与随堂练习"
            icon="book.closed"
            chevron
            onPress={() =>
              openChatWithPrompt(
                '请结合我最近的课表、教学记忆与班级学情，帮我准备下一节课的课前准备方案和随堂小测（含参考答案）。',
              )
            }
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="云端 AI 与工作区" />
        <GroupedList variant="flat">
          <Row
            title="云端 AI 模型"
            subtitle={
              aiConfigQuery.data?.active_source
                ? `${aiConfigQuery.data.provider} · ${aiConfigQuery.data.model_id}`
                : '配置 DeepSeek / 智谱 / 自定义 API 通道'
            }
            icon="sparkles"
            iconTone={aiConfigQuery.data?.active_source ? 'accent' : 'neutral'}
            chevron
            onPress={() => setAiConfigOpen(true)}
          />
          <Row
            title={accountLabel || '账户设置'}
            subtitle={
              activeWorkspace
                ? `当前工作区 · ${activeWorkspace.id.slice(0, 8).toUpperCase()}`
                : '未选择工作区'
            }
            icon="person.crop.circle"
            chevron
            onPress={() => setAccountOpen(true)}
          />
        </GroupedList>
      </View>

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <AiModelConfigSheet visible={aiConfigOpen} onClose={() => setAiConfigOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <SpaceInsightsSheet visible={insightsOpen} onClose={() => setInsightsOpen(false)} />
      <SpaceMaterialsSheet visible={materialsOpen} onClose={() => setMaterialsOpen(false)} />
      <SpaceMemoriesSheet visible={memoriesOpen} onClose={() => setMemoriesOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />
    </Screen>
  );
}
