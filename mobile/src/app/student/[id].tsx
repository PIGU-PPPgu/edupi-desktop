import { useQuery } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import * as Linking from 'expo-linking';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  fetchClassTrendsAndPreClass,
  fetchCorrectionLedgerAndClusters,
  fetchZhixueStatus,
  type MobileStudent,
  type StudentEventRecord,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { wslhApi } from '@/api/wslh';
import { useWslhStudentProfileQuery } from '@/api/wslh/queries';
import { CoreCapabilitiesSheet } from '@/components/CoreCapabilitiesSheet';
import { CorrectionLedgerSheet } from '@/components/CorrectionLedgerSheet';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { ParentReplyMagicSheet } from '@/components/ParentReplyMagicSheet';
import { ParentTalkBriefSheet } from '@/components/ParentTalkBriefSheet';
import { QuickSnapSheet } from '@/components/QuickSnapSheet';
import { StudentCoreToolsSheet } from '@/components/StudentCoreToolsSheet';
import { StudentGraphView } from '@/components/StudentGraphView';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import { WslhStudentManageSheet } from '@/components/WslhStudentManageSheet';
import {
  useDashboardData,
  useDeleteStudentEventMutation,
  useFusedStudentGraphQuery,
  usePullToRefresh,
  useStudentEventsQuery,
  useStudentRemediationQuery,
  useUpdateStudentProfileMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { resolveStudentPair, useUnifiedStudents } from '@/state/unifiedStudents';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Avatar,
  Button,
  Card,
  COMPACT_NAV_HEIGHT,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  RollingNumber,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { StudentGrowthArchivePanel } from '@/components/StudentGrowthArchivePanel';
import { StudentScoreSparkline } from '@/components/StudentScoreSparkline';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import { buildParentDraftPrompt } from '@/utils/copyTemplates';
import { formatShortDate, getTodayIso } from '@/utils/date';
import { buildStudentQuickBrief, extractNumericScorePoints } from '@/utils/studentDossierHelpers';
import {
  buildRosterAcademicRiskIndex,
  lookupStudentAcademicRisk,
} from '@/utils/rosterRiskSignals';

const QUICK_TRAIT_PRESETS = ['计算易粗心', '积极举手', '作业工整', '需盯背诵', '理科潜力'] as const;

type DossierTab = 'homeroom' | 'archive' | 'events' | 'graph' | 'trajectory' | 'parent';

function computeStudentZhixueSignal(
  zhixueData: Awaited<ReturnType<typeof fetchZhixueStatus>> | undefined,
  displayName: string,
) {
  if (!zhixueData?.connected) return { state: 'unlinked' as const };
  const snaps = Array.isArray(zhixueData.snapshots) ? zhixueData.snapshots : [];
  const targetName = displayName.trim();
  if (!targetName || targetName === '学生档案') return { state: 'synced' as const };
  for (const snap of snaps) {
    const focusHit = snap.focus_students?.find((s) => s.name?.trim() === targetName);
    if (focusHit) {
      const pct = Math.round(focusHit.rate <= 1 ? focusHit.rate * 100 : focusHit.rate);
      return { state: 'focus' as const, pct, subject: snap.subject_name || '学科' };
    }
    const topHit = snap.top_students?.find((s) => s.name?.trim() === targetName);
    if (topHit) {
      const pct = Math.round(topHit.rate <= 1 ? topHit.rate * 100 : topHit.rate);
      return { state: 'top' as const, pct, subject: snap.subject_name || '学科' };
    }
    const weakHits = (snap.weak_points ?? []).filter((wp) =>
      wp.sampleStudents?.some((n) => n?.trim() === targetName),
    );
    if (weakHits.length > 0) {
      return {
        state: 'weak' as const,
        weakCount: weakHits.length,
        subject: snap.subject_name || '学科',
      };
    }
  }
  return { state: 'synced' as const };
}

export default function StudentDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const routeStudentId = typeof id === 'string' ? decodeURIComponent(id) : '';
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();

  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { query: dashboardQuery, students } = useDashboardData();
  const { wslhStudents, isLoading: unifiedLoading, refetch: refetchUnified } = useUnifiedStudents();
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const { edupiStudent, wslhStudent } = useMemo(
    () => resolveStudentPair(routeStudentId, students, wslhStudents, wslh.activeClassName),
    [routeStudentId, students, wslh.activeClassName, wslhStudents],
  );

  const edupiStudentId = edupiStudent?.student_id ?? '';
  const wslhStudentId = wslhStudent?._id || wslhStudent?.id || null;

  const singleFusedGraphQuery = useFusedStudentGraphQuery({
    studentId: edupiStudentId || undefined,
    className: edupiStudent?.class_name ?? undefined,
    enabled: Boolean(edupiStudentId),
  });

  const eventsQuery = useStudentEventsQuery(edupiStudentId);
  const remediationQuery = useStudentRemediationQuery({
    studentId: edupiStudentId || undefined,
    className: edupiStudent?.class_name ?? undefined,
    enabled: Boolean(edupiStudentId),
  });
  const wslhProfileQuery = useWslhStudentProfileQuery(wslhStudentId, Boolean(wslhStudentId));
  const deleteEventMutation = useDeleteStudentEventMutation(edupiStudentId);
  const updateProfileMutation = useUpdateStudentProfileMutation();

  const [section, setSection] = useState<DossierTab | null>(null);
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<StudentEventRecord | null>(null);
  const [inspectingEvent, setInspectingEvent] = useState<StudentEventRecord | null>(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editClass, setEditClass] = useState('');
  const [editTraitsText, setEditTraitsText] = useState('');
  const [newParentNote, setNewParentNote] = useState('');

  // Wslh quick action sheets pre-filled with this student
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [wslhManageOpen, setWslhManageOpen] = useState(false);
  const [callingParent, setCallingParent] = useState(false);
  const [exportingDossierPdf, setExportingDossierPdf] = useState(false);
  const [coreToolsOpen, setCoreToolsOpen] = useState(false);
  const [coreRecallOpen, setCoreRecallOpen] = useState(false);
  const [coreCapTab, setCoreCapTab] = useState<'recall' | 'parent'>('recall');
  const [parentBriefOpen, setParentBriefOpen] = useState(false);
  const [parentReplyMagicOpen, setParentReplyMagicOpen] = useState(false);
  const [generatingPersonalSheet, setGeneratingPersonalSheet] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [snapHomeworkOpen, setSnapHomeworkOpen] = useState(false);
  const [correctionLedgerOpen, setCorrectionLedgerOpen] = useState(false);
  const [eventFilter, setEventFilter] = useState<'all' | 'learning' | 'interaction' | 'wslh'>('all');
  const [quickTagsOpen, setQuickTagsOpen] = useState(false);
  const [togglingTrait, setTogglingTrait] = useState<string | null>(null);

  const hasWslh = Boolean(wslhStudent);
  const defaultTab: DossierTab = hasWslh ? 'homeroom' : 'events';
  const activeSection: DossierTab =
    section && (hasWslh ? section !== 'trajectory' : section !== 'homeroom')
      ? section
      : defaultTab;

  const displayName = wslhStudent?.name || edupiStudent?.name || '学生档案';
  const displayClass =
    (wslhStudent ? wslh.activeClassName : edupiStudent?.class_name)?.trim() || '未分班';
  const riskClassParam = displayClass && displayClass !== '未分班' ? displayClass : undefined;

  const studentTrendsQuery = useQuery({
    queryKey: ['class-trends-roster', workspaceId, riskClassParam ?? 'ALL'],
    queryFn: () => fetchClassTrendsAndPreClass(workspaceId!, riskClassParam),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });
  const studentLedgerQuery = useQuery({
    queryKey: ['correction-ledger-roster', workspaceId, riskClassParam ?? 'ALL'],
    queryFn: () => fetchCorrectionLedgerAndClusters(workspaceId!, riskClassParam),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    retry: false,
  });

  const personalAcademicRisk = useMemo(() => {
    const idx = buildRosterAcademicRiskIndex({
      slippers: studentTrendsQuery.data?.trends?.silent_slippers,
      ledgerItems: studentLedgerQuery.data?.ledger?.pending_items,
    });
    return lookupStudentAcademicRisk(idx, {
      studentId: edupiStudentId || undefined,
      name: displayName,
    });
  }, [
    displayName,
    edupiStudentId,
    studentLedgerQuery.data?.ledger?.pending_items,
    studentTrendsQuery.data?.trends?.silent_slippers,
  ]);

  const personalPendingCorrections = useMemo(() => {
    const list = studentLedgerQuery.data?.ledger?.pending_items ?? [];
    const norm = displayName.trim().toLowerCase();
    return list.filter(
      (it) =>
        (edupiStudentId && it.student_id === edupiStudentId) ||
        it.student_name.trim().toLowerCase() === norm,
    );
  }, [displayName, edupiStudentId, studentLedgerQuery.data?.ledger?.pending_items]);

  const handleGeneratePersonalRemediationSheet = async () => {
    if (!workspaceId || generatingPersonalSheet) return;
    setGeneratingPersonalSheet(true);
    triggerLightHaptic();
    try {
      const topics = personalPendingCorrections.slice(0, 4).map((it) => it.topic).join('、');
      const job = await triggerHeadlessJob({
        workspaceId,
        jobKind: 'variant_practice',
        title: `${displayName} · 个人 1 页巩固单`,
        prompt: `请针对学生近期薄弱与待订正专题（${topics || '近期高频错题'}）生成一份 1 页极精简的个人巩固单（3 道基础巩固 + 1 道拔高迁移，附简明答案与防踩坑口诀，黑白省墨、解答题留空行不画横线）。`,
        className: riskClassParam,
        studentName: displayName,
        format: 'latex_pdf',
      });
      triggerSuccessHaptic();
      showToast(
        job.offlineQueued
          ? '当前弱网，个人巩固单已入离线待发队列'
          : '已启动后台生成个人 1 页巩固单，顶部横幅可直接预览打印',
        job.offlineQueued ? 'info' : 'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发起巩固单生成失败', 'error');
    } finally {
      setGeneratingPersonalSheet(false);
    }
  };

  const traits = useMemo(() => {
    const edupiTraits = Array.isArray(edupiStudent?.profile?.traits)
      ? edupiStudent.profile.traits.filter(
          (trait): trait is string => typeof trait === 'string' && trait.trim().length > 0,
        )
      : [];
    const wslhTags = Array.isArray(wslhStudent?.tags)
      ? wslhStudent.tags.filter(
          (tag): tag is string => typeof tag === 'string' && tag.trim().length > 0,
        )
      : [];
    return Array.from(new Set([...wslhTags, ...edupiTraits]));
  }, [edupiStudent, wslhStudent]);

  const trajectory = useMemo(() => {
    const items = Array.isArray(edupiStudent?.profile?.trajectory)
      ? [...edupiStudent.profile.trajectory]
      : [];
    return items.sort((a, b) => (b?.date || '').localeCompare(a?.date || ''));
  }, [edupiStudent]);

  const parentNotes = useMemo(() => {
    const items = Array.isArray(edupiStudent?.profile?.parent_notes)
      ? [...edupiStudent.profile.parent_notes]
      : [];
    return items.sort((a, b) => (b?.date || '').localeCompare(a?.date || ''));
  }, [edupiStudent]);

  const edupiEvents = useMemo(
    () => (Array.isArray(eventsQuery.data?.records) ? eventsQuery.data.records : []),
    [eventsQuery.data],
  );
  const wslhBundle = wslhProfileQuery.data ?? null;
  const wslhMoments = useMemo(
    () => (Array.isArray(wslhBundle?.moments) ? wslhBundle.moments : []),
    [wslhBundle],
  );
  const wslhPraises = useMemo(
    () => (Array.isArray(wslhBundle?.praises) ? wslhBundle.praises : []),
    [wslhBundle],
  );
  const wslhBehaviorRecords = useMemo(
    () =>
      Array.isArray(wslhBundle?.behaviorRecords)
        ? wslhBundle.behaviorRecords
        : Array.isArray(wslhBundle?.behavior?.records)
          ? wslhBundle.behavior.records
          : [],
    [wslhBundle],
  );
  const wslhAttendanceRecords = useMemo(
    () =>
      Array.isArray(wslhBundle?.attendanceRecords)
        ? wslhBundle.attendanceRecords
        : Array.isArray(wslhBundle?.attendance?.records)
          ? wslhBundle.attendance.records
          : [],
    [wslhBundle],
  );
  const wslhHomeworkRecords = useMemo(
    () => (Array.isArray(wslhBundle?.homework?.records) ? wslhBundle.homework.records : []),
    [wslhBundle],
  );
  const wslhTaskRecords = useMemo(
    () => (Array.isArray(wslhBundle?.taskRecords) ? wslhBundle.taskRecords : []),
    [wslhBundle],
  );
  const wslhBehaviorPoints =
    wslhBundle?.summary?.behaviorPoints ?? wslhBundle?.behavior?.totalPoints ?? 0;
  const wslhAttendanceIssues =
    wslhBundle?.summary?.attendanceIssues ??
    (wslhBundle?.attendance?.absent ?? 0) +
      (wslhBundle?.attendance?.leave ?? 0) +
      (wslhBundle?.attendance?.late ?? 0);
  const hasHomeworkSummary = typeof wslhBundle?.homework?.missing === 'number';
  const wslhThirdMetricValue = hasHomeworkSummary
    ? (wslhBundle?.homework?.missing ?? 0)
    : (wslhBundle?.summary?.taskPending ??
      wslhTaskRecords.filter((t) => t.status === 'pending').length);
  const wslhThirdMetricLabel = hasHomeworkSummary ? '作业缺交' : '待办任务';

  const zhixueSignal = useMemo(
    () => computeStudentZhixueSignal(zhixueQuery.data, displayName),
    [displayName, zhixueQuery.data],
  );

  const scorePoints = useMemo(() => extractNumericScorePoints(trajectory), [trajectory]);

  const quickBrief = useMemo(
    () =>
      buildStudentQuickBrief({
        name: displayName,
        className: displayClass,
        traits,
        events: edupiEvents,
        scorePoints,
        zhixueWeakHint:
          zhixueSignal.state === 'weak'
            ? `智学网近期薄弱项 ${zhixueSignal.weakCount} 处`
            : zhixueSignal.state === 'focus'
              ? `智学网重点关注（得分率 ${zhixueSignal.pct}%）`
              : null,
      }),
    [displayClass, displayName, edupiEvents, scorePoints, traits, zhixueSignal],
  );

  const handleToggleQuickTrait = async (tag: string) => {
    if (!edupiStudent || togglingTrait) return;
    triggerLightHaptic();
    const existingTraits = Array.isArray(edupiStudent.profile?.traits)
      ? edupiStudent.profile.traits.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        )
      : [];
    const hasTag = existingTraits.includes(tag);
    const nextTraits = hasTag
      ? existingTraits.filter((item) => item !== tag)
      : [...existingTraits, tag];
    const existingNotes = Array.isArray(edupiStudent.profile?.parent_notes)
      ? edupiStudent.profile.parent_notes
      : [];
    setTogglingTrait(tag);
    try {
      await updateProfileMutation.mutateAsync({
        studentId: edupiStudent.student_id,
        expectedRevision: edupiStudent.revision,
        name: edupiStudent.name,
        className: edupiStudent.class_name || '',
        traits: nextTraits,
        parentNotes: existingNotes,
      });
      triggerSuccessHaptic();
      showToast(hasTag ? `已移除标签「${tag}」` : `已添加标签「${tag}」`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新标签失败', 'error');
    } finally {
      setTogglingTrait(null);
    }
  };

  const filteredEdupiEvents = useMemo(() => {
    if (eventFilter === 'wslh') return [];
    if (eventFilter === 'learning') return edupiEvents.filter((ev) => ev.kind !== 'interaction');
    if (eventFilter === 'interaction') return edupiEvents.filter((ev) => ev.kind === 'interaction');
    return edupiEvents;
  }, [edupiEvents, eventFilter]);

  const showWslhTimeline = hasWslh && (eventFilter === 'all' || eventFilter === 'wslh');

  // Merge Wslh behavior / praise / moment items as virtual events for the 3-mode SVG Graph
  const graphStudent: MobileStudent | null = useMemo(() => {
    if (edupiStudent) return edupiStudent;
    if (!wslhStudent) return null;
    return {
      student_id: `wslh:${wslhStudent._id || wslhStudent.id || ''}`,
      name: wslhStudent.name,
      class_name: wslh.activeClassName || '当前班级',
      revision: 1,
      profile: {
        traits,
        parent_notes: [],
        trajectory: [],
      },
    };
  }, [edupiStudent, traits, wslh.activeClassName, wslhStudent]);

  const graphEvents = useMemo<StudentEventRecord[]>(() => {
    if (!graphStudent) return edupiEvents;
    const extra: StudentEventRecord[] = [];
    const behRecords = wslhBehaviorRecords.slice(0, 10);
    behRecords.forEach((rec, idx) => {
      const obsDate = (rec.occurredAt || '').slice(0, 10) || getTodayIso();
      extra.push({
        id: `wslh-beh-${rec.recordId || rec._id || rec.id || idx}`,
        kind: 'learning',
        topic: rec.behaviorLabel || '行为表现',
        canonical_topic: rec.behaviorLabel || '行为表现',
        summary: `${rec.behaviorLabel}（${rec.points > 0 ? `+${rec.points}` : rec.points}分）${rec.fact ? `：${rec.fact}` : ''}`,
        observed_on: obsDate,
        class_name: graphStudent.class_name || '',
        recorded_at: rec.createdAt || obsDate,
        updated_at: rec.createdAt || obsDate,
        student_ids: [graphStudent.student_id],
        student_labels: [graphStudent.name],
        revision: 1,
        history_count: 0,
        history: [],
      });
    });
    const momentRecords = wslhMoments.slice(0, 6);
    momentRecords.forEach((m, idx) => {
      const obsDate = (m.createdAt || '').slice(0, 10) || getTodayIso();
      extra.push({
        id: `wslh-mom-${m._id || m.id || idx}`,
        kind: 'interaction',
        topic: m.tag || '班务留痕',
        canonical_topic: m.tag || '班务留痕',
        summary: m.content,
        observed_on: obsDate,
        class_name: graphStudent.class_name || '',
        recorded_at: m.createdAt || obsDate,
        updated_at: m.createdAt || obsDate,
        student_ids: [graphStudent.student_id],
        student_labels: [graphStudent.name],
        revision: 1,
        history_count: 0,
        history: [],
      });
    });
    return [...edupiEvents, ...extra];
  }, [edupiEvents, graphStudent, wslhBehaviorRecords, wslhMoments]);

  const { refreshing: isRefreshing, onRefresh: handleRefresh } = usePullToRefresh(async () => {
    refetchUnified();
    await Promise.all([
      ...(edupiStudentId ? [eventsQuery.refetch()] : []),
      ...(wslhStudentId ? [wslhProfileQuery.refetch()] : []),
    ]);
  });

  const handleCallParent = async () => {
    if (!wslhStudentId || callingParent) return;
    setCallingParent(true);
    try {
      const res = await wslhApi.students.securePhone(wslhStudentId, wslh.activeClassId);
      const phones: { label: string; phone: string }[] = [];
      if (res.parentPhone) {
        phones.push({ label: res.parentName || '第一监护人', phone: res.parentPhone });
      }
      if (res.parentPhone2) {
        phones.push({ label: res.parentName2 || '第二监护人', phone: res.parentPhone2 });
      }
      if (phones.length === 0) {
        showToast('万事留痕档案中暂未录入该生家长手机号', 'warning');
        return;
      }
      if (phones.length === 1) {
        const target = phones[0];
        Alert.alert('拨打家长电话', `${target.label}（${target.phone}）`, [
          { text: '取消', style: 'cancel' },
          {
            text: '拨打',
            onPress: () => {
              void Linking.openURL(`tel:${target.phone}`);
            },
          },
        ]);
      } else {
        Alert.alert('选择联系监护人', '电话号码仅按需解密获取，不落本地缓存。', [
          ...phones.map((p) => ({
            text: `${p.label} · ${p.phone}`,
            onPress: () => {
              void Linking.openURL(`tel:${p.phone}`);
            },
          })),
          { text: '取消', style: 'cancel' as const },
        ]);
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '获取家长联系方式失败', 'error');
    } finally {
      setCallingParent(false);
    }
  };

  const confirmDeleteEvent = (ev: StudentEventRecord) => {
    Alert.alert('删除观察记录', '删除后该记录将从学生档案中移除，且不可撤销。确认删除？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteEventMutation.mutateAsync({
                eventId: ev.id,
                expectedRevision: ev.revision,
              });
              triggerSuccessHaptic();
              setInspectingEvent(null);
              showToast('已删除观察记录', 'success');
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const openProfileEdit = () => {
    if (!edupiStudent) return;
    setEditName(edupiStudent.name || '');
    setEditClass(edupiStudent.class_name || '');
    setEditTraitsText(
      (Array.isArray(edupiStudent.profile?.traits) ? edupiStudent.profile.traits : [])
        .filter((t): t is string => typeof t === 'string')
        .join('\n'),
    );
    setNewParentNote('');
    setProfileEditOpen(true);
  };

  const handleSaveProfile = async () => {
    if (!edupiStudent) return;
    if (!editName.trim()) {
      triggerErrorHaptic();
      showToast('学生姓名不能为空', 'warning');
      return;
    }
    const nextTraits = editTraitsText
      .split(/[\n,，；;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const existingNotes = Array.isArray(edupiStudent.profile?.parent_notes)
      ? [...edupiStudent.profile.parent_notes]
      : [];
    const nextParentNotes = newParentNote.trim()
      ? [...existingNotes, { date: getTodayIso(), note: newParentNote.trim() }]
      : existingNotes;
    try {
      await updateProfileMutation.mutateAsync({
        studentId: edupiStudent.student_id,
        expectedRevision: edupiStudent.revision,
        name: editName.trim(),
        className: editClass.trim(),
        traits: nextTraits,
        parentNotes: nextParentNotes,
      });
      triggerSuccessHaptic();
      showToast('学生档案已更新并同步', 'success');
      setProfileEditOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存档案失败', 'error');
    }
  };

  const navHeight = insets.top + COMPACT_NAV_HEIGHT;
  const hasAnyStudent = Boolean(edupiStudent || wslhStudent);

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvasPlain }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.canvasPlain }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(event) => {
          const passed = event.nativeEvent.contentOffset.y > 76;
          if (passed !== scrolledHeader) {
            setScrolledHeader(passed);
          }
        }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
            progressViewOffset={navHeight}
          />
        }
        contentContainerStyle={{
          paddingTop: navHeight + 12,
          paddingHorizontal: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
          gap: spacing.lg,
        }}>
        {hasAnyStudent ? (
          <>
            {/* Editorial Unified Student Hero */}
            <View style={[styles.pageHeader, { borderBottomColor: colors.separator }]}>
              <View style={styles.heroHeader}>
                <Avatar name={displayName} seed={routeStudentId} size={52} />
                <View style={styles.heroInfo}>
                  <Text style={[typography.title1, { color: colors.text }]}>{displayName}</Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.footnote,
                      { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                    ]}>
                    {[
                      displayClass,
                      typeof wslhStudent?.no === 'number' && wslhStudent.no > 0
                        ? `学号 #${wslhStudent.no}`
                        : null,
                      edupiStudent ? `档案 v${edupiStudent.revision ?? 1}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </View>

              {(traits.length > 0 || edupiStudent) ? (
                <View style={styles.traitsSection}>
                  <View style={styles.traitsRowWrap}>
                    {traits.map((trait) => (
                      <View
                        key={trait}
                        style={[
                          styles.traitBadge,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.separator,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {trait}
                        </Text>
                      </View>
                    ))}
                    {edupiStudent ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="快捷编辑学生特点标签"
                        onPress={() => {
                          triggerLightHaptic();
                          setQuickTagsOpen((prev) => !prev);
                        }}
                        style={({ pressed }) => [
                          styles.quickTagBtn,
                          {
                            backgroundColor: quickTagsOpen
                              ? colors.accentSoft
                              : pressed
                                ? colors.surfaceSoft
                                : colors.surface,
                            borderColor: quickTagsOpen ? colors.accent : colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <SymbolIcon
                          name={quickTagsOpen ? 'chevron.up' : 'plus'}
                          size={11}
                          color={quickTagsOpen ? colors.accent : colors.textMuted}
                          weight="semibold"
                        />
                        <Text
                          style={[
                            typography.caption2,
                            {
                              color: quickTagsOpen ? colors.accent : colors.textMuted,
                              fontWeight: '600',
                            },
                          ]}>
                          {quickTagsOpen ? '收起标签' : '快捷标签'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {quickTagsOpen && edupiStudent ? (
                    <View
                      style={[
                        styles.quickTagsTray,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.md,
                        },
                      ]}>
                      {QUICK_TRAIT_PRESETS.map((tag) => {
                        const active = traits.includes(tag);
                        const busy = togglingTrait === tag;
                        return (
                          <Pressable
                            key={tag}
                            accessibilityRole="button"
                            disabled={Boolean(togglingTrait)}
                            onPress={() => void handleToggleQuickTrait(tag)}
                            style={[
                              styles.quickTagChip,
                              {
                                backgroundColor: active ? colors.accentSoft : colors.surface,
                                borderColor: active ? colors.accent : colors.border,
                                borderRadius: radii.pill,
                                opacity: busy ? 0.6 : 1,
                              },
                            ]}>
                            <SymbolIcon
                              name={active ? 'checkmark' : 'plus'}
                              size={10}
                              color={active ? colors.accent : colors.textMuted}
                              weight="semibold"
                            />
                            <Text
                              style={[
                                typography.caption2,
                                {
                                  color: active ? colors.accent : colors.text,
                                  fontWeight: active ? '600' : '500',
                                },
                              ]}>
                              {tag}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Apple Contacts-style 4-Tile Action Strip (3 Primary + More Drawer) */}
              <View style={styles.contactActionsRow}>
                {hasWslh ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setBehaviorOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="star.circle" size={16} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        记行为分
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setQuickNoteOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="mic.badge.plus" size={16} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        随手留痕
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={callingParent}
                      onPress={() => void handleCallParent()}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="phone.fill" size={15} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        {callingParent ? '获取中' : '联系家长'}
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setEditingEvent(null);
                        setComposeOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="note.text.badge.plus" size={16} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        记观察
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setParentBriefOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="sparkles" size={15} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        谈话速览
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setCoreCapTab('parent');
                        setCoreRecallOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.contactActionTile,
                        {
                          backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon name="paperplane" size={15} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        防错发家长
                      </Text>
                    </Pressable>
                  </>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="更多学生操作"
                  onPress={() => {
                    triggerLightHaptic();
                    setMoreActionsOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.contactActionTile,
                    {
                      backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="ellipsis.circle" size={16} color={colors.textMuted} />
                  <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                    更多
                  </Text>
                </Pressable>
              </View>

              {/* 3-Second Multi-Source Overview Strip (EduPi + Wslh + Zhixue) */}
              <View
                style={[
                  styles.overviewStrip,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.separator,
                    borderRadius: radii.md,
                  },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setSection('events');
                  }}
                  style={styles.overviewCell}>
                  <Text
                    style={[
                      typography.headline,
                      { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                    ]}>
                    {edupiEvents.length + wslhMoments.length + wslhPraises.length}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>观察与留痕</Text>
                </Pressable>
                <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setSection(hasWslh ? 'homeroom' : 'trajectory');
                  }}
                  style={styles.overviewCell}>
                  <Text
                    style={[
                      typography.headline,
                      {
                        color:
                          hasWslh && ((wslhBundle?.summary?.activeRisks ?? 0) > 0 || wslhBehaviorPoints < 0)
                            ? colors.accent
                            : colors.text,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {hasWslh
                      ? `${wslhBehaviorPoints > 0 ? `+${wslhBehaviorPoints}` : wslhBehaviorPoints}分`
                      : `${trajectory.length}条`}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {hasWslh
                      ? (wslhBundle?.summary?.activeRisks ?? 0) > 0
                        ? `班务 · ${wslhBundle?.summary?.activeRisks} 风险`
                        : '行为积分'
                      : '成长轨迹'}
                  </Text>
                </Pressable>
                <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setSection('graph');
                  }}
                  style={styles.overviewCell}>
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.headline,
                      {
                        color:
                          zhixueSignal.state === 'focus' || zhixueSignal.state === 'weak'
                            ? colors.accent
                            : colors.text,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {zhixueSignal.state === 'focus' || zhixueSignal.state === 'top'
                      ? `${zhixueSignal.pct}%`
                      : zhixueSignal.state === 'weak'
                        ? `${zhixueSignal.weakCount}项`
                        : trajectory.length > 0
                          ? `${trajectory.length}次`
                          : '看图谱'}
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                    {zhixueSignal.state === 'focus'
                      ? '学情 · 重点关注'
                      : zhixueSignal.state === 'top'
                        ? '学情 · 表现优秀'
                        : zhixueSignal.state === 'weak'
                          ? '学情 · 薄弱项'
                          : '学情与测验'}
                  </Text>
                </Pressable>
              </View>

              {/* M109: 30-Second Teacher Quick Brief + Single-Student AI Action */}
              <View
                style={[
                  styles.quickBriefBox,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={styles.quickBriefHeader}>
                  <View style={styles.quickBriefTitleRow}>
                    <SymbolIcon name="bolt.fill" size={12} color={colors.accent} weight="semibold" />
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.text, fontWeight: '600' },
                      ]}>
                      30 秒速览
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="带该生档案问小派"
                    onPress={() => {
                      triggerLightHaptic();
                      router.push({
                        pathname: '/chat',
                        params: {
                          prompt: quickBrief.askAiPrompt,
                          autoSend: '1',
                        },
                      } as unknown as Href);
                    }}
                    style={({ pressed }) => [
                      styles.quickBriefBtn,
                      {
                        backgroundColor: pressed ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <SymbolIcon name="sparkles" size={11} color={colors.accent} weight="semibold" />
                    <Text
                      style={[
                        typography.caption2,
                        { color: colors.accent, fontWeight: '600' },
                      ]}>
                      带该生档案问小派
                    </Text>
                  </Pressable>
                </View>
                <View style={{ gap: 4 }}>
                  <Text
                    numberOfLines={2}
                    style={[typography.caption1, { color: colors.text, lineHeight: 17 }]}>
                    {`亮点：${quickBrief.strengthLine}`}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                    {`关注：${quickBrief.focusLine}`}
                  </Text>
                </View>
              </View>

              {/* M151: Personal Ebbinghaus Relapse & Slip Fast-Action Card */}
              {personalAcademicRisk?.isAcademicFocus || personalPendingCorrections.length > 0 ? (
                <Card variant="elevated" padding="md">
                  <View style={{ gap: 8 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                        <SymbolIcon name="flame.fill" size={14} color={colors.danger} />
                        <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                          个人学情快处
                        </Text>
                        {personalAcademicRisk?.primaryLabel ? (
                          <Pill
                            label={personalAcademicRisk.primaryLabel}
                            tone={personalAcademicRisk.tone || 'warning'}
                            size="sm"
                          />
                        ) : null}
                        {personalAcademicRisk?.secondaryLabel ? (
                          <Pill label={personalAcademicRisk.secondaryLabel} tone="danger" size="sm" />
                        ) : null}
                      </View>
                      <Pressable onPress={() => setCorrectionLedgerOpen(true)}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          订正本 →
                        </Text>
                      </Pressable>
                    </View>

                    {personalPendingCorrections.slice(0, 2).map((item) => (
                      <Text
                        key={item.item_key}
                        numberOfLines={1}
                        style={[typography.caption1, { color: colors.textMuted }]}>
                        · {item.topic}
                        {typeof item.retention_pct === 'number'
                          ? `（记忆保留 ${Math.round(item.retention_pct)}%）`
                          : ''}
                        {item.is_relapsed ? ' · 过关后复发' : ''}
                      </Text>
                    ))}

                    <View style={{ flexDirection: 'row', gap: 8, paddingTop: 2 }}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title={generatingPersonalSheet ? '正在后台直出…' : '直出 1 页巩固单'}
                          icon="sparkles"
                          size="sm"
                          variant="primary"
                          loading={generatingPersonalSheet}
                          disabled={generatingPersonalSheet}
                          fullWidth
                          onPress={() => void handleGeneratePersonalRemediationSheet()}
                        />
                      </View>
                      <Button
                        title="3 秒回家长"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          triggerLightHaptic();
                          setParentReplyMagicOpen(true);
                        }}
                      />
                    </View>
                  </View>
                </Card>
              ) : null}

              {/* M109: Pure SVG Score Trajectory Sparkline (shown when >= 2 numeric points) */}
              {scorePoints.length >= 2 ? (
                <View style={{ marginTop: 10 }}>
                  <StudentScoreSparkline points={scorePoints} />
                </View>
              ) : null}
            </View>

            {hasWslh ? (
              <SegmentedControl<DossierTab>
                value={activeSection}
                onChange={setSection}
                options={[
                  { value: 'homeroom', label: '班务' },
                  { value: 'archive', label: '档案' },
                  {
                    value: 'events',
                    label: '观察',
                    badge: edupiEvents.length + wslhMoments.length + wslhPraises.length,
                  },
                  { value: 'graph', label: '图谱' },
                  { value: 'parent', label: '家校', badge: parentNotes.length + trajectory.length },
                ]}
              />
            ) : (
              <SegmentedControl<DossierTab>
                value={activeSection}
                onChange={setSection}
                options={[
                  { value: 'archive', label: '档案' },
                  { value: 'events', label: '观察', badge: edupiEvents.length },
                  { value: 'graph', label: '图谱' },
                  { value: 'parent', label: '家校', badge: parentNotes.length + trajectory.length },
                ]}
              />
            )}

            {/* Unified Student Growth Archive Tab (M77: WSLH preflight + 5-cat timeline + AI comment + mentor + PDF) */}
            {activeSection === 'archive' ? (
              <StudentGrowthArchivePanel
                workspaceId={workspaceId}
                studentName={displayName}
                className={displayClass || undefined}
                wslhStudentId={wslhStudentId}
                wslhBundle={wslhBundle}
                edupiTraits={
                  Array.isArray(edupiStudent?.profile?.traits)
                    ? edupiStudent.profile.traits.map((t) => String(t))
                    : []
                }
                edupiEvents={edupiEvents.map((e) => ({
                  date: e.observed_on || undefined,
                  summary: e.summary || undefined,
                  kind: e.kind || undefined,
                }))}
                trajectory={trajectory}
                parentNotes={parentNotes}
              />
            ) : null}

            {/* Homeroom Overview Tab (Wslh SSOT) */}
            {activeSection === 'homeroom' && hasWslh ? (
              wslhProfileQuery.isLoading ? (
                <View style={{ gap: spacing.sm }}>
                  <SkeletonCard lines={2} />
                  <SkeletonCard lines={3} />
                </View>
              ) : (
                <View style={{ gap: spacing.lg }}>
                  {/* 2-Cell Non-Overlapping Homeroom Metrics (Points already shown in Hero Strip) */}
                  <View
                    style={[
                      styles.metricStrip,
                      { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                    ]}>
                    <View style={styles.metricCell}>
                      <RollingNumber
                        value={wslhAttendanceIssues}
                        lineHeight={24}
                        style={{
                          ...typography.title2,
                          color: wslhAttendanceIssues > 0 ? colors.accent : colors.text,
                          fontWeight: '700',
                        }}
                      />
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        考勤异常
                      </Text>
                    </View>
                    <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                    <View style={styles.metricCell}>
                      <RollingNumber
                        value={wslhThirdMetricValue}
                        lineHeight={24}
                        style={{
                          ...typography.title2,
                          color: wslhThirdMetricValue > 0 ? colors.accent : colors.text,
                          fontWeight: '700',
                        }}
                      />
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        {wslhThirdMetricLabel}
                      </Text>
                    </View>
                  </View>

                  {/* Active Risks & Followups */}
                  {(wslhBundle?.risks?.length ?? 0) > 0 ||
                  (wslhBundle?.followups?.length ?? 0) > 0 ? (
                    <View style={{ gap: spacing.xs }}>
                      <SectionHeader title="风险与跟进" />
                      <GroupedList variant="flat">
                        {(wslhBundle?.risks ?? []).map((risk) => (
                          <Row
                            key={risk.id || risk._id}
                            title={risk.title}
                            subtitle={risk.reason}
                            icon="exclamationmark.shield"
                            iconTone="accent"
                            chevron
                            onPress={() => {
                              triggerLightHaptic();
                              setComposeOpen(true);
                              showToast(`已打开观察记录，可登记「${risk.title}」最新跟进进展`, 'info');
                            }}
                            trailing={
                              <Pill
                                label={risk.status === 'closed' ? '已结案' : '关注中'}
                                tone={risk.status === 'closed' ? 'neutral' : 'accent'}
                              />
                            }
                          />
                        ))}
                        {(wslhBundle?.followups ?? []).map((fu) => (
                          <Row
                            key={fu._id || fu.id}
                            title="待跟进事项"
                            subtitle={fu.reason}
                            icon="phone.badge.checkmark"
                            chevron
                            onPress={() => {
                              triggerLightHaptic();
                              setComposeOpen(true);
                              showToast('已打开观察记录，可登记本次家校/跟进结果', 'info');
                            }}
                            trailing={
                              <Pill
                                label={fu.status === 'open' ? '进行中' : '已关闭'}
                                tone={fu.status === 'open' ? 'accent' : 'neutral'}
                              />
                            }
                          />
                        ))}
                      </GroupedList>
                    </View>
                  ) : null}

                  {/* Recent Behavior Records */}
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader
                      title="近期行为积分"
                      actionLabel="记一笔"
                      onAction={() => setBehaviorOpen(true)}
                    />
                    {wslhBehaviorRecords.length > 0 ? (
                      <GroupedList variant="flat">
                        {wslhBehaviorRecords.slice(0, 8).map((rec) => (
                          <Row
                            key={rec.recordId || rec._id || rec.id}
                            title={rec.behaviorLabel}
                            subtitle={[
                              rec.occurredAt ? formatShortDate(rec.occurredAt) : null,
                              rec.fact,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                            trailing={
                              <Pill
                                label={rec.points > 0 ? `+${rec.points}` : String(rec.points)}
                                tone={rec.points >= 0 ? 'neutral' : 'accent'}
                              />
                            }
                          />
                        ))}
                      </GroupedList>
                    ) : (
                      <EmptyState icon="star.circle" title="暂无行为积分记录" />
                    )}
                  </View>

                  {/* Attendance & Homework */}
                  {wslhAttendanceRecords.length > 0 ||
                  (wslhBundle?.peAttendanceSummary?.totalSessions ?? 0) > 0 ? (
                    <View style={{ gap: spacing.xs }}>
                      <SectionHeader title="近期考勤记录" />
                      <GroupedList
                        variant="flat"
                        footer={
                          (wslhBundle?.peAttendanceSummary?.totalSessions ?? 0) > 0
                            ? `体育课出勤率 ${Math.round((wslhBundle?.peAttendanceSummary?.rate ?? 0) * (wslhBundle?.peAttendanceSummary?.rate && wslhBundle.peAttendanceSummary.rate <= 1 ? 100 : 1))}% · 共 ${wslhBundle?.peAttendanceSummary?.totalSessions} 次`
                            : undefined
                        }>
                        {wslhAttendanceRecords.slice(0, 6).map((a, idx) => (
                          <Row
                            key={`${a.date}-${idx}`}
                            title={`${a.date} ${a.slot === 'pm' ? '下午' : '上午'}`}
                            subtitle={a.remark || undefined}
                            trailing={
                              <Pill
                                label={
                                  a.status === 'absent'
                                    ? '缺勤'
                                    : a.status === 'late'
                                      ? '迟到'
                                      : a.status === 'leave'
                                        ? '请假'
                                        : '出勤'
                                }
                                tone={a.status === 'present' ? 'neutral' : 'accent'}
                              />
                            }
                          />
                        ))}
                      </GroupedList>
                    </View>
                  ) : null}

                  {wslhHomeworkRecords.length > 0 ? (
                    <View style={{ gap: spacing.xs }}>
                      <SectionHeader title="近期作业情况" />
                      <GroupedList variant="flat">
                        {wslhHomeworkRecords.slice(0, 6).map((hw, idx) => (
                          <Row
                            key={`${hw.title}-${idx}`}
                            title={hw.title}
                            subtitle={[hw.subject, hw.date].filter(Boolean).join(' · ')}
                            trailing={
                              <Pill
                                label={
                                  hw.status === 'missing'
                                    ? '未交'
                                    : hw.status === 'excellent'
                                      ? '优秀'
                                      : hw.status === 'late'
                                        ? '补交'
                                        : '已交'
                                }
                                tone={hw.status === 'missing' ? 'accent' : 'neutral'}
                              />
                            }
                          />
                        ))}
                      </GroupedList>
                    </View>
                  ) : null}
                </View>
              )
            ) : null}

            {/* 3-Mode SVG Student Graph + M91 Personal Remediation Prescription & 1-Tap PDF */}
            {activeSection === 'graph' && graphStudent ? (
              <View style={{ gap: spacing.md }}>
                {remediationQuery.data?.prescription ? (
                  <Card variant="elevated" padding="md">
                    <View style={{ gap: spacing.sm }}>
                      <View style={styles.remediationHeader}>
                        <SymbolIcon name="sparkles" size={16} color={colors.accent} />
                        <Text
                          style={[
                            typography.headline,
                            { color: colors.text, flex: 1 },
                          ]}>
                          个人学情深诊与巩固处方
                        </Text>
                        <Pill
                          label={
                            remediationQuery.data.prescription.urgency_level === 'high'
                              ? '重点巩固'
                              : remediationQuery.data.prescription.urgency_level === 'medium'
                                ? '查漏提速'
                                : '稳固保持'
                          }
                          tone={
                            remediationQuery.data.prescription.urgency_level === 'high'
                              ? 'accent'
                              : 'neutral'
                          }
                        />
                      </View>
                      <Text
                        style={[
                          typography.footnote,
                          { color: colors.textMuted, lineHeight: 19 },
                        ]}>
                        {remediationQuery.data.prescription.diagnosis_headline}
                      </Text>

                      {remediationQuery.data.prescription.weak_topics.length > 0 ? (
                        <View style={styles.metaRow}>
                          {remediationQuery.data.prescription.weak_topics.slice(0, 3).map((t) => (
                            <Pill
                              key={`${t.subject}-${t.topic}`}
                              label={
                                t.score_rate !== null
                                  ? `${t.topic} · ${t.score_rate > 1 ? Math.round(t.score_rate) : Math.round(t.score_rate * 100)}%`
                                  : t.topic
                              }
                              tone="accent"
                            />
                          ))}
                        </View>
                      ) : null}

                      {remediationQuery.data.prescription.safe_peer_tutor ? (
                        <View
                          style={[
                            styles.remediationTutorBox,
                            {
                              backgroundColor: colors.surfaceSoft,
                              borderColor: colors.separator,
                              borderRadius: radii.md,
                            },
                          ]}>
                          <SymbolIcon name="person.2.fill" size={14} color={colors.accent} />
                          <Text
                            style={[
                              typography.caption1,
                              { color: colors.text, flex: 1, lineHeight: 17 },
                            ]}>
                            安全互助复讲推荐：{remediationQuery.data.prescription.safe_peer_tutor.tutor_name}（
                            {remediationQuery.data.prescription.safe_peer_tutor.reason}）
                          </Text>
                        </View>
                      ) : null}

                      <View style={styles.remediationActions}>
                        <View style={{ flex: 1 }}>
                          <Button
                            title="一键生成专属巩固单 PDF"
                            icon="doc.richtext"
                            size="sm"
                            fullWidth
                            onPress={() => {
                              triggerLightHaptic();
                              const prompt = remediationQuery.data!.prescription.remediation_pdf_prompt;
                              if (workspaceId) {
                                void triggerHeadlessJob({
                                  workspaceId,
                                  jobKind: 'variant_practice',
                                  title: `${displayName} 专属错题巩固单`,
                                  prompt,
                                  className: displayClass || undefined,
                                  studentName: displayName,
                                })
                                  .then(() => {
                                    showToast(`已在后台生成「${displayName}」专属巩固单，做好直接预览打印`, 'success');
                                  })
                                  .catch(() => {
                                    showToast('后台启动失败，请稍后重试');
                                  });
                                return;
                              }
                              router.push({
                                pathname: '/chat',
                                params: { prompt, autoSend: '1' },
                              } as unknown as Href);
                            }}
                          />
                        </View>
                        <Button
                          title="拍作业入图谱"
                          icon="camera.fill"
                          variant="secondary"
                          size="sm"
                          onPress={() => {
                            triggerLightHaptic();
                            setSnapHomeworkOpen(true);
                          }}
                        />
                      </View>
                    </View>
                  </Card>
                ) : (
                  <Card variant="soft" padding="sm">
                    <View style={styles.remediationActions}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          拍一份作业，开始建立个人薄弱图谱
                        </Text>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          识别得分、错题与薄弱知识点后自动生成个人巩固处方
                        </Text>
                      </View>
                      <Button
                        title="拍作业入图谱"
                        icon="camera.fill"
                        variant="secondary"
                        size="sm"
                        onPress={() => {
                          triggerLightHaptic();
                          setSnapHomeworkOpen(true);
                        }}
                      />
                    </View>
                  </Card>
                )}

                <HeadlessJobsBanner workspaceId={workspaceId} />

                <Button
                  title="查看待订正错题本与考前专练"
                  icon="checklist"
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onPress={() => {
                    triggerLightHaptic();
                    setCorrectionLedgerOpen(true);
                  }}
                />

                <StudentGraphView
                  events={graphEvents}
                  students={students}
                  singleStudent={graphStudent}
                  fusedGraph={singleFusedGraphQuery.data ?? null}
                  loading={eventsQuery.isLoading || wslhProfileQuery.isLoading || singleFusedGraphQuery.isLoading}
                  onSelectEvent={(ev) => {
                    if (!ev.id.startsWith('wslh-')) {
                      setInspectingEvent(ev);
                    }
                  }}
                  onQuickAddObservation={() => {
                    if (edupiStudent) {
                      setEditingEvent(null);
                      setComposeOpen(true);
                    } else {
                      setQuickNoteOpen(true);
                    }
                  }}
                />
              </View>
            ) : null}

            {/* Unified Observations (EduPi Events + Wslh Moments/Praises) with Timeline Filter */}
            {activeSection === 'events' ? (
              <View style={{ gap: spacing.lg }}>
                <View style={styles.filterChipRow}>
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'learning', label: '学情记录' },
                      { id: 'interaction', label: '互动观察' },
                      ...(hasWslh ? [{ id: 'wslh' as const, label: '班务留痕' }] : []),
                    ] as const
                  ).map((opt) => {
                    const active = eventFilter === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setEventFilter(opt.id);
                        }}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                            borderColor: active ? colors.accent : colors.separator,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: active ? colors.accent : colors.textMuted,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {edupiStudent && eventFilter !== 'wslh' ? (
                  eventsQuery.isLoading ? (
                    <View style={{ gap: spacing.sm }}>
                      <SkeletonCard lines={2} />
                      <SkeletonCard lines={2} />
                    </View>
                  ) : filteredEdupiEvents.length > 0 ? (
                    <View>
                      {hasWslh ? <SectionHeader title="EduPi 学情与互动观察" /> : null}
                      {filteredEdupiEvents.map((ev) => {
                        const kindLabel = ev.kind === 'interaction' ? '互动观察' : '学情记录';
                        const kindTone = ev.kind === 'interaction' ? 'accent' : 'neutral';
                        const topic = ev.canonical_topic || ev.topic;
                        return (
                          <Pressable
                            key={ev.id}
                            accessibilityRole="button"
                            onPress={() => {
                              triggerLightHaptic();
                              setInspectingEvent(ev);
                            }}
                            style={({ pressed }) => [
                              styles.entryBlock,
                              {
                                borderBottomColor: colors.separator,
                                backgroundColor: pressed ? colors.surfaceSoft : 'transparent',
                              },
                            ]}>
                            <View style={styles.eventHeader}>
                              <Pill label={kindLabel} tone={kindTone} />
                              {topic ? <Pill label={topic} tone="neutral" /> : null}
                              <View style={{ flex: 1 }} />
                              <Text style={[typography.caption1, { color: colors.textDim }]}>
                                {ev.observed_on ? formatShortDate(ev.observed_on) : ''}
                              </Text>
                            </View>
                            <Text style={[typography.body, { color: colors.text }]}>
                              {ev.summary}
                            </Text>
                            <View style={styles.eventFooter}>
                              <SymbolIcon name="clock" size={11} color={colors.textDim} />
                              <Text style={[typography.caption1, { color: colors.textDim }]}>
                                修订 v{ev.revision}
                                {ev.history_count > 0 ? ` · ${ev.history_count} 次历史` : ''}
                              </Text>
                              <View style={{ flex: 1 }} />
                              <SymbolIcon name="chevron.right" size={11} color={colors.textDim} />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : !hasWslh || eventFilter !== 'all' ? (
                    <EmptyState
                      icon="note.text"
                      title={eventFilter === 'all' ? '暂无观察记录' : '当前筛选下暂无记录'}
                      actionLabel={eventFilter === 'all' ? '新增第一条记录' : '查看全部'}
                      onAction={() => {
                        if (eventFilter !== 'all') {
                          setEventFilter('all');
                        } else {
                          setEditingEvent(null);
                          setComposeOpen(true);
                        }
                      }}
                    />
                  ) : null
                ) : null}

                {showWslhTimeline && (wslhMoments.length > 0 || wslhPraises.length > 0) ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader
                      title="万事留痕 · 随手记与表扬"
                      actionLabel="新增留痕"
                      onAction={() => setQuickNoteOpen(true)}
                    />
                    <View>
                      {wslhMoments.map((m) => (
                        <View
                          key={`m-${m._id || m.id}`}
                          style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                          <View style={styles.eventHeader}>
                            <Pill label={m.tag || '班务留痕'} tone="neutral" />
                            <View style={{ flex: 1 }} />
                            <Text style={[typography.caption1, { color: colors.textDim }]}>
                              {m.time || (m.createdAt ? formatShortDate(m.createdAt) : '')}
                            </Text>
                          </View>
                          <Text style={[typography.body, { color: colors.text }]}>{m.content}</Text>
                        </View>
                      ))}
                      {wslhPraises.map((p, idx) => (
                        <View
                          key={`p-${p._id || idx}`}
                          style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                          <View style={styles.eventHeader}>
                            <Pill label={p.category || '成长表扬'} tone="accent" />
                            <View style={{ flex: 1 }} />
                            <Text style={[typography.caption1, { color: colors.textDim }]}>
                              {p.occurredAt ? formatShortDate(p.occurredAt) : ''}
                            </Text>
                          </View>
                          <Text style={[typography.body, { color: colors.text }]}>{p.fact}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : showWslhTimeline && (eventFilter === 'wslh' || edupiEvents.length === 0) ? (
                  <EmptyState
                    icon="note.text"
                    title="暂无观察与留痕记录"
                    actionLabel="随手留痕"
                    onAction={() => setQuickNoteOpen(true)}
                  />
                ) : null}
              </View>
            ) : null}

            {/* Trajectory Tab (Unlinked EduPi mode) */}
            {activeSection === 'trajectory' ? (
              trajectory.length > 0 ? (
                <View>
                  {trajectory.map((item, idx) => (
                    <View
                      key={`${item?.date || 't'}-${idx}`}
                      style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                      <View style={styles.eventHeader}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.textMuted, fontWeight: '600' },
                          ]}>
                          {item?.date ? formatShortDate(item.date) : '记录'}
                        </Text>
                        {item?.event ? <Pill label={item.event} tone="neutral" /> : null}
                        <View style={{ flex: 1 }} />
                        {typeof item?.score === 'number' ? (
                          <Pill label={`${item.score} 分`} tone="neutral" />
                        ) : null}
                      </View>
                      {item?.note ? (
                        <Text style={[typography.body, { color: colors.text }]}>{item.note}</Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <EmptyState icon="chart.line.uptrend.xyaxis" title="暂无成长轨迹" />
              )
            ) : null}

            {/* Parent Communication Tab (+ Trajectory when linked) */}
            {activeSection === 'parent' ? (
              <View style={{ gap: spacing.lg }}>
                <GroupedList variant="flat">
                  <Row
                    title="家长谈话速览"
                    subtitle="近 30 天闪光点、关注点、先扬后抑提纲与谈后记录"
                    icon="sparkles"
                    iconTone="accent"
                    chevron
                    onPress={() => setParentBriefOpen(true)}
                  />
                  {hasWslh ? (
                    <Row
                      title="一键联系学生家长"
                      subtitle="安全解密获取万事留痕监护人电话并调用系统拨号"
                      icon="phone.fill"
                      iconTone="accent"
                      chevron
                      onPress={() => void handleCallParent()}
                    />
                  ) : null}
                </GroupedList>

                {parentNotes.length > 0 ? (
                  <View>
                    {hasWslh ? <SectionHeader title="家校沟通备注" /> : null}
                    {parentNotes.map((item, idx) => (
                      <View
                        key={`${item?.date || 'p'}-${idx}`}
                        style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                        {item?.date ? (
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            {formatShortDate(item.date)}
                          </Text>
                        ) : null}
                        <Text style={[typography.body, { color: colors.text }]}>
                          {item?.note || '—'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : trajectory.length === 0 ? (
                  <EmptyState icon="person.2.wave.2" title="暂无家校备注与成长轨迹" />
                ) : null}

                {trajectory.length > 0 ? (
                  <View>
                    <SectionHeader title="成长轨迹与测验记录" />
                    {trajectory.map((item, idx) => (
                      <View
                        key={`${item?.date || 'tr'}-${idx}`}
                        style={[styles.entryBlock, { borderBottomColor: colors.separator }]}>
                        <View style={styles.eventHeader}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: colors.textMuted, fontWeight: '600' },
                            ]}>
                            {item?.date ? formatShortDate(item.date) : '记录'}
                          </Text>
                          {item?.event ? <Pill label={item.event} tone="neutral" /> : null}
                          <View style={{ flex: 1 }} />
                          {typeof item?.score === 'number' ? (
                            <Pill label={`${item.score} 分`} tone="neutral" />
                          ) : null}
                        </View>
                        {item?.note ? (
                          <Text style={[typography.body, { color: colors.text }]}>{item.note}</Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : dashboardQuery.isLoading || unifiedLoading ? (
          <SkeletonCard lines={4} />
        ) : (
          <EmptyState icon="person.crop.circle.badge.questionmark" title="未找到该学生档案" />
        )}
      </ScrollView>

      {/* Custom Crash-Free Floating Top Bar (Zero RNSScreenStackHeaderSubview) */}
      <View
        pointerEvents="box-none"
        style={[
          styles.customNavBar,
          {
            height: navHeight,
            paddingTop: insets.top,
            paddingHorizontal: spacing.md,
          },
        ]}>
        {scrolledHeader ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              },
            ]}>
            <BlurView
              intensity={75}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassTint }]} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={10}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
          style={({ pressed }) => [
            styles.backButton,
            {
              backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
              borderColor: colors.border,
            },
          ]}>
          <SymbolIcon name="chevron.left" size={14} color={colors.text} weight="semibold" />
          <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>返回</Text>
        </Pressable>

        <Text
          numberOfLines={1}
          style={[
            typography.headline,
            styles.navTitle,
            {
              color: colors.text,
              opacity: scrolledHeader && hasAnyStudent ? 1 : 0,
            },
          ]}>
          {displayName}
        </Text>

        <View style={styles.navRight}>
          {hasAnyStudent ? (
            <View style={styles.navRightRow}>
              {edupiStudent ? (
                <IconButton
                  icon="pencil"
                  accessibilityLabel="编辑学生档案"
                  variant="surface"
                  size={34}
                  onPress={openProfileEdit}
                />
              ) : null}
              <IconButton
                icon="plus"
                accessibilityLabel="新增记录"
                variant="accent"
                size={34}
                onPress={() => {
                  if (edupiStudent) {
                    setEditingEvent(null);
                    setComposeOpen(true);
                  } else {
                    setQuickNoteOpen(true);
                  }
                }}
              />
            </View>
          ) : null}
        </View>
      </View>

      {edupiStudent ? (
        <ObservationFormSheet
          visible={composeOpen}
          onClose={() => {
            setComposeOpen(false);
            setEditingEvent(null);
          }}
          fixedStudent={edupiStudent}
          editingEvent={editingEvent}
        />
      ) : null}

      {hasWslh ? (
        <>
          <WslhBehaviorSheet
            key={`beh-${wslhStudentId || 'none'}`}
            visible={behaviorOpen}
            initialStudentId={wslhStudentId}
            onClose={() => setBehaviorOpen(false)}
          />
          <WslhQuickNoteSheet
            key={`note-${wslhStudentId || 'none'}`}
            visible={quickNoteOpen}
            initialStudentId={wslhStudentId}
            onClose={() => setQuickNoteOpen(false)}
          />
          <WslhStudentManageSheet
            visible={wslhManageOpen}
            editingStudent={wslhStudent}
            onClose={() => setWslhManageOpen(false)}
            onDeleted={() => router.back()}
          />
        </>
      ) : null}

      <Sheet
        visible={profileEditOpen}
        title="编辑学生档案"
        onClose={() => setProfileEditOpen(false)}
        trailingLabel={updateProfileMutation.isPending ? '保存中…' : '保存'}
        trailingDisabled={updateProfileMutation.isPending}
        onTrailingPress={() => void handleSaveProfile()}>
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>学生姓名</Text>
            <TextInput
              value={editName}
              onChangeText={setEditName}
              placeholder="输入姓名"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>班级</Text>
            <TextInput
              value={editClass}
              onChangeText={setEditClass}
              placeholder="例如：703班"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              特征标签（每行或逗号分隔一条）
            </Text>
            <TextInput
              value={editTraitsText}
              onChangeText={setEditTraitsText}
              multiline
              placeholder="例如：计算认真、需要多鼓励提问"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editTextArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              追加一条家校沟通备注（可选）
            </Text>
            <TextInput
              value={newParentNote}
              onChangeText={setNewParentNote}
              multiline
              placeholder="记录今日与家长的沟通要点…"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.editTextArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
          <Button
            title={updateProfileMutation.isPending ? '正在保存…' : '保存档案修改'}
            loading={updateProfileMutation.isPending}
            onPress={() => void handleSaveProfile()}
            fullWidth
            size="lg"
          />
        </View>
      </Sheet>

      <Sheet
        visible={Boolean(inspectingEvent)}
        title="观察记录详情"
        onClose={() => setInspectingEvent(null)}>
        {inspectingEvent ? (
          <View style={{ gap: spacing.lg }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <View style={styles.eventHeader}>
                  <Pill
                    label={inspectingEvent.kind === 'interaction' ? '互动观察' : '学情记录'}
                    tone={inspectingEvent.kind === 'interaction' ? 'accent' : 'neutral'}
                  />
                  {inspectingEvent.canonical_topic || inspectingEvent.topic ? (
                    <Pill
                      label={inspectingEvent.canonical_topic || inspectingEvent.topic || ''}
                      tone="neutral"
                    />
                  ) : null}
                  <View style={{ flex: 1 }} />
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    {inspectingEvent.observed_on
                      ? formatShortDate(inspectingEvent.observed_on)
                      : ''}
                  </Text>
                </View>
                <Text style={[typography.body, { color: colors.text, marginTop: 4 }]}>
                  {inspectingEvent.summary}
                </Text>
                <Text style={[typography.caption1, { color: colors.textDim, marginTop: 4 }]}>
                  当前版本 v{inspectingEvent.revision}
                  {Array.isArray(inspectingEvent.student_labels) &&
                  inspectingEvent.student_labels.length > 1
                    ? ` · 涉及 ${inspectingEvent.student_labels.join('、')}`
                    : ''}
                </Text>
              </View>
            </Card>

            {Array.isArray(inspectingEvent.history) && inspectingEvent.history.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  历史修订（{inspectingEvent.history.length}）
                </Text>
                {inspectingEvent.history
                  .slice()
                  .reverse()
                  .map((h, idx) => (
                    <View
                      key={`${h.revision ?? idx}-${idx}`}
                      style={[
                        styles.historyItem,
                        { borderColor: colors.separator, backgroundColor: colors.surfaceSoft },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        v{h.revision ?? idx}
                        {h.observed_on ? ` · ${formatShortDate(h.observed_on)}` : ''}
                      </Text>
                      <Text style={[typography.footnote, { color: colors.textMuted }]}>
                        {h.summary || '—'}
                      </Text>
                    </View>
                  ))}
              </View>
            ) : null}

            <View style={{ gap: spacing.sm }}>
              <Button
                title="编辑修订"
                icon="pencil"
                onPress={() => {
                  const target = inspectingEvent;
                  setInspectingEvent(null);
                  setEditingEvent(target);
                  setComposeOpen(true);
                }}
                fullWidth
                size="lg"
              />
              <Button
                title={deleteEventMutation.isPending ? '正在删除…' : '删除记录'}
                variant="destructive"
                icon="trash"
                loading={deleteEventMutation.isPending}
                onPress={() => confirmDeleteEvent(inspectingEvent)}
                fullWidth
                size="md"
              />
            </View>
          </View>
        ) : null}
      </Sheet>
      <StudentCoreToolsSheet
        visible={coreToolsOpen}
        onClose={() => setCoreToolsOpen(false)}
        studentId={edupiStudentId || undefined}
        studentName={displayName}
        defaultClassName={displayClass}
        initialMode="history"
        onMutated={() => {
          void dashboardQuery.refetch();
          void eventsQuery.refetch();
        }}
      />
      <CoreCapabilitiesSheet
        key={`core-cap-${coreCapTab}`}
        visible={coreRecallOpen}
        onClose={() => setCoreRecallOpen(false)}
        initialTab={coreCapTab}
        initialQuery={`${displayName}近期学习与观察记录`}
      />
      <ParentTalkBriefSheet
        visible={parentBriefOpen}
        workspaceId={workspaceId}
        studentId={edupiStudentId || null}
        studentName={displayName}
        className={displayClass}
        onClose={() => setParentBriefOpen(false)}
        onLogged={() => {
          void dashboardQuery.refetch();
          if (edupiStudentId) void eventsQuery.refetch();
        }}
      />

      {/* Overflow Student Actions Drawer (Cleanly houses secondary tools without duplicating header bar) */}
      <Sheet
        visible={moreActionsOpen}
        title="更多学生操作"
        onClose={() => setMoreActionsOpen(false)}>
        <GroupedList variant="flat">
          {hasWslh ? (
            <Row
              title="家长谈话速览"
              subtitle="谈前 10 秒看要点，谈后一句落库并定 7 天复查"
              icon="sparkles"
              iconTone="accent"
              chevron
              onPress={() => {
                setMoreActionsOpen(false);
                setTimeout(() => setParentBriefOpen(true), 160);
              }}
            />
          ) : null}
          {hasWslh ? (
            <Row
              title="管理班级名册信息"
              subtitle="编辑学号、座位或备注信息"
              icon="pencil"
              chevron
              onPress={() => {
                setMoreActionsOpen(false);
                setTimeout(() => setWslhManageOpen(true), 160);
              }}
            />
          ) : null}
          <Row
            title={exportingDossierPdf ? '正在生成 PDF…' : '导出档案 PDF'}
            subtitle="汇总成长档案与学情观察，一键发微信或打印"
            icon="doc.richtext"
            chevron
            onPress={() => {
              if (exportingDossierPdf) return;
              setMoreActionsOpen(false);
              triggerLightHaptic();
              setExportingDossierPdf(true);
              const evList = eventsQuery.data?.records ?? [];
              const wp = wslhProfileQuery.data;
              const lines: string[] = [
                `## 学生基本信息`,
                `- **姓名**：${displayName}`,
                `- **班级**：${displayClass}`,
                ...(typeof wslhStudent?.no === 'number' && wslhStudent.no > 0
                  ? [`- **学号**：#${wslhStudent.no}`]
                  : []),
                ...(traits.length > 0 ? [`- **性格与学情标签**：${traits.join('、')}`] : []),
              ];
              if (wp?.summary) {
                lines.push(
                  '',
                  '## 班务综合概况（万事留痕）',
                  `- **行为总积分**：${wp.summary.behaviorPoints ?? 0} 分（正向 ${wp.summary.positiveBehaviorCount ?? 0} 次 · 提醒 ${wp.summary.negativeBehaviorCount ?? 0} 次）`,
                  `- **考勤异常**：${wp.summary.attendanceIssues ?? 0} 次`,
                  `- **待办与风险**：未完成任务 ${wp.summary.taskPending ?? 0}/${wp.summary.taskTotal ?? 0} · 活跃风险 ${wp.summary.activeRisks ?? 0} · 待跟进 ${wp.summary.openFollowups ?? 0}`,
                );
              }
              if (evList.length > 0) {
                lines.push('', '## 近期学情与课堂观察');
                for (const ev of evList.slice(0, 12)) {
                  const dt = ev.observed_on || '';
                  const topicStr = ev.topic ? `【${ev.topic}】` : '';
                  lines.push(`- **${dt}** ${topicStr}${ev.summary}`);
                }
              }
              const pNotes = Array.isArray(edupiStudent?.profile?.parent_notes)
                ? edupiStudent.profile.parent_notes
                : [];
              if (pNotes.length > 0) {
                lines.push('', '## 家校沟通记录');
                for (const note of pNotes.slice(0, 8)) {
                  lines.push(`- ${typeof note === 'string' ? note : JSON.stringify(note)}`);
                }
              }
              void exportArtifactPdfAndShare({
                title: `${displayName} · 学生成长与学情档案`,
                subtitle: `${displayClass} · 导出日期 ${getTodayIso()}`,
                markdown: lines.join('\n'),
              })
                .then(() => triggerSuccessHaptic())
                .catch((err) =>
                  showToast(err instanceof Error ? err.message : '导出学生档案 PDF 失败', 'error'),
                )
                .finally(() => setExportingDossierPdf(false));
            }}
          />
          <Row
            title="起草家长沟通话术"
            subtitle="结合近期在校表现起草温和沟通草稿"
            icon="text.bubble"
            chevron
            onPress={() => {
              setMoreActionsOpen(false);
              router.push({
                pathname: '/chat',
                params: {
                  prompt: buildParentDraftPrompt({
                    studentName: displayName,
                    className: displayClass,
                    scenario: '近期学习状态与在校表现家校反馈',
                  }),
                },
              } as unknown as Href);
            }}
          />
          <Row
            title="教学档案溯源"
            subtitle="按原始记录定位该学生的历史依据"
            icon="checkmark.shield"
            chevron
            onPress={() => {
              setMoreActionsOpen(false);
              setCoreCapTab('recall');
              setTimeout(() => setCoreRecallOpen(true), 160);
            }}
          />
          {hasWslh ? (
            <Row
              title="防错发家长检查"
              subtitle="发送前逐项核对姓名、班级与措辞"
              icon="paperplane"
              chevron
              onPress={() => {
                setMoreActionsOpen(false);
                setCoreCapTab('parent');
                setTimeout(() => setCoreRecallOpen(true), 160);
              }}
            />
          ) : null}
          {edupiStudentId ? (
            <Row
              title="历史版本与别名管理"
              subtitle="查看修订记录或合并别名"
              icon="clock.arrow.circlepath"
              chevron
              onPress={() => {
                setMoreActionsOpen(false);
                setTimeout(() => setCoreToolsOpen(true), 160);
              }}
            />
          ) : null}
        </GroupedList>
      </Sheet>

      <QuickSnapSheet
        visible={snapHomeworkOpen}
        onClose={() => setSnapHomeworkOpen(false)}
        initialScene="homework"
        initialStudentId={edupiStudentId || null}
        students={students}
      />

      <CorrectionLedgerSheet
        visible={correctionLedgerOpen}
        onClose={() => setCorrectionLedgerOpen(false)}
        className={displayClass || undefined}
        onOpenChatWithPrompt={(prompt) => {
          router.push({ pathname: '/chat', params: { prompt, autoSend: '1' } } as unknown as Href);
        }}
      />
      <ParentReplyMagicSheet
        visible={parentReplyMagicOpen}
        workspaceId={workspaceId}
        students={students}
        defaultClassName={riskClassParam || null}
        initialStudentName={displayName}
        onClose={() => setParentReplyMagicOpen(false)}
        onOpenChatWithPrompt={(prompt) => {
          router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  customNavBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  navTitle: {
    position: 'absolute',
    left: 88,
    right: 88,
    bottom: 11,
    textAlign: 'center',
  },
  navRight: {
    minWidth: 36,
    alignItems: 'flex-end',
  },
  navRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  editTextArea: {
    minHeight: 84,
    textAlignVertical: 'top',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pageHeader: {
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroInfo: {
    flex: 1,
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  contactActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  contactActionTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  overviewStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    marginTop: 12,
  },
  overviewCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 6,
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricStrip: {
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
  entryBlock: {
    paddingVertical: 14,
    paddingHorizontal: 2,
    gap: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  eventHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  eventFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  historyItem: {
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  remediationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  remediationTutorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  remediationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  traitsSection: {
    marginTop: 10,
    gap: 8,
  },
  traitsRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  traitBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickTagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickTagsTray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    padding: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickTagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickBriefBox: {
    marginTop: 10,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  quickBriefHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickBriefTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  quickBriefBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
