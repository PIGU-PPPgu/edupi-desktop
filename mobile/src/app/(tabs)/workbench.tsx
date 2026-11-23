import React, { useState } from 'react';
import { View } from 'react-native';

import { AccountSheet } from '@/components/AccountSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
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
  useHarnessQuery,
  useMaterialsQuery,
  useMemoriesQuery,
  useRemindersQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import { GroupedList, IconButton, Pill, Row, Screen, SectionHeader } from '@/ui';

export default function ArchiveScreen() {
  const { spacing } = useTheme();
  const { accountLabel, activeWorkspace } = useSession();
  const { query, reviewTasks, students } = useDashboardData();
  const materialsQuery = useMaterialsQuery(true);
  const memoriesQuery = useMemoriesQuery(true);
  const factsQuery = useFactsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);
  const harnessQuery = useHarnessQuery(true);

  const [accountOpen, setAccountOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [harnessOpen, setHarnessOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);

  const materialsCount = materialsQuery.data?.length ?? 0;
  const memoriesCount = memoriesQuery.data?.length ?? 0;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;
  const pendingRemindersCount = (remindersQuery.data ?? []).filter(
    (r) => !r.acknowledged_at,
  ).length;
  const totalReviewBadge = pendingFactsCount + reviewTasks.length;

  const harness = harnessQuery.data;
  const enabledSkillsCount = (harness?.skills ?? []).filter((s) => s.enabled).length;
  const enabledMcpCount = (harness?.mcp_servers ?? []).filter((m) => m.enabled).length;
  const toolsCount = harness?.builtin_tools?.length ?? 14;
  const execTarget = harness?.execution_target || 'auto';
  const execLabel =
    execTarget === 'desktop'
      ? harness?.runtime?.desktop_online
        ? '电脑桌面端（在线）'
        : '电脑桌面端（离线）'
      : execTarget === 'cloud'
        ? '云端空间'
        : harness?.runtime?.desktop_online
          ? '自动 · 电脑优先'
          : '自动 · 云端空间';

  return (
    <Screen
      title="积累"
      eyebrow="长期记忆、材料与 Agent 能力"
      background="plain"
      refreshing={
        query.isRefetching ||
        materialsQuery.isRefetching ||
        memoriesQuery.isRefetching ||
        factsQuery.isRefetching ||
        remindersQuery.isRefetching ||
        harnessQuery.isRefetching
      }
      onRefresh={() => {
        void query.refetch();
        void materialsQuery.refetch();
        void memoriesQuery.refetch();
        void factsQuery.refetch();
        void remindersQuery.refetch();
        void aiConfigQuery.refetch();
        void harnessQuery.refetch();
      }}
      headerRight={
        <IconButton
          icon="ellipsis"
          accessibilityLabel="空间与账户"
          variant="ghost"
          size={34}
          onPress={() => setAccountOpen(true)}
        />
      }>
      {/* Desktop Group: 长期积累 */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="长期积累" />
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
            title="观察与成长洞察"
            subtitle={`基于当前 ${students.length} 名学生档案的掌握度分布与重点跟进`}
            icon="chart.bar.xaxis"
            chevron
            onPress={() => setInsightsOpen(true)}
          />
          <Row
            title="学生关系图谱"
            subtitle="学习图谱、同伴互动图谱与家校人物图"
            icon="point.3.connected.trianglepath.dotted"
            chevron
            onPress={() => setGraphOpen(true)}
          />
        </GroupedList>
      </View>

      {/* Desktop Group: 控制与材料 */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="材料与审核" />
        <GroupedList variant="flat">
          <Row
            title="材料库"
            subtitle="讲义、试卷与照片上传及版本恢复"
            icon="folder"
            value={materialsCount > 0 ? `${materialsCount} 份` : undefined}
            chevron
            onPress={() => setMaterialsOpen(true)}
          />
          <Row
            title="待我确认"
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
            title="提醒收件箱"
            subtitle="查看已安排提醒并一键进入 AI 续聊"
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
            title="班级方案"
            subtitle="成绩分析、座位表与值日安排"
            icon="square.grid.2x2"
            chevron
            onPress={() => setClassroomOpen(true)}
          />
        </GroupedList>
      </View>

      {/* Agent Harness, MCP, Skills & Cloud/Desktop Space */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="Agent 能力与运行空间" />
        <GroupedList variant="flat">
          <Row
            title="运行空间切换"
            subtitle={`当前：${execLabel} · 可选云端空间或连接电脑`}
            icon={execTarget === 'desktop' ? 'desktopcomputer' : 'icloud'}
            iconTone="accent"
            chevron
            onPress={() => setAccountOpen(true)}
          />
          <Row
            title="Agent Harness · Skills 与 MCP"
            subtitle={`${toolsCount} 云端工具 · ${enabledSkillsCount} Skills · ${enabledMcpCount} MCP`}
            icon="cpu"
            iconTone="accent"
            chevron
            onPress={() => setHarnessOpen(true)}
          />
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
                ? `数据工作区 · ${activeWorkspace.id.slice(0, 8).toUpperCase()}`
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
      <HarnessSkillsMcpSheet visible={harnessOpen} onClose={() => setHarnessOpen(false)} />
      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <SpaceInsightsSheet visible={insightsOpen} onClose={() => setInsightsOpen(false)} />
      <SpaceMaterialsSheet visible={materialsOpen} onClose={() => setMaterialsOpen(false)} />
      <SpaceMemoriesSheet visible={memoriesOpen} onClose={() => setMemoriesOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />
    </Screen>
  );
}
