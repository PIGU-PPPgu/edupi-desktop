// Editorial Archive & Space Hub (「积累」 Tab — M38 Redesign)
// Clean Apple/Notion hierarchy:
//   1. Compact Space & 4-Metric Tappable Overview Card (Materials / Memories / Pending Confirm / Reminders)
//   2. 2x2 High-Frequency Core Tile Grid (Weekly Focus / Knowledge Graph / Live Zhixue / Urgent Call)
//   3. Two Scannable Lists (Teaching Archives & Engines/Connectors) — zero duplicate rows, zero noisy copy
//   4. Collapsible Labs & Extended Modules drawer (Live Activity demo, Space & Account, Wslh secondary)

import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  endAiLiveActivity,
  getLiveActivityStatus,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  eraseCoreUsageDataApi,
  fetchCoreUsagePrivacy,
  fetchZhixueStatus,
  setCoreUsageConsentApi,
} from '@/api';
import {
  getWslhSecondaryFeatureGroups,
  type WslhSecondaryFeature,
} from '@/api/wslh';
import { useWslhNoticesQuery, useWslhRecordingsQuery } from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { BetaAdminSheet } from '@/components/BetaAdminSheet';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { CoreCapabilitiesSheet } from '@/components/CoreCapabilitiesSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { OnboardingWelcomeModal } from '@/components/OnboardingGuide';
import {
  ProactiveDeliveryPolicySheet,
  summarizeDeliverablePolicy,
} from '@/components/ProactiveDeliveryPolicySheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { SpaceInsightsSheet } from '@/components/SpaceInsightsSheet';
import { SpaceMaterialsSheet } from '@/components/SpaceMaterialsSheet';
import { SpaceMemoriesSheet } from '@/components/SpaceMemoriesSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { UrgentCallSettingsSheet } from '@/components/UrgentCallSettingsSheet';
import { ReleaseChangelogSheet } from '@/components/WhatsNewModal';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhNoticeLibrarySheet } from '@/components/WslhRiskAndNoticeSheets';
import { WslhWebViewSheet } from '@/components/WslhWebViewSheet';
import {
  useAiModelConfigQuery,
  useChatSessionsQuery,
  useDashboardData,
  useFactsQuery,
  useHarnessQuery,
  useL4CockpitQuery,
  useMaterialsQuery,
  useMemoriesQuery,
  useRemindersQuery,
  useSaveL4PolicyMutation,
  useWorkspaceConnectorsQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Card,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

import { CURRENT_APP_BUILD, CURRENT_APP_VERSION } from '@/utils/releaseNotes';

interface CoreTileItem {
  key: string;
  title: string;
  meta: string;
  icon: SFSymbol;
  highlight?: boolean;
  badge?: string;
  onPress: () => void;
}

export default function ArchiveScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const router = useRouter();
  const { showToast } = useToast();
  const { accountLabel, activeWorkspace, workspaceId } = useSession();
  const wslh = useWslhSession();
  const { query, reviewTasks, students, timetable, upcomingCalendar } = useDashboardData();
  const sessionsQuery = useChatSessionsQuery(true);
  const materialsQuery = useMaterialsQuery(true);
  const memoriesQuery = useMemoriesQuery(true);
  const factsQuery = useFactsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);
  const harnessQuery = useHarnessQuery(true);
  const l4CockpitQuery = useL4CockpitQuery(true);
  const saveL4PolicyMutation = useSaveL4PolicyMutation();
  const connectorsQuery = useWorkspaceConnectorsQuery(true);
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const wslhRecordingsQuery = useWslhRecordingsQuery(wslh.linked);
  const wslhNoticesQuery = useWslhNoticesQuery(wslh.linked);

  const [accountOpen, setAccountOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [classroomOpen, setClassroomOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [harnessOpen, setHarnessOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);
  const [coreCapOpen, setCoreCapOpen] = useState(false);
  const [betaAdminOpen, setBetaAdminOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [deliveryPolicyOpen, setDeliveryPolicyOpen] = useState(false);
  const privacyQuery = useQuery({
    queryKey: ['core-usage-privacy', workspaceId],
    queryFn: () => fetchCoreUsagePrivacy(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const isOwnerAccount = Boolean(aiConfigQuery.data?.quota?.is_owner);
  const [urgentCallOpen, setUrgentCallOpen] = useState(false);

  // Collapsible drawers (keep main screen calm & focused)
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [noticeLibraryOpen, setNoticeLibraryOpen] = useState(false);
  const [showLabsAndMore, setShowLabsAndMore] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [webViewFeature, setWebViewFeature] = useState<WslhSecondaryFeature | null>(null);

  const secondaryGroups = useMemo(
    () => (wslh.linked ? getWslhSecondaryFeatureGroups(wslh.authContext) : []),
    [wslh.authContext, wslh.linked],
  );
  const secondaryCount = useMemo(
    () => secondaryGroups.reduce((sum, g) => sum + g.items.length, 0),
    [secondaryGroups],
  );

  const materialsCount = materialsQuery.data?.length ?? 0;
  const memoriesCount = memoriesQuery.data?.length ?? 0;
  const recordingsCount = wslhRecordingsQuery.data?.items?.length ?? 0;
  const noticesCount = wslhNoticesQuery.data?.length ?? 0;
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
  const toolsCount = (harness?.builtin_tools?.length ?? 35) + (wslh.linked ? 20 : 0);
  const execTarget = harness?.execution_target || 'auto';
  const runtimePillLabel =
    execTarget === 'desktop'
      ? harness?.runtime?.desktop_online
        ? '电脑在线'
        : '电脑离线'
      : harness?.runtime?.desktop_online
        ? '电脑优先'
        : '云端在线';

  const zhixue = zhixueQuery.data;
  const latestZhixueSnap = zhixue?.snapshots?.[0] ?? null;
  const zhixueMeta = zhixue?.connected
    ? latestZhixueSnap?.avg_score_rate !== null && latestZhixueSnap?.avg_score_rate !== undefined
      ? `均分率 ${latestZhixueSnap.avg_score_rate}%`
      : zhixue.teacher_name || '已直连'
    : latestZhixueSnap
      ? `${latestZhixueSnap.class_name} 快照`
      : '扫码直连';

  const coreTiles: CoreTileItem[] = [
    {
      key: 'focus',
      title: '教学重点与反思',
      meta: '周重点 · 30 秒复盘',
      icon: 'flag.fill',
      onPress: () => {
        triggerLightHaptic();
        setTeachingNotesOpen(true);
      },
    },
    {
      key: 'graph',
      title: '知识与关系图谱',
      meta: `${students.length} 名学生 · 全屏画布`,
      icon: 'point.3.connected.trianglepath.dotted',
      onPress: () => {
        triggerLightHaptic();
        setGraphOpen(true);
      },
    },
    {
      key: 'zhixue',
      title: '智学网学情直连',
      meta: zhixueMeta,
      icon: 'chart.bar.doc.horizontal.fill',
      highlight: Boolean(zhixue?.connected),
      badge: zhixue?.connected ? '已连' : undefined,
      onPress: () => {
        triggerLightHaptic();
        router.push('/zhixue' as Href);
      },
    },
    {
      key: 'urgent_call',
      title: '小派紧急来电',
      meta: '仿微信呼入 · 语音汇报',
      icon: 'phone.badge.waveform.fill',
      highlight: true,
      badge: '体验',
      onPress: () => {
        triggerLightHaptic();
        setUrgentCallOpen(true);
      },
    },
  ];

  const metrics = [
    {
      key: 'materials',
      label: '材料库',
      value: materialsCount,
      accent: false,
      onPress: () => {
        triggerLightHaptic();
        setMaterialsOpen(true);
      },
    },
    {
      key: 'memories',
      label: '教育记忆',
      value: memoriesCount,
      accent: false,
      onPress: () => {
        triggerLightHaptic();
        setMemoriesOpen(true);
      },
    },
    {
      key: 'review',
      label: '待确认',
      value: totalReviewBadge,
      accent: totalReviewBadge > 0,
      onPress: () => {
        triggerLightHaptic();
        setFactsOpen(true);
      },
    },
    {
      key: 'reminders',
      label: '待提醒',
      value: pendingRemindersCount,
      accent: pendingRemindersCount > 0,
      onPress: () => {
        triggerLightHaptic();
        setRemindersOpen(true);
      },
    },
  ];

  const triggerLiveActivityDemo = () => {
    triggerLightHaptic();
    const st = getLiveActivityStatus();
    if (!st.ok || st.enabled === false) {
      showToast('请先在 iPhone「设置 → EduPi → 实时活动」中开启权限', 'warning');
      return;
    }
    const demoId = `demo-island-${Date.now()}`;
    const res = startOrUpdateAiLiveActivity({
      sessionId: demoId,
      activityKind: 'ai_task',
      status: 'running',
      taskTitle: '初二数学分层巩固卷',
      stepText: '正在排版 Word 文档（上滑回桌面看灵动岛）…',
      runnerLabel: '云端',
      progress: 0.58,
    });
    if (!res.ok) {
      showToast(`灵动岛启动受限：${res.error || '请在真机测试'}`, 'warning');
      return;
    }
    triggerSuccessHaptic();
    showToast('灵动岛已亮起！上滑回桌面或锁屏即可看到实时进度', 'success');
    setTimeout(() => {
      endAiLiveActivity({
        sessionId: demoId,
        status: 'completed',
        taskTitle: '初二数学分层巩固卷',
        stepText: '演示完成 · 实际生成任务会自动实时更新',
        fileName: '初二数学分层巩固卷.docx',
        dismissAfterSeconds: 12,
      });
    }, 10_000);
  };

  return (
    <Screen
      hideTitle
      background="plain"
      refreshing={
        query.isRefetching ||
        materialsQuery.isRefetching ||
        memoriesQuery.isRefetching ||
        factsQuery.isRefetching ||
        remindersQuery.isRefetching ||
        harnessQuery.isRefetching ||
        zhixueQuery.isRefetching ||
        wslhRecordingsQuery.isRefetching
      }
      onRefresh={() => {
        void query.refetch();
        void materialsQuery.refetch();
        void memoriesQuery.refetch();
        void factsQuery.refetch();
        void remindersQuery.refetch();
        void aiConfigQuery.refetch();
        void harnessQuery.refetch();
        void connectorsQuery.refetch();
        void zhixueQuery.refetch();
        if (wslh.linked) {
          void wslh.refreshAuthContext();
          void wslhRecordingsQuery.refetch();
          void wslhNoticesQuery.refetch();
        }
      }}
      headerRight={
        <IconButton
          icon="gearshape"
          accessibilityLabel="空间与账户设置"
          variant="ghost"
          size={34}
          onPress={() => setAccountOpen(true)}
        />
      }>
      {/* 1. Space Identity & 4-Metric Tappable Overview Card */}
      <Card variant="elevated" padding="md">
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setAccountOpen(true);
            }}
            style={styles.spaceHeader}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
                {accountLabel || '我的教学空间'}
              </Text>
              <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                {activeWorkspace
                  ? `工作区 ${activeWorkspace.id.slice(0, 8).toUpperCase()} · ${students.length} 名学生`
                  : '点击切换工作区与运行空间'}
              </Text>
            </View>
            <Pill label={runtimePillLabel} tone="accent" />
          </Pressable>

          <View style={[styles.metricRow, { borderTopColor: colors.separator }]}>
            {metrics.map((m) => (
              <Pressable
                key={m.key}
                accessibilityRole="button"
                onPress={m.onPress}
                style={({ pressed }) => [
                  styles.metricCell,
                  {
                    backgroundColor: m.accent ? colors.accentSoft : colors.surfaceSoft,
                    borderRadius: radii.md,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}>
                <Text
                  style={[
                    typography.title3,
                    {
                      color: m.accent ? colors.accent : colors.text,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {m.value}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption2,
                    {
                      color: m.accent ? colors.accent : colors.textMuted,
                      fontWeight: m.accent ? '600' : '500',
                    },
                  ]}>
                  {m.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Card>

      {/* 2. 2x2 High-Frequency Core Tile Grid */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="常用直达" />
        <View style={styles.tileGrid}>
          {coreTiles.map((tile) => (
            <Pressable
              key={tile.key}
              accessibilityRole="button"
              onPress={tile.onPress}
              style={({ pressed }) => [
                styles.tileCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: tile.highlight ? colors.accent + '44' : colors.separator,
                  borderRadius: radii.lg,
                  opacity: pressed ? 0.84 : 1,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}>
              <View style={styles.tileTop}>
                <View
                  style={[
                    styles.tileIconWrap,
                    {
                      backgroundColor: tile.highlight ? colors.accentSoft : colors.surfaceSoft,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon
                    name={tile.icon}
                    size={17}
                    color={tile.highlight ? colors.accent : colors.text}
                  />
                </View>
                {tile.badge ? <Pill label={tile.badge} tone="accent" /> : null}
              </View>
              <View style={{ gap: 2 }}>
                <Text numberOfLines={1} style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  {tile.title}
                </Text>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  {tile.meta}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>

      {/* 3. Teaching Archives & Class Plans */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="教学档案与班务" />
        <GroupedList variant="flat">
          <Row
            title="观察与成长洞察"
            subtitle={`${students.length} 名学生掌握度与重点跟进`}
            icon="chart.bar.xaxis"
            chevron
            onPress={() => setInsightsOpen(true)}
          />
          <Row
            title="班级方案"
            subtitle="成绩分析 · 座位表 · 值日安排"
            icon="square.grid.2x2"
            chevron
            onPress={() => setClassroomOpen(true)}
          />
          {wslh.linked ? (
            <>
              <Row
                title="谈话录音库"
                subtitle="原生录音 · 在线回放 · 转写"
                icon="waveform"
                iconTone="accent"
                value={recordingsCount > 0 ? `${recordingsCount} 条` : undefined}
                chevron
                onPress={() => setRecordingsOpen(true)}
              />
              <Row
                title="通知模板库"
                subtitle="家长通知模板与一键发布"
                icon="megaphone"
                value={noticesCount > 0 ? `${noticesCount} 份` : undefined}
                chevron
                onPress={() => setNoticeLibraryOpen(true)}
              />
            </>
          ) : null}
        </GroupedList>
      </View>

      {/* 4. AI Capabilities & Ecosystem Connectors */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="能力引擎与生态" />
        <GroupedList variant="flat">
          <Row
            title="主动交付权限与版式记忆"
            subtitle={(() => {
              const s = summarizeDeliverablePolicy(l4CockpitQuery.data);
              const styleLabel =
                l4CockpitQuery.data?.policy?.communicationStyle === 'detailed'
                  ? '详细'
                  : l4CockpitQuery.data?.policy?.communicationStyle === 'balanced'
                    ? '适中'
                    : '极简人话';
              return `${s.autoCount} 项直出成品 · ${s.configuredCount} 项已定版式 · ${styleLabel}`;
            })()}
            icon="sparkles.rectangle.stack"
            iconTone="accent"
            trailing={
              <Pill
                label={`${summarizeDeliverablePolicy(l4CockpitQuery.data).autoCount} 项直出`}
                tone="accent"
              />
            }
            chevron
            onPress={() => setDeliveryPolicyOpen(true)}
          />
          <Row
            title="万事留痕班务引擎"
            subtitle={wslh.linked ? `${wslh.activeClassName || '已连接'} · 小程序实时同步` : '绑定解锁考勤、积分与风险台账'}
            icon="person.3.sequence"
            iconTone={wslh.linked ? 'accent' : 'neutral'}
            trailing={
              <Pill label={wslh.linked ? '已连接' : '去绑定'} tone={wslh.linked ? 'accent' : 'neutral'} />
            }
            chevron
            onPress={() => setWslhConnectOpen(true)}
          />
          <Row
            title="中国生态连接器"
            subtitle="飞书 · 钉钉 · 企微 · flomo · 语雀 · WPS"
            icon="link"
            iconTone={(connectorsQuery.data?.connected_count ?? 0) > 0 ? 'accent' : 'neutral'}
            trailing={
              <Pill
                label={
                  (connectorsQuery.data?.connected_count ?? 0) > 0
                    ? `已接 ${connectorsQuery.data?.connected_count}`
                    : '12 生态'
                }
                tone={(connectorsQuery.data?.connected_count ?? 0) > 0 ? 'accent' : 'neutral'}
              />
            }
            chevron
            onPress={() => setConnectorsOpen(true)}
          />
          <Row
            title="Core 能力包 · 溯源 · 防错发"
            subtitle="4 大官方能力包 · R04 原文溯源 · 家长防错发 · 复盘流"
            icon="checkmark.shield"
            iconTone="accent"
            chevron
            onPress={() => setCoreCapOpen(true)}
          />
          <Row
            title="Agent Harness · 47 项 Core 技能与 MCP"
            subtitle={`${toolsCount} 工具 · ${enabledSkillsCount} 空间技能 · 47 Core 技能 · ${enabledMcpCount} MCP`}
            icon="cpu"
            iconTone="accent"
            chevron
            onPress={() => setHarnessOpen(true)}
          />
          <Row
            title="云端 AI 模型与密钥"
            subtitle={
              aiConfigQuery.data?.active_source
                ? `${aiConfigQuery.data.provider} · ${aiConfigQuery.data.model_id} · AES-256`
                : '需配置您自己的模型/语音/生图 Key（AES-256 加密）'
            }
            icon="sparkles"
            iconTone={aiConfigQuery.data?.active_source ? 'accent' : 'neutral'}
            chevron
            onPress={() => setAiConfigOpen(true)}
          />
        </GroupedList>
      </View>

      {/* 5. Collapsible Labs, System Settings & Extended Modules */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader
          title={`更多工具与设置${wslh.linked && secondaryCount > 0 ? `（含 ${secondaryCount} 项班务扩展）` : ''}`}
          actionLabel={showLabsAndMore ? '收起' : '展开'}
          onAction={() => {
            triggerLightHaptic();
            setShowLabsAndMore((prev) => !prev);
          }}
        />
        {showLabsAndMore ? (
          <View style={{ gap: spacing.sm }}>
            <GroupedList variant="flat">
              {isOwnerAccount ? (
                <Row
                  title="内测邀请码与成员管理"
                  subtitle="生成 TestFlight 邀请码 · 查看已邀请名单 · 管理配额"
                  icon="person.badge.key"
                  iconTone="accent"
                  trailing={<Pill label="Owner" tone="accent" />}
                  chevron
                  onPress={() => setBetaAdminOpen(true)}
                />
              ) : null}
              <Row
                title="新手入门教程"
                subtitle="30 秒看懂在哪填 Key、怎么用小派与高频玩法"
                icon="book.pages"
                iconTone="accent"
                chevron
                onPress={() => setOnboardingOpen(true)}
              />
              <Row
                title="更新日志（说人话版）"
                subtitle={`查看每次版本更新了什么 · ${CURRENT_APP_VERSION} (Build ${CURRENT_APP_BUILD})`}
                icon="sparkles.rectangle.stack"
                iconTone="accent"
                chevron
                onPress={() => setChangelogOpen(true)}
              />
              <Row
                title="使用数据隐私治理"
                subtitle={
                  privacyQuery.data?.privacy?.consent_enabled
                    ? '已授权本地/改进统计 · 点此关闭并清空记录'
                    : '默认关闭统计（零上传）· 点此切换授权'
                }
                icon="hand.raised"
                chevron
                onPress={() => {
                  if (!workspaceId) return;
                  const currentlyOn = Boolean(privacyQuery.data?.privacy?.consent_enabled);
                  void (currentlyOn
                    ? eraseCoreUsageDataApi(workspaceId)
                    : setCoreUsageConsentApi(workspaceId, true, 'local_only')
                  )
                    .then(() => {
                      triggerSuccessHaptic();
                      showToast(currentlyOn ? '已关闭统计并清空历史记录' : '已开启仅本地使用记录', 'success');
                      void privacyQuery.refetch();
                    })
                    .catch(() => showToast('隐私设置更新失败', 'error'));
                }}
              />
              <Row
                title="灵动岛与 5 款桌面小组件"
                subtitle="触发 12 秒灵动岛演示；长按桌面可添 5 款小组件"
                icon="rectangle.3.group"
                iconTone="accent"
                trailing={<Pill label="测试灵动岛" tone="accent" />}
                chevron
                onPress={triggerLiveActivityDemo}
              />
              <Row
                title="运行空间与账户管理"
                subtitle={`${runtimePillLabel} · ${accountLabel || '账户设置'}`}
                icon="person.crop.circle"
                chevron
                onPress={() => setAccountOpen(true)}
              />
            </GroupedList>

            {wslh.linked &&
              secondaryGroups.map((group) => (
                <View key={group.title} style={{ gap: spacing.xs }}>
                  <SectionHeader title={group.title} />
                  <GroupedList variant="flat">
                    {group.items.map((item) => (
                      <Row
                        key={item.id}
                        title={item.label}
                        subtitle={item.subtitle}
                        icon={item.icon as SFSymbol}
                        chevron
                        onPress={() => setWebViewFeature(item)}
                      />
                    ))}
                  </GroupedList>
                </View>
              ))}
          </View>
        ) : (
          <GroupedList variant="flat">
            <Row
              title="灵动岛演示、空间切换与扩展模块"
              subtitle="按需展开查看低频工具与班务扩展"
              icon="square.stack.3d.up"
              chevron
              onPress={() => {
                triggerLightHaptic();
                setShowLabsAndMore(true);
              }}
            />
          </GroupedList>
        )}
      </View>

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ChinaConnectorsSheet visible={connectorsOpen} onClose={() => setConnectorsOpen(false)} />
      <AiModelConfigSheet visible={aiConfigOpen} onClose={() => setAiConfigOpen(false)} />
      <HarnessSkillsMcpSheet visible={harnessOpen} onClose={() => setHarnessOpen(false)} />
      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <UrgentCallSettingsSheet visible={urgentCallOpen} onClose={() => setUrgentCallOpen(false)} />
      <SpaceInsightsSheet visible={insightsOpen} onClose={() => setInsightsOpen(false)} />
      <SpaceMaterialsSheet visible={materialsOpen} onClose={() => setMaterialsOpen(false)} />
      <SpaceMemoriesSheet visible={memoriesOpen} onClose={() => setMemoriesOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <SpaceClassroomSheet visible={classroomOpen} onClose={() => setClassroomOpen(false)} />
      <CoreCapabilitiesSheet visible={coreCapOpen} onClose={() => setCoreCapOpen(false)} />
      {isOwnerAccount ? (
        <BetaAdminSheet visible={betaAdminOpen} onClose={() => setBetaAdminOpen(false)} />
      ) : null}
      <ReleaseChangelogSheet visible={changelogOpen} onClose={() => setChangelogOpen(false)} />
      <OnboardingWelcomeModal
        visible={onboardingOpen}
        progress={{
          isOwner: isOwnerAccount,
          hasAiReady: isOwnerAccount || Boolean(aiConfigQuery.data?.has_custom_key),
          hasSchedule: timetable.length > 0 || upcomingCalendar.length > 0,
          hasStudents: students.length > 0 || wslh.linked,
          hasChat: (sessionsQuery.data?.sessions?.length ?? 0) > 0,
          voiceTrialRemaining: Number(aiConfigQuery.data?.quota?.voice_trial_remaining ?? 3),
        }}
        onClose={() => setOnboardingOpen(false)}
        onOpenAiConfig={() => setAiConfigOpen(true)}
        onOpenSchedule={() => router.push('/schedule' as Href)}
        onOpenClasses={() => router.push('/(tabs)/classes' as Href)}
        onOpenChatWithPrompt={(prompt) =>
          router.push({
            pathname: '/chat',
            params: prompt ? { prompt } : {},
          } as unknown as Href)
        }
      />
      <TeachingPrioritiesAndReflectionSheet
        visible={teachingNotesOpen}
        initialTab="priorities"
        onClose={() => setTeachingNotesOpen(false)}
      />

      <ProactiveDeliveryPolicySheet
        visible={deliveryPolicyOpen}
        onClose={() => setDeliveryPolicyOpen(false)}
        l4Cockpit={l4CockpitQuery.data ?? null}
        savingPolicy={saveL4PolicyMutation.isPending}
        onSavePolicy={(patch) => {
          void saveL4PolicyMutation
            .mutateAsync(patch)
            .then(() => {
              triggerSuccessHaptic();
              showToast('已同步主动交付策略', 'success');
            })
            .catch(() => showToast('同步策略失败，请稍后重试', 'error'));
        }}
        onStartStyleChat={(_type, prompt) => {
          router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
        }}
        onSavedToast={(msg) => showToast(msg, 'success')}
      />

      {wslh.linked ? (
        <>
          <WslhQuickNoteSheet
            key="archive-recordings"
            visible={recordingsOpen}
            initialTab="recordings"
            onClose={() => setRecordingsOpen(false)}
          />
          <WslhNoticeLibrarySheet
            visible={noticeLibraryOpen}
            onClose={() => setNoticeLibraryOpen(false)}
          />
          <WslhWebViewSheet feature={webViewFeature} onClose={() => setWebViewFeature(null)} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 2,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tileCard: {
    width: '48.3%',
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tileIconWrap: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
