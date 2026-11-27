import { type Href, useRouter } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import {
  endAiLiveActivity,
  getLiveActivityStatus,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  getWslhSecondaryFeatureGroups,
  type WslhSecondaryFeature,
} from '@/api/wslh';
import { useWslhNoticesQuery, useWslhRecordingsQuery } from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { SpaceClassroomSheet } from '@/components/SpaceClassroomSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { SpaceInsightsSheet } from '@/components/SpaceInsightsSheet';
import { SpaceMaterialsSheet } from '@/components/SpaceMaterialsSheet';
import { SpaceMemoriesSheet } from '@/components/SpaceMemoriesSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { UrgentCallSettingsSheet } from '@/components/UrgentCallSettingsSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhNoticeLibrarySheet } from '@/components/WslhRiskAndNoticeSheets';
import { WslhWebViewSheet } from '@/components/WslhWebViewSheet';
import {
  useAiModelConfigQuery,
  useDashboardData,
  useFactsQuery,
  useHarnessQuery,
  useMaterialsQuery,
  useMemoriesQuery,
  useRemindersQuery,
  useWorkspaceConnectorsQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

export default function ArchiveScreen() {
  const { spacing } = useTheme();
  const router = useRouter();
  const { showToast } = useToast();
  const { accountLabel, activeWorkspace } = useSession();
  const wslh = useWslhSession();
  const { query, reviewTasks, students } = useDashboardData();
  const materialsQuery = useMaterialsQuery(true);
  const memoriesQuery = useMemoriesQuery(true);
  const factsQuery = useFactsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);
  const harnessQuery = useHarnessQuery(true);
  const connectorsQuery = useWorkspaceConnectorsQuery(true);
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
  const [urgentCallOpen, setUrgentCallOpen] = useState(false);

  // Wslh recordings, notice templates & collapsible secondary WebView modules
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [noticeLibraryOpen, setNoticeLibraryOpen] = useState(false);
  const [showMoreWslh, setShowMoreWslh] = useState(false);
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
      hideTitle
      background="plain"
      refreshing={
        query.isRefetching ||
        materialsQuery.isRefetching ||
        memoriesQuery.isRefetching ||
        factsQuery.isRefetching ||
        remindersQuery.isRefetching ||
        harnessQuery.isRefetching ||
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
        if (wslh.linked) {
          void wslh.refreshAuthContext();
          void wslhRecordingsQuery.refetch();
          void wslhNoticesQuery.refetch();
        }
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
            title="本周教学重点与课后反思"
            subtitle="管理周教学重点与课后 30 秒复盘，直连 L4 主动备课"
            icon="flag.fill"
            iconTone="accent"
            chevron
            onPress={() => setTeachingNotesOpen(true)}
          />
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
            title="知识与关系图谱"
            subtitle="全屏交互画布 · 知识图谱、同伴关系与家校人物图"
            icon="point.3.connected.trianglepath.dotted"
            iconTone="accent"
            chevron
            onPress={() => setGraphOpen(true)}
          />
          {wslh.linked ? (
            <>
              <Row
                title="谈话录音库"
                subtitle="原生录音上传、在线回放与语音转写（万事留痕）"
                icon="waveform"
                iconTone="accent"
                value={recordingsCount > 0 ? `${recordingsCount} 条` : undefined}
                chevron
                onPress={() => setRecordingsOpen(true)}
              />
              <Row
                title="通知模板库"
                subtitle="常用家长通知模板维护与一键发布班级任务"
                icon="megaphone"
                value={noticesCount > 0 ? `${noticesCount} 份` : undefined}
                chevron
                onPress={() => setNoticeLibraryOpen(true)}
              />
            </>
          ) : null}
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
            title="小派紧急来电（仿微信语音呼入）"
            subtitle="紧急事项响铃呼入手机 · 接听直接与小派语音对话（可立即或锁屏测试）"
            icon="phone.badge.waveform.fill"
            iconTone="accent"
            trailing={<Pill label="测试来电" tone="accent" />}
            chevron
            onPress={() => {
              triggerLightHaptic();
              setUrgentCallOpen(true);
            }}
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

      {/* Agent Harness, Wslh Homeroom Engine & Cloud/Desktop Space */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="双引擎与运行空间" />
        <GroupedList variant="flat">
          <Row
            title="万事留痕班务引擎"
            subtitle={
              wslh.linked
                ? `已连接 · ${wslh.activeClassName || '当前班级'} · 与微信小程序实时同步`
                : '未连接 · 绑定解锁考勤、积分、作业、风险台账与学校组织'
            }
            icon="person.3.sequence"
            iconTone={wslh.linked ? 'accent' : 'neutral'}
            trailing={
              <Pill label={wslh.linked ? '已连接' : '去绑定'} tone={wslh.linked ? 'accent' : 'neutral'} />
            }
            chevron
            onPress={() => setWslhConnectOpen(true)}
          />
          <Row
            title="运行空间切换"
            subtitle={`当前：${execLabel} · 可选云端空间或连接电脑`}
            icon={execTarget === 'desktop' ? 'desktopcomputer' : 'icloud'}
            iconTone="accent"
            chevron
            onPress={() => setAccountOpen(true)}
          />
          <Row
            title="智学网 · 学情双通直连"
            subtitle="内置全屏网页登录抓取 + 桌面同步自动上云 · AI 诊断并出分层卷"
            icon="chart.bar.doc.horizontal.fill"
            iconTone="accent"
            trailing={<Pill label="直连" tone="accent" />}
            chevron
            onPress={() => {
              triggerLightHaptic();
              router.push('/zhixue' as Href);
            }}
          />
          <Row
            title="灵动岛实时活动与 5 款桌面小组件"
            subtitle="点此触发 12 秒灵动岛演示；长按桌面空白处可添加 5 款 EduPi 小组件"
            icon="sparkles"
            iconTone="accent"
            trailing={<Pill label="测试灵动岛" tone="accent" />}
            onPress={() => {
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
              showToast('灵动岛已亮起！现在上滑回桌面或锁屏即可看到实时进度', 'success');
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
            }}
          />
          <Row
            title="中国生态连接器"
            subtitle="飞书、钉钉、企业微信、flomo、语雀、高德天气、WPS 与腾讯 ima"
            icon="link"
            iconTone={(connectorsQuery.data?.connected_count ?? 0) > 0 ? 'accent' : 'neutral'}
            trailing={
              <Pill
                label={
                  (connectorsQuery.data?.connected_count ?? 0) > 0
                    ? `已接入 ${connectorsQuery.data?.connected_count}`
                    : '12 生态'
                }
                tone={(connectorsQuery.data?.connected_count ?? 0) > 0 ? 'accent' : 'neutral'}
              />
            }
            chevron
            onPress={() => setConnectorsOpen(true)}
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

      {/* Collapsible Secondary Wslh & School Modules (Role-Aware, WebView-Backed) */}
      {wslh.linked && secondaryGroups.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <SectionHeader
            title={`更多班务与校级工作台（${secondaryCount}）`}
            actionLabel={showMoreWslh ? '收起' : '展开'}
            onAction={() => setShowMoreWslh((prev) => !prev)}
          />
          {showMoreWslh ? (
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
            ))
          ) : (
            <GroupedList variant="flat">
              <Row
                title="班级法庭、荣誉管理、学校组织与心理工作台"
                subtitle="按需展开并通过免登安全容器打开低频扩展页面"
                icon="square.stack.3d.up"
                chevron
                onPress={() => setShowMoreWslh(true)}
              />
            </GroupedList>
          )}
        </View>
      ) : null}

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
      <TeachingPrioritiesAndReflectionSheet
        visible={teachingNotesOpen}
        initialTab="priorities"
        onClose={() => setTeachingNotesOpen(false)}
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
