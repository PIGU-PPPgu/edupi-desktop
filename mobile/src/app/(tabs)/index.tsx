import { useQuery } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import {
  type ArtifactRecord,
  type CommunicationStyleMode,
  type DeliverablePolicyMap,
  type DeliverableTypeId,
  fetchClassTrendsAndPreClass,
  fetchCrossSourceCareRadar,
  fetchL5MorningDesk,
  fetchNoticeCollections,
  fetchTempScheduleOverrides,
  fetchZhixueStatus,
  type L4PolicyConfig,
  runServerL4ProactiveScan,
  synthesizeVoiceTts,
} from '@/api';
import {
  useWslhAttendanceQuery,
  useWslhDashboardQuery,
  useWslhDismissMobileReminderMutation,
  useWslhDutyTodayQuery,
  useWslhGenerateHeartbeatMutation,
  useWslhHeartbeatQuery,
  useWslhMobileRemindersQuery,
  useWslhResolveHeartbeatMutation,
  useWslhRisksQuery,
  useWslhStudentsQuery,
} from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import { GlobalSearchSheet } from '@/components/GlobalSearchSheet';
import { refreshHeadlessJobs } from '@/api/headlessJobs';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { L5MorningDeskSection } from '@/components/L5MorningDeskSection';
import { PreClassOnStageCard } from '@/components/PreClassOnStageCard';
import { TodayProgressRing } from '@/components/TodayProgressRing';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { DailySparkFeedCard } from '@/components/DailySparkFeedCard';
import { OneSecondSparkCaptureSheet } from '@/components/OneSecondSparkCaptureSheet';
import { ParentReplyMagicSheet } from '@/components/ParentReplyMagicSheet';
import {
  EmergencyRescueSheet,
  PraiseCardStudioSheet,
} from '@/components/PraiseCardAndRescueSheets';
import { SnapExplainCameraSheet } from '@/components/SnapExplainCameraSheet';
import {
  GettingStartedCard,
  OnboardingWelcomeModal,
  type OnboardingProgressSnapshot,
} from '@/components/OnboardingGuide';
import {
  buildDeliverableChatPrompt,
  ProactiveDeliveryPolicySheet,
} from '@/components/ProactiveDeliveryPolicySheet';
import {
  ProactiveAutonomySheet,
  ProactivePulseSection,
} from '@/components/ProactivePulseSection';
import { QuickBatchIntakeSheet } from '@/components/QuickBatchIntakeSheet';
import { QuickSnapSheet } from '@/components/QuickSnapSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { TaskDetailSheet } from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import {
  CareRadarSheet,
  NoticeCollectionSheet,
} from '@/components/NoticeAndCareRadarSheets';
import { VoiceMultiStudentSheet } from '@/components/VoiceMultiStudentSheet';
import {
  WeeklyDigestSheet,
  WeeklyDigestWeekendBanner,
} from '@/components/WeeklyDigestSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhDutySheet } from '@/components/WslhDutyAndPeSheets';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhRiskDetailSheet } from '@/components/WslhRiskAndNoticeSheets';
import { subscribeAppControlEvents } from '@/state/appControl';
import { useResolvedClassRole } from '@/state/classRole';
import { useOfflineHomeroomQueue } from '@/state/offlineQueue';
import {
  type ProactivePulseItem,
  useSynthesizedProactivePulse,
} from '@/state/proactivePulse';
import {
  useAckReminderMutation,
  useAiModelConfigQuery,
  useArtifactsQuery,
  useChatSessionsQuery,
  useDashboardData,
  useFactsQuery,
  useHarnessQuery,
  useL4CockpitQuery,
  useL4InsightFeedbackMutation,
  useL4OpportunityFeedbackMutation,
  usePullToRefresh,
  useRemindersQuery,
  useRunL4DreamMutation,
  useSaveL4PolicyMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  ContentReveal,
  EmptyState,
  GroupedList,
  IconButton,
  ListFoldFooter,
  MarkdownText,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare, printArtifactDocument } from '@/utils/artifactExport';
