// Dedicated Settings Screen (/settings)
// Separates ALL configuration, AI keys, connectors, delivery rules, privacy, invite codes & account
// cleanly out of the 「积累」 Teaching Asset Vault so teachers never confuse assets with settings.

import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  endAiLiveActivity,
  getLiveActivityStatus,
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import {
  eraseCoreUsageDataApi,
  fetchCoreUsagePrivacy,
  fetchQuestionBankStatuses,
  fetchZhixueStatus,
  setCoreUsageConsentApi,
} from '@/api';
import { AccountSheet } from '@/components/AccountSheet';
import { AgentMemoryPrefSheet } from '@/components/AgentMemoryPrefSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { BetaAdminSheet } from '@/components/BetaAdminSheet';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import { CoreCapabilitiesSheet } from '@/components/CoreCapabilitiesSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { OnboardingWelcomeModal } from '@/components/OnboardingGuide';
import {
  ProactiveDeliveryPolicySheet,
  summarizeDeliverablePolicy,
} from '@/components/ProactiveDeliveryPolicySheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { UrgentCallSettingsSheet } from '@/components/UrgentCallSettingsSheet';
import { VoiceModelConfigSheet } from '@/components/VoiceModelConfigSheet';
import { ReleaseChangelogSheet } from '@/components/WhatsNewModal';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { subscribeAppControlEvents } from '@/state/appControl';
import { useBotPrefs } from '@/state/botPrefs';
import {
  useAgentMemoryGovernanceQuery,
  useAiModelConfigQuery,
  useChatSessionsQuery,
  useDashboardData,
  useHarnessQuery,
  useL4CockpitQuery,
  useRemindersQuery,
  useSaveL4PolicyMutation,
  useVoiceModelConfigQuery,
  useWorkspaceConnectorsQuery,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import {
  ACCENT_PRESET_OPTIONS,
  type EduPiAppearancePreference,
  type EduPiFontScalePreset,
  FONT_SCALE_OPTIONS,
  getFontScaleLabel,
  useTheme,
} from '@/theme';
import {
  Card,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  type SegmentOption,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatRealtimeProviderBadge, getVoiceProtocolSpec } from '@/utils/botCallState';
import { CURRENT_APP_BUILD, CURRENT_APP_VERSION } from '@/utils/releaseNotes';

// M120: Module-level pure option definitions for root-level Settings Appearance Quick-Control Card
const APPEARANCE_MODE_OPTIONS: readonly SegmentOption<EduPiAppearancePreference>[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色纸面' },
  { value: 'dark', label: '深炭护眼' },
];

const FONT_SCALE_SEGMENT_OPTIONS: readonly SegmentOption<EduPiFontScalePreset>[] =
  FONT_SCALE_OPTIONS.map((opt) => ({
    value: opt.id,
    label: opt.label,
  }));

export default function SettingsScreen() {
  const {
    colors,
    isDark,
    radii,
    spacing,
    typography,
    appearancePreference,
    setAppearancePreference,
    accentPreset,
    setAccentPreset,
    fontScalePreset,
    setFontScalePreset,
  } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { accountLabel, workspaceId } = useSession();
  const wslh = useWslhSession();
  const { students, timetable, upcomingCalendar } = useDashboardData();

  const sessionsQuery = useChatSessionsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);
  const voiceConfigQuery = useVoiceModelConfigQuery(true);
  const botPrefs = useBotPrefs();
  const memoryGovQuery = useAgentMemoryGovernanceQuery(true);
  const harnessQuery = useHarnessQuery(true);
  const l4CockpitQuery = useL4CockpitQuery(true);
  const saveL4PolicyMutation = useSaveL4PolicyMutation();
  const connectorsQuery = useWorkspaceConnectorsQuery(true);
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 3 * 60_000,
    retry: false,
  });
  const questionBanksQuery = useQuery({
    queryKey: ['question-banks-status', workspaceId],
    queryFn: () => fetchQuestionBankStatuses(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 3 * 60_000,
    retry: false,
  });
  const connectedQuestionBanks = (questionBanksQuery.data ?? []).filter((p) => p.connected);
  const privacyQuery = useQuery({
    queryKey: ['core-usage-privacy', workspaceId],
    queryFn: () => fetchCoreUsagePrivacy(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 3 * 60_000,
    retry: false,
  });

  const [accountOpen, setAccountOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [voiceConfigOpen, setVoiceConfigOpen] = useState(false);
  const [harnessOpen, setHarnessOpen] = useState(false);
  const [coreCapOpen, setCoreCapOpen] = useState(false);
  const [betaAdminOpen, setBetaAdminOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [deliveryPolicyOpen, setDeliveryPolicyOpen] = useState(false);
  const [memoryGovOpen, setMemoryGovOpen] = useState(false);
  const [urgentCallOpen, setUrgentCallOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  // Allow voice/text agent to close any locally opened Settings modal cleanly
  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type !== 'close_sheet') return;
      const t = ev.sheet;
      if (t === 'all' || t === 'current' || t === 'account') setAccountOpen(false);
      if (t === 'all' || t === 'current' || t === 'wslh_connect') setWslhConnectOpen(false);
      if (t === 'all' || t === 'current' || t === 'connectors') setConnectorsOpen(false);
      if (t === 'all' || t === 'current' || t === 'ai_config') {
        setAiConfigOpen(false);
        setVoiceConfigOpen(false);
      }
      if (t === 'all' || t === 'current' || t === 'harness_skills') setHarnessOpen(false);
      if (t === 'all' || t === 'current' || t === 'core_capabilities') setCoreCapOpen(false);
      if (t === 'all' || t === 'current') setBetaAdminOpen(false);
      if (t === 'all' || t === 'current' || t === 'changelog') setChangelogOpen(false);
      if (t === 'all' || t === 'current' || t === 'delivery_policy') setDeliveryPolicyOpen(false);
      if (t === 'all' || t === 'current') setMemoryGovOpen(false);
      if (t === 'all' || t === 'current' || t === 'urgent_call') setUrgentCallOpen(false);
      if (t === 'all' || t === 'current' || t === 'reminders') setRemindersOpen(false);
      if (t === 'all' || t === 'current' || t === 'onboarding') setOnboardingOpen(false);
    });
  }, []);

  const appearanceSummary = `${
    appearancePreference === 'dark'
      ? '深色'
      : appearancePreference === 'light'
        ? '浅色'
        : '跟随系统'
  } · ${
    ACCENT_PRESET_OPTIONS.find((opt) => opt.id === accentPreset)?.label || '默认'
  } · ${getFontScaleLabel(fontScalePreset)}字号`;

  const isOwnerAccount = Boolean(aiConfigQuery.data?.quota?.is_owner);
  const savedVoiceRt = voiceConfigQuery.data?.voice_realtime ?? aiConfigQuery.data?.voice_realtime;
  const activeVoiceProvider = savedVoiceRt?.active_provider ?? botPrefs.provider;
  const activeVoiceName =
    activeVoiceProvider === 'custom'
      ? savedVoiceRt?.custom?.voice || botPrefs.voice
      : savedVoiceRt?.active_voice || botPrefs.voice;
  const voiceModelBadge = formatRealtimeProviderBadge(activeVoiceProvider, {
    label: savedVoiceRt?.custom?.label ?? botPrefs.customLabel,
    modelId: savedVoiceRt?.custom?.model_id ?? botPrefs.customModelId,
  });
  const voiceModelSubtitle =
    activeVoiceProvider === 'custom'
      ? `${savedVoiceRt?.custom?.model_id || botPrefs.customModelId || '自定义模型'} · ${getVoiceProtocolSpec(savedVoiceRt?.custom?.protocol ?? botPrefs.customProtocol).badge} · 音色 ${activeVoiceName}`
      : `音色 ${activeVoiceName} · 支持自定义 WSS 双工模型与一键测速`;
  const harness = harnessQuery.data;
  const enabledSkillsCount = (harness?.skills ?? []).filter((s) => s.enabled).length;
  const enabledMcpCount = (harness?.mcp_servers ?? []).filter((m) => m.enabled).length;
  const toolsCount = (harness?.builtin_tools?.length ?? 36) + (wslh.linked ? 20 : 0);
  const execTarget = harness?.execution_target || 'auto';
  const runtimePillLabel =
    execTarget === 'desktop'
      ? harness?.runtime?.desktop_online
        ? '电脑在线'
        : '电脑离线'
      : harness?.runtime?.desktop_online
        ? '电脑优先'
        : '云端在线';
  const pendingRemindersCount = (remindersQuery.data ?? []).filter((r) => !r.acknowledged_at).length;

  const deliverySummary = summarizeDeliverablePolicy(l4CockpitQuery.data);
  const styleLabel =
    l4CockpitQuery.data?.policy?.communicationStyle === 'detailed'
      ? '详细'
      : l4CockpitQuery.data?.policy?.communicationStyle === 'balanced'
        ? '适中'
        : '简洁直给';

  const triggerLiveActivityDemo = () => {
    triggerLightHaptic();
    const st = getLiveActivityStatus();
    if (!st.ok || st.enabled === false) {
      showToast('请先在 iPhone「设置 → EduPi → 实时活动」开启权限', 'warning');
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
    showToast('灵动岛已亮起！上滑回桌面或锁屏即可查看', 'success');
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
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 6,
            borderBottomColor: colors.separator,
            backgroundColor: colors.canvasPlain,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
          style={styles.backBtn}>
          <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>返回</Text>
        </Pressable>
        <Text style={[typography.headline, { color: colors.text }]}>设置</Text>
        <View style={styles.topRight} />
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.lg,
          paddingBottom: Math.max(insets.bottom, 20) + 28,
        }}>
        {/* M120: Root-level Editorial Appearance Quick-Control Card (Mode + 7 Swatches + 3-Tier Font Scale) */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="外观与阅读体验" />
          <Card variant="elevated" padding="md">
            <View style={{ gap: spacing.md }}>
              <View style={styles.appearanceHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <View
                    style={[
                      styles.appearanceIconBox,
                      { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                    ]}>
                    <SymbolIcon name="paintbrush.pointed.fill" size={14} color={colors.accent} />
                  </View>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    随手调外观
                  </Text>
                </View>
                <Pill label={appearanceSummary} tone="accent" size="sm" />
              </View>

              {/* 1. Appearance Mode */}
              <SegmentedControl
                options={APPEARANCE_MODE_OPTIONS}
                value={appearancePreference}
                onChange={(next) => {
                  triggerSelectionHaptic();
                  setAppearancePreference(next);
                }}
              />

              {/* 2. 7 Accent Swatches Inline Strip */}
              <View style={{ gap: 8 }}>
                <View style={styles.appearanceSubRow}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    主题强调色
                  </Text>
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                    {ACCENT_PRESET_OPTIONS.find((opt) => opt.id === accentPreset)?.label || '默认'}
                  </Text>
                </View>
                <View style={styles.swatchStrip}>
                  {ACCENT_PRESET_OPTIONS.map((opt) => {
                    const swatchColor = isDark ? opt.swatchDark : opt.swatchLight;
                    const active = accentPreset === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="button"
                        accessibilityLabel={`切换主题色为${opt.label}`}
                        onPress={() => {
                          triggerSelectionHaptic();
                          setAccentPreset(opt.id);
                        }}
                        style={({ pressed }) => [
                          styles.swatchRing,
                          {
                            borderColor: active ? swatchColor : 'transparent',
                            backgroundColor: active ? colors.surfaceSoft : 'transparent',
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}>
                        <View
                          style={[
                            styles.swatchDot,
                            {
                              backgroundColor: swatchColor,
                              borderColor: colors.surface,
                            },
                          ]}>
                          {active ? (
                            <SymbolIcon name="checkmark" size={10} color="#FFFFFF" weight="bold" />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* 3. Reading Font Scale */}
              <View style={{ gap: 6 }}>
                <View style={styles.appearanceSubRow}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    全局阅读字号
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {FONT_SCALE_OPTIONS.find((opt) => opt.id === fontScalePreset)?.desc || ''}
                  </Text>
                </View>
                <SegmentedControl
                  options={FONT_SCALE_SEGMENT_OPTIONS}
                  value={fontScalePreset}
                  onChange={(next) => {
                    triggerSelectionHaptic();
                    setFontScalePreset(next);
                  }}
                />
              </View>
            </View>
          </Card>
        </View>

        {/* Group 1: AI & Teaching Automation */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="小派助手与自动帮忙" />
          <GroupedList variant="flat">
            <Row
              title="云端 AI 模型与密钥"
              subtitle={
                aiConfigQuery.data?.active_source
                  ? `${aiConfigQuery.data.provider} · ${aiConfigQuery.data.model_id}`
                  : '配置模型、语音与生图密钥（加密保存）'
              }
              icon="key"
              chevron
              onPress={() => setAiConfigOpen(true)}
            />
            <Row
              title="实时语音双工模型"
              subtitle={voiceModelSubtitle}
              icon="waveform"
              value={voiceModelBadge}
              chevron
              onPress={() => setVoiceConfigOpen(true)}
            />
            <Row
              title="自动帮忙权限与排版习惯"
              subtitle={`${deliverySummary.autoCount} 项直出 · ${deliverySummary.configuredCount} 项已定版式 · ${styleLabel}`}
              icon="slider.horizontal.3"
              value={`${deliverySummary.autoCount} 项直出`}
              chevron
              onPress={() => setDeliveryPolicyOpen(true)}
            />
            <Row
              title="教学记忆与交付偏好"
              subtitle={
                memoryGovQuery.data
                  ? `${memoryGovQuery.data.total_memories} 条记忆 · 默认 ${memoryGovQuery.data.execution_prefs.default_doc_format === 'word_docx' ? 'Word' : 'PDF'} · ${memoryGovQuery.data.execution_prefs.direct_execute_without_asking ? '直出免反问' : '先确认选项'}`
                  : '管理长期教学记忆 · 默认 PDF/Word · 答案与自动验算开关'
              }
              icon="brain.head.profile"
              value={
                memoryGovQuery.data
                  ? `${memoryGovQuery.data.total_memories} 条`
                  : undefined
              }
              chevron
              onPress={() => setMemoryGovOpen(true)}
            />
            <Row
              title="教学技能与工具扩展"
              subtitle={`${toolsCount} 项工具 · ${enabledSkillsCount} 项技能 · ${enabledMcpCount} 项扩展`}
              icon="square.grid.2x2"
              chevron
              onPress={() => setHarnessOpen(true)}
            />
            <Row
              title="教学规范与家校发送检查"
              subtitle="记录来源 · 发前确认 · 整理习惯"
              icon="checkmark.shield"
              chevron
              onPress={() => setCoreCapOpen(true)}
            />
          </GroupedList>
        </View>

        {/* Group 2: Campus Data & Connectors */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="校园数据与外部连接" />
          <GroupedList variant="flat">
            <Row
              title="智学网学情直连"
              subtitle={
                zhixueQuery.data?.connected
                  ? `已直连 · ${zhixueQuery.data.teacher_name || '教师端'}`
                  : '扫码绑定后一键抓作业、成绩与知识图谱'
              }
              icon="chart.bar.doc.horizontal.fill"
              value={zhixueQuery.data?.connected ? '已连接' : '去绑定'}
              chevron
              onPress={() => router.push('/zhixue' as Href)}
            />
            <Row
              title="公开搜题与题库组卷"
              subtitle={
                connectedQuestionBanks.length > 0
                  ? `免登录公开搜题已就绪 · 另接 ${connectedQuestionBanks.map((p) => p.short_name).join('、')}`
                  : '免登录全网找真题并勾选排 PDF/Word（可选接私有库）'
              }
              icon="books.vertical"
              value={connectedQuestionBanks.length > 0 ? `免登+${connectedQuestionBanks.length}` : '免登录'}
              chevron
              onPress={() => router.push('/question-bank' as Href)}
            />
            <Row
              title="万事留痕班务"
              subtitle={
                wslh.linked
                  ? `${wslh.activeClassName || '已连接'} · 小程序实时同步`
                  : '绑定同步考勤、积分、值日与风险台账'
              }
              icon="person.3.sequence"
              value={wslh.linked ? '已连接' : '去绑定'}
              chevron
              onPress={() => setWslhConnectOpen(true)}
            />
            <Row
              title="中国生态连接器"
              subtitle="飞书 · 钉钉 · 企微 · flomo · 语雀 · WPS"
              icon="link"
              value={
                (connectorsQuery.data?.connected_count ?? 0) > 0
                  ? `已接 ${connectorsQuery.data?.connected_count}`
                  : '12 项'
              }
              chevron
              onPress={() => setConnectorsOpen(true)}
            />
          </GroupedList>
        </View>

        {/* Group 3: Alerts & Privacy */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="提醒、来电与隐私" />
          <GroupedList variant="flat">
            <Row
              title="待办提醒收件箱"
              subtitle="查看已排程提醒、免打扰时段与主动巡检决策"
              icon="bell"
              value={pendingRemindersCount > 0 ? `${pendingRemindersCount} 条` : undefined}
              chevron
              onPress={() => setRemindersOpen(true)}
            />
            <Row
              title="小派紧急来电"
              subtitle="重要事项主动语音呼入与铃声偏好"
              icon="phone.badge.waveform.fill"
              chevron
              onPress={() => setUrgentCallOpen(true)}
            />
            <Row
              title="使用数据隐私治理"
              subtitle={
                privacyQuery.data?.privacy?.consent_enabled
                  ? '已开启仅本地统计 · 点此关闭并清空记录'
                  : '默认关闭统计（零上传）· 点此切换'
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
                    showToast(currentlyOn ? '已关闭统计并清空记录' : '已开启仅本地记录', 'success');
                    void privacyQuery.refetch();
                  })
                  .catch(() => showToast('隐私设置更新失败', 'error'));
              }}
            />
            <Row
              title="灵动岛与桌面小组件"
              subtitle="演示灵动岛进度；长按桌面可添 5 款小组件"
              icon="rectangle.3.group"
              value="试一下"
              chevron
              onPress={triggerLiveActivityDemo}
            />
          </GroupedList>
        </View>

        {/* Group 4: Workspace, Beta Admin & About */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="外观、空间与关于" />
          <GroupedList variant="flat">
            <Row
              title="运行空间、账户与外观"
              subtitle={`${runtimePillLabel} · ${accountLabel || '账户设置'} · 深浅色与 7 套强调色`}
              icon="person.crop.circle"
              value={appearanceSummary}
              chevron
              onPress={() => setAccountOpen(true)}
            />
            {isOwnerAccount ? (
              <Row
                title="内测邀请码与成员管理"
                subtitle="生成邀请码 · 查看已激活名单 · 管理配额"
                icon="person.badge.key"
                value="管理员"
                chevron
                onPress={() => setBetaAdminOpen(true)}
              />
            ) : null}
            <Row
              title="新手入门教程"
              subtitle="30 秒了解密钥配置与常用协作方式"
              icon="book.pages"
              chevron
              onPress={() => setOnboardingOpen(true)}
            />
            <Row
              title="版本更新记录"
              subtitle={`当前版本 ${CURRENT_APP_VERSION} (Build ${CURRENT_APP_BUILD})`}
              icon="doc.text"
              chevron
              onPress={() => setChangelogOpen(true)}
            />
          </GroupedList>
        </View>
      </ScrollView>

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <AgentMemoryPrefSheet visible={memoryGovOpen} onClose={() => setMemoryGovOpen(false)} />
      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ChinaConnectorsSheet visible={connectorsOpen} onClose={() => setConnectorsOpen(false)} />
      <AiModelConfigSheet
        visible={aiConfigOpen}
        onClose={() => setAiConfigOpen(false)}
        onOpenVoiceConfig={() => {
          setAiConfigOpen(false);
          setVoiceConfigOpen(true);
        }}
      />
      <VoiceModelConfigSheet
        visible={voiceConfigOpen}
        onClose={() => setVoiceConfigOpen(false)}
      />
      <HarnessSkillsMcpSheet visible={harnessOpen} onClose={() => setHarnessOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <UrgentCallSettingsSheet visible={urgentCallOpen} onClose={() => setUrgentCallOpen(false)} />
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
              showToast('已保存助手偏好', 'success');
            })
            .catch(() => showToast('同步策略失败，请稍后重试', 'error'));
        }}
        onStartStyleChat={(_type, prompt) => {
          router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
        }}
        onSavedToast={(msg) => showToast(msg, 'success')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minWidth: 64,
  },
  topRight: {
    minWidth: 64,
  },
  appearanceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  appearanceIconBox: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appearanceSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  swatchStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  swatchRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
