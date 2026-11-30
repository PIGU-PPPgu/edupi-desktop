import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import {
  type ArtifactRecord,
  type CommunicationStyleMode,
  type DeliverablePolicyMap,
  type DeliverableTypeId,
  fetchZhixueStatus,
  type L4PolicyConfig,
  runServerL4ProactiveScan,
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
import { ClassGraphSheet } from '@/components/ClassGraphSheet';
import { GlobalSearchSheet } from '@/components/GlobalSearchSheet';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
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
import { QuickSnapSheet } from '@/components/QuickSnapSheet';
import { ReminderInboxSheet } from '@/components/ReminderInboxSheet';
import { SpaceFactsSheet } from '@/components/SpaceFactsSheet';
import { TaskDetailSheet } from '@/components/TaskDetailSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhDutySheet } from '@/components/WslhDutyAndPeSheets';
import { WslhHomeworkSheet } from '@/components/WslhHomeworkSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhRiskDetailSheet } from '@/components/WslhRiskAndNoticeSheets';
import { useResolvedClassRole } from '@/state/classRole';
import { useOfflineHomeroomQueue } from '@/state/offlineQueue';
import {
  type ProactivePulseItem,
  useSynthesizedProactivePulse,
} from '@/state/proactivePulse';
import {
  useAiModelConfigQuery,
  useArtifactsQuery,
  useChatSessionsQuery,
  useDashboardData,
  useFactsQuery,
  useHarnessQuery,
  useL4CockpitQuery,
  useL4InsightFeedbackMutation,
  useL4OpportunityFeedbackMutation,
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
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare, printArtifactDocument } from '@/utils/artifactExport';
import { computeDayRhythm } from '@/utils/dayRhythm';
import { artifactToGeneratedFile, type GeneratedFileCardItem } from '@/utils/chatFileBlocks';
import { formatPeriodLabel, formatShortDate, formatTodayHeader, getTodayIso } from '@/utils/date';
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
import { useOfflineOutbox } from '@/utils/offlineOutbox';
import { syncEduPiWidgetSnapshot } from '@/utils/queryCachePersist';

function plainPreview(text: string | null | undefined): string {
  if (!text) return '点击继续对话';
  return text.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim() || '点击继续对话';
}

function extractArtifactMarkdown(item: ArtifactRecord | null | undefined): string {
  if (!item) return '';
  const obj = item.artifact || {};
  if (typeof obj.content === 'string' && obj.content.trim()) return obj.content.trim();
  if (typeof obj.markdown === 'string' && obj.markdown.trim()) return obj.markdown.trim();
  if (typeof obj.summary === 'string' && obj.summary.trim()) return obj.summary.trim();
  return '';
}

export default function HomeScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const { workspaceId, workspaceError, reloadWorkspaces } = useSession();
  const wslh = useWslhSession();
  const offlineQueue = useOfflineHomeroomQueue(wslh.linked);
  const edupiOutbox = useOfflineOutbox(workspaceId);
  const totalOfflinePending = edupiOutbox.count + (wslh.linked ? offlineQueue.count : 0);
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
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);
  const [obsCreateOpen, setObsCreateOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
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
  const [rhythmTick, setRhythmTick] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Refresh time-aware Home rhythm & next-class countdown every 60s
  useEffect(() => {
    const id = setInterval(() => setRhythmTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // Top Wslh quick sheets
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [dutyOpen, setDutyOpen] = useState(false);
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);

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
        timetable,
        tasks,
        reminders: unackedReminders,
      });
    },
    [
      canManageHomeroom,
      canTeachSubject,
      l4CockpitQuery.data?.opportunities,
      l4CockpitQuery.data?.policy,
      l4EffectiveEnabled,
      proactivePrefs.domains.attendance_duty,
      proactivePrefs.domains.risk_followup,
      proactivePrefs.localAlertsEnabled,
      proactivePrefs.quietHoursEnabled,
      proactivePrefs.soundMode,
      tasks,
      timetable,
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

  const recentSessions = (sessionsQuery.data?.sessions ?? []).slice(0, 4);
  const recentGeneratedFiles = useMemo<GeneratedFileCardItem[]>(() => {
    const out: GeneratedFileCardItem[] = [];
    for (const art of artifactsQuery.data ?? []) {
      const f = artifactToGeneratedFile(art);
      if (f) out.push(f);
      if (out.length >= 2) break;
    }
    return out;
  }, [artifactsQuery.data]);
  const nextSlot = todayTimetable[0] ?? null;
  const nextCal = upcomingCalendar[0] ?? null;

  const dayRhythm = useMemo(
    () => {
      void rhythmTick;
      return computeDayRhythm({
        todayTimetable,
        pendingTasks,
        reviewTasks,
        artifacts: artifactsQuery.data ?? [],
        absentToday: wslh.linked ? absentToday : 0,
        openFollowups: wslh.linked ? (wslhDash?.openFollowups ?? 0) : 0,
        urgentRisksCount: wslh.linked ? urgentRisks.length : 0,
        className: wslh.linked ? wslh.activeClassName : undefined,
      });
    },
    [
      absentToday,
      artifactsQuery.data,
      pendingTasks,
      reviewTasks,
      rhythmTick,
      todayTimetable,
      urgentRisks.length,
      wslh.activeClassName,
      wslh.linked,
      wslhDash?.openFollowups,
    ],
  );

  // Keep all 5 iOS Home/Lock-Screen WidgetKit widgets continuously synchronized via App Group
  useEffect(() => {
    const nowBj = new Date(Date.now() + 8 * 3600_000);
    const nowMins = nowBj.getUTCHours() * 60 + nowBj.getUTCMinutes();
    const periodDefaults: Record<number, number> = {
      1: 480,
      2: 535,
      3: 600,
      4: 655,
      5: 840,
      6: 895,
      7: 950,
      8: 1005,
    };
    const widgetClasses = todayTimetable.slice(0, 6).map((slot) => {
      const rawStart = (slot as { start_time?: string | null }).start_time;
      const m = typeof rawStart === 'string' ? rawStart.match(/^(\d{1,2}):(\d{2})/) : null;
      const startMins = m
        ? Number(m[1]) * 60 + Number(m[2])
        : periodDefaults[Number(String(slot.period ?? '').match(/\d+/)?.[0] ?? 0)] ?? null;
      const timeStr =
        typeof rawStart === 'string' && rawStart.trim()
          ? rawStart.trim().slice(0, 5)
          : startMins !== null
            ? `${String(Math.floor(startMins / 60)).padStart(2, '0')}:${String(startMins % 60).padStart(2, '0')}`
            : `第${slot.period ?? '?'}节`;
      let status: 'done' | 'current' | 'upcoming' = 'upcoming';
      if (startMins !== null) {
        if (nowMins > startMins + 45) status = 'done';
        else if (nowMins >= startMins - 15) status = 'current';
      }
      return {
        time: timeStr,
        title: [slot.class_name, slot.subject].filter(Boolean).join(' ') || '排课',
        subtitle: slot.notes ? String(slot.notes).slice(0, 14) : undefined,
        status,
      };
    });

    const widgetTasks = pendingTasks.slice(0, 4).map((t) => ({
      id: t.task_id,
      title: t.title,
      dueLabel: t.due_date ? String(t.due_date).slice(5, 10) : undefined,
    }));

    const latestZhixue = zhixueQuery.data?.snapshots?.[0] ?? null;

    syncEduPiWidgetSnapshot({
      updatedAt: new Date().toISOString(),
      phaseLabel: dayRhythm.phaseBadge,
      className: wslh.linked && wslh.activeClassName ? wslh.activeClassName : 'EduPi 教学空间',
      nextClassTitle: dayRhythm.nextClassTitle,
      nextClassSub: dayRhythm.nextClassSub,
      topTaskTitle: pendingTasks[0]?.title || '暂无待办任务',
      pendingTaskCount: pendingTasks.length,
      absentToday: wslh.linked ? absentToday : 0,
      attentionCount: wslh.linked ? wslhPendingConfirmCount : edupiAttentionCount,
      todayClasses: widgetClasses,
      topTasks: widgetTasks,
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
    dayRhythm.nextClassSub,
    dayRhythm.nextClassTitle,
    dayRhythm.phaseBadge,
    edupiAttentionCount,
    pendingTasks,
    todayTimetable,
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
        showToast('已同步主动交付策略', 'success');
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
        showToast('巡检完成，已在后台备好草案并存入教学产物', 'success');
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
  const eyebrowText = wslh.linked
    ? `${dateLabel} · ${wslh.activeClassName || '已连班务'} · ${displayStudentCount} 名学生`
    : `${dateLabel} · ${students.length} 名学生`;

  return (
    <View style={styles.root}>
      <Screen
        hideTitle
        eyebrow={eyebrowText}
        background="plain"
        refreshing={
          query.isRefetching ||
          sessionsQuery.isRefetching ||
          harnessQuery.isRefetching ||
          wslhDashQuery.isRefetching ||
          wslhRisksQuery.isRefetching
        }
        onRefresh={() => {
          void query.refetch();
          void sessionsQuery.refetch();
          void harnessQuery.refetch();
          void remindersQuery.refetch();
          void factsQuery.refetch();
          void l4CockpitQuery.refetch();
          void artifactsQuery.refetch();
          if (wslh.linked) {
            void wslhDashQuery.refetch();
            void wslhRisksQuery.refetch();
            void wslhStudentsQuery.refetch();
            void wslhAttendanceQuery.refetch();
            void wslhDutyTodayQuery.refetch();
            void wslhHeartbeatQuery.refetch();
            void wslhMobileRemindersQuery.refetch();
          }
        }}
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
            {/* Living Time-Aware Today Rhythm Card (Single Bright Focal Element on Home) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${dayRhythm.phaseBadge}：${dayRhythm.headline}`}
              onPress={() => {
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
              }}
              style={({ pressed }) => [
                {
                  position: 'relative',
                  backgroundColor: colors.surface,
                  borderColor: dayRhythm.isClassInProgress ? colors.accentBorder : colors.border,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderRadius: radii.lg,
                  paddingLeft: dayRhythm.isClassInProgress ? 18 : 16,
                  paddingRight: 16,
                  paddingVertical: 14,
                  gap: 8,
                  opacity: pressed ? 0.92 : 1,
                  transform: [{ scale: pressed ? 0.985 : 1 }],
                },
              ]}>
              {dayRhythm.isClassInProgress ? (
                <View
                  pointerEvents="none"
                  style={[styles.rhythmLiveRail, { backgroundColor: colors.accent }]}
                />
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  {dayRhythm.isClassInProgress ? (
                    <>
                      <Pill
                        label={dayRhythm.countdownBadge || '正在上课'}
                        tone="accent"
                        pulseDot
                      />
                      <Pill label={dayRhythm.phaseBadge} tone="neutral" />
                    </>
                  ) : (
                    <>
                      <Pill label={dayRhythm.phaseBadge} tone="neutral" />
                      {dayRhythm.countdownBadge ? (
                        <Pill label={dayRhythm.countdownBadge} tone="neutral" />
                      ) : null}
                    </>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    {dayRhythm.primaryCtaLabel}
                  </Text>
                  <SymbolIcon name="chevron.right" size={11} color={colors.accent} weight="semibold" />
                </View>
              </View>
              <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
                {dayRhythm.headline}
              </Text>
              <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
                {dayRhythm.subline}
              </Text>
            </Pressable>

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
                      router.push('/(tabs)/tasks' as Href);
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

            {/* Unified Local-First Offline Outbox & Homeroom Queue Auto-Sync Banner */}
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

            {/* Campus Field Capture Strip: 「一拍即办」 + 「课堂实录」 */}
            <View style={styles.fieldStripRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="一拍即办：拍板书、错题、通知或花名册"
                onPress={() => {
                  triggerLightHaptic();
                  setQuickSnapOpen(true);
                }}
                style={({ pressed }) => [
                  styles.fieldStripTile,
                  {
                    backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.lg,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}>
                <View style={[styles.fieldBadge, { backgroundColor: colors.surfaceSoft }]}>
                  <SymbolIcon name="camera.viewfinder" size={16} color={colors.text} weight="medium" />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text numberOfLines={1} style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    一拍即办
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                    板书 · 错题 · 通知
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="课堂实录与课后复盘"
                onPress={() => {
                  triggerLightHaptic();
                  router.push('/classroom-live' as Href);
                }}
                style={({ pressed }) => [
                  styles.fieldStripTile,
                  {
                    backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                    borderColor: dayRhythm.isClassInProgress ? colors.accentBorder : colors.border,
                    borderRadius: radii.lg,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}>
                <View
                  style={[
                    styles.fieldBadge,
                    { backgroundColor: dayRhythm.isClassInProgress ? colors.accentSoft : colors.surfaceSoft },
                  ]}>
                  <SymbolIcon
                    name="waveform.path.ecg"
                    size={16}
                    color={dayRhythm.isClassInProgress ? colors.accent : colors.text}
                    weight="medium"
                  />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text numberOfLines={1} style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    课堂实录
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                    课堂声场 · 自动复盘
                  </Text>
                </View>
              </Pressable>
            </View>

            {/* L4 Proactive Copilot Pulse */}
            <ProactivePulseSection
              items={pulseItems}
              surfacedInsights={l4CockpitQuery.data?.surfaced_insights ?? []}
              budgetSummary={l4CockpitQuery.data?.budget_summary ?? null}
              enabled={l4EffectiveEnabled}
              refreshing={
                serverScanning ||
                l4CockpitQuery.isRefetching ||
                generateHeartbeatMutation.isPending ||
                wslhHeartbeatQuery.isRefetching ||
                wslhMobileRemindersQuery.isRefetching
              }
              wslhLinked={wslh.linked}
              onRefreshPulse={() => void handleRefreshPulse()}
              onOpenSettings={() => setProactiveSettingsOpen(true)}
              onAction={handlePulseAction}
              onSnooze={handlePulseSnooze}
              onDismiss={handlePulseDismiss}
              onInsightFeedback={handleInsightFeedback}
            />

            {/* 2x2 Editorial Launchpad (True Flex Rows, Neutral Hierarchy, Schedule & Quick Capture 1-Tap) */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title={
                  wslh.linked
                    ? canManageHomeroom
                      ? '班务与常用入口'
                      : '课堂与常用入口'
                    : '常用入口'
                }
                actionLabel="快速新建"
                onAction={() => {
                  triggerLightHaptic();
                  setQuickCaptureOpen(true);
                }}
              />
              {wslh.linked ? (
                <View style={styles.launchStack}>
                  <View style={styles.launchRow}>
                    {canManageHomeroom ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setAttendanceOpen(true);
                        }}
                        style={({ pressed }) => [
                          styles.launchTile,
                          {
                            backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                            borderColor: absentToday > 0 ? colors.accentBorder : colors.border,
                            borderRadius: radii.lg,
                            transform: [{ scale: pressed ? 0.98 : 1 }],
                          },
                        ]}>
                        <View
                          style={[
                            styles.launchIconBadge,
                            { backgroundColor: absentToday > 0 ? colors.accentSoft : colors.surfaceSoft },
                          ]}>
                          <SymbolIcon
                            name="checkmark.circle"
                            size={17}
                            color={absentToday > 0 ? colors.accent : colors.text}
                            weight="medium"
                          />
                        </View>
                        <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                          考勤点名
                        </Text>
                        <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                          {absentToday > 0 ? `今日缺勤 ${absentToday} 人` : '网格速点 · 自动保存'}
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setHomeworkOpen(true);
                        }}
                        style={({ pressed }) => [
                          styles.launchTile,
                          {
                            backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.lg,
                            transform: [{ scale: pressed ? 0.98 : 1 }],
                          },
                        ]}>
                        <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                          <SymbolIcon name="book.closed" size={17} color={colors.text} weight="medium" />
                        </View>
                        <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                          作业登记
                        </Text>
                        <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                          4 列小卡 · 自动同步
                        </Text>
                      </Pressable>
                    )}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setQuickNoteOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="mic.badge.plus" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        随手留痕
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        图文记录 · 语音速记
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.launchRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setBehaviorOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="star.circle" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        行为积分
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        批量加减分 · 排行榜
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push('/schedule' as Href);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="calendar" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        日程与课表
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        {todayTimetable.length > 0 ? `今日 ${todayTimetable.length} 节课` : '周课表 · 校历节点'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.launchStack}>
                  <View style={styles.launchRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        openChat({
                          prompt:
                            '请结合我的周课表、教学记忆与班级学情，帮我准备下一节课的 40 分钟教案与随堂小测（含参考答案）。',
                        });
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="book.closed" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        课前准备
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        教案与随堂测
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push('/schedule' as Href);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="calendar" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        日程与课表
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        {todayTimetable.length > 0 ? `今日 ${todayTimetable.length} 节课` : '周课表 · 校历'}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.launchRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setObsCreateOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon name="note.text.badge.plus" size={17} color={colors.text} weight="medium" />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        记录观察
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        学情与同伴互动
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setGraphOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.launchTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.lg,
                          transform: [{ scale: pressed ? 0.98 : 1 }],
                        },
                      ]}>
                      <View style={[styles.launchIconBadge, { backgroundColor: colors.surfaceSoft }]}>
                        <SymbolIcon
                          name="point.3.connected.trianglepath.dotted"
                          size={17}
                          color={colors.text}
                          weight="medium"
                        />
                      </View>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        学生关系图谱
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        学习 · 互动 · 家校
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>

            {/* Current Focus Strip (Deduplicated: skips nextSlot when top Rhythm Card already displays it) */}
            {((nextSlot && dayRhythm.phase === 'evening') ||
              nextCal ||
              reviewTasks.length > 0 ||
              (wslh.linked && (absentToday > 0 || urgentRisks.length > 0))) ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="当前焦点" />
                <GroupedList variant="flat">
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

            {/* Recent Generated Binary Files — 1-Tap QuickLook Preview & WeChat Forward Right on Home */}
            {recentGeneratedFiles.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader
                  title="最近生成的文档"
                  actionLabel="全部产物"
                  onAction={() => router.push('/(tabs)/tasks' as Href)}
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
              {recentSessions.length > 0 ? (
                <GroupedList variant="flat">
                  {recentSessions.map((s) => (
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
      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ReminderInboxSheet visible={remindersOpen} onClose={() => setRemindersOpen(false)} />
      <ClassGraphSheet visible={graphOpen} onClose={() => setGraphOpen(false)} />

      <Sheet
        visible={quickCaptureOpen}
        title="快速新建"
        onClose={() => setQuickCaptureOpen(false)}>
        <GroupedList variant="flat">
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
            subtitle="拍照或选取讲义试卷存入积累材料库"
            icon="folder.badge.plus"
            chevron
            onPress={() => {
              setQuickCaptureOpen(false);
              router.push('/(tabs)/workbench' as Href);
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
        title={selectedDraftArtifact?.title || selectedDraftPulse?.title || '后台草稿审阅'}
        onClose={() => setSelectedDraftPulse(null)}>
        {selectedDraftPulse ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="sm">
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                由小派在后台预先起草 · 仅保存在工作区产物库，绝不自动外发给家长或学生。
              </Text>
            </Card>
            {extractArtifactMarkdown(selectedDraftArtifact) ? (
              <MarkdownText content={extractArtifactMarkdown(selectedDraftArtifact)} />
            ) : (
              <Text style={[typography.body, { color: colors.textMuted }]}>
                {selectedDraftPulse.detail}
              </Text>
            )}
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

      {/* Matched Next-Class Prep Artifact Preview Sheet (with PDF / WeChat Share / AirPrint) */}
      <Sheet
        visible={Boolean(rhythmArtifact)}
        title={rhythmArtifact?.title || '备课产物'}
        onClose={() => setRhythmArtifact(null)}
        trailingLabel="纯文本"
        onTrailingPress={() => {
          if (rhythmArtifact) {
            void Share.share({
              title: rhythmArtifact.title,
              message: `${rhythmArtifact.title}\n\n${extractArtifactMarkdown(rhythmArtifact)}`,
            });
          }
        }}>
        {rhythmArtifact ? (
          <View style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={exportingPdf ? '生成 PDF…' : '导出 PDF / 发微信'}
                  icon="square.and.arrow.up"
                  loading={exportingPdf}
                  onPress={() => {
                    if (exportingPdf) return;
                    setExportingPdf(true);
                    void exportArtifactPdfAndShare({
                      title: rhythmArtifact.title,
                      markdown: extractArtifactMarkdown(rhythmArtifact),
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
                    markdown: extractArtifactMarkdown(rhythmArtifact),
                  }).catch((err) =>
                    showToast(err instanceof Error ? err.message : '打印调用失败', 'error'),
                  );
                }}
              />
            </View>
            <Card>
              <MarkdownText content={extractArtifactMarkdown(rhythmArtifact) || '暂无正文内容'} />
            </Card>
          </View>
        ) : null}
      </Sheet>

      <QuickSnapSheet
        visible={quickSnapOpen}
        onClose={() => setQuickSnapOpen(false)}
        todayTimetable={todayTimetable}
        students={students}
        onOpenCalendarImport={(photoUri, fileName) => {
          router.push({
            pathname: '/schedule',
            params: { sharedFileUri: photoUri, sharedFileName: fileName },
          } as unknown as Href);
        }}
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
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => edupiOutbox.removeItem(item.id)}>
                      <Text style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                        移除
                      </Text>
                    </Pressable>
                  }
                />
              ))}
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
          <WslhHomeworkSheet visible={homeworkOpen} onClose={() => setHomeworkOpen(false)} />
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
  launchStack: {
    gap: 12,
  },
  launchRow: {
    flexDirection: 'row',
    gap: 12,
  },
  launchTile: {
    flex: 1,
    padding: 14,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  launchIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fieldStripRow: {
    flexDirection: 'row',
    gap: 10,
  },
  fieldStripTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fieldBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