import { playBase64Audio, stopActiveAudioPlayback } from '@/utils/audioPlayback';
import { computeDayRhythm, getBeijingMinutesNow } from '@/utils/dayRhythm';
import {
  buildHomeCompanionDigest,
  buildMutedPulseRule,
  isPulseKeyMuted,
  pruneActiveMutedPulseRules,
  type MutedPulseRule,
} from '@/utils/homeCompanionDigest';
import { computeTodayRhythmMetrics } from '@/utils/todayRhythmMetrics';
import {
  buildWidgetCompanionFields,
  buildWidgetRhythmFields,
} from '@/utils/widgetSnapshotBuilder';
import { artifactToGeneratedFile, type GeneratedFileCardItem } from '@/utils/chatFileBlocks';
import { formatPeriodLabel, formatShortDate, formatTodayHeader, getTodayIso } from '@/utils/date';
import { useClassBellSettings } from '@/state/classBellStore';
import {
  buildClassroomDeepLink,
  buildPodiumDeepLink,
  formatSlotLessonTitle,
  resolveNextClassForWidgets,
  resolveSlotTiming,
} from '@/utils/classBellSchedule';
import {
  ensureNotificationSetup,
  getNotificationDiagnostics,
  sendTestSystemNotification,
  setActiveNotificationSoundMode,
  syncAllSystemNotifications,
  type NotificationDiagnostics,
} from '@/utils/notifications';
import type { NotificationSoundMode } from '@/utils/notificationScheduler';
import {
  getOnboardingState,
  patchOnboardingState,
  type OnboardingState,
} from '@/utils/onboarding';
import { formatOutboxItemCopyText, useOfflineOutbox } from '@/utils/offlineOutbox';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import { syncEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import {
  loadOfflineVoiceDrafts,
  type OfflineVoiceDraftItem,
  subscribeOfflineVoiceDrafts,
} from '@/utils/offlineVoiceDrafts';

const MUTED_PULSE_STORAGE_KEY = 'edupi_muted_pulse_rules_v1';

function plainPreview(text: string | null | undefined): string {
  if (!text) return '点击继续对话';
  return text.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim() || '点击继续对话';
}

function extractArtifactMarkdown(item: ArtifactRecord | null | undefined): string {
  if (!item) return '';
  const obj = item.artifact || {};
  if (typeof obj.content === 'string' && obj.content.trim()) return obj.content.trim();
  if (typeof obj.markdown === 'string' && obj.markdown.trim()) return obj.markdown.trim();
  if (typeof obj.preview_text === 'string' && obj.preview_text.trim()) return obj.preview_text.trim();
  if (typeof obj.summary === 'string' && obj.summary.trim()) return obj.summary.trim();
  return '';
}

export default function HomeScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const homeParams = useLocalSearchParams<{ open?: string }>();
  const { workspaceId, workspaceError, reloadWorkspaces } = useSession();
  const wslh = useWslhSession();
  const offlineQueue = useOfflineHomeroomQueue(wslh.linked);
  const handleOutboxAutoSynced = useCallback(
    (ev: { synced: number; syncedKinds?: string[] }) => {
      if (ev.synced <= 0) return;
      triggerSuccessHaptic();
      const hasHeadless = Array.isArray(ev.syncedKinds) && ev.syncedKinds.includes('headless_job');
      if (hasHeadless && workspaceId) {
        void refreshHeadlessJobs(workspaceId);
      }
      showToast(
        hasHeadless
          ? `已自动补传 ${ev.synced} 条离线记录（后台成稿已启动）`
          : `已自动补传 ${ev.synced} 条离线记录`,
        'success',
      );
    },
    [showToast, workspaceId],
  );
  const edupiOutbox = useOfflineOutbox(workspaceId, { onSynced: handleOutboxAutoSynced });
  const [offlineVoiceDrafts, setOfflineVoiceDrafts] = useState<OfflineVoiceDraftItem[]>([]);
  useEffect(() => {
    if (!workspaceId) return;
    let alive = true;
    const refreshDrafts = () => {
      void loadOfflineVoiceDrafts(workspaceId).then((items) => {
        if (alive) setOfflineVoiceDrafts(items);
      });
    };
    refreshDrafts();
    const unsub = subscribeOfflineVoiceDrafts(refreshDrafts);
    return () => {
      alive = false;
      unsub();
    };
  }, [workspaceId]);
  const activeOfflineVoiceDrafts = useMemo(
    () => (workspaceId ? offlineVoiceDrafts.filter((d) => d.workspace_id === workspaceId) : []),
    [offlineVoiceDrafts, workspaceId],
  );
  const totalOfflinePending =
    edupiOutbox.count + (wslh.linked ? offlineQueue.count : 0) + activeOfflineVoiceDrafts.length;
  const {
    query,
    tasks,
    pendingTasks,
    reviewTasks,
    timetable,
    todayTimetable,
    upcomingCalendar,
    students,
  } = useDashboardData();
  const classRole = useResolvedClassRole({
    linked: wslh.linked,
    classId: wslh.activeClassId,
    className: wslh.activeClassName,
    isSubjectTeacher: wslh.isSubjectTeacher,
    timetable,
  });
  const canManageHomeroom = classRole.capabilities.canManageHomeroom;
  const canTeachSubject = classRole.capabilities.canTeachSubject;
  const { settings: bellSettings } = useClassBellSettings();
  const harnessQuery = useHarnessQuery(true);
  const aiConfigQuery = useAiModelConfigQuery(true);
  const sessionsQuery = useChatSessionsQuery(true);
  const remindersQuery = useRemindersQuery(true);
  const factsQuery = useFactsQuery(true);
  const l4CockpitQuery = useL4CockpitQuery(true);
  const artifactsQuery = useArtifactsQuery(undefined, true);
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const l5DeskQuery = useQuery({
    queryKey: ['l5-morning-desk', workspaceId],
    queryFn: () => fetchL5MorningDesk(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const tempScheduleQuery = useQuery({
    queryKey: ['temp-schedule-overrides', workspaceId],
    queryFn: () => fetchTempScheduleOverrides(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const noticeCollectionsQuery = useQuery({
    queryKey: ['notice-collections', workspaceId],
    queryFn: () => fetchNoticeCollections(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const careRadarSummaryQuery = useQuery({
    queryKey: ['cross-source-care-radar', workspaceId, 'ALL'],
    queryFn: () => fetchCrossSourceCareRadar(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 90_000,
    retry: false,
  });
  const ackReminderMutation = useAckReminderMutation();
  const saveL4PolicyMutation = useSaveL4PolicyMutation();
  const l4OpportunityFeedbackMutation = useL4OpportunityFeedbackMutation();
  const l4InsightFeedbackMutation = useL4InsightFeedbackMutation();
  const runL4DreamMutation = useRunL4DreamMutation();

  const todayIso = getTodayIso();
  const currentSlot: 'am' | 'pm' = new Date().getHours() < 12 ? 'am' : 'pm';

  const wslhDashQuery = useWslhDashboardQuery(wslh.linked);
  const wslhRisksQuery = useWslhRisksQuery(wslh.linked);
  const wslhStudentsQuery = useWslhStudentsQuery(wslh.linked);
  const wslhAttendanceQuery = useWslhAttendanceQuery(
    todayIso,
    currentSlot,
    wslh.linked && canManageHomeroom,
  );
  const wslhDutyTodayQuery = useWslhDutyTodayQuery(wslh.linked && canManageHomeroom);
  const wslhHeartbeatQuery = useWslhHeartbeatQuery(wslh.linked);
  const wslhMobileRemindersQuery = useWslhMobileRemindersQuery(wslh.linked);
  const generateHeartbeatMutation = useWslhGenerateHeartbeatMutation();
  const resolveHeartbeatMutation = useWslhResolveHeartbeatMutation();
  const dismissMobileReminderMutation = useWslhDismissMobileReminderMutation();

  const [accountOpen, setAccountOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [quickSnapOpen, setQuickSnapOpen] = useState(false);
  const [voiceMultiOpen, setVoiceMultiOpen] = useState(false);
  const [noticeColOpen, setNoticeColOpen] = useState(false);
  const [careRadarOpen, setCareRadarOpen] = useState(false);
  const [outboxSheetOpen, setOutboxSheetOpen] = useState(false);
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [onboardingState, setOnboardingState] = useState<OnboardingState>({
    welcomeCompleted: true,
    checklistDismissed: true,
  });
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const [onboardingWelcomeOpen, setOnboardingWelcomeOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void getOnboardingState(workspaceId).then((st) => {
      if (cancelled) return;
      setOnboardingState(st);
      setOnboardingLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const onboardingProgress = useMemo<OnboardingProgressSnapshot>(() => {
    const quota = aiConfigQuery.data?.quota;
    const isOwner = Boolean(quota?.is_owner);
    return {
      isOwner,
      hasAiReady: isOwner || Boolean(aiConfigQuery.data?.has_custom_key),
      hasSchedule: timetable.length > 0 || upcomingCalendar.length > 0,
      hasStudents: students.length > 0 || wslh.linked,
      hasChat: (sessionsQuery.data?.sessions?.length ?? 0) > 0,
      voiceTrialRemaining: Number(quota?.voice_trial_remaining ?? 3),
    };
  }, [
    aiConfigQuery.data?.has_custom_key,
    aiConfigQuery.data?.quota,
    sessionsQuery.data?.sessions?.length,
    students.length,
    timetable.length,
    upcomingCalendar.length,
    wslh.linked,
  ]);

  // Auto-open gentle non-blocking welcome ONCE for brand-new empty workspaces (never interrupts Owner / experienced teachers!)
  useEffect(() => {
    if (!workspaceId || !onboardingLoaded || onboardingState.welcomeCompleted) return;
    if (query.isLoading || aiConfigQuery.isLoading || sessionsQuery.isLoading) return;
    const isBrandNewWorkspace =
      !onboardingProgress.isOwner &&
      !onboardingProgress.hasSchedule &&
      !onboardingProgress.hasStudents &&
      !onboardingProgress.hasChat;
    if (isBrandNewWorkspace) {
      const timer = setTimeout(() => setOnboardingWelcomeOpen(true), 320);
      return () => clearTimeout(timer);
    }
    // Existing / Owner workspace: silently mark welcome seen so it never pops unexpectedly
    void patchOnboardingState(workspaceId, { welcomeCompleted: true }).then((next) =>
      setOnboardingState(next),
    );
  }, [
    aiConfigQuery.isLoading,
    onboardingLoaded,
    onboardingProgress.hasChat,
    onboardingProgress.hasSchedule,
    onboardingProgress.hasStudents,
    onboardingProgress.isOwner,
    onboardingState.welcomeCompleted,
    query.isLoading,
    sessionsQuery.isLoading,
    workspaceId,
  ]);

  const handleCloseOnboardingWelcome = useCallback(() => {
    setOnboardingWelcomeOpen(false);
    if (!workspaceId) return;
    void patchOnboardingState(workspaceId, { welcomeCompleted: true }).then((next) =>
      setOnboardingState(next),
    );
  }, [workspaceId]);

  const handleDismissGettingStarted = useCallback(() => {
    if (!workspaceId) return;
    void patchOnboardingState(workspaceId, { checklistDismissed: true }).then((next) =>
      setOnboardingState(next),
    );
  }, [workspaceId]);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [batchIntakeOpen, setBatchIntakeOpen] = useState(false);
  const [weeklyDigestOpen, setWeeklyDigestOpen] = useState(false);
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);
  const [obsCreateOpen, setObsCreateOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [proactiveSettingsOpen, setProactiveSettingsOpen] = useState(false);
  const [deliveryPolicyOpen, setDeliveryPolicyOpen] = useState(false);
  const [deliveryPolicyFocusType, setDeliveryPolicyFocusType] = useState<DeliverableTypeId | null>(null);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);
  const [teachingNotesInitialTab, setTeachingNotesInitialTab] = useState<
    'priorities' | 'reflections'
  >('priorities');
  const [serverScanning, setServerScanning] = useState(false);
  const [notifDiag, setNotifDiag] = useState<NotificationDiagnostics | null>(null);
  const [testingNotif, setTestingNotif] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedDraftPulse, setSelectedDraftPulse] = useState<ProactivePulseItem | null>(null);
  const [rhythmArtifact, setRhythmArtifact] = useState<ArtifactRecord | null>(null);
  const [rhythmTick, setRhythmTick] = useState(() => Date.now());
  const [exportingPdf, setExportingPdf] = useState(false);

  // Refresh time-aware Home rhythm & next-class countdown every 60s
  useEffect(() => {
    const id = setInterval(() => setRhythmTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Top Wslh quick sheets
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [dutyOpen, setDutyOpen] = useState(false);
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);

  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type !== 'close_sheet') return;
      const t = ev.sheet;
      if (t === 'all' || t === 'current') {
        setAccountOpen(false);
        setGlobalSearchOpen(false);
        setQuickSnapOpen(false);
        setOutboxSheetOpen(false);
        setAiConfigOpen(false);
        setOnboardingWelcomeOpen(false);
        setWslhConnectOpen(false);
        setRemindersOpen(false);
        setQuickCaptureOpen(false);
        setTaskCreateOpen(false);
        setObsCreateOpen(false);
        setVoiceMultiOpen(false);
        setNoticeColOpen(false);
        setCareRadarOpen(false);
        setFactsOpen(false);
        setProactiveSettingsOpen(false);
        setDeliveryPolicyOpen(false);
        setTeachingNotesOpen(false);
        setAttendanceOpen(false);
        setBehaviorOpen(false);
        setQuickNoteOpen(false);
        setDutyOpen(false);
        setSelectedTaskId(null);
        setSelectedDraftPulse(null);
        setRhythmArtifact(null);
        setSelectedRiskId(null);
        return;
      }
      if (t === 'account') setAccountOpen(false);
      if (t === 'global_search') setGlobalSearchOpen(false);
      if (t === 'quick_snap') setQuickSnapOpen(false);
      if (t === 'ai_config') setAiConfigOpen(false);
      if (t === 'onboarding') setOnboardingWelcomeOpen(false);
      if (t === 'wslh_connect') setWslhConnectOpen(false);
      if (t === 'reminders') setRemindersOpen(false);
      if (t === 'task_create') setTaskCreateOpen(false);
      if (t === 'observation_create') setObsCreateOpen(false);
      if (t === 'delivery_policy') setDeliveryPolicyOpen(false);
    });
  }, []);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.task_id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  );

  const { dateLabel } = formatTodayHeader();
  const runtime = harnessQuery.data?.runtime;
  const executionTarget = harnessQuery.data?.execution_target || 'auto';
  const spaceLabel =
    executionTarget === 'desktop'
      ? runtime?.desktop_online
        ? '电脑端 · 在线'
        : '电脑端 · 离线'
      : executionTarget === 'cloud'
        ? '云端空间'
        : runtime?.desktop_online
          ? '电脑端优先'
          : '云端空间';

  const unackedReminders = useMemo(
    () => (remindersQuery.data ?? []).filter((r) => !r.acknowledged_at),
    [remindersQuery.data],
  );
  const pendingRemindersCount = unackedReminders.length;
  const pendingFactsCount = (factsQuery.data ?? []).filter(
    (f) => f.status === 'candidate' || f.status === 'held',
  ).length;
  const edupiAttentionCount = reviewTasks.length + pendingFactsCount + pendingRemindersCount;

  const wslhDash = wslhDashQuery.data;
  const activeRisks = useMemo(
    () => (wslhRisksQuery.data ?? []).filter((r) => r.status !== 'closed'),
    [wslhRisksQuery.data],
  );
  const urgentRisks = useMemo(
    () => activeRisks.filter((r) => r.level === 'urgent' || r.level === 'important'),
    [activeRisks],
  );
  const wslhStudentCount = (wslhStudentsQuery.data ?? []).length;
  const absentToday = wslhDash?.absentToday ?? 0;
  const followupAndRiskCount = (wslhDash?.openFollowups ?? 0) + activeRisks.length;
  const wslhPendingConfirmCount =
    edupiAttentionCount +
    (wslhDash?.unconfirmedNotices ?? 0) +
    (wslhDash?.unsubmittedCollections ?? 0);

  const pulseInput = useMemo(
    () => ({
      todayTimetable,
      pendingTasks,
      reviewTasks,
      pendingFactsCount,
      unackedReminders,
      l4Cockpit: l4CockpitQuery.data ?? null,
      canManageHomeroom,
      canTeachSubject,
      wslhLinked: wslh.linked,
      wslhClassName: wslh.activeClassName,
      wslhDash,
      wslhAttendance: wslhAttendanceQuery.data,
      wslhDutyToday: wslhDutyTodayQuery.data,
      wslhRisks: wslhRisksQuery.data,
      wslhHeartbeats: wslhHeartbeatQuery.data,
      wslhMobileReminders: wslhMobileRemindersQuery.data,
    }),
    [
      canManageHomeroom,
      canTeachSubject,
      l4CockpitQuery.data,
      pendingFactsCount,
      pendingTasks,
      reviewTasks,
      todayTimetable,
      unackedReminders,
      wslh.activeClassName,
      wslh.linked,
      wslhAttendanceQuery.data,
      wslhDash,
      wslhDutyTodayQuery.data,
      wslhHeartbeatQuery.data,
      wslhMobileRemindersQuery.data,
      wslhRisksQuery.data,
    ],
  );

  const {
    prefs: proactivePrefs,
    updatePrefs: updateProactivePrefs,
    pulseItems,
    dismissLocal: dismissPulseLocal,
  } = useSynthesizedProactivePulse(pulseInput);

  const l4EffectiveEnabled =
    proactivePrefs.enabled && (l4CockpitQuery.data?.policy ? l4CockpitQuery.data.policy.enabled : true);

  const selectedDraftArtifact = useMemo(() => {
    if (!selectedDraftPulse?.artifactId) return null;
    return (artifactsQuery.data ?? []).find((a) => a.artifact_id === selectedDraftPulse.artifactId) ?? null;
  }, [artifactsQuery.data, selectedDraftPulse]);

  // M155: Apply active weekly temp schedule overrides (skips cancelled slots & uses swapped times) for bell reminders
  const effectiveWeekTimetable = useMemo(() => {
    const eff = tempScheduleQuery.data?.effective_slots;
    if (Array.isArray(eff) && eff.length > 0) {
      return eff
        .filter((s) => !s.is_cancelled)
        .map((s, idx) => ({
          id: s.input_id || `eff-wk-${s.day_of_week}-${s.period}-${idx}`,
          day_of_week: Number(s.day_of_week) || 1,
          period: Number(s.period) || idx + 1,
          subject: s.subject || '课程',
          class_name: s.class_name || '',
          notes:
            [s.override_badge ? `[${s.override_badge}]` : null, s.notes || null]
              .filter(Boolean)
              .join(' ') || null,
          updated_at: null,
        }));
    }
    return timetable;
  }, [tempScheduleQuery.data?.effective_slots, timetable]);

  const runUnifiedNotifSync = useCallback(
    async (overrides?: { localAlertsEnabled?: boolean; soundMode?: NotificationSoundMode }) => {
      const effectiveSound = overrides?.soundMode ?? proactivePrefs.soundMode ?? 'edupi';
      setActiveNotificationSoundMode(effectiveSound);
      return syncAllSystemNotifications({
        enabled: l4EffectiveEnabled,
        localAlertsEnabled: overrides?.localAlertsEnabled ?? proactivePrefs.localAlertsEnabled,
        quietHoursEnabled: proactivePrefs.quietHoursEnabled,
        soundMode: effectiveSound,
        attendanceDutyEnabled: proactivePrefs.domains.attendance_duty,
        riskFollowupEnabled: proactivePrefs.domains.risk_followup,
        wslhLinked: wslh.linked,
        canManageHomeroom,
        canTeachSubject,
        className: wslh.activeClassName,
        opportunities: l4CockpitQuery.data?.opportunities ?? [],
        policy: l4CockpitQuery.data?.policy ?? null,
        timetable: effectiveWeekTimetable,
        tasks,
        reminders: unackedReminders,
        classBellSettings: bellSettings,
      });
    },
    [
      bellSettings,
      canManageHomeroom,
      canTeachSubject,
      effectiveWeekTimetable,
      l4CockpitQuery.data?.opportunities,
      l4CockpitQuery.data?.policy,
      l4EffectiveEnabled,
      proactivePrefs.domains.attendance_duty,
      proactivePrefs.domains.risk_followup,
      proactivePrefs.localAlertsEnabled,
      proactivePrefs.quietHoursEnabled,
      proactivePrefs.soundMode,
      tasks,
      unackedReminders,
      wslh.activeClassName,
      wslh.linked,
    ],
  );

  useEffect(() => {
    let active = true;
    void runUnifiedNotifSync().then((diag) => {
      if (active) setNotifDiag(diag);
    });
    return () => {
      active = false;
    };
  }, [runUnifiedNotifSync]);

  // Re-sync live diagnostics and OS schedule whenever teacher returns from iOS Settings or opens sheet
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void runUnifiedNotifSync().then(setNotifDiag);
      }
    });
    return () => sub.remove();
  }, [runUnifiedNotifSync]);

  useEffect(() => {
    if (!proactiveSettingsOpen) return;
    void getNotificationDiagnostics(proactivePrefs.soundMode).then(setNotifDiag);
  }, [proactivePrefs.soundMode, proactiveSettingsOpen]);

  const allRecentSessions = useMemo(
    () => sessionsQuery.data?.sessions ?? [],
    [sessionsQuery.data?.sessions],
  );
  const paginatedRecentSessions = usePaginatedList(allRecentSessions, {
    initialSize: 4,
    pageSize: 6,
  });
  const recentGeneratedFiles = useMemo<GeneratedFileCardItem[]>(() => {
    const out: GeneratedFileCardItem[] = [];
    for (const art of artifactsQuery.data ?? []) {
      const f = artifactToGeneratedFile(art);
      if (f) out.push(f);
      if (out.length >= 2) break;
    }
    return out;
  }, [artifactsQuery.data]);
  const effectiveTodayTimetable = useMemo(() => {
    const eff = tempScheduleQuery.data?.effective_slots;
    if (Array.isArray(eff) && eff.length > 0) {
      const nowBj = new Date(rhythmTick + 8 * 3600_000);
      const jsDay = nowBj.getUTCDay();
      const todayDow = jsDay === 0 ? 7 : jsDay;
      return eff
        .filter((s) => Number(s.day_of_week) === todayDow && !s.is_cancelled)
        .map((s, idx) => ({
          id: s.input_id || `eff-${s.day_of_week}-${s.period}-${idx}`,
          day_of_week: Number(s.day_of_week) || todayDow,
          period: Number(s.period) || idx + 1,
          subject: s.subject || '课程',
          class_name: s.class_name || '',
          notes: [s.override_badge ? `[${s.override_badge}]` : null, s.notes || null]
            .filter(Boolean)
            .join(' ') || null,
          updated_at: null,
        }))
        .sort((a, b) => (a.period ?? 99) - (b.period ?? 99));
    }
    return todayTimetable;
  }, [rhythmTick, tempScheduleQuery.data?.effective_slots, todayTimetable]);

  const nextSlot = useMemo(() => {
    if (effectiveTodayTimetable.length === 0) return null;
    const nowBj = new Date(rhythmTick + 8 * 3600_000);
    const nowMins = nowBj.getUTCHours() * 60 + nowBj.getUTCMinutes();
    const upcoming = effectiveTodayTimetable.find((slot) => {
      const timing = resolveSlotTiming(slot, bellSettings);
      return (timing ? timing.endMin : 1080) > nowMins;
    });
    return upcoming ?? effectiveTodayTimetable[0];
  }, [bellSettings, effectiveTodayTimetable, rhythmTick]);

  const pendingNoticeCollection = useMemo(() => {
    const cols = noticeCollectionsQuery.data?.collections ?? [];
    for (const c of cols) {
      const pending = c.students.filter((s) => !s.submitted).length;
      if (pending > 0) return { checklist: c, pending };
    }
    return null;
  }, [noticeCollectionsQuery.data?.collections]);

  const careRadarFlaggedCount = careRadarSummaryQuery.data?.radar?.cards?.length ?? 0;

  const nextCal = upcomingCalendar[0] ?? null;

  const dayRhythm = useMemo(
    () => {
      void rhythmTick;
      return computeDayRhythm({
        todayTimetable: effectiveTodayTimetable,
        pendingTasks,
        reviewTasks,
        artifacts: artifactsQuery.data ?? [],
        absentToday: wslh.linked ? absentToday : 0,
        openFollowups: wslh.linked ? (wslhDash?.openFollowups ?? 0) : 0,
        urgentRisksCount: wslh.linked ? urgentRisks.length : 0,
        className: wslh.linked ? wslh.activeClassName : undefined,
        bellSettings,
      });
    },
    [
      absentToday,
      artifactsQuery.data,
      bellSettings,
      effectiveTodayTimetable,
      pendingTasks,
      reviewTasks,
      rhythmTick,
      urgentRisks.length,
      wslh.activeClassName,
      wslh.linked,
      wslhDash?.openFollowups,
    ],
  );

  // Keep all 7 iOS Home/Lock-Screen WidgetKit widgets continuously synchronized via App Group
  useEffect(() => {
    const nowMs = Date.now();
    const nowBj = new Date(nowMs + 8 * 3600_000);
    const nowMins = nowBj.getUTCHours() * 60 + nowBj.getUTCMinutes();
    const widgetClasses = effectiveTodayTimetable.slice(0, 10).map((slot) => {
      const timing = resolveSlotTiming(slot, bellSettings);
      const startMins = timing?.startMin ?? null;
      const endMins = timing?.endMin ?? (startMins !== null ? startMins + 45 : null);
      const timeStr = timing?.startLabel ?? `第${slot.period ?? '?'}节`;
      const subj = String(slot.subject || '课程').trim();
      const cls = String(slot.class_name || '').trim();
      const lessonTitle = formatSlotLessonTitle(subj, cls, timing?.period ?? 1);
      let status: 'done' | 'current' | 'upcoming' = 'upcoming';
      if (startMins !== null && endMins !== null) {
        if (nowMins > endMins) status = 'done';
        else if (nowMins >= startMins - 15) status = 'current';
      }
      return {
        time: timeStr,
        title: [cls, subj].filter(Boolean).join(' ') || '排课',
        subtitle: slot.notes ? String(slot.notes).slice(0, 14) : undefined,
        status,
        ...(startMins !== null ? { startMin: startMins } : {}),
        ...(endMins !== null ? { endMin: endMins } : {}),
        ...(cls ? { className: cls } : {}),
        subject: subj,
        recordUrl: buildClassroomDeepLink({
          autoStart: true,
          className: cls || undefined,
          subject: subj,
          lessonTitle,
        }),
        podiumUrl: buildPodiumDeepLink({
          className: cls || undefined,
          subject: subj,
        }),
      };
    });

    const widgetTasks = pendingTasks.slice(0, 4).map((t) => ({
      id: t.task_id,
      title: t.title,
      dueLabel: t.due_date ? String(t.due_date).slice(5, 10) : undefined,
    }));

    const latestZhixue = zhixueQuery.data?.snapshots?.[0] ?? null;
    const rhythmProjection = buildWidgetRhythmFields(
      computeTodayRhythmMetrics({
        tasks,
        todayTimetable: effectiveTodayTimetable,
        nowMinutes: nowMins,
      }),
    );
    const companionProjection = buildWidgetCompanionFields({
      greetingLine: dayRhythm.headline,
      className: wslh.linked && wslh.activeClassName ? wslh.activeClassName : undefined,
    });
    const lockScreenBellProjection = resolveNextClassForWidgets({
      nowMs,
      todayTimetable: effectiveTodayTimetable,
      settings: bellSettings,
      fallbackClassName: wslh.linked && wslh.activeClassName ? wslh.activeClassName : undefined,
    });

    syncEduPiWidgetSnapshot({
      updatedAt: new Date().toISOString(),
      snapshotDateIso: getTodayIso(),
      phaseLabel: dayRhythm.phaseBadge,
      className: wslh.linked && wslh.activeClassName ? wslh.activeClassName : 'EduPi 教学空间',
      nextClassTitle: lockScreenBellProjection.nextClassTitle || dayRhythm.nextClassTitle,
      nextClassSub: lockScreenBellProjection.nextClassSub || dayRhythm.nextClassSub,
      topTaskTitle: pendingTasks[0]?.title || '暂无待办任务',
      pendingTaskCount: pendingTasks.length,
      absentToday: wslh.linked ? absentToday : 0,
      attentionCount: wslh.linked ? wslhPendingConfirmCount : edupiAttentionCount,
      todayClasses: widgetClasses,
      topTasks: widgetTasks,
      ...rhythmProjection,
      ...companionProjection,
      nextClassTime: lockScreenBellProjection.nextClassTime || undefined,
      nextClassSubject: lockScreenBellProjection.nextClassSubject,
      nextClassRoomOrClass: lockScreenBellProjection.nextClassRoomOrClass,
      classroomRecordUrl: lockScreenBellProjection.classroomRecordUrl,
      podiumRemoteUrl: lockScreenBellProjection.podiumRemoteUrl,
      ...(latestZhixue
        ? {
            zhixueClassName: latestZhixue.class_name,
            zhixueAvgRate:
              typeof latestZhixue.avg_score_rate === 'number'
                ? latestZhixue.avg_score_rate
                : undefined,
            zhixueFocusCount: latestZhixue.tiers.attention_under_60,
            zhixueLatestReport: latestZhixue.recent_reports[0]?.title || undefined,
          }
        : {}),
    });
  }, [
    absentToday,
    bellSettings,
    dayRhythm.headline,
    dayRhythm.nextClassSub,
    dayRhythm.nextClassTitle,
    dayRhythm.phaseBadge,
    edupiAttentionCount,
    effectiveTodayTimetable,
    pendingTasks,
    tasks,
    wslh.activeClassName,
    wslh.linked,
    wslhPendingConfirmCount,
    zhixueQuery.data,
  ]);

  const openChat = (params?: { sessionId?: string; prompt?: string }) => {
    router.push({ pathname: '/chat', params } as unknown as Href);
  };

  const handlePulseAction = (item: ProactivePulseItem) => {
    if (item.actionKind === 'open_attendance') {
      setAttendanceOpen(true);
      return;
    }
    if (item.actionKind === 'open_duty') {
      setDutyOpen(true);
      return;
    }
    if (item.actionKind === 'open_risk' && item.targetId) {
      setSelectedRiskId(item.targetId);
      return;
    }
    if (item.actionKind === 'open_tasks') {
      router.push('/(tabs)/tasks' as Href);
      return;
    }
    if (item.actionKind === 'open_review') {
      setFactsOpen(true);
      return;
    }
    if (item.actionKind === 'open_reminders') {
      setRemindersOpen(true);
      return;
    }
    if (item.actionKind === 'configure_deliverable_style') {
      setDeliveryPolicyFocusType(item.deliverableType ?? 'ppt_deck');
      setDeliveryPolicyOpen(true);
      return;
    }
    if (item.actionKind === 'open_artifact_draft') {
      setSelectedDraftPulse(item);
      if (item.artifactId && !(artifactsQuery.data ?? []).some((a) => a.artifact_id === item.artifactId)) {
        void artifactsQuery.refetch();
      }
      return;
    }
    if (item.actionKind === 'open_chat_prompt') {
      if (item.workCaseId) {
        void l4OpportunityFeedbackMutation
          .mutateAsync({ workCaseId: item.workCaseId, feedback: 'accept' })
          .catch(() => {});
      }
      openChat({ prompt: item.chatPrompt || item.title });
    }
  };

  const handlePulseSnooze = (item: ProactivePulseItem) => {
    dismissPulseLocal(item.id);
    if (item.workCaseId) {
      void l4OpportunityFeedbackMutation
        .mutateAsync({ workCaseId: item.workCaseId, feedback: 'snooze', snoozeHours: 3 })
        .then(() => showToast('已延后 3 小时再次提醒', 'info'))
        .catch(() => {});
    }
  };

  const handlePulseDismiss = (item: ProactivePulseItem) => {
    dismissPulseLocal(item.id);
    if (item.workCaseId) {
      void l4OpportunityFeedbackMutation
        .mutateAsync({ workCaseId: item.workCaseId, feedback: 'dismiss' })
        .catch(() => {});
    } else if (item.wslhHeartbeatId) {
      void resolveHeartbeatMutation
        .mutateAsync({ itemId: item.wslhHeartbeatId, status: 'dismissed' })
        .catch(() => {});
    } else if (item.wslhReminderId) {
      void dismissMobileReminderMutation.mutateAsync(item.wslhReminderId).catch(() => {});
    } else if (item.id.startsWith('edupi-rem:')) {
      const reminderId = item.id.slice('edupi-rem:'.length).trim();
      if (reminderId) {
        void ackReminderMutation.mutateAsync({ reminderId, acknowledged: true }).catch(() => {});
      }
    }
  };

  const handleSaveCloudPolicy = (patch: {
    enabled?: boolean;
    temperatureThreshold?: number;
    quietHoursEnabled?: boolean;
    domains?: Partial<L4PolicyConfig['domains']>;
    deliverablePolicies?: Partial<DeliverablePolicyMap>;
    requireStyleBeforeAutoDeliver?: boolean;
    communicationStyle?: CommunicationStyleMode;
  }) => {
    void saveL4PolicyMutation
      .mutateAsync(patch)
      .then(() => {
        triggerSuccessHaptic();
        showToast('已保存助手偏好', 'success');
      })
      .catch(() => {
        showToast('同步策略失败，请稍后重试', 'error');
      });
  };

  const handleInsightFeedback = (memoryId: string, feedback: 'accept' | 'dismiss') => {
    void l4InsightFeedbackMutation
      .mutateAsync({ memoryId, feedback })
      .then(() => {
        triggerSuccessHaptic();
        showToast(feedback === 'accept' ? '已采纳该教学趋势' : '已忽略该趋势', 'info');
      })
      .catch(() => {
        showToast('更新状态失败，请稍后重试', 'error');
      });
  };

  const handleRunL4Dream = () => {
    void runL4DreamMutation
      .mutateAsync()
      .then((res) => {
        triggerSuccessHaptic();
        if (res.surfaced_insights > 0) {
          showToast(`教学观察汇总完成，整理出 ${res.surfaced_insights} 条趋势`, 'success');
        } else if (res.new_insights > 0) {
          showToast(`已沉淀 ${res.new_insights} 条教学线索，后续持续汇总`, 'info');
        } else {
          showToast('已完成观察整理，暂无新增趋势', 'info');
        }
      })
      .catch(() => {
        showToast('汇总失败，请稍后重试', 'error');
      });
  };

  const handleRefreshPulse = async () => {
    if (serverScanning) return;
    setServerScanning(true);
    try {
      let prepDraftCreated = false;
      let serverCreated = 0;
      let serverSurfaced = 0;
      if (workspaceId) {
        try {
          const srv = await runServerL4ProactiveScan(workspaceId, { generatePrepDraft: true });
          prepDraftCreated = srv.prep_draft_created === true;
          serverCreated = srv.created_reminders ?? 0;
          serverSurfaced = srv.surfaced ?? 0;
          await Promise.all([
            remindersQuery.refetch(),
            l4CockpitQuery.refetch(),
            artifactsQuery.refetch(),
          ]);
        } catch {
          // continue to Wslh refresh even if server scan skipped
        }
      }
      if (wslh.linked) {
        try {
          await generateHeartbeatMutation.mutateAsync();
          await Promise.all([
            wslhHeartbeatQuery.refetch(),
            wslhMobileRemindersQuery.refetch(),
            wslhAttendanceQuery.refetch(),
            wslhDutyTodayQuery.refetch(),
          ]);
        } catch {
          // ignore transient wslh error
        }
      }
      triggerSuccessHaptic();
      if (prepDraftCreated) {
        showToast('已整理好今天的草稿，存放在资料库里', 'success');
      } else if (serverSurfaced > 0 || serverCreated > 0) {
        showToast(`巡检完成，发现 ${Math.max(serverSurfaced, serverCreated)} 条今日建议`, 'success');
      } else {
        showToast('已完成今日教学与班务巡检', 'success');
      }
    } finally {
      setServerScanning(false);
    }
  };

  const handleEnableSystemAlerts = async () => {
    const status = await ensureNotificationSetup(workspaceId, { prompt: true });
    if (status !== 'granted') {
      const fresh = await getNotificationDiagnostics(proactivePrefs.soundMode);
      setNotifDiag(fresh);
      if (status === 'denied') {
        showToast('系统通知已关闭，正在打开 iOS 设置 → 通知', 'warning');
        void Linking.openSettings().catch(() => {});
      } else {
        showToast('请允许 EduPi 发送系统通知与提示音', 'warning');
      }
      return;
    }
    updateProactivePrefs((prev) => ({ ...prev, enabled: true, localAlertsEnabled: true }));
    const diag = await runUnifiedNotifSync({ localAlertsEnabled: true });
    setNotifDiag(diag);
    triggerSuccessHaptic();
    showToast(`系统通知已打通，已排程 ${diag.scheduledCount} 条提醒`, 'success');
  };

  const handleTestSystemNotification = async () => {
    if (testingNotif) return;
    setTestingNotif(true);
    try {
      const res = await sendTestSystemNotification(workspaceId, proactivePrefs.soundMode);
      const fresh = await getNotificationDiagnostics(proactivePrefs.soundMode);
      setNotifDiag(fresh);
      if (!res.ok) {
        if (res.permissionStatus === 'denied') {
          showToast('请先在 iOS 系统设置中允许 EduPi 通知与声音', 'warning');
          void Linking.openSettings().catch(() => {});
        } else {
          showToast(res.error || '系统通知授权未完成', 'warning');
        }
        return;
      }
      triggerSuccessHaptic();
      showToast('已发送测试通知：3 秒后响铃弹出（锁屏/回桌面也可收到）', 'success');
    } finally {
      setTestingNotif(false);
    }
  };

  const displayStudentCount = wslh.linked && wslhStudentCount > 0 ? wslhStudentCount : students.length;
  const [sparkCaptureOpen, setSparkCaptureOpen] = useState(false);
  const [parentReplyOpen, setParentReplyOpen] = useState(false);
  const [snapExplainOpen, setSnapExplainOpen] = useState(false);
  const [praiseCardOpen, setPraiseCardOpen] = useState(false);
  const [emergencyRescueOpen, setEmergencyRescueOpen] = useState(false);
  const [parentReplyPrefill, setParentReplyPrefill] = useState<{
    message?: string;
    studentName?: string | null;
  }>({});
  const [adminDeskExpanded, setAdminDeskExpanded] = useState(false);
  const [briefingState, setBriefingState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [mutedPulseRules, setMutedPulseRules] = useState<MutedPulseRule[]>([]);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(MUTED_PULSE_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setMutedPulseRules(
            pruneActiveMutedPulseRules(parsed as MutedPulseRule[], Date.now()),
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      stopActiveAudioPlayback();
    };
  }, []);

  // M150: Direct-launch modal handler from Widget / Live Activity edupi:// deep links
  useEffect(() => {
    const target = typeof homeParams.open === 'string' ? homeParams.open.trim() : '';
    if (!target) return;
    const timer = setTimeout(() => {
      if (target === 'spark') setSparkCaptureOpen(true);
      else if (target === 'parent_reply') {
        setParentReplyPrefill({});
        setParentReplyOpen(true);
      } else if (target === 'praise') setPraiseCardOpen(true);
    }, 80);
    return () => clearTimeout(timer);
  }, [homeParams.open]);

  const companionClassName = nextSlot?.class_name || (wslh.linked ? wslh.activeClassName : undefined);
  const companionTrendsQuery = useQuery({
    queryKey: ['home-companion-trends', workspaceId, companionClassName || 'ALL'],
    queryFn: () => fetchClassTrendsAndPreClass(workspaceId!, companionClassName || undefined),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });

  const todayRhythmMetrics = useMemo(
    () =>
      computeTodayRhythmMetrics({
        tasks,
        todayTimetable,
        nowMinutes: getBeijingMinutesNow(),
      }),
    [tasks, todayTimetable],
  );

  const l5ReadyFilesCount = l5DeskQuery.data?.brief?.deliverables?.length ?? 0;
  const l5PendingCount =
    l5DeskQuery.data?.pending_signals?.filter((s) => s.status === 'pending').length ?? 0;

  const companionDigest = useMemo(
    () =>
      buildHomeCompanionDigest({
        nowMinutes: getBeijingMinutesNow(),
        todayIso: getTodayIso(),
        todayTimetable: effectiveTodayTimetable,
        nextSlot,
        isClassInProgress: dayRhythm.isClassInProgress,
        tasks,
        risingStars: companionTrendsQuery.data?.trends?.rising_stars,
        silentSlippers: companionTrendsQuery.data?.trends?.silent_slippers,
        l5ReadyFilesCount,
        l5PendingSignalsCount: l5PendingCount,
        absentToday: wslh.linked ? absentToday : 0,
        completedClassesCount: todayRhythmMetrics.completedClasses,
      }),
    [
      absentToday,
      companionTrendsQuery.data?.trends?.rising_stars,
      companionTrendsQuery.data?.trends?.silent_slippers,
      dayRhythm.isClassInProgress,
      effectiveTodayTimetable,
      l5PendingCount,
      l5ReadyFilesCount,
      nextSlot,
      tasks,
      todayRhythmMetrics.completedClasses,
      wslh.linked,
    ],
  );

  const activeMutedPulseRules = useMemo(
    () => pruneActiveMutedPulseRules(mutedPulseRules, rhythmTick),
    [mutedPulseRules, rhythmTick],
  );

  const visiblePulseItems = useMemo(
    () =>
      pulseItems.filter(
        (it) => !isPulseKeyMuted(activeMutedPulseRules, `${it.source}:${it.domain || 'general'}`, rhythmTick),
      ),
    [activeMutedPulseRules, pulseItems, rhythmTick],
  );

  const handleMutePulseCategory = useCallback(
    (item: ProactivePulseItem) => {
      const key = `${item.source}:${item.domain || 'general'}`;
      const next = [
        ...pruneActiveMutedPulseRules(mutedPulseRules, Date.now()).filter((r) => r.key !== key),
        buildMutedPulseRule(key, item.title.slice(0, 14), Date.now(), 7),
      ];
      setMutedPulseRules(next);
      void SecureStore.setItemAsync(MUTED_PULSE_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      triggerSuccessHaptic();
      showToast('已静音此类提醒 7 天，随时可一键恢复', 'info');
    },
    [mutedPulseRules, showToast],
  );

  const handleClearMutedPulseRules = useCallback(() => {
    setMutedPulseRules([]);
    void SecureStore.deleteItemAsync(MUTED_PULSE_STORAGE_KEY).catch(() => {});
    triggerSuccessHaptic();
    showToast('已恢复全部已静音的提醒类别', 'success');
  }, [showToast]);

  const handlePlayCompanionBriefing = useCallback(async () => {
    if (briefingState === 'playing') {
      stopActiveAudioPlayback();
      setBriefingState('idle');
      return;
    }
    if (briefingState === 'loading' || !workspaceId) return;
    triggerLightHaptic();
    setBriefingState('loading');
    try {
      const res = await synthesizeVoiceTts(workspaceId, {
        text: companionDigest.audioBriefingScript,
        voice: 'longanqian',
        skipRewrite: true,
      });
      if (!res.audio_base64) {
        throw new Error('暂未生成语音音频');
      }
      setBriefingState('playing');
      await playBase64Audio(res.audio_base64, res.mime || 'audio/mpeg', {
        keepCallSession: false,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '语音简报播报失败，请稍后重试', 'warning');
    } finally {
      setBriefingState('idle');
    }
  }, [briefingState, companionDigest.audioBriefingScript, showToast, workspaceId]);
  const eyebrowText = wslh.linked
    ? `${dateLabel} · ${wslh.activeClassName || '已连班务'} · ${displayStudentCount} 名学生`
    : `${dateLabel} · ${students.length} 名学生`;

  const { refreshing: homeRefreshing, onRefresh: onHomeRefresh } = usePullToRefresh(async () => {
    await Promise.all([
      query.refetch(),
      sessionsQuery.refetch(),
      harnessQuery.refetch(),
      remindersQuery.refetch(),
      factsQuery.refetch(),
      l4CockpitQuery.refetch(),
      l5DeskQuery.refetch(),
      artifactsQuery.refetch(),
      ...(wslh.linked
        ? [
            wslhDashQuery.refetch(),
            wslhRisksQuery.refetch(),
            wslhStudentsQuery.refetch(),
            wslhAttendanceQuery.refetch(),
            wslhDutyTodayQuery.refetch(),
            wslhHeartbeatQuery.refetch(),
            wslhMobileRemindersQuery.refetch(),
          ]
        : []),
    ]);
  });

  const handleHeroPrimaryPress = () => {
    triggerLightHaptic();
    if (dayRhythm.primaryCtaAction === 'open_artifact' && dayRhythm.matchedArtifactId) {
      const found = (artifactsQuery.data ?? []).find(
        (a) => a.artifact_id === dayRhythm.matchedArtifactId,
      );
      if (found) {
        setRhythmArtifact(found);
        return;
      }
    }
    if (dayRhythm.primaryCtaAction === 'open_tasks') {
      router.push('/(tabs)/tasks' as Href);
      return;
    }
    if (dayRhythm.primaryCtaAction === 'open_schedule') {
      router.push('/schedule' as Href);
      return;
    }
    openChat({ prompt: dayRhythm.primaryCtaPrompt });
  };

  return (
    <View style={styles.root}>
      <Screen
        hideTitle
        scrollToTopKey="index"
        eyebrow={eyebrowText}
        background="plain"
        refreshing={homeRefreshing}
        onRefresh={onHomeRefresh}
        headerLeft={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={wslh.linked ? '切换当前班级' : '切换云端空间或电脑端'}
            onPress={() => {
              triggerLightHaptic();
              if (wslh.linked) setWslhConnectOpen(true);
              else setAccountOpen(true);
            }}
            style={[
              styles.spaceChip,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
              },
            ]}>
            <SymbolIcon
              name={
                wslh.linked
                  ? 'person.3.sequence'
                  : executionTarget === 'desktop' ||
                      (executionTarget === 'auto' && runtime?.desktop_online)
                    ? 'desktopcomputer'
                    : 'icloud'
              }
              size={12}
              color={colors.textMuted}
            />
            <Text
              numberOfLines={1}
              style={[
                typography.caption1,
                { color: colors.text, fontWeight: '600', maxWidth: 136 },
              ]}>
              {wslh.linked ? wslh.activeClassName || spaceLabel : spaceLabel}
            </Text>
            <SymbolIcon name="chevron.down" size={9} color={colors.textDim} weight="semibold" />
          </Pressable>
        }
        headerRight={
          <>
            <IconButton
              icon="magnifyingglass"
              accessibilityLabel="全局搜索"
              variant="ghost"
              size={34}
              onPress={() => {
                triggerLightHaptic();
                setGlobalSearchOpen(true);
              }}
            />
            <IconButton
              icon="phone.fill"
              accessibilityLabel="与小派实时通话"
              variant="ghost"
              size={34}
              onPress={() => {
                triggerLightHaptic();
                router.push({ pathname: '/chat', params: { call: 'realtime' } } as unknown as Href);
              }}
            />
            <IconButton
              icon="bell"
              accessibilityLabel="提醒收件箱"
              variant={pendingRemindersCount > 0 ? 'accent' : 'ghost'}
              size={34}
              onPress={() => setRemindersOpen(true)}
            />
          </>
        }>
        <HeadlessJobsBanner workspaceId={workspaceId} />
        {workspaceError || query.error ? (
          <View
            style={[
              styles.calloutError,
              { backgroundColor: colors.warningSoft, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="exclamationmark.triangle" size={15} color={colors.warning} />
            <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
              {workspaceError ||
                (query.error instanceof Error ? query.error.message : '数据暂时无法读取')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                if (workspaceError) void reloadWorkspaces();
                else void query.refetch();
              }}>
              <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
                重试
              </Text>
            </Pressable>
          </View>
        ) : null}

        {query.isLoading && tasks.length === 0 && students.length === 0 ? (
          <View style={{ gap: spacing.md }}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={3} />
          </View>
        ) : (
          <ContentReveal style={{ gap: spacing.lg }}>
            {/* #1 M144 Companion-First Hero: Warm Colleague Greeting + 45s Qwen Audio Briefing */}
            <Card variant="elevated" padding="lg">
              <View style={{ position: 'relative', gap: spacing.sm }}>
                {dayRhythm.isClassInProgress ? (
                  <View
                    pointerEvents="none"
                    style={[styles.rhythmLiveRail, { backgroundColor: colors.accent }]}
                  />
                ) : null}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingLeft: dayRhythm.isClassInProgress ? 8 : 0,
                  }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                    <Pill
                      label={
                        dayRhythm.isClassInProgress
                          ? dayRhythm.countdownBadge || '正在上课'
                          : companionDigest.phaseLabel
                      }
                      tone="accent"
                      pulseDot={dayRhythm.isClassInProgress || briefingState === 'playing'}
                    />
                    {!dayRhythm.isClassInProgress && dayRhythm.countdownBadge ? (
                      <Pill label={dayRhythm.countdownBadge} tone="neutral" />
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setQuickCaptureOpen(true);
                    }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      + 更多新建
                    </Text>
                  </Pressable>
                </View>

                <View style={{ gap: 4, paddingLeft: dayRhythm.isClassInProgress ? 8 : 0 }}>
                  <Text
                    numberOfLines={2}
                    style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                    {companionDigest.greetingLine}
                  </Text>
                  <Text numberOfLines={2} style={[typography.footnote, { color: colors.textMuted }]}>
                    {companionDigest.subline}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, paddingTop: 2 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title={
                        briefingState === 'loading'
                          ? '正在准备简报…'
                          : briefingState === 'playing'
                            ? '停止语音简报'
                            : '听今日 45 秒简报'
                      }
                      icon={briefingState === 'playing' ? 'stop.fill' : 'waveform'}
                      variant="primary"
                      size="md"
                      loading={briefingState === 'loading'}
                      fullWidth
                      onPress={() => void handlePlayCompanionBriefing()}
                    />
                  </View>
                  {dayRhythm.isClassInProgress || dayRhythm.phase === 'morning' || dayRhythm.phase === 'recess' ? (
                    <Button
                      title="录这节课"
                      icon="waveform.path.ecg"
                      variant="secondary"
                      size="md"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push('/classroom-live' as Href);
                      }}
                    />
                  ) : (
                    <Button
                      title={dayRhythm.primaryCtaLabel}
                      variant="secondary"
                      size="md"
                      onPress={handleHeroPrimaryPress}
                    />
                  )}
                </View>

                <TodayProgressRing
                  metrics={todayRhythmMetrics}
                  onPressClasses={() => router.push('/schedule' as Href)}
                  onPressTasks={() => router.push('/(tabs)/tasks' as Href)}
                />
              </View>
            </Card>

            {/* #2 Golden 4-Action Thumb Zone: Zero-Friction Daily Delight Dock */}
            <View style={styles.quickDockRow}>
              {(
                [
                  {
                    key: 'quick_capture',
                    label: '1 秒闪记',
                    icon: 'bolt.fill' as const,
                    accent: true,
                    onPress: () => setSparkCaptureOpen(true),
                  },
                  {
                    key: 'parent_reply',
                    label: '3 秒回家长',
                    icon: 'bubble.left.and.text.bubble.right' as const,
                    accent: true,
                    onPress: () => {
                      setParentReplyPrefill({});
                      setParentReplyOpen(true);
                    },
                  },
                  {
                    key: 'podium_remote',
                    label: '讲台遥控器',
                    icon: 'rectangle.on.rectangle.angled' as const,
                    accent: true,
                    onPress: () =>
                      router.push({
                        pathname: '/podium-remote',
                        params: companionClassName ? { className: companionClassName } : {},
                      } as unknown as Href),
                  },
                  {
                    key: 'snap',
                    label: '拍题讲评',
                    icon: 'camera.viewfinder' as const,
                    accent: false,
                    onPress: () => setSnapExplainOpen(true),
                  },
                ]
              ).map((act) => (
                <Pressable
                  key={act.key}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    act.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.quickDockBtn,
                    {
                      backgroundColor: pressed
                        ? colors.surfaceSoft
                        : act.accent
                          ? colors.accentSoft
                          : colors.surface,
                      borderColor: act.accent ? colors.accentBorder : colors.border,
                      borderRadius: radii.md,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}>
                  <SymbolIcon
                    name={act.icon}
                    size={17}
                    color={act.accent ? colors.accent : colors.text}
                    weight="medium"
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption2,
                      { color: act.accent ? colors.accent : colors.text, fontWeight: '700' },
                    ]}>
                    {act.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* #3 M144 Today's Teaching Micro-Glow Card (Positive Emotional Feedback) */}
            <Card variant="surface" padding="md">
              <View style={{ gap: 10 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <SymbolIcon name="sun.max.fill" size={15} color={colors.accent} />
                    <Text
                      numberOfLines={1}
                      style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                      今日教学微光 · {companionDigest.microGlowHeadline}
                    </Text>
                  </View>
                  {companionDigest.praiseCandidate ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setParentReplyPrefill({
                          studentName: companionDigest.praiseCandidate?.name,
                          message: `想表扬一下${companionDigest.praiseCandidate?.name}，${companionDigest.praiseCandidate?.reason}`,
                        });
                        setParentReplyOpen(true);
                      }}>
                      <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                        夸给家长 →
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={{ gap: 6 }}>
                  {companionDigest.microGlowItems.map((it) => (
                    <View
                      key={it.id}
                      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
                      <SymbolIcon name="sparkles" size={12} color={colors.accent} />
                      <Text
                        style={[
                          typography.footnote,
                          { color: colors.textMuted, flex: 1, lineHeight: 19 },
                        ]}>
                        {it.text}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={{ flexDirection: 'row', gap: 8, paddingTop: 2 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="做微光表扬卡"
                      icon="rosette"
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={() => {
                        triggerLightHaptic();
                        setPraiseCardOpen(true);
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="突发救场箱"
                      icon="lifepreserver"
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={() => {
                        triggerLightHaptic();
                        setEmergencyRescueOpen(true);
                      }}
                    />
                  </View>
                </View>
              </View>
            </Card>

            {/* #3.5 M148 Daily 1-Minute Personalized Teaching Sparks (3 Fresh Swipeable Cards) */}
            <DailySparkFeedCard
              workspaceId={workspaceId}
              todayIso={getTodayIso()}
              subject={nextSlot?.subject || undefined}
              className={companionClassName || undefined}
              lessonNotes={nextSlot?.notes || undefined}
              stubbornTopics={companionTrendsQuery.data?.trends?.stubborn_topics}
            />

            {/* Pre-Class On-Stage Card surfaces automatically before/during class */}
            {dayRhythm.isClassInProgress || dayRhythm.phase === 'recess' ? (
              <PreClassOnStageCard
                className={nextSlot?.class_name ?? undefined}
                defaultExpanded
                onOpenChatWithPrompt={(prompt) => openChat({ prompt })}
              />
            ) : null}

            {/* Unified Local-First Offline Outbox Auto-Sync Banner (always visible when unsynced) */}
            {totalOfflinePending > 0 ? (
              <Card variant="tinted">
                <View style={styles.offlineBanner}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setOutboxSheetOpen(true);
                    }}
                    style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      有 {totalOfflinePending} 条离线记录待补传（点此查看）
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                      {edupiOutbox.items[0]?.label ||
                        offlineQueue.items[0]?.label ||
                        '联网后将自动同步'}
                    </Text>
                  </Pressable>
                  <Button
                    title={edupiOutbox.syncing || offlineQueue.syncing ? '同步中…' : '立即补传'}
                    size="sm"
                    loading={edupiOutbox.syncing || offlineQueue.syncing}
                    onPress={() => {
                      void Promise.all([
                        edupiOutbox.flushNow(),
                        wslh.linked ? offlineQueue.flushNow() : Promise.resolve({ synced: 0, remaining: 0 }),
                      ]).then(([edRes, wsRes]) => {
                        const totalSynced = edRes.synced + wsRes.synced;
                        if (totalSynced > 0) {
                          triggerSuccessHaptic();
                          showToast(`已成功补传 ${totalSynced} 条离线记录`, 'success');
                          void query.refetch();
                        } else {
                          showToast('当前网络仍不稳定，稍后会自动重试', 'warning');
                        }
                      });
                    }}
                  />
                </View>
              </Card>
            ) : null}

            {onboardingLoaded && !onboardingState.checklistDismissed ? (
              <GettingStartedCard
                progress={onboardingProgress}
                onDismiss={handleDismissGettingStarted}
                onOpenTutorial={() => setOnboardingWelcomeOpen(true)}
                onOpenAiConfig={() => setAiConfigOpen(true)}
                onOpenSchedule={() => router.push('/schedule' as Href)}
                onOpenClasses={() => router.push('/(tabs)/classes' as Href)}
                onOpenChat={() => openChat()}
              />
            ) : null}

            {/* #4 Low-Frequency Admin & L5 Morning Desk — Calmly Tucked Behind Collapsible Drawer */}
            <View style={{ gap: spacing.sm }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={adminDeskExpanded ? '收起今日事务与晨桌' : '展开今日事务与晨桌'}
                onPress={() => {
                  triggerLightHaptic();
                  setAdminDeskExpanded((v) => !v);
                }}
                style={({ pressed }) => [
                  styles.adminDrawerToggle,
                  {
                    backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <SymbolIcon name="tray.full" size={14} color={colors.textMuted} />
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      今日事务与晨桌
                    </Text>
                    {companionDigest.adminBadgeCount > 0 ? (
                      <Pill label={`${companionDigest.adminBadgeCount} 项`} tone="neutral" size="sm" />
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    {companionDigest.adminSummaryLabel}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    {adminDeskExpanded ? '收起' : '展开'}
                  </Text>
                  <SymbolIcon
                    name={adminDeskExpanded ? 'chevron.up' : 'chevron.down'}
                    size={12}
                    color={colors.accent}
                  />
                </View>
              </Pressable>

              {adminDeskExpanded ? (
                <View style={{ gap: spacing.md }}>
                  <L5MorningDeskSection
                    workspaceId={workspaceId}
                    brief={l5DeskQuery.data?.brief ?? null}
                    settings={l5DeskQuery.data?.settings ?? null}
                    sourceHealth={l5DeskQuery.data?.source_health ?? null}
                    pendingSignalCount={l5PendingCount}
                    pendingSignals={l5DeskQuery.data?.pending_signals ?? []}
                    loading={l5DeskQuery.isLoading}
                    onOpenZhixue={() => router.push('/zhixue' as Href)}
                    onRefresh={async () => {
                      await Promise.all([l5DeskQuery.refetch(), artifactsQuery.refetch(), query.refetch()]);
                    }}
                    onOpenChatWithPrompt={(prompt) => openChat({ prompt })}
                  />
                  <WeeklyDigestWeekendBanner
                    workspaceId={workspaceId}
                    onOpen={() => setWeeklyDigestOpen(true)}
                  />
                  {!(dayRhythm.isClassInProgress || dayRhythm.phase === 'recess') ? (
                    <PreClassOnStageCard
                      className={nextSlot?.class_name ?? undefined}
                      defaultExpanded={false}
                      onOpenChatWithPrompt={(prompt) => openChat({ prompt })}
                    />
                  ) : null}

                  {/* Compact 3-Cell RollingNumber Status Strip */}
                  <View
                    style={[
                      styles.metricCallout,
                      { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                    ]}>
                    {wslh.linked ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            setAttendanceOpen(true);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={absentToday}
                            lineHeight={26}
                            style={{
                              ...typography.title2,
                              color: absentToday > 0 ? colors.accent : colors.text,
                              fontWeight: '700',
                            }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>今日缺勤</Text>
                        </Pressable>

                        <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            router.push('/(tabs)/tasks?tab=notices' as Href);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={followupAndRiskCount}
                            lineHeight={26}
                            style={{
                              ...typography.title2,
                              color: colors.text,
                              fontWeight: '700',
                            }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>跟进与风险</Text>
                        </Pressable>

                        <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            if (pendingRemindersCount > 0) setRemindersOpen(true);
                            else router.push('/(tabs)/tasks' as Href);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={wslhPendingConfirmCount}
                            lineHeight={26}
                            style={{
                              ...typography.title2,
                              color: colors.text,
                              fontWeight: '700',
                            }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>待我确认</Text>
                        </Pressable>
                      </>
                    ) : (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            router.push('/(tabs)/tasks' as Href);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={pendingTasks.length}
                            lineHeight={26}
                            style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>进行中任务</Text>
                        </Pressable>

                        <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            if (pendingRemindersCount > 0) setRemindersOpen(true);
                            else router.push('/(tabs)/tasks' as Href);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={edupiAttentionCount}
                            lineHeight={26}
                            style={{
                              ...typography.title2,
                              color: colors.text,
                              fontWeight: '700',
                            }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>待我确认</Text>
                        </Pressable>

                        <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            router.push('/schedule' as Href);
                          }}
                          style={styles.metricCell}>
                          <RollingNumber
                            value={todayTimetable.length}
                            lineHeight={26}
                            style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                          />
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>今日课节</Text>
                        </Pressable>
                      </>
                    )}
                  </View>

                  {/* L4 Proactive Copilot Pulse (with 7-day Category Mute) */}
                  <ProactivePulseSection
                    items={visiblePulseItems}
                    surfacedInsights={l4CockpitQuery.data?.surfaced_insights ?? []}
                    budgetSummary={l4CockpitQuery.data?.budget_summary ?? null}
                    enabled={l4EffectiveEnabled}
                    refreshing={serverScanning || generateHeartbeatMutation.isPending}
                    wslhLinked={wslh.linked}
                    onRefreshPulse={() => void handleRefreshPulse()}
                    onOpenSettings={() => setProactiveSettingsOpen(true)}
                    onAction={handlePulseAction}
                    onSnooze={handlePulseSnooze}
                    onDismiss={handlePulseDismiss}
                    onMuteCategory={handleMutePulseCategory}
                    mutedRulesCount={activeMutedPulseRules.length}
                    onClearMutedRules={handleClearMutedPulseRules}
                    onInsightFeedback={handleInsightFeedback}
                  />

                  {/* Current Focus Strip */}
                  {((nextSlot && dayRhythm.phase === 'evening') ||
                    nextCal ||
                    reviewTasks.length > 0 ||
                    Boolean(pendingNoticeCollection) ||
                    careRadarFlaggedCount > 0 ||
                    (wslh.linked && (absentToday > 0 || urgentRisks.length > 0))) ? (
                    <View style={{ gap: spacing.xs }}>
                      <SectionHeader title="当前焦点" />
                      <GroupedList variant="flat">
                        {pendingNoticeCollection ? (
                          <Row
                            title={`通知清点：${pendingNoticeCollection.checklist.title}`}
                            subtitle={`${pendingNoticeCollection.checklist.class_name} · 还有 ${pendingNoticeCollection.pending} 人未交`}
                            icon="checklist"
                            iconTone="accent"
                            trailing={<Pill label={`未交 ${pendingNoticeCollection.pending}`} tone="accent" />}
                            chevron
                            onPress={() => setNoticeColOpen(true)}
                          />
                        ) : null}

                        {careRadarFlaggedCount > 0 ? (
                          <Row
                            title={`跨源关心雷达：${careRadarFlaggedCount} 位学生建议了解`}
                            subtitle="近 14 天命中 2 类以上独立来源异动，点击查看并跟进"
                            icon="heart.text.square"
                            iconTone="accent"
                            trailing={<Pill label="多维关注" tone="warning" />}
                            chevron
                            onPress={() => setCareRadarOpen(true)}
                          />
                        ) : null}

                        {wslh.linked && absentToday > 0 ? (
                          <Row
                            title={`今日有 ${absentToday} 名学生缺勤`}
                            subtitle="点击进入考勤点名核对请假或补登备注"
                            icon="person.crop.circle.badge.exclamationmark"
                            iconTone="accent"
                            trailing={<Pill label="考勤异常" tone="accent" />}
                            chevron
                            onPress={() => setAttendanceOpen(true)}
                          />
                        ) : null}

                        {wslh.linked
                          ? urgentRisks.slice(0, 2).map((risk) => {
                              const rid = risk.id || risk._id || '';
                              return (
                                <Row
                                  key={rid}
                                  title={`${risk.studentName} · ${risk.title}`}
                                  subtitle={risk.reason || '风险台账待跟进'}
                                  subtitleLines={1}
                                  icon="exclamationmark.shield"
                                  iconTone="accent"
                                  trailing={
                                    <Pill
                                      label={risk.level === 'urgent' ? '紧急风险' : '重点关注'}
                                      tone="accent"
                                    />
                                  }
                                  chevron
                                  onPress={() => setSelectedRiskId(rid)}
                                />
                              );
                            })
                          : null}

                        {nextSlot && dayRhythm.phase === 'evening' ? (
                          <Row
                            title={`${nextSlot.subject || '课程'}${nextSlot.class_name ? ` · ${nextSlot.class_name}` : ''}`}
                            subtitle={nextSlot.notes || '点击前往日程查看本周完整课表'}
                            icon="calendar.badge.clock"
                            trailing={
                              <Pill label={formatPeriodLabel(nextSlot.period) || '今日'} tone="neutral" />
                            }
                            chevron
                            onPress={() => router.push('/schedule' as Href)}
                          />
                        ) : nextCal ? (
                          <Row
                            title={nextCal.name}
                            subtitle={nextCal.notes || '即将到来的校历节点'}
                            icon="calendar"
                            trailing={
                              nextCal.date ? (
                                <Pill label={formatShortDate(nextCal.date)} tone="neutral" />
                              ) : null
                            }
                            chevron
                            onPress={() => router.push('/schedule' as Href)}
                          />
                        ) : null}

                        {reviewTasks.slice(0, 2).map((task) => (
                          <Row
                            key={task.task_id}
                            title={task.title}
                            subtitle={
                              task.note || (task.due_date ? `${formatShortDate(task.due_date)} 截止` : '待确认')
                            }
                            icon="checkmark.shield"
                            iconTone="neutral"
                            trailing={<Pill label="待确认" tone="neutral" />}
                            chevron
                            onPress={() => setSelectedTaskId(task.task_id)}
                          />
                        ))}
                      </GroupedList>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Recent Generated Binary Files — 1-Tap QuickLook Preview & WeChat Forward Right on Home */}
            {recentGeneratedFiles.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader
                  title="最近生成的文档"
                  actionLabel="全部文件"
                  onAction={() => router.push('/(tabs)/tasks?tab=artifacts' as Href)}
                />
                <ChatFileCardGroup files={recentGeneratedFiles} workspaceId={workspaceId} />
              </View>
            ) : null}

            {/* Recent AI Collaboration Sessions */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title="近期对话"
                actionLabel="新建对话"
                onAction={() => openChat()}
              />
              {paginatedRecentSessions.visibleItems.length > 0 ? (
                <View>
                  <GroupedList variant="flat">
                    {paginatedRecentSessions.visibleItems.map((s) => (
                      <Row
                        key={s.session_id}
                        title={s.title}
                        subtitle={plainPreview(s.last_message_preview)}
                        subtitleLines={1}
                        icon="bubble.left.and.bubble.right"
                        trailing={
                          s.is_running || s.status === 'running' ? (
                            <Pill label="进行中" tone="accent" pulseDot />
                          ) : s.source_kind === 'desktop' ? (
                            <Pill label="电脑端" tone="neutral" />
                          ) : undefined
                        }
                        chevron
                        onPress={() => openChat({ sessionId: s.session_id })}
                      />
                    ))}
                  </GroupedList>
                  <ListFoldFooter
                    visibleCount={paginatedRecentSessions.visibleCount}
                    totalCount={paginatedRecentSessions.totalCount}
                    initialSize={paginatedRecentSessions.initialSize}
                    nextStep={paginatedRecentSessions.nextStep}
                    hasMore={paginatedRecentSessions.hasMore}
                    canCollapse={paginatedRecentSessions.canCollapse}
                    currentPage={paginatedRecentSessions.currentPage}
                    totalPages={paginatedRecentSessions.totalPages}
                    unitLabel="条对话"
                    onLoadMore={paginatedRecentSessions.loadMore}
                    onCollapse={paginatedRecentSessions.collapse}
                  />
                </View>
              ) : (
                <EmptyState
                  icon="text.bubble"
                  title="开始第一轮教学协作"
                  message="支持云端直连或连接电脑，手机端与桌面端历史自动同步。"
                  actionLabel="开始对话"
                  onAction={() => openChat()}
                />
              )}
            </View>
          </ContentReveal>
        )}
      </Screen>

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
      <OneSecondSparkCaptureSheet
        visible={sparkCaptureOpen}
        workspaceId={workspaceId}
        defaultClassName={companionClassName || null}
        onClose={() => setSparkCaptureOpen(false)}
        onCommitted={async () => {
          await Promise.all([query.refetch(), l5DeskQuery.refetch()]);
        }}
        onOpenParentReply={(prefillText) => {
          setParentReplyPrefill({ message: prefillText });
          setParentReplyOpen(true);
        }}
      />
      <ParentReplyMagicSheet
        visible={parentReplyOpen}
        workspaceId={workspaceId}
        students={students}
        defaultClassName={companionClassName || null}
        initialMessage={parentReplyPrefill.message}
        initialStudentName={parentReplyPrefill.studentName}
        onClose={() => setParentReplyOpen(false)}
        onOpenChatWithPrompt={(prompt) => openChat({ prompt })}
      />
      <SnapExplainCameraSheet
        visible={snapExplainOpen}
        workspaceId={workspaceId}
        className={companionClassName || null}
        students={students}
        onClose={() => setSnapExplainOpen(false)}
        onOpenFullUpload={() => setQuickSnapOpen(true)}
      />
      <PraiseCardStudioSheet
        visible={praiseCardOpen}
        students={students}
        className={companionClassName || null}
        suggestedStudentName={companionDigest.praiseCandidate?.name || null}
        suggestedReason={companionDigest.praiseCandidate?.reason || null}
        onClose={() => setPraiseCardOpen(false)}
      />
      <EmergencyRescueSheet
        visible={emergencyRescueOpen}
        className={companionClassName || null}
        highlightNames={(companionTrendsQuery.data?.trends?.rising_stars ?? []).map((s) => s.name)}
        classesCount={todayTimetable.length}
        onClose={() => setEmergencyRescueOpen(false)}
        onOpenPodiumRemote={() =>
          router.push({
            pathname: '/podium-remote',
            params: companionClassName ? { className: companionClassName } : {},
          } as unknown as Href)
        }
      />
      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <QuickBatchIntakeSheet
        visible={batchIntakeOpen}
        workspaceId={workspaceId}
        onClose={() => setBatchIntakeOpen(false)}
        onCommitted={async () => {
          await Promise.all([query.refetch(), l5DeskQuery.refetch()]);
        }}
      />
      <WeeklyDigestSheet
        visible={weeklyDigestOpen}
        workspaceId={workspaceId}
        onClose={() => setWeeklyDigestOpen(false)}
        onTasksChanged={async () => {
          await query.refetch();
        }}
      />

      <Sheet
        visible={quickCaptureOpen}
        title="快速新建"
        onClose={() => setQuickCaptureOpen(false)}>
        <GroupedList variant="flat">
          <Row
            title="30 秒语音连说多生快记"
            subtitle={
              activeOfflineVoiceDrafts.length > 0
                ? `有 ${activeOfflineVoiceDrafts.length} 条离线语音草稿待恢复 · 一次拆解多人观察/积分/家校`
                : '一次口述多名学生表现，自动拆解观察、积分、师徒与家校记录'
            }
            icon="mic.badge.plus"
            iconTone="accent"
            trailing={
              activeOfflineVoiceDrafts.length > 0 ? (
                <Pill label={`草稿 ${activeOfflineVoiceDrafts.length}`} tone="warning" />
              ) : null
            }
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setVoiceMultiOpen(true);
            }}
          />
          <Row
            title="一句话记多件事"
            subtitle="文字或拍照一次拆成观察、积分、值日与待办"
            icon="sparkles"
            iconTone="accent"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setBatchIntakeOpen(true);
            }}
          />
          <Row
            title="课堂实录"
            subtitle="开始课堂录音并后台自动生成总结、思维图谱与课后练习"
            icon="waveform.path.ecg"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              router.push('/classroom-live' as Href);
            }}
          />
          {wslh.linked ? (
            <>
              <Row
                title="考勤点名"
                subtitle="记录上午/下午出勤、迟到、请假与缺勤"
                icon="checkmark.circle"
                iconTone="accent"
                chevron
                onPress={() => {
                  setQuickCaptureOpen(false);
                  setAttendanceOpen(true);
                }}
              />
              <Row
                title="随手留痕 / 原生录音"
                subtitle="发布班务图文留痕或录制谈话同步录音库"
                icon="mic.badge.plus"
                iconTone="accent"
                chevron
                onPress={() => {
                  setQuickCaptureOpen(false);
                  setQuickNoteOpen(true);
                }}
              />
              <Row
                title="记录行为积分"
                subtitle="快速批量加减分并自动计入学生档案"
                icon="star.circle"
                chevron
                onPress={() => {
                  setQuickCaptureOpen(false);
                  setBehaviorOpen(true);
                }}
              />
            </>
          ) : null}
          <Row
            title="记录学生观察"
            subtitle="写入学情表现或同伴互动，自动更新学生图谱"
            icon="note.text.badge.plus"
            iconTone={wslh.linked ? 'neutral' : 'accent'}
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setObsCreateOpen(true);
            }}
          />
          <Row
            title="本周教学重点 / 课后 30 秒反思"
            subtitle="沉淀单元目标与课后卡点，自动用于下节备课"
            icon="flag.fill"
            iconTone="neutral"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setTeachingNotesInitialTab('reflections');
              setTeachingNotesOpen(true);
            }}
          />
          <Row
            title="新建教学任务"
            subtitle="进入工作区看板并同步至桌面端"
            icon="checkmark.square"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setTaskCreateOpen(true);
            }}
          />
          <Row
            title="上传教学材料"
            subtitle="拍照或选取讲义试卷直接入云空间与材料库"
            icon="folder.badge.plus"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              setQuickSnapOpen(true);
            }}
          />
        </GroupedList>
      </Sheet>

      <TaskFormSheet visible={taskCreateOpen} onClose={() => setTaskCreateOpen(false)} />
      <TaskDetailSheet task={selectedTask} onClose={() => setSelectedTaskId(null)} />
      <ObservationFormSheet visible={obsCreateOpen} onClose={() => setObsCreateOpen(false)} />
      <SpaceFactsSheet visible={factsOpen} onClose={() => setFactsOpen(false)} />
      <TeachingPrioritiesAndReflectionSheet
        key={`home-tn-${teachingNotesInitialTab}`}
        visible={teachingNotesOpen}
        initialTab={teachingNotesInitialTab}
        onClose={() => setTeachingNotesOpen(false)}
      />
      <ProactiveAutonomySheet
        visible={proactiveSettingsOpen}
        prefs={proactivePrefs}
        l4Cockpit={l4CockpitQuery.data ?? null}
        savingPolicy={saveL4PolicyMutation.isPending}
        runningDream={runL4DreamMutation.isPending}
        onUpdatePrefs={updateProactivePrefs}
        onSaveCloudPolicy={handleSaveCloudPolicy}
        onRunDream={handleRunL4Dream}
        onInsightFeedback={handleInsightFeedback}
        notificationDiag={notifDiag}
        testingNotification={testingNotif}
        onEnableSystemAlerts={() => void handleEnableSystemAlerts()}
        onTestSystemNotification={() => void handleTestSystemNotification()}
        onOpenSystemSettings={() => void Linking.openSettings().catch(() => {})}
        onOpenDeliveryPolicy={() => {
          setDeliveryPolicyFocusType(null);
          setDeliveryPolicyOpen(true);
        }}
        onClose={() => setProactiveSettingsOpen(false)}
      />

      <ProactiveDeliveryPolicySheet
        key={`home-deliv-${deliveryPolicyFocusType ?? 'all'}-${deliveryPolicyOpen ? '1' : '0'}`}
        visible={deliveryPolicyOpen}
        onClose={() => setDeliveryPolicyOpen(false)}
        l4Cockpit={l4CockpitQuery.data ?? null}
        savingPolicy={saveL4PolicyMutation.isPending}
        initialFocusType={deliveryPolicyFocusType}
        onSavePolicy={handleSaveCloudPolicy}
        onStartStyleChat={(_type, prompt) => openChat({ prompt })}
        onSavedToast={(msg) => showToast(msg, 'success')}
      />

      <AiModelConfigSheet visible={aiConfigOpen} onClose={() => setAiConfigOpen(false)} />

      <GlobalSearchSheet
        visible={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onSelectTask={(tid) => setSelectedTaskId(tid)}
      />

      <OnboardingWelcomeModal
        visible={onboardingWelcomeOpen}
        progress={onboardingProgress}
        onClose={handleCloseOnboardingWelcome}
        onOpenAiConfig={() => setAiConfigOpen(true)}
        onOpenSchedule={() => router.push('/schedule' as Href)}
        onOpenClasses={() => router.push('/(tabs)/classes' as Href)}
        onOpenChatWithPrompt={(prompt) => openChat(prompt ? { prompt } : undefined)}
      />

      {/* L4 Background Auto-Draft Review Sheet */}
      <Sheet
        visible={Boolean(selectedDraftPulse)}
        title={selectedDraftArtifact?.title || selectedDraftPulse?.title || '草稿'}
        onClose={() => setSelectedDraftPulse(null)}>
        {selectedDraftPulse ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="sm">
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                草稿 · 仅本地可见，确认后再发
              </Text>
            </Card>
            {(() => {
              const draftFile = selectedDraftArtifact
                ? artifactToGeneratedFile(selectedDraftArtifact)
                : null;
              const draftMd = extractArtifactMarkdown(selectedDraftArtifact);
              return (
                <>
                  {draftFile ? (
                    <ChatFileCardGroup files={[draftFile]} workspaceId={workspaceId} />
                  ) : null}
                  {draftMd ? (
                    <MarkdownText content={draftMd} />
                  ) : !draftFile ? (
                    <Text style={[typography.body, { color: colors.textMuted }]}>
                      {selectedDraftPulse.detail}
                    </Text>
                  ) : null}
                </>
              );
            })()}
            <View style={{ gap: spacing.xs }}>
              <Button
                title="采纳并在对话中细调"
                icon="text.bubble"
                variant="accent"
                fullWidth
                onPress={() => {
                  const target = selectedDraftPulse;
                  setSelectedDraftPulse(null);
                  if (target.workCaseId) {
                    void l4OpportunityFeedbackMutation
                      .mutateAsync({ workCaseId: target.workCaseId, feedback: 'accept' })
                      .catch(() => {});
                  }
                  openChat({
                    prompt: `我看了刚备好的「${selectedDraftArtifact?.title || target.title}」，帮我微调一下。`,
                  });
                }}
              />
              {selectedDraftPulse.deliverableType ? (
                <Button
                  title="微调这类成品的版式并记住"
                  icon="slider.horizontal.3"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    const dtype = selectedDraftPulse.deliverableType!;
                    const titleHint = selectedDraftArtifact?.title || selectedDraftPulse.title;
                    setSelectedDraftPulse(null);
                    openChat({
                      prompt: buildDeliverableChatPrompt(dtype, `刚生成的「${titleHint}」，我想微调版式并让你记住`),
                    });
                  }}
                />
              ) : null}
              <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                <Button
                  title={exportingPdf ? '生成 PDF…' : '导出 PDF / 发微信'}
                  icon="square.and.arrow.up"
                  variant="secondary"
                  loading={exportingPdf}
                  style={{ flex: 1 }}
                  onPress={() => {
                    if (exportingPdf) return;
                    const textBody =
                      extractArtifactMarkdown(selectedDraftArtifact) || selectedDraftPulse.detail;
                    setExportingPdf(true);
                    void exportArtifactPdfAndShare({
                      title: selectedDraftArtifact?.title || selectedDraftPulse.title,
                      markdown: textBody,
                    })
                      .then(() => triggerSuccessHaptic())
                      .catch((err) =>
                        showToast(err instanceof Error ? err.message : 'PDF 导出失败', 'error'),
                      )
                      .finally(() => setExportingPdf(false));
                  }}
                />
                <Button
                  title="打印"
                  icon="printer"
                  variant="secondary"
                  onPress={() => {
                    const textBody =
                      extractArtifactMarkdown(selectedDraftArtifact) || selectedDraftPulse.detail;
                    void printArtifactDocument({
                      title: selectedDraftArtifact?.title || selectedDraftPulse.title,
                      markdown: textBody,
                    }).catch((err) =>
                      showToast(err instanceof Error ? err.message : '打印调用失败', 'error'),
                    );
                  }}
                />
                <Button
                  title="已处理"
                  icon="checkmark"
                  variant="secondary"
                  onPress={() => {
                    const target = selectedDraftPulse;
                    setSelectedDraftPulse(null);
                    dismissPulseLocal(target.id);
                    if (target.workCaseId) {
                      void l4OpportunityFeedbackMutation
                        .mutateAsync({ workCaseId: target.workCaseId, feedback: 'resolve' })
                        .then(() => {
                          triggerSuccessHaptic();
                          showToast('已标记该草稿处理完成', 'success');
                        })
                        .catch(() => {});
                    }
                  }}
                />
              </View>
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Matched Next-Class Prep Artifact Preview Sheet */}
      {(() => {
        const rhythmFile = rhythmArtifact ? artifactToGeneratedFile(rhythmArtifact) : null;
        const rhythmMd = extractArtifactMarkdown(rhythmArtifact);
        return (
          <Sheet
            visible={Boolean(rhythmArtifact)}
            title={rhythmArtifact?.title || '文件'}
            onClose={() => setRhythmArtifact(null)}
            trailingLabel={rhythmFile || !rhythmMd ? undefined : '纯文本'}
            onTrailingPress={
              rhythmFile || !rhythmMd
                ? undefined
                : () => {
                    if (rhythmArtifact) {
                      void Share.share({
                        title: rhythmArtifact.title,
                        message: `${rhythmArtifact.title}\n\n${rhythmMd}`,
                      });
                    }
                  }
            }>
            {rhythmArtifact ? (
              rhythmFile ? (
                <View style={{ gap: spacing.md }}>
                  <ChatFileCardGroup files={[rhythmFile]} workspaceId={workspaceId} />
                  {rhythmMd ? (
                    <Card>
                      <MarkdownText content={rhythmMd} />
                    </Card>
                  ) : null}
                </View>
              ) : (
                <View style={{ gap: spacing.md }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title={exportingPdf ? '生成 PDF…' : '导出 PDF / 分享'}
                        icon="square.and.arrow.up"
                        loading={exportingPdf}
                        onPress={() => {
                          if (exportingPdf) return;
                          setExportingPdf(true);
                          void exportArtifactPdfAndShare({
                            title: rhythmArtifact.title,
                            markdown: rhythmMd,
                          })
                            .then(() => triggerSuccessHaptic())
                            .catch((err) =>
                              showToast(err instanceof Error ? err.message : 'PDF 导出失败', 'error'),
                            )
                            .finally(() => setExportingPdf(false));
                        }}
                        fullWidth
                      />
                    </View>
                    <Button
                      title="打印"
                      icon="printer"
                      variant="secondary"
                      onPress={() => {
                        void printArtifactDocument({
                          title: rhythmArtifact.title,
                          markdown: rhythmMd,
                        }).catch((err) =>
                          showToast(err instanceof Error ? err.message : '打印调用失败', 'error'),
                        );
                      }}
                    />
                  </View>
                  <Card>
                    <MarkdownText content={rhythmMd || '暂无正文'} />
                  </Card>
                </View>
              )
            ) : null}
          </Sheet>
        );
      })()}

      <QuickSnapSheet
        visible={quickSnapOpen}
        onClose={() => setQuickSnapOpen(false)}
        todayTimetable={effectiveTodayTimetable}
        students={students}
        onOpenCalendarImport={(photoUri, fileName) => {
          router.push({
            pathname: '/schedule',
            params: { sharedFileUri: photoUri, sharedFileName: fileName },
          } as unknown as Href);
        }}
      />
      <VoiceMultiStudentSheet
        visible={voiceMultiOpen}
        onClose={() => setVoiceMultiOpen(false)}
        defaultClassName={nextSlot?.class_name ?? undefined}
      />
      <NoticeCollectionSheet
        visible={noticeColOpen}
        onClose={() => setNoticeColOpen(false)}
        defaultClassName={nextSlot?.class_name ?? undefined}
      />
      <CareRadarSheet
        visible={careRadarOpen}
        onClose={() => setCareRadarOpen(false)}
        className={nextSlot?.class_name ?? undefined}
      />

      <Sheet
        visible={outboxSheetOpen}
        title={`离线待补传队列（${totalOfflinePending}）`}
        onClose={() => setOutboxSheetOpen(false)}>
        <View style={{ gap: spacing.md }}>
          {edupiOutbox.items.length > 0 ? (
            <GroupedList variant="flat" footer="所有离线记录在恢复联网后自动同步，不会重复提交。">
              {edupiOutbox.items.map((item) => (
                <Row
                  key={item.id}
                  title={item.label}
                  subtitle={item.lastError ? `上次重试：${item.lastError}` : '等待联网自动同步'}
                  icon="icloud.and.arrow.up"
                  trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => {
                          void edupiOutbox.retryItem(item.id).then((res) => {
                            if (!res.ok) {
                              showToast(res.error || '网络仍不稳定，稍后重试', 'warning');
                            }
                          });
                        }}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          重试
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => {
                          void copyTextToClipboard(formatOutboxItemCopyText(item)).then((ok) => {
                            if (ok) {
                              triggerSuccessHaptic();
                              showToast('已复制该条原始记录', 'success');
                            }
                          });
                        }}>
                        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                          复制
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => edupiOutbox.removeItem(item.id)}>
                        <Text style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                          移除
                        </Text>
                      </Pressable>
                    </View>
                  }
                />
              ))}
            </GroupedList>
          ) : null}
          {activeOfflineVoiceDrafts.length > 0 ? (
            <GroupedList variant="flat" footer="离线语音草稿仅在确认入账后清理，不会丢录音。">
              <Row
                title={`离线语音草稿箱（${activeOfflineVoiceDrafts.length} 条）`}
                subtitle="恢复信号后点此一键转写并确认入账"
                icon="waveform.badge.mic"
                iconTone="accent"
                trailing={<Pill label="去恢复" tone="accent" />}
                chevron
                onPress={() => {
                  setOutboxSheetOpen(false);
                  setVoiceMultiOpen(true);
                }}
              />
            </GroupedList>
          ) : null}
          {wslh.linked && offlineQueue.items.length > 0 ? (
            <GroupedList variant="flat">
              {offlineQueue.items.map((item) => (
                <Row
                  key={item.id}
                  title={item.label}
                  subtitle="万事留痕班务离线记录"
                  icon="arrow.triangle.2.circlepath"
                />
              ))}
            </GroupedList>
          ) : null}
          <Button
            title={edupiOutbox.syncing || offlineQueue.syncing ? '正在同步…' : '立即全部补传'}
            icon="arrow.clockwise"
            loading={edupiOutbox.syncing || offlineQueue.syncing}
            onPress={() => {
              void Promise.all([
                edupiOutbox.flushNow(),
                wslh.linked ? offlineQueue.flushNow() : Promise.resolve({ synced: 0, remaining: 0 }),
              ]).then(([edRes, wsRes]) => {
                const n = edRes.synced + wsRes.synced;
                if (n > 0) {
                  triggerSuccessHaptic();
                  showToast(`已补传 ${n} 条记录`, 'success');
                  if (edRes.remaining + wsRes.remaining === 0) setOutboxSheetOpen(false);
                } else {
                  showToast('网络仍未恢复，稍后自动重试', 'warning');
                }
              });
            }}
            fullWidth
          />
        </View>
      </Sheet>

      {wslh.linked ? (
        <>
          <WslhAttendanceSheet visible={attendanceOpen} onClose={() => setAttendanceOpen(false)} />
          <WslhBehaviorSheet visible={behaviorOpen} onClose={() => setBehaviorOpen(false)} />
          <WslhQuickNoteSheet visible={quickNoteOpen} onClose={() => setQuickNoteOpen(false)} />
          <WslhDutySheet visible={dutyOpen} onClose={() => setDutyOpen(false)} />
          <WslhRiskDetailSheet riskId={selectedRiskId} onClose={() => setSelectedRiskId(null)} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  spaceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  calloutError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
  },
  metricCallout: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  rhythmLiveRail: {
    position: 'absolute',
    left: 0,
    top: 14,
    bottom: 14,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  quickDockRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickDockBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 6,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  adminDrawerToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
