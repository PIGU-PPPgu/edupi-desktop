// M57-M59: Classroom Live Recording Library & Intelligent Review Workspace
// Features:
//   1. Scalable High-Density List (search + filter + date groups + ~64px slim rows) + Floating Bottom Record Dock
//   2. 45-90 min Locked-Screen Native iOS Recorder (2-min 16kHz/24kbps .m4a safe slices, zero silent loss)
//   3. Single Recording Workspace:
//      - Unified full-lesson draggable scrubber (0.75x - 2.0x) with circular thumb knob, live tooltip & cross-slice seek
//      - True Cloud Background Processing (OpenAI gpt-4o-mini-transcribe + Auto AI Summary + Polish + Mind Map + Analysis)
//        with Apple APNs Push & in-app notifications on BOTH success and failure
//      - 4 Clean Tabs: AI总结 / 思维图谱 (SVG) / 逐字稿 (润色版 & 原稿) / 课堂分析 (EduPi 原创暖纸风图表)
//      - Customizable Export: Per-module toggles & transcript mode for A4 PDF / Text Share / Copy

import { useQueryClient } from '@tanstack/react-query';
import {
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  discardRecoverableClassroomSession,
  endAiLiveActivity,
  getClassroomLiveMonitorState,
  listAllLocalClassroomSessions,
  setClassroomLiveMetadata,
  startClassroomLiveMonitor,
  startOrUpdateAiLiveActivity,
  stopClassroomLiveMonitor,
  subscribeClassroomMetrics,
  subscribeClassroomStateChange,
  subscribeClassroomTranscript,
  type ClassroomAcousticMetricsEvent,
  type LocalClassroomSessionRecord,
} from 'edupi-duplex-audio';
import {
  deleteClassroomRecording,
  fetchClassroomRecordingDetail,
  renameClassroomRecording,
  requestClassroomLiveNudge,
  startClassroomBackgroundJob,
  uploadClassroomAudioSliceDirect,
  upsertClassroomRecording,
  type ClassroomAdaptiveDimension,
  type ClassroomLiveNudgeResponse,
  type ClassroomRecordingDetail,
  type ClassroomRecordingListItem,
  type ClassroomSignalCard,
} from '@/api';
import { ClassroomAnalyticsCharts } from '@/components/ClassroomAnalyticsCharts';
import { RecordingHomeworkSyncCard } from '@/components/RecordingHomeworkSyncCard';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { ClassroomMindMap } from '@/components/ClassroomMindMap';
import { ClassroomStandardsSheet } from '@/components/ClassroomStandardsSheet';
import {
  drainPendingClassroomCommands,
  queuePendingClassroomCommand,
  subscribeAppControlEvents,
  type AppControlCommand,
} from '@/state/appControl';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import {
  queryKeys,
  useClassroomProfileFeedbackMutation,
  useClassroomProfileQuery,
  useClassroomRecordingsQuery,
  useClassroomStandardsQuery,
  useCreateStudentEventMutation,
  useCreateTaskMutation,
  useDashboardData,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  BreathingDot,
  Button,
  Card,
  ListFoldFooter,
  Pill,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerMediumHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import {
  buildClassroomTextExport,
  EXPORT_PRESET_COMPACT,
  EXPORT_PRESET_FULL,
  EXPORT_PRESET_STANDARDS_ONLY,
  exportClassroomFeedbackPdf,
  type ClassroomExportOptions,
  type TranscriptExportMode,
} from '@/utils/classroomReportPdf';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';
import {
  CLASSROOM_MARKER_META,
  extractHomeworkDraftFromLesson,
  formatMarkerClock,
  type ClassroomLiveMarker,
  type ClassroomLiveMarkerKind,
} from '@/utils/classroomLiveHelpers';
import {
  enqueueOfflineOutbox,
  persistFileForOutbox,
  type ClassroomAcousticSummary,
  type ClassroomBoardSnap,
} from '@/utils/offlineOutbox';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import { useClassBellSettings } from '@/state/classBellStore';
import { resolveNextClassForWidgets } from '@/utils/classBellSchedule';

const LIVE_MARKERS_STORE_KEY = 'edupi_live_markers_v1';

type ScreenPhase = 'list' | 'live' | 'detail';
type DetailTab = 'summary' | 'mindmap' | 'transcript' | 'analysis';
type FilterMode = 'all' | 'pending' | string;

const SPEED_OPTIONS = [1.0, 1.25, 1.5, 2.0, 0.75] as const;

interface MergedClassroomRecording {
  key: string;
  localSessionId: string;
  recordingId?: string;
  lessonTitle: string;
  subject: string;
  className: string;
  recordedAtMs: number;
  durationSec: number;
  localSliceUris: string[];
  localBytes: number;
  cloudSliceCount: number;
  totalSliceCount: number;
  localRecord?: LocalClassroomSessionRecord;
  cloudRecord?: ClassroomRecordingListItem;
  isUnfinishedLocal: boolean;
  needsCloudBackup: boolean;
  reviewStatus: 'local_only' | 'uploaded' | 'processing' | 'reviewed' | 'failed';
  processingStage: string;
  processingProgress: number;
  asrModel: string;
  narrativeSummary: string;
  reviewError: string | null;
  hasMindMap: boolean;
  hasPolished: boolean;
  transcriptChars: number;
}

interface PlayableSlice {
  index: number;
  label: string;
  uri: string | null;
  sourceKind: 'local' | 'cloud' | 'missing';
}

const MODE_META: Record<
  ClassroomAcousticMetricsEvent['mode'],
  { label: string; tone: 'ink' | 'success' | 'accent' | 'muted' }
> = {
  teacher: { label: '教师讲授', tone: 'ink' },
  student: { label: '学生回应', tone: 'success' },
  discuss: { label: '互动讨论', tone: 'accent' },
  silence: { label: '安静思考', tone: 'muted' },
};

const SIGNAL_KIND_META: Record<
  ClassroomSignalCard['kind'],
  {
    label: string;
    icon: 'star' | 'clock' | 'bubble.left.and.bubble.right' | 'person.2' | 'arrow.right.circle';
  }
> = {
  highlight: { label: '课堂亮点', icon: 'star' },
  pacing: { label: '节奏信号', icon: 'clock' },
  questioning: { label: '提问与留白', icon: 'bubble.left.and.bubble.right' },
  student_evidence: { label: '学生表现', icon: 'person.2' },
  next_step: { label: '下节微调', icon: 'arrow.right.circle' },
};

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTimeHm(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDateTimeFull(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd} ${formatTimeHm(ms)}`;
}

function dateBucketLabel(ms: number, nowMs: number): string {
  if (!ms || ms <= 0) return '近期录音';
  const d = new Date(ms);
  const now = new Date(nowMs);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startTarget) / 86_400_000);
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays <= 7) return '本周';
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

function parseTimestampSec(label: string): number {
  const m = label.match(/(\d{1,3}):(\d{2})/);
  if (!m) return 0;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

function countPatternMatches(text: string, regex: RegExp): number {
  const m = text.match(regex);
  return m ? m.length : 0;
}

export default function ClassroomLiveScreen() {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const params = useLocalSearchParams<{
    recordingId?: string;
    localSessionId?: string;
    lessonTitle?: string;
    className?: string;
    subject?: string;
    autoStart?: string;
    action?: string;
    nonce?: string;
  }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { todayTimetable, students: rosterStudents } = useDashboardData();
  const { settings: bellSettings } = useClassBellSettings();

  const profileQuery = useClassroomProfileQuery(true);
  const recordingsQuery = useClassroomRecordingsQuery(true);
  const standardsQuery = useClassroomStandardsQuery(true);
  const feedbackMutation = useClassroomProfileFeedbackMutation();
  const createTaskMutation = useCreateTaskMutation();
  const createStudentEventMutation = useCreateStudentEventMutation();
  const [savedSignalKeys, setSavedSignalKeys] = useState<Record<string, true>>({});
  const profile = profileQuery.data;
  const activeStandardsCount = useMemo(
    () => (standardsQuery.data ?? []).filter((s) => s.enabled && s.apply_to_classroom).length,
    [standardsQuery.data],
  );
  const [standardsSheetOpen, setStandardsSheetOpen] = useState(false);

  const defaultSlot = todayTimetable[0] ?? null;

  const [phase, setPhase] = useState<ScreenPhase>('list');
  const [lessonTitle, setLessonTitle] = useState(
    defaultSlot?.subject ? `${defaultSlot.subject}常态课` : '本节课堂实录',
  );
  const [subject, setSubject] = useState(defaultSlot?.subject || '数学');
  const [className, setClassName] = useState(
    defaultSlot?.class_name || wslh.activeClassName || '当前班级',
  );

  // List screen search & filter state (scales smoothly to 200+ lessons!)
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterMode>('all');
  const [todayAnchorMs, setTodayAnchorMs] = useState<number>(0);
  const [metaModalOpen, setMetaModalOpen] = useState(false);

  // Live acoustic & transcript state (45-90 min locked-screen background stability)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [currentMetric, setCurrentMetric] = useState<ClassroomAcousticMetricsEvent | null>(null);
  const [waveHistory, setWaveHistory] = useState<
    { score: number; mode: ClassroomAcousticMetricsEvent['mode'] }[]
  >([]);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [onDeviceSpeechActive, setOnDeviceSpeechActive] = useState(false);
  const [boardSnaps, setBoardSnaps] = useState<ClassroomBoardSnap[]>([]);
  const [liveMarkers, setLiveMarkers] = useState<ClassroomLiveMarker[]>([]);
  const [markersBySession, setMarkersBySession] = useState<Record<string, ClassroomLiveMarker[]>>(
    {},
  );
  const [creatingHwTask, setCreatingHwTask] = useState(false);
  const [nudgeLoading, setNudgeLoading] = useState(false);
  const [latestNudge, setLatestNudge] = useState<ClassroomLiveNudgeResponse | null>(null);
  const [sliceCount, setSliceCount] = useState(0);
  const [interrupted, setInterrupted] = useState(false);
  const [recoveryCount, setRecoveryCount] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [localSessions, setLocalSessions] = useState<LocalClassroomSessionRecord[]>([]);

  // Detail screen workspace state
  const [selectedSessionKey, setSelectedSessionKey] = useState<string | null>(null);
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const [detailCloud, setDetailCloud] = useState<ClassroomRecordingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('summary');
  const [transcriptMode, setTranscriptMode] = useState<'polished' | 'raw'>('polished');
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [handledProposalKeys, setHandledProposalKeys] = useState<
    Record<string, 'adopted' | 'dismissed'>
  >({});

  // Inline background upload / dispatch state (non-blocking — teacher can keep listening!)
  const [uploadingState, setUploadingState] = useState<{
    sessionKey: string;
    stageText: string;
    progress: number;
  } | null>(null);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [exportOptions, setExportOptions] = useState<ClassroomExportOptions>(EXPORT_PRESET_FULL);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  // Multi-slice speed-adjustable Audio Player state
  const [activePlaySliceIdx, setActivePlaySliceIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playPosSec, setPlayPosSec] = useState(0);
  const [sliceDurations, setSliceDurations] = useState<Record<number, number>>({});
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [scrubTrackW, setScrubTrackW] = useState(220);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPreviewSec, setScrubPreviewSec] = useState(0);

  const playerRef = useRef<AudioPlayer | null>(null);
  const playerSubRef = useRef<{ remove: () => void } | null>(null);
  const loadedSliceKeyRef = useRef<string | null>(null);
  const playGenRef = useRef(0);
  const playableSlicesRef = useRef<PlayableSlice[]>([]);
  const playbackSpeedRef = useRef<number>(1.0);
  const playSliceAtRef = useRef<(idx: number, seekSec?: number) => Promise<void>>(async () => {});
  const scrubTrackWRef = useRef(220);
  const scrubDragStartRatioRef = useRef(0);
  const scrubDragStartPageXRef = useRef(0);
  const scrubLatestSecRef = useRef(0);
  const seekToGlobalSecRef = useRef<(globalSec: number) => void>(() => {});
  const prevStatusByKeyRef = useRef<Record<string, string>>({});
  const handledDeepLinkRef = useRef<string>('');
  const handledAutoStartRef = useRef<string>('');
  const handledActionParamRef = useRef<string>('');
  const recordingStartedAtEpochRef = useRef<number>(0);
  const selectedSessionKeyRef = useRef<string | null>(null);
  const inFlightUploadsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    selectedSessionKeyRef.current = selectedSessionKey;
  }, [selectedSessionKey]);

  // Refs for low-overhead live recording aggregation
  const sessionIdRef = useRef('cls-pending');
  const modeCountsRef = useRef({ teacher: 0, student: 0, discuss: 0, silence: 0 });
  const longestMonologueRef = useRef(0);
  const monologueStreakRef = useRef(0);
  const prevWaitTimeRef = useRef(false);
  const waitTimeTotalRef = useRef(0);
  const timelineBinsRef = useRef<ClassroomAcousticSummary['timelineBins']>([]);
  const liveTranscriptRef = useRef('');

  useEffect(() => {
    liveTranscriptRef.current = liveTranscript;
  }, [liveTranscript]);

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  const stopAudioPlayer = useCallback(() => {
    playGenRef.current += 1;
    if (playerSubRef.current) {
      try {
        playerSubRef.current.remove();
      } catch {
        // ignore
      }
      playerSubRef.current = null;
    }
    if (playerRef.current) {
      try {
        playerRef.current.pause();
        playerRef.current.remove();
      } catch {
        // ignore
      }
      playerRef.current = null;
    }
    loadedSliceKeyRef.current = null;
    setIsPlaying(false);
    setPlayerLoading(false);
    setPlayPosSec(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAudioPlayer();
    };
  }, [stopAudioPlayer]);

  const refreshLocalRecordings = useCallback(() => {
    setTodayAnchorMs(Date.now());
    setLocalSessions(listAllLocalClassroomSessions());
  }, []);

  const syncFromNativeState = useCallback(() => {
    const snap = getClassroomLiveMonitorState();
    if (snap && snap.running) {
      sessionIdRef.current = snap.sessionId || sessionIdRef.current;
      if (snap.lessonTitle) setLessonTitle(snap.lessonTitle);
      if (snap.subject) setSubject(snap.subject);
      if (snap.className) setClassName(snap.className);
      setElapsedSec(snap.elapsedSec);
      setSliceCount(snap.sliceCount);
      if (snap.transcript) {
        setLiveTranscript(snap.transcript);
        liveTranscriptRef.current = snap.transcript;
      }
      setInterrupted(snap.interrupted);
      setRecoveryCount(snap.recoveryCount);
      setOnDeviceSpeechActive(snap.onDeviceSpeechSupported);
      if (snap.interrupted) {
        setStatusNotice('系统音频被临时打断，结束后自动恢复续录');
      } else if (snap.recoveryCount > 0) {
        setStatusNotice(`后台稳态保护生效 · 已自动续录 ${snap.recoveryCount} 次`);
      }
      setPhase((cur) => (cur === 'list' ? 'live' : cur));
      return;
    }
    refreshLocalRecordings();
  }, [refreshLocalRecordings]);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(LIVE_MARKERS_STORE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setMarkersBySession(parsed as Record<string, ClassroomLiveMarker[]>);
        }
      })
      .catch(() => {
        // Ignore corrupted marker cache
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAddLiveMarker = useCallback(
    (kind: ClassroomLiveMarkerKind) => {
      triggerMediumHaptic();
      const meta = CLASSROOM_MARKER_META[kind];
      const nextMarker: ClassroomLiveMarker = {
        id: `mk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sec: Math.max(0, Math.floor(elapsedSec)),
        kind,
        label: meta.label,
      };
      setLiveMarkers((prev) => [...prev, nextMarker]);
      const sid = sessionIdRef.current;
      if (sid) {
        setMarkersBySession((prev) => {
          const next = {
            ...prev,
            [sid]: [...(prev[sid] ?? []), nextMarker],
          };
          void SecureStore.setItemAsync(LIVE_MARKERS_STORE_KEY, JSON.stringify(next)).catch(
            () => {},
          );
          return next;
        });
      }
      showToast(`已打点 [${formatMarkerClock(nextMarker.sec)}] · ${meta.label}`, 'success');
    },
    [elapsedSec, showToast],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      syncFromNativeState();
    }, 0);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncFromNativeState();
        if (workspaceId) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.classroomRecordings(workspaceId),
          });
        }
      }
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [queryClient, syncFromNativeState, workspaceId]);

  // Unified Local + Cloud recordings library (handles 1 to 200+ lessons smoothly!)
  const mergedRecordings = useMemo<MergedClassroomRecording[]>(() => {
    const byKey = new Map<string, MergedClassroomRecording>();
    const cloudList = recordingsQuery.data ?? [];

    for (const c of cloudList) {
      const sid = c.local_session_id || c.recording_id;
      const recMs = Date.parse(c.recorded_at || c.updated_at || '') || 0;
      const status: MergedClassroomRecording['reviewStatus'] =
        c.review_status === 'processing'
          ? 'processing'
          : c.review_status === 'reviewed'
            ? 'reviewed'
            : c.review_status === 'failed'
              ? 'failed'
              : 'uploaded';
      byKey.set(sid, {
        key: sid,
        localSessionId: sid,
        recordingId: c.recording_id,
        lessonTitle: c.lesson_title || '课堂实录',
        subject: c.subject || '',
        className: c.class_name || '',
        recordedAtMs: recMs,
        durationSec: Math.max(1, c.duration_sec || c.slice_count * 120),
        localSliceUris: [],
        localBytes: 0,
        cloudSliceCount: c.uploaded_slices || 0,
        totalSliceCount: Math.max(c.slice_count || 0, c.uploaded_slices || 0),
        cloudRecord: c,
        isUnfinishedLocal: false,
        needsCloudBackup: false,
        reviewStatus: status,
        processingStage: c.processing_stage || '',
        processingProgress: c.processing_progress || 0,
        asrModel: c.asr_model || c.asr_source || '',
        narrativeSummary: c.narrative_summary || '',
        reviewError: c.review_error || null,
        hasMindMap: Boolean(c.has_mind_map),
        hasPolished: Boolean(c.has_polished_transcript),
        transcriptChars: c.transcript_chars || 0,
      });
    }

    for (const loc of localSessions) {
      const sid = loc.sessionId;
      const existing = byKey.get(sid);
      const locMs =
        loc.startedAt > 0
          ? Math.round(loc.startedAt * 1000)
          : loc.updatedAt > 0
            ? Math.round(loc.updatedAt * 1000)
            : 0;
      const locSlices = Array.isArray(loc.sliceUris) ? loc.sliceUris : [];
      const locBytes = typeof loc.totalBytes === 'number' ? loc.totalBytes : 0;

      if (existing) {
        const totalSlices = Math.max(existing.totalSliceCount, locSlices.length, loc.sliceCount || 0);
        byKey.set(sid, {
          ...existing,
          lessonTitle:
            existing.lessonTitle && existing.lessonTitle !== '课堂实录'
              ? existing.lessonTitle
              : loc.lessonTitle || '本节课堂实录',
          subject: existing.subject || loc.subject || '',
          className: existing.className || loc.className || '',
          recordedAtMs: Math.max(existing.recordedAtMs, locMs),
          durationSec: Math.max(existing.durationSec, loc.elapsedSec || locSlices.length * 120),
          localSliceUris: locSlices,
          localBytes: locBytes,
          totalSliceCount: totalSlices,
          localRecord: loc,
          isUnfinishedLocal: loc.status === 'recording',
          needsCloudBackup: locSlices.length > existing.cloudSliceCount,
          transcriptChars: Math.max(existing.transcriptChars, (loc.transcript || '').length),
        });
      } else {
        byKey.set(sid, {
          key: sid,
          localSessionId: sid,
          lessonTitle: loc.lessonTitle || '本节课堂实录',
          subject: loc.subject || '',
          className: loc.className || '',
          recordedAtMs: locMs,
          durationSec: Math.max(1, loc.elapsedSec || locSlices.length * 120),
          localSliceUris: locSlices,
          localBytes: locBytes,
          cloudSliceCount: 0,
          totalSliceCount: Math.max(locSlices.length, loc.sliceCount || 0),
          localRecord: loc,
          isUnfinishedLocal: loc.status === 'recording',
          needsCloudBackup: locSlices.length > 0,
          reviewStatus: 'local_only',
          processingStage: '',
          processingProgress: 0,
          asrModel: '',
          narrativeSummary: '',
          reviewError: null,
          hasMindMap: false,
          hasPolished: false,
          transcriptChars: (loc.transcript || '').length,
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => b.recordedAtMs - a.recordedAtMs);
  }, [localSessions, recordingsQuery.data]);

  const selectedMerged = useMemo(
    () =>
      selectedSessionKey
        ? (mergedRecordings.find((r) => r.key === selectedSessionKey) ?? null)
        : null,
    [mergedRecordings, selectedSessionKey],
  );

  // Detect live status transitions (processing -> reviewed / failed) and fire instant in-app Toast + Haptic!
  useEffect(() => {
    const prevMap = prevStatusByKeyRef.current;
    for (const item of mergedRecordings) {
      const prev = prevMap[item.key];
      if (prev === 'processing' && item.reviewStatus === 'reviewed') {
        triggerSuccessHaptic();
        showToast(`《${item.lessonTitle}》云端转写、润色与思维图谱已完成`, 'success');
      } else if (prev === 'processing' && item.reviewStatus === 'failed') {
        triggerErrorHaptic();
        showToast(
          `《${item.lessonTitle}》后台处理失败：${item.reviewError || '请点开重试'}`,
          'error',
        );
      }
      prevMap[item.key] = item.reviewStatus;
    }
  }, [mergedRecordings, showToast]);

  // Background polling when ANY recording is processing in WorkClaw!
  const hasAnyProcessing = useMemo(
    () =>
      mergedRecordings.some((r) => r.reviewStatus === 'processing') ||
      detailCloud?.review_status === 'processing',
    [detailCloud?.review_status, mergedRecordings],
  );

  const detailCloudRecId = detailCloud?.recording_id;
  const detailCloudLocalSessionId = detailCloud?.local_session_id;

  useEffect(() => {
    if (!hasAnyProcessing || !workspaceId) return;
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.classroomRecordings(workspaceId),
      });
      const pollKey = selectedSessionKeyRef.current;
      if (phase === 'detail' && pollKey) {
        const recId =
          (detailCloudLocalSessionId === pollKey ? detailCloudRecId : undefined) ||
          selectedRecordingId ||
          selectedMerged?.recordingId;
        void fetchClassroomRecordingDetail(workspaceId, {
          recordingId: recId,
          localSessionId: pollKey,
        })
          .then((fresh) => {
            if (selectedSessionKeyRef.current === pollKey) {
              setDetailCloud(fresh);
            }
          })
          .catch(() => {});
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [
    detailCloudLocalSessionId,
    detailCloudRecId,
    hasAnyProcessing,
    phase,
    queryClient,
    selectedMerged?.recordingId,
    selectedRecordingId,
    workspaceId,
  ]);

  // Open recording detail cleanly (pure state transition; audio cleanup & cloud fetch run in effects)
  const openRecordingDetail = useCallback(
    (target: { localSessionId: string; recordingId?: string }) => {
      setSelectedSessionKey(target.localSessionId);
      setSelectedRecordingId(target.recordingId ?? null);
      setDetailCloud(null);
      setDetailTab('summary');
      setTranscriptMode('polished');
      setTranscriptSearch('');
      setActivePlaySliceIdx(0);
      setSliceDurations({});
      setIsScrubbing(false);
      setPhase('detail');
    },
    [],
  );

  // Stop playback automatically whenever leaving detail phase or switching recording
  useEffect(() => {
    if (phase !== 'detail') {
      const t = setTimeout(() => {
        stopAudioPlayer();
      }, 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [phase, stopAudioPlayer]);

  // Fetch full cloud recording detail (including fresh 6h signed URLs, mind map, polished transcript & analysis)
  useEffect(() => {
    if (phase !== 'detail' || !selectedSessionKey || !workspaceId) return;
    const reqKey = selectedSessionKey;
    const reqRecId = selectedRecordingId || selectedMerged?.recordingId;
    let cancelled = false;
    const t = setTimeout(() => {
      setDetailLoading(true);
      void fetchClassroomRecordingDetail(workspaceId, {
        ...(reqRecId ? { recordingId: reqRecId } : {}),
        localSessionId: reqKey,
      })
        .then((det) => {
          if (!cancelled && selectedSessionKeyRef.current === reqKey) {
            setDetailCloud(det);
          }
        })
        .catch(() => {
          if (!cancelled && selectedSessionKeyRef.current === reqKey) setDetailCloud(null);
        })
        .finally(() => {
          if (!cancelled && selectedSessionKeyRef.current === reqKey) setDetailLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [phase, selectedMerged?.recordingId, selectedRecordingId, selectedSessionKey, workspaceId]);

  // Handle APNs deep-link (?recordingId=... or ?localSessionId=...)
  useEffect(() => {
    const rid = typeof params.recordingId === 'string' ? params.recordingId : '';
    const lsid = typeof params.localSessionId === 'string' ? params.localSessionId : '';
    const sig = `${rid}:${lsid}`;
    if ((!rid && !lsid) || handledDeepLinkRef.current === sig) return;
    const match = mergedRecordings.find(
      (r) => (rid && r.recordingId === rid) || (lsid && r.localSessionId === lsid),
    );
    if (match || lsid) {
      handledDeepLinkRef.current = sig;
      const t = setTimeout(() => {
        void openRecordingDetail({
          localSessionId: match?.localSessionId || lsid || rid,
          recordingId: match?.recordingId || rid || undefined,
        });
      }, 0);
      return () => clearTimeout(t);
    }
  }, [mergedRecordings, openRecordingDetail, params.localSessionId, params.recordingId]);

  // Build unified playable slice list (local file:// instant playback, seamless cloud signed_url fallback)
  const playableSlices = useMemo<PlayableSlice[]>(() => {
    if (!selectedMerged) return [];
    const total = Math.max(
      selectedMerged.localSliceUris.length,
      detailCloud?.signed_slices?.length ?? 0,
      selectedMerged.totalSliceCount,
    );
    const out: PlayableSlice[] = [];
    for (let i = 0; i < total; i += 1) {
      const localUri = selectedMerged.localSliceUris[i] || null;
      const cloudMatch =
        detailCloud?.signed_slices?.find((s) => s.index === i + 1) ??
        detailCloud?.signed_slices?.[i] ??
        null;
      const cloudUrl = cloudMatch?.signed_url || null;
      const uri = localUri || cloudUrl;
      out.push({
        index: i + 1,
        label: formatClock(i * 120),
        uri,
        sourceKind: localUri ? 'local' : cloudUrl ? 'cloud' : 'missing',
      });
    }
    return out;
  }, [detailCloud, selectedMerged]);

  useEffect(() => {
    playableSlicesRef.current = playableSlices;
  }, [playableSlices]);

  const playSliceAt = useCallback(
    async (idx: number, seekSec = 0) => {
      const list = playableSlicesRef.current;
      const target = list[idx];
      if (!target || !target.uri) {
        showToast('该分段音频尚未就绪，请稍后刷新', 'warning');
        return;
      }

      stopAudioPlayer();
      const myGen = ++playGenRef.current;
      setActivePlaySliceIdx(idx);
      setPlayerLoading(true);
      setPlayPosSec(seekSec);

      try {
        await setIsAudioActiveAsync(true).catch(() => {});
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
          interruptionMode: 'doNotMix',
        });
        if (myGen !== playGenRef.current) return;

        const player = createAudioPlayer(
          { uri: target.uri },
          { updateInterval: 200, keepAudioSessionActive: true },
        );
        player.volume = 1.0;
        player.muted = false;
        player.shouldCorrectPitch = true;
        try {
          player.setPlaybackRate(playbackSpeedRef.current, 'high');
        } catch {
          // fallback property
          player.playbackRate = playbackSpeedRef.current;
        }
        playerRef.current = player;
        loadedSliceKeyRef.current = `${idx}:${target.uri}`;

        playerSubRef.current = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
          if (myGen !== playGenRef.current) return;
          if (typeof status.currentTime === 'number' && Number.isFinite(status.currentTime)) {
            setPlayPosSec(status.currentTime);
          }
          if (typeof status.duration === 'number' && status.duration > 1) {
            const durSnap = status.duration;
            setSliceDurations((prev) =>
              Math.abs((prev[idx] ?? 0) - durSnap) > 0.5 ? { ...prev, [idx]: durSnap } : prev,
            );
          }
          setIsPlaying(Boolean(status.playing));
          if (status.isLoaded) {
            setPlayerLoading(false);
          }
          if (status.didJustFinish) {
            const nextIdx = idx + 1;
            if (nextIdx < playableSlicesRef.current.length && playableSlicesRef.current[nextIdx]?.uri) {
              void playSliceAtRef.current(nextIdx, 0);
            } else {
              setIsPlaying(false);
              setPlayPosSec(0);
            }
          }
        });

        if (seekSec > 0.25) {
          await player.seekTo(seekSec).catch(() => {});
        }
        if (myGen !== playGenRef.current) {
          try {
            player.pause();
            player.remove();
          } catch {
            // ignore
          }
          return;
        }
        player.play();
        try {
          player.setPlaybackRate(playbackSpeedRef.current, 'high');
        } catch {
          // ignore
        }
        setIsPlaying(true);
        setPlayerLoading(false);
      } catch (err) {
        if (myGen === playGenRef.current) {
          stopAudioPlayer();
          showToast(err instanceof Error ? err.message : '音频播放失败', 'error');
        }
      }
    },
    [showToast, stopAudioPlayer],
  );

  useEffect(() => {
    playSliceAtRef.current = playSliceAt;
  }, [playSliceAt]);

  const handleTogglePlayPause = useCallback(() => {
    triggerLightHaptic();
    const target = playableSlices[activePlaySliceIdx];
    const currentKey = target?.uri ? `${activePlaySliceIdx}:${target.uri}` : null;
    if (playerRef.current && currentKey && loadedSliceKeyRef.current === currentKey) {
      if (isPlaying) {
        playerRef.current.pause();
        setIsPlaying(false);
      } else {
        try {
          playerRef.current.setPlaybackRate(playbackSpeedRef.current, 'high');
        } catch {
          // ignore
        }
        playerRef.current.play();
        setIsPlaying(true);
      }
      return;
    }
    void playSliceAt(activePlaySliceIdx, playPosSec);
  }, [activePlaySliceIdx, isPlaying, playPosSec, playSliceAt, playableSlices]);

  const handleCycleSpeed = useCallback(() => {
    triggerLightHaptic();
    const curIdx = SPEED_OPTIONS.indexOf(playbackSpeed as (typeof SPEED_OPTIONS)[number]);
    const nextSpeed = SPEED_OPTIONS[(curIdx + 1) % SPEED_OPTIONS.length];
    setPlaybackSpeed(nextSpeed);
    playbackSpeedRef.current = nextSpeed;
    if (playerRef.current) {
      try {
        playerRef.current.setPlaybackRate(nextSpeed, 'high');
      } catch {
        playerRef.current.playbackRate = nextSpeed;
      }
    }
    showToast(`播放速度已切换为 ${nextSpeed}x`, 'info');
  }, [playbackSpeed, showToast]);

  // Exact per-slice cumulative timeline so global scrubber stays 100% accurate across all slices
  const sliceTimeline = useMemo(() => {
    const count = playableSlices.length;
    const reportedDur = selectedMerged?.durationSec ?? 0;
    const lens: number[] = [];
    const starts: number[] = [];
    let acc = 0;
    for (let i = 0; i < count; i += 1) {
      starts.push(acc);
      const known = sliceDurations[i];
      let len = typeof known === 'number' && known > 1 ? known : 120;
      if (!known && i === count - 1 && reportedDur > acc + 2) {
        len = Math.min(180, Math.max(5, reportedDur - acc));
      }
      lens.push(len);
      acc += len;
    }
    return {
      starts,
      lens,
      totalDurSec: Math.max(reportedDur, acc, 1),
    };
  }, [playableSlices.length, selectedMerged?.durationSec, sliceDurations]);

  const totalLessonDurSec = sliceTimeline.totalDurSec;
  const totalLessonPosSec = Math.min(
    totalLessonDurSec,
    (sliceTimeline.starts[activePlaySliceIdx] ?? activePlaySliceIdx * 120) + playPosSec,
  );

  const seekToGlobalSec = useCallback(
    (globalSec: number) => {
      const list = playableSlicesRef.current;
      if (list.length === 0) return;
      const clamped = Math.max(0, Math.min(sliceTimeline.totalDurSec - 0.25, globalSec));
      let targetIdx = list.length - 1;
      for (let i = 0; i < list.length; i += 1) {
        const start = sliceTimeline.starts[i] ?? i * 120;
        const len = sliceTimeline.lens[i] ?? 120;
        if (clamped < start + len || i === list.length - 1) {
          targetIdx = i;
          break;
        }
      }
      const sliceStart = sliceTimeline.starts[targetIdx] ?? targetIdx * 120;
      const sliceLen = sliceTimeline.lens[targetIdx] ?? 120;
      const offsetInSlice = Math.max(0, Math.min(Math.max(0.5, sliceLen - 0.3), clamped - sliceStart));
      const targetSlice = list[targetIdx];
      const expectedKey = targetSlice?.uri ? `${targetIdx}:${targetSlice.uri}` : null;

      if (
        targetIdx === activePlaySliceIdx &&
        playerRef.current &&
        expectedKey &&
        loadedSliceKeyRef.current === expectedKey
      ) {
        setPlayPosSec(offsetInSlice);
        void playerRef.current.seekTo(offsetInSlice).catch(() => {});
        return;
      }
      void playSliceAtRef.current(targetIdx, offsetInSlice);
    },
    [activePlaySliceIdx, sliceTimeline],
  );

  useEffect(() => {
    seekToGlobalSecRef.current = seekToGlobalSec;
  }, [seekToGlobalSec]);

  const handleSeekRelative = useCallback(
    (deltaSec: number) => {
      triggerLightHaptic();
      seekToGlobalSec(totalLessonPosSec + deltaSec);
    },
    [seekToGlobalSec, totalLessonPosSec],
  );

  const jumpToTimeLabel = useCallback((timeLabel: string) => {
    const totalSec = parseTimestampSec(timeLabel);
    seekToGlobalSecRef.current(totalSec);
  }, []);

  // Upload local slices to Cloud Storage + Dispatch TRUE Cloud Background Job (returns immediately, lock screen OK!)
  const uploadAndDispatchBackgroundJob = useCallback(
    async (opts: {
      localSessionId: string;
      recordingId?: string;
      lessonTitle: string;
      subject: string;
      className: string;
      durationSec: number;
      sliceUris: string[];
      existingPathsByIndex?: Map<number, string>;
      rawTranscript?: string;
      acoustics?: Record<string, unknown>;
      recordedAtIso?: string;
      forceAsr?: boolean;
      backupOnly?: boolean;
    }) => {
      if (!workspaceId) return;
      if (inFlightUploadsRef.current.has(opts.localSessionId)) {
        showToast('本节录音正在同步或后台处理中，请稍候…', 'info');
        return;
      }
      inFlightUploadsRef.current.add(opts.localSessionId);

      try {
        const targetSlices = opts.sliceUris.slice(0, 90);
        const pathsByIndex = new Map<number, string>(opts.existingPathsByIndex ?? []);
        let recId = opts.recordingId;
        let networkFailed = false;
        const isFastRescore = opts.forceAsr === false && !opts.backupOnly && Boolean(opts.rawTranscript?.trim());

        setUploadingState({
          sessionKey: opts.localSessionId,
          stageText: isFastRescore ? '正在准备按本校最新标准重评…' : '正在同步课堂元数据到云端…',
          progress: isFastRescore ? 35 : 4,
        });

        try {
          const upMeta = await upsertClassroomRecording(workspaceId, {
            localSessionId: opts.localSessionId,
            lessonTitle: opts.lessonTitle,
            subject: opts.subject,
            className: opts.className,
            durationSec: opts.durationSec,
            sliceCount: Math.max(targetSlices.length, pathsByIndex.size),
            transcript: opts.rawTranscript,
            acoustics: opts.acoustics,
            recordedAt: opts.recordedAtIso,
          });
          recId = upMeta.recording?.recording_id || recId;
          for (const p of upMeta.recording?.audio_storage_paths ?? []) {
            if (p?.index && p?.path && !pathsByIndex.has(p.index)) {
              pathsByIndex.set(p.index, p.path);
            }
          }
        } catch (err) {
          if (isLikelyNetworkError(err)) networkFailed = true;
        }

        const missingIndices: number[] = [];
        // For fast standard re-score with existing transcript, skip re-uploading audio slices unless needed
        if (!isFastRescore) {
          for (let i = 0; i < targetSlices.length; i += 1) {
            if (!pathsByIndex.has(i + 1)) missingIndices.push(i);
          }
        }

        let failedSliceCount = 0;
        let skippedEmptyCount = 0;
        if (!networkFailed && missingIndices.length > 0) {
          let uploaded = targetSlices.length - missingIndices.length;
          // M58: Sequential 1-at-a-time native background binary PUT with up to 2 automatic retries per slice.
          for (const idx of missingIndices) {
            const pct = Math.max(8, Math.round((uploaded / Math.max(1, targetSlices.length)) * 90));
            setUploadingState({
              sessionKey: opts.localSessionId,
              stageText: `正在直传原声到云端（${uploaded} / ${targetSlices.length} 段）…`,
              progress: pct,
            });

            let sliceOk = false;
            for (let attempt = 1; attempt <= 3; attempt += 1) {
              try {
                const res = await uploadClassroomAudioSliceDirect(workspaceId, {
                  uri: targetSlices[idx],
                  localSessionId: opts.localSessionId,
                  sliceIndex: idx + 1,
                  totalSlices: targetSlices.length,
                  lessonTitle: opts.lessonTitle,
                  subject: opts.subject,
                  className: opts.className,
                  durationSec: opts.durationSec,
                });
                if (res.skipped_empty) {
                  skippedEmptyCount += 1;
                  sliceOk = true;
                  break;
                }
                if (res.storage_path) pathsByIndex.set(idx + 1, res.storage_path);
                if (!recId && res.recording_id) recId = res.recording_id;
                if (res.audio_storage_paths && selectedSessionKeyRef.current === opts.localSessionId) {
                  const updatedPaths = res.audio_storage_paths;
                  setDetailCloud((prev) =>
                    prev && prev.local_session_id === opts.localSessionId
                      ? { ...prev, audio_storage_paths: updatedPaths }
                      : prev,
                  );
                }
                sliceOk = true;
                break;
              } catch (err) {
                if (attempt < 3) {
                  await new Promise((r) => setTimeout(r, 1400 * attempt));
                } else if (isLikelyNetworkError(err)) {
                  networkFailed = true;
                }
              }
            }
            if (sliceOk) {
              uploaded += 1;
            } else {
              failedSliceCount += 1;
            }
          }
        }

        const effectiveTargetCount = Math.max(0, targetSlices.length - skippedEmptyCount);
        if (networkFailed && pathsByIndex.size === 0 && effectiveTargetCount > 0 && !isFastRescore) {
          setUploadingState(null);
          const durableSlices = targetSlices.map((u, i) => {
            const sliceExt = u.toLowerCase().endsWith('.caf') ? 'caf' : 'm4a';
            return persistFileForOutbox(u, `${opts.localSessionId}-slice-${i + 1}.${sliceExt}`);
          });
          enqueueOfflineOutbox({
            workspaceId,
            kind: 'classroom_review_upload',
            label: `待补传课堂实录：《${opts.lessonTitle}》(${formatClock(opts.durationSec)})`,
            payload: {
              localSessionId: opts.localSessionId,
              sessionTitle: opts.lessonTitle,
              subject: opts.subject,
              className: opts.className,
              audioUris: durableSlices,
              liveTranscript: opts.rawTranscript || '',
              checklistItems: [],
              stages: [],
              acoustics: (opts.acoustics as unknown as ClassroomAcousticSummary) || {
                durationSec: opts.durationSec,
                teacherSpeakPct: 0,
                studentTurnPct: 0,
                choralOrDiscussPct: 0,
                silenceThinkPct: 0,
                waitTimeCount: 0,
                longestTeacherMonologueSec: 0,
                fakeQuestionCount: 0,
                realQuestionCount: 0,
                timelineBins: [],
              },
              boardSnaps: [],
              autoDeleteAudioDays: 30,
            },
          });
          showToast('网络较弱：音频已安全存本机并加入自动补传队列', 'warning');
          return;
        }

        if (opts.backupOnly) {
          setUploadingState(null);
          await queryClient.invalidateQueries({
            queryKey: queryKeys.classroomRecordings(workspaceId),
          });
          if (recId || opts.localSessionId) {
            void fetchClassroomRecordingDetail(workspaceId, {
              recordingId: recId,
              localSessionId: opts.localSessionId,
            })
              .then((d) => {
                if (selectedSessionKeyRef.current === opts.localSessionId) setDetailCloud(d);
              })
              .catch(() => {});
          }
          triggerSuccessHaptic();
          showToast(
            failedSliceCount > 0
              ? `已同步 ${pathsByIndex.size}/${effectiveTargetCount} 段到云端，剩余 ${failedSliceCount} 段可稍后补传`
              : `全部 ${pathsByIndex.size} 段录音已同步到云端`,
            failedSliceCount > 0 ? 'warning' : 'success',
          );
          return;
        }

        // Dispatch TRUE cloud background ASR + AI Summary + Polish + Mind Map + Multi-Dim Analytics + School Standards!
        setUploadingState({
          sessionKey: opts.localSessionId,
          stageText: isFastRescore
            ? '正在按本校最新标准重新评估（免重转写，约 15 秒）…'
            : '正在提交云端后台任务（gpt-4o-mini-transcribe）…',
          progress: 96,
        });

        try {
          await startClassroomBackgroundJob(workspaceId, {
            recordingId: recId,
            localSessionId: opts.localSessionId,
            forceAsr: opts.forceAsr === true,
          });
          setUploadingState(null);
          prevStatusByKeyRef.current[opts.localSessionId] = 'processing';
          await queryClient.invalidateQueries({
            queryKey: queryKeys.classroomRecordings(workspaceId),
          });
          try {
            const fresh = await fetchClassroomRecordingDetail(workspaceId, {
              recordingId: recId,
              localSessionId: opts.localSessionId,
            });
            if (selectedSessionKeyRef.current === opts.localSessionId) {
              setDetailCloud(fresh);
            }
          } catch {
            // polling will pick it up
          }
          triggerSuccessHaptic();
          showToast(
            isFastRescore
              ? '已按本校最新评价标准启动快速重评，约 15 秒完成'
              : failedSliceCount > 0
                ? `已上传 ${pathsByIndex.size}/${effectiveTargetCount} 段并启动后台分析（${failedSliceCount} 段可稍后补传）`
                : '已转入云端后台高精度转写，锁屏或切微信完成后自动通知你',
            failedSliceCount > 0 ? 'warning' : 'success',
          );
        } catch (err) {
          setUploadingState(null);
          triggerErrorHaptic();
          showToast(
            err instanceof Error ? err.message : '云端后台任务启动失败，音频已保留可重试',
            'error',
          );
        }
      } finally {
        inFlightUploadsRef.current.delete(opts.localSessionId);
      }
    },
    [queryClient, showToast, workspaceId],
  );

  // Live recording subscriptions (45-90 min locked-screen native Swift engine)
  useEffect(() => {
    if (phase !== 'live') return;

    const metricsSub = subscribeClassroomMetrics((ev) => {
      setCurrentMetric(ev);
      setElapsedSec(ev.elapsedSec);
      setSliceCount(ev.sliceCount);
      setWaveHistory((prev) => [...prev.slice(-27), { score: ev.participationScore, mode: ev.mode }]);
      modeCountsRef.current[ev.mode] += 1;

      if (ev.mode === 'teacher') {
        monologueStreakRef.current += 1;
        if (monologueStreakRef.current > longestMonologueRef.current) {
          longestMonologueRef.current = monologueStreakRef.current;
        }
      } else {
        monologueStreakRef.current = 0;
      }
      if (ev.isWaitTime && !prevWaitTimeRef.current) {
        waitTimeTotalRef.current += 1;
      }
      prevWaitTimeRef.current = ev.isWaitTime;

      if (ev.elapsedSec > 0 && ev.elapsedSec % 60 === 0) {
        timelineBinsRef.current.push({
          minute: Math.floor(ev.elapsedSec / 60),
          energyDb: ev.energyDb,
          participationScore: ev.participationScore,
          mode: ev.mode,
        });
      }

      if (ev.elapsedSec % 10 === 0) {
        if (recordingStartedAtEpochRef.current <= 0) {
          recordingStartedAtEpochRef.current = Date.now() / 1000 - ev.elapsedSec;
        }
        startOrUpdateAiLiveActivity({
          sessionId: sessionIdRef.current,
          activityKind: 'classroom_live',
          status: 'running',
          taskTitle: `${className} · ${lessonTitle}`,
          stepText: `${MODE_META[ev.mode].label} · 第 ${ev.sliceCount} 段稳态录存`,
          runnerLabel: '课堂实录',
          progress: Math.min(0.98, ev.elapsedSec / (45 * 60)),
          fileName: lessonTitle,
          startedAtEpoch: recordingStartedAtEpochRef.current,
        });
      }
    });

    const transcriptSub = subscribeClassroomTranscript((ev) => {
      if (ev.text) setLiveTranscript(ev.text);
      if (ev.onDevice) setOnDeviceSpeechActive(true);
    });

    const stateSub = subscribeClassroomStateChange((ev) => {
      setInterrupted(Boolean(ev.interrupted));
      if (typeof ev.recoveryCount === 'number') setRecoveryCount(ev.recoveryCount);
      if (typeof ev.sliceCount === 'number') setSliceCount(ev.sliceCount);
      if (ev.event === 'interrupted') {
        setStatusNotice(ev.message || '系统音频被临时打断，结束后将自动续录');
      } else if (ev.event === 'recovered') {
        setStatusNotice(`录音已自动恢复续录（共恢复 ${ev.recoveryCount} 次）`);
      } else if (ev.message) {
        setStatusNotice(ev.message);
      }
    });

    return () => {
      metricsSub.remove();
      transcriptSub.remove();
      stateSub.remove();
    };
  }, [className, lessonTitle, phase]);

  const handleStartClass = async (
    lessonOverride?:
      | string
      | { lessonTitle?: string; subject?: string; className?: string },
  ) => {
    const titleArg =
      typeof lessonOverride === 'string' ? lessonOverride : lessonOverride?.lessonTitle;
    const subjectArg =
      typeof lessonOverride === 'object' && lessonOverride ? lessonOverride.subject : undefined;
    const classArg =
      typeof lessonOverride === 'object' && lessonOverride ? lessonOverride.className : undefined;

    // When triggered from Lock Screen widget / Siri without explicit class params, match current/next real class!
    const autoSlot =
      !titleArg?.trim() || !subjectArg?.trim() || !classArg?.trim()
        ? resolveNextClassForWidgets({
            nowMs: Date.now(),
            todayTimetable,
            settings: bellSettings,
            fallbackClassName: wslh.activeClassName || className,
          })
        : null;

    const effectiveSubject =
      subjectArg?.trim() ||
      (autoSlot?.nextClassTime ? autoSlot.nextClassSubject : '') ||
      subject.trim() ||
      '数学';
    const effectiveClassName =
      classArg?.trim() ||
      (autoSlot?.nextClassTime ? autoSlot.nextClassRoomOrClass : '') ||
      className.trim() ||
      '当前班级';
    const effectiveTitle =
      titleArg?.trim() ||
      (autoSlot?.nextClassTime ? autoSlot.nextClassTitle : '') ||
      lessonTitle.trim() ||
      '本节课堂实录';

    setLessonTitle(effectiveTitle);
    setSubject(effectiveSubject);
    setClassName(effectiveClassName);
    // Clear any lingering class_bell Lock Screen prompt card cleanly
    try {
      endAiLiveActivity({
        sessionId: 'edupi-class-bell-prompt-v1',
        status: 'completed',
        taskTitle: '已开始课堂记录',
        stepText: '',
        dismissAfterSeconds: 0,
      });
    } catch {
      // ignore
    }
    stopAudioPlayer();
    triggerMediumHaptic();
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      showToast('请开启麦克风权限后再开始课堂实录', 'warning');
      return;
    }
    sessionIdRef.current = `cls-${Date.now().toString(36)}`;
    recordingStartedAtEpochRef.current = Date.now() / 1000;
    modeCountsRef.current = { teacher: 0, student: 0, discuss: 0, silence: 0 };
    longestMonologueRef.current = 0;
    monologueStreakRef.current = 0;
    waitTimeTotalRef.current = 0;
    prevWaitTimeRef.current = false;
    timelineBinsRef.current = [];
    setElapsedSec(0);
    setWaveHistory([]);
    setLiveTranscript('');
    setBoardSnaps([]);
    setLiveMarkers([]);
    setLatestNudge(null);
    setSliceCount(1);
    setInterrupted(false);
    setRecoveryCount(0);
    setStatusNotice(null);

    const res = await startClassroomLiveMonitor(sessionIdRef.current, true);
    if (!res.ok) {
      triggerErrorHaptic();
      showToast(res.error || '启动课堂录音引擎失败', 'error');
      return;
    }
    setClassroomLiveMetadata(
      effectiveTitle,
      effectiveSubject,
      effectiveClassName,
    );
    setOnDeviceSpeechActive(Boolean(res.onDeviceSpeechSupported));
    setPhase('live');
    patchEduPiWidgetSnapshot({ isClassroomRecording: true });
    startOrUpdateAiLiveActivity({
      sessionId: sessionIdRef.current,
      activityKind: 'classroom_live',
      status: 'running',
      taskTitle: `${effectiveClassName} · ${effectiveTitle}`,
      stepText: '息屏稳态实录中 · 锁屏可直接打点或切讲台',
      runnerLabel: '课堂实录',
      progress: 0.05,
      fileName: effectiveTitle,
      startedAtEpoch: recordingStartedAtEpochRef.current,
    });
    showToast('已开始录课，直接锁屏放讲台即可（下课自动云端后台转写总结）', 'success');
  };

  const handleSilentBoardSnap = async () => {
    triggerLightHaptic();
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showToast('需要相机权限才能拍板书', 'warning');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.78 });
      if (!res.canceled && res.assets[0]?.uri) {
        const durable = persistFileForOutbox(res.assets[0].uri, `board-${elapsedSec}s.jpg`);
        setBoardSnaps((prev) => [
          ...prev,
          { id: `brd-${Date.now().toString(36)}`, timestampSec: elapsedSec, localUri: durable, note: '课堂板书' },
        ]);
        triggerSuccessHaptic();
        showToast(`已记录板书 [${formatClock(elapsedSec)}]`, 'success');
      }
    } catch {
      showToast('拍照取消或失败', 'warning');
    }
  };

  const fakeQuestionCount = useMemo(
    () => countPatternMatches(liveTranscript, /是不是|对吧|对不对|好不好|懂了吗|明白了吗/gu),
    [liveTranscript],
  );

  const triggerLowTokenNudge = useCallback(async () => {
    if (!workspaceId || nudgeLoading) return;
    setNudgeLoading(true);
    try {
      const res = await requestClassroomLiveNudge(workspaceId, {
        lessonTitle: lessonTitle.trim() || '本节课堂',
        subject: subject.trim(),
        className: className.trim(),
        currentStage: '自然讲授',
        remainingMin: Math.max(0, Math.round((45 * 60 - elapsedSec) / 60)),
        uncoveredPoints: [],
        transcriptTail: liveTranscriptRef.current.slice(-680),
        fakeQuestionCount,
        monologueSec: monologueStreakRef.current,
        waitTimeCount: waitTimeTotalRef.current,
      });
      setLatestNudge(res);
      triggerMediumHaptic();
    } catch (err) {
      if (!isLikelyNetworkError(err)) {
        showToast(err instanceof Error ? err.message : '轻提示暂不可用', 'warning');
      }
    } finally {
      setNudgeLoading(false);
    }
  }, [className, elapsedSec, fakeQuestionCount, lessonTitle, nudgeLoading, showToast, subject, workspaceId]);

  const handleFinishClass = () => {
    Alert.alert(
      '结束本节课堂实录？',
      '录音会先上传至云端保存，再由云端后台自动完成高精度转写、AI润色总结与思维图谱（可随时锁屏退出，完成后自动发推送提醒）。',
      [
        { text: '继续录制', style: 'cancel' },
        {
          text: '下课并后台整理',
          onPress: () => {
            void (async () => {
              const stopRes = await stopClassroomLiveMonitor();
              const sid = stopRes.sessionId || sessionIdRef.current;
              patchEduPiWidgetSnapshot({ isClassroomRecording: false });
              endAiLiveActivity({
                sessionId: sid,
                status: 'completed',
                taskTitle: `${lessonTitle} · 已封存录音`,
                stepText: '正在同步云端后台转写与总结',
                dismissAfterSeconds: 12,
              });

              refreshLocalRecordings();
              setSelectedSessionKey(sid);
              setSelectedRecordingId(null);
              setDetailCloud(null);
              setDetailTab('summary');
              setPhase('detail');

              const counts = modeCountsRef.current;
              const totalTicks = Math.max(1, counts.teacher + counts.student + counts.discuss + counts.silence);
              const acoustics = stopRes.acoustics
                ? (stopRes.acoustics as unknown as Record<string, unknown>)
                : {
                    durationSec: Math.max(1, stopRes.elapsedSec || elapsedSec),
                    teacherSpeakPct: Math.round((counts.teacher / totalTicks) * 100),
                    studentTurnPct: Math.round((counts.student / totalTicks) * 100),
                    choralOrDiscussPct: Math.round((counts.discuss / totalTicks) * 100),
                    silenceThinkPct: Math.round((counts.silence / totalTicks) * 100),
                    waitTimeCount: waitTimeTotalRef.current,
                    longestTeacherMonologueSec: longestMonologueRef.current,
                    timelineBins: timelineBinsRef.current,
                  };

              void uploadAndDispatchBackgroundJob({
                localSessionId: sid,
                lessonTitle: lessonTitle.trim() || '本节课堂实录',
                subject: subject.trim(),
                className: className.trim(),
                durationSec: Math.max(1, stopRes.elapsedSec || elapsedSec),
                sliceUris: stopRes.sliceUris,
                rawTranscript: stopRes.finalTranscript || liveTranscriptRef.current || '',
                acoustics,
                recordedAtIso: new Date().toISOString(),
                forceAsr: false,
              });
            })();
          },
        },
      ],
    );
  };

  // Keep latest handlers in a ref so the AppControl bus & Lock Screen deep links drive classroom-live smoothly
  const appControlHandlersRef = useRef({
    phase,
    isPlaying,
    mergedRecordings,
    openRecordingDetail,
    handleTogglePlayPause,
    handleStartClass,
    handleFinishClass,
    handleAddLiveMarker,
  });
  useEffect(() => {
    appControlHandlersRef.current = {
      phase,
      isPlaying,
      mergedRecordings,
      openRecordingDetail,
      handleTogglePlayPause,
      handleStartClass,
      handleFinishClass,
      handleAddLiveMarker,
    };
  });

  // Handle ?autoStart=1 deep-link from Bell Prompt / Lock Screen Widget / Notification Action / Voice Agent
  useEffect(() => {
    const autoStart = params.autoStart === '1';
    if (!autoStart) return;
    const titleHint = typeof params.lessonTitle === 'string' ? params.lessonTitle.trim() : '';
    const classHint = typeof params.className === 'string' ? params.className.trim() : '';
    const subjectHint = typeof params.subject === 'string' ? params.subject.trim() : '';
    const nonceHint = typeof params.nonce === 'string' ? params.nonce.trim() : '';
    const sig = `auto:${nonceHint}:${classHint}:${subjectHint}:${titleHint}`;
    if (handledAutoStartRef.current === sig) return;
    handledAutoStartRef.current = sig;
    const t = setTimeout(() => {
      if (appControlHandlersRef.current.phase !== 'live') {
        void appControlHandlersRef.current.handleStartClass({
          lessonTitle: titleHint || undefined,
          className: classHint || undefined,
          subject: subjectHint || undefined,
        });
      }
    }, 220);
    return () => clearTimeout(t);
  }, [params.autoStart, params.className, params.lessonTitle, params.nonce, params.subject]);

  // Handle ?action=mark deep-link from iOS Lock Screen Live Activity quick marker pill (supports repeated taps via nonce!)
  useEffect(() => {
    const action = typeof params.action === 'string' ? params.action.trim() : '';
    if (action !== 'mark') return;
    const nonceHint = typeof params.nonce === 'string' ? params.nonce.trim() : '';
    const sig = `action:${action}:${nonceHint}:${phase}`;
    if (handledActionParamRef.current === sig) return;
    if (phase === 'live') {
      handledActionParamRef.current = sig;
      const t = setTimeout(() => {
        appControlHandlersRef.current.handleAddLiveMarker('keypoint');
      }, 150);
      return () => clearTimeout(t);
    }
  }, [params.action, params.nonce, phase]);

  // Handle ?lessonTitle=... (without autoStart) to open a matching recording
  useEffect(() => {
    if (params.autoStart === '1') return;
    const titleHint = typeof params.lessonTitle === 'string' ? params.lessonTitle.trim() : '';
    if (!titleHint || mergedRecordings.length === 0) return;
    const sig = `title:${titleHint}`;
    if (handledDeepLinkRef.current === sig) return;
    const q = titleHint.toLowerCase();
    const match = mergedRecordings.find((r) =>
      `${r.lessonTitle} ${r.subject} ${r.className}`.toLowerCase().includes(q),
    );
    if (match) {
      handledDeepLinkRef.current = sig;
      const t = setTimeout(() => {
        void openRecordingDetail({
          localSessionId: match.localSessionId,
          recordingId: match.recordingId,
        });
      }, 0);
      return () => clearTimeout(t);
    }
  }, [mergedRecordings, openRecordingDetail, params.autoStart, params.lessonTitle]);

  const executeClassroomCommand = useCallback(
    (cmd: Extract<AppControlCommand, { op: 'classroom_live_control' }>): boolean => {
      const h = appControlHandlersRef.current;
      switch (cmd.action) {
        case 'start_recording':
          if (h.phase !== 'live') {
            void h.handleStartClass(cmd.lessonTitle?.trim() || undefined);
          }
          return true;
        case 'stop_recording':
          if (h.phase === 'live') h.handleFinishClass();
          return true;
        case 'open_recording': {
          if (h.mergedRecordings.length === 0) {
            return false; // wait until recordings load
          }
          const rid = cmd.recordingId?.trim();
          const q = cmd.lessonTitle?.trim().toLowerCase();
          const match = h.mergedRecordings.find(
            (r) =>
              (rid && (r.recordingId === rid || r.localSessionId === rid)) ||
              (q && `${r.lessonTitle} ${r.subject} ${r.className}`.toLowerCase().includes(q)),
          );
          const target = match ?? h.mergedRecordings[0];
          if (target) {
            void h.openRecordingDetail({
              localSessionId: target.localSessionId,
              recordingId: target.recordingId,
            });
          }
          return true;
        }
        case 'open_export':
          if (h.phase !== 'detail') return false;
          setShareSheetOpen(true);
          return true;
        case 'close_export':
          setShareSheetOpen(false);
          return true;
        case 'play':
          if (h.phase !== 'detail') return false;
          if (!h.isPlaying) h.handleTogglePlayPause();
          return true;
        case 'pause':
          if (h.isPlaying) h.handleTogglePlayPause();
          return true;
        case 'seek_sec':
          if (h.phase !== 'detail') return false;
          if (typeof cmd.seconds === 'number' && Number.isFinite(cmd.seconds)) {
            seekToGlobalSecRef.current(Math.max(0, cmd.seconds));
          }
          return true;
        case 'set_rate':
          if (typeof cmd.rate === 'number' && Number.isFinite(cmd.rate)) {
            const clamped = Math.max(0.75, Math.min(2.0, cmd.rate));
            playbackSpeedRef.current = clamped;
            setPlaybackSpeed(clamped);
            try {
              playerRef.current?.setPlaybackRate(clamped);
            } catch {
              // ignore if player not yet loaded
            }
          }
          return true;
        case 'switch_tab':
          if (cmd.tab === 'analytics') {
            setDetailTab('analysis');
          } else if (
            cmd.tab === 'summary' ||
            cmd.tab === 'mindmap' ||
            cmd.tab === 'transcript'
          ) {
            setDetailTab(cmd.tab);
          }
          return true;
      }
    },
    [],
  );

  // Drain any cross-screen queued classroom_live_control commands once recordings/detail are ready
  useEffect(() => {
    const queued = drainPendingClassroomCommands();
    if (queued.length === 0) return;
    const t = setTimeout(() => {
      const deferred: Extract<AppControlCommand, { op: 'classroom_live_control' }>[] = [];
      for (const cmd of queued) {
        // Avoid duplicating start_recording if route param already started it
        if (cmd.action === 'start_recording' && appControlHandlersRef.current.phase === 'live') {
          continue;
        }
        const ran = executeClassroomCommand(cmd);
        if (!ran) deferred.push(cmd);
      }
      for (const d of deferred) {
        queuePendingClassroomCommand(d);
      }
    }, 60);
    return () => clearTimeout(t);
  }, [executeClassroomCommand, mergedRecordings.length, phase]);

  // Subscribe to full-app agent commands (recording, playback, tabs, export & modal dismissal)
  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type === 'close_sheet') {
        const t = ev.sheet;
        if (t === 'all' || t === 'current' || t === 'classroom_standards') {
          setStandardsSheetOpen(false);
        }
        if (t === 'all' || t === 'current') {
          setShareSheetOpen(false);
          setMoreSheetOpen(false);
          setRenameModalOpen(false);
          setMetaModalOpen(false);
        }
        return;
      }
      if (ev.type !== 'classroom_live') return;
      const ran = executeClassroomCommand(ev.command);
      if (!ran) {
        queuePendingClassroomCommand(ev.command);
      }
    });
  }, [executeClassroomCommand]);

  const handleAdaptationAction = useCallback(
    (dim: ClassroomAdaptiveDimension, op: 'adopt' | 'dismiss') => {
      triggerLightHaptic();
      setHandledProposalKeys((prev) => ({
        ...prev,
        [dim.key]: op === 'adopt' ? 'adopted' : 'dismissed',
      }));
      void feedbackMutation
        .mutateAsync({ op, dimensionKey: dim.key, label: dim.label, reason: dim.reason })
        .then(() => {
          triggerSuccessHaptic();
          showToast(
            op === 'adopt' ? `已记住：后续总结会重点留意「${dim.label}」` : `已忽略「${dim.label}」`,
            'success',
          );
        })
        .catch(() => showToast('更新偏好失败', 'error'));
    },
    [feedbackMutation, showToast],
  );

  // Filter + Date-group recordings for high-density scalable list
  const distinctSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const r of mergedRecordings) {
      if (r.subject.trim()) set.add(r.subject.trim());
    }
    return Array.from(set).slice(0, 6);
  }, [mergedRecordings]);

  const unbackedUpLocalItems = useMemo(
    () =>
      mergedRecordings.filter(
        (r) =>
          r.needsCloudBackup &&
          r.localSliceUris.length > 0 &&
          r.reviewStatus !== 'reviewed' &&
          r.reviewStatus !== 'processing' &&
          !(uploadingState && uploadingState.sessionKey === r.localSessionId),
      ),
    [mergedRecordings, uploadingState],
  );

  const filteredRecordings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedRecordings.filter((r) => {
      if (activeFilter === 'pending') {
        const isPend =
          r.needsCloudBackup ||
          r.reviewStatus === 'processing' ||
          r.reviewStatus === 'failed' ||
          r.reviewStatus === 'local_only' ||
          r.reviewStatus === 'uploaded';
        if (!isPend) return false;
      } else if (activeFilter !== 'all') {
        if (r.subject.trim() !== activeFilter) return false;
      }
      if (q) {
        const hay = `${r.lessonTitle} ${r.className} ${r.subject} ${r.narrativeSummary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeFilter, mergedRecordings, searchQuery]);

  const paginatedRecordings = usePaginatedList(filteredRecordings, {
    initialSize: 8,
    pageSize: 8,
    resetKey: `${activeFilter}|${searchQuery.trim()}`,
  });

  const groupedSections = useMemo(() => {
    const map = new Map<string, MergedClassroomRecording[]>();
    for (const item of paginatedRecordings.visibleItems) {
      const bucket = dateBucketLabel(item.recordedAtMs, todayAnchorMs || item.recordedAtMs);
      const list = map.get(bucket) ?? [];
      list.push(item);
      map.set(bucket, list);
    }
    return Array.from(map.entries()).map(([title, items]) => ({ title, items }));
  }, [paginatedRecordings.visibleItems, todayAnchorMs]);

  // Derived Detail View Values
  const activeSliceInfo = playableSlices[activePlaySliceIdx] ?? null;
  const displayedGlobalPosSec = isScrubbing ? scrubPreviewSec : totalLessonPosSec;
  const globalProgressRatio = Math.max(
    0,
    Math.min(1, displayedGlobalPosSec / Math.max(1, totalLessonDurSec)),
  );
  const effectiveStatus =
    uploadingState && uploadingState.sessionKey === selectedMerged?.localSessionId
      ? 'uploading'
      : detailCloud?.review_status || selectedMerged?.reviewStatus || 'local_only';
  const effectiveStage =
    uploadingState && uploadingState.sessionKey === selectedMerged?.localSessionId
      ? uploadingState.stageText
      : detailCloud?.processing_stage || selectedMerged?.processingStage || '';
  const effectiveProgress =
    uploadingState && uploadingState.sessionKey === selectedMerged?.localSessionId
      ? uploadingState.progress
      : detailCloud?.processing_progress || selectedMerged?.processingProgress || 0;
  const effectiveError = detailCloud?.review_error || selectedMerged?.reviewError || null;

  const detailTitle = detailCloud?.lesson_title || selectedMerged?.lessonTitle || '课堂实录';
  const detailNarrative = (detailCloud?.narrative_summary || selectedMerged?.narrativeSummary || '').trim();
  const detailKps = detailCloud?.knowledge_points ?? [];
  const detailChapters = detailCloud?.teaching_analysis?.chapters ?? [];
  const detailRawTranscript = (
    detailCloud?.transcript ||
    selectedMerged?.localRecord?.transcript ||
    ''
  ).trim();
  const detailPolishedTranscript = (detailCloud?.polished_transcript || '').trim();
  const activeTranscriptText =
    transcriptMode === 'polished' && detailPolishedTranscript
      ? detailPolishedTranscript
      : detailRawTranscript;

  const detailMarkers = useMemo<ClassroomLiveMarker[]>(() => {
    if (!selectedMerged) return [];
    const byLocal = markersBySession[selectedMerged.localSessionId] ?? [];
    if (byLocal.length > 0) return byLocal;
    if (selectedMerged.recordingId && markersBySession[selectedMerged.recordingId]?.length) {
      return markersBySession[selectedMerged.recordingId];
    }
    return [];
  }, [markersBySession, selectedMerged]);

  const lessonHomeworkDraft = useMemo(
    () =>
      extractHomeworkDraftFromLesson({
        title: detailTitle,
        className: selectedMerged?.className,
        subject: selectedMerged?.subject,
        summary: detailNarrative,
        transcript: activeTranscriptText,
        markers: detailMarkers,
      }),
    [
      activeTranscriptText,
      detailMarkers,
      detailNarrative,
      detailTitle,
      selectedMerged?.className,
      selectedMerged?.subject,
    ],
  );

  const handleCreateLessonHomeworkTask = async () => {
    if (creatingHwTask) return;
    setCreatingHwTask(true);
    try {
      await createTaskMutation.mutateAsync({
        title: lessonHomeworkDraft.taskTitle,
        dueDate: getTodayIso(),
        note: lessonHomeworkDraft.taskNote,
      });
      triggerSuccessHaptic();
      showToast('已根据本课内容创建班级作业任务', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建任务失败', 'error');
    } finally {
      setCreatingHwTask(false);
    }
  };

  const transcriptBlocks = useMemo(() => {
    if (!activeTranscriptText) return [];
    const q = transcriptSearch.trim().toLowerCase();
    const rawLines = activeTranscriptText
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return rawLines
      .map((line, idx) => {
        const tsMatch = line.match(/^\[(\d{1,3}:\d{2})\]\s*(.*)$/);
        return {
          id: `tb-${idx}`,
          timeLabel: tsMatch ? tsMatch[1] : null,
          body: tsMatch ? tsMatch[2] : line,
        };
      })
      .filter((blk) => (!q ? true : `${blk.timeLabel || ''} ${blk.body}`.toLowerCase().includes(q)));
  }, [activeTranscriptText, transcriptSearch]);

  const detailCloudSlices = Math.max(
    selectedMerged?.cloudSliceCount ?? 0,
    detailCloud?.audio_storage_paths?.length ?? 0,
  );
  const detailMissingSlices = selectedMerged
    ? Math.max(0, selectedMerged.localSliceUris.length - detailCloudSlices)
    : 0;
  const detailNeedsBackup = detailMissingSlices > 0;

  const handleRenameSubmit = async () => {
    const nextTitle = renameDraft.trim();
    if (!nextTitle || !selectedMerged) return;
    setRenameModalOpen(false);
    if (workspaceId && (selectedMerged.recordingId || detailCloud?.recording_id)) {
      try {
        await renameClassroomRecording(workspaceId, {
          recordingId: selectedMerged.recordingId || detailCloud?.recording_id,
          localSessionId: selectedMerged.localSessionId,
          lessonTitle: nextTitle,
        });
        setDetailCloud((prev) => (prev ? { ...prev, lesson_title: nextTitle } : prev));
        void queryClient.invalidateQueries({
          queryKey: queryKeys.classroomRecordings(workspaceId),
        });
        triggerSuccessHaptic();
        showToast('课题名称已更新', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '重命名失败', 'error');
      }
    }
  };

  const buildExportInput = () => ({
    lessonTitle: detailTitle,
    subject: detailCloud?.subject || selectedMerged?.subject,
    className: detailCloud?.class_name || selectedMerged?.className,
    recordedAtLabel: selectedMerged ? formatDateTimeFull(selectedMerged.recordedAtMs) : '',
    durationSec: totalLessonDurSec,
    narrativeSummary: detailNarrative,
    knowledgePoints: detailKps,
    mindMap: detailCloud?.mind_map,
    teachingAnalysis: detailCloud?.teaching_analysis,
    polishedTranscript: detailPolishedTranscript,
    rawTranscript: detailRawTranscript,
    reviewMarkdown: detailCloud?.review_markdown,
    options: exportOptions,
  });

  const handleExportPdfReport = async () => {
    if (!selectedMerged || exportingPdf) return;
    setShareSheetOpen(false);
    setExportingPdf(true);
    try {
      await exportClassroomFeedbackPdf(buildExportInput());
      triggerSuccessHaptic();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleShareTextSummary = async () => {
    if (!selectedMerged) return;
    setShareSheetOpen(false);
    const msg = buildClassroomTextExport(buildExportInput());
    await Share.share({ message: msg }).catch(() => {});
  };

  const handleDeleteSelected = () => {
    if (!selectedMerged) return;
    setMoreSheetOpen(false);
    Alert.alert('删除这条课堂录音？', '将同时清除云端音频、总结与本机切片，删除后无法恢复。', [
      { text: '取消', style: 'cancel' },
      {
        text: '确认删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            stopAudioPlayer();
            if (workspaceId && (selectedMerged.recordingId || selectedMerged.cloudRecord)) {
              await deleteClassroomRecording(workspaceId, {
                recordingId: selectedMerged.recordingId,
                localSessionId: selectedMerged.localSessionId,
              }).catch(() => {});
            }
            if (selectedMerged.localRecord) {
              discardRecoverableClassroomSession(selectedMerged.localSessionId);
            }
            refreshLocalRecordings();
            if (workspaceId) {
              void queryClient.invalidateQueries({
                queryKey: queryKeys.classroomRecordings(workspaceId),
              });
            }
            setSelectedSessionKey(null);
            setSelectedRecordingId(null);
            setDetailCloud(null);
            setPhase('list');
            showToast('已删除该条课堂录音', 'info');
          })();
        },
      },
    ]);
  };

  const triggerProcessForItem = (item: MergedClassroomRecording, forceAsr: boolean, backupOnly = false) => {
    // STRICTLY guard detailCloud match by localSessionId so previously opened Lesson A NEVER leaks onto Lesson B!
    const matchingCloud =
      detailCloud &&
      (detailCloud.local_session_id === item.localSessionId ||
        (item.recordingId && detailCloud.recording_id === item.recordingId))
        ? detailCloud
        : null;
    const existingMap = new Map<number, string>();
    if (matchingCloud) {
      for (const p of matchingCloud.audio_storage_paths ?? []) {
        if (p?.index && p?.path) existingMap.set(p.index, p.path);
      }
    }
    void uploadAndDispatchBackgroundJob({
      localSessionId: item.localSessionId,
      recordingId: item.recordingId || matchingCloud?.recording_id,
      lessonTitle: item.lessonTitle,
      subject: item.subject,
      className: item.className,
      durationSec: item.durationSec,
      sliceUris: item.localSliceUris,
      existingPathsByIndex: existingMap,
      rawTranscript: matchingCloud?.transcript || item.localRecord?.transcript || '',
      acoustics:
        (item.localRecord?.acoustics as unknown as Record<string, unknown>) ||
        matchingCloud?.acoustics,
      recordedAtIso: new Date(item.recordedAtMs || Date.now()).toISOString(),
      forceAsr,
      backupOnly,
    });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      {/* Clean Navigation Bar */}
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
            if (phase === 'live') {
              Alert.alert('课堂实录进行中', '离开此页仍会在后台持续录制，顶部胶囊可随时一键返回。', [
                { text: '后台继续录', onPress: () => router.back() },
                { text: '留在实录页', style: 'cancel' },
                { text: '下课整理', onPress: () => handleFinishClass() },
              ]);
              return;
            }
            if (phase === 'detail') {
              stopAudioPlayer();
              setPhase('list');
              return;
            }
            router.back();
          }}
          style={styles.backBtn}>
          <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            {phase === 'detail' ? '实录库' : '返回'}
          </Text>
        </Pressable>

        {phase === 'detail' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setRenameDraft(detailTitle);
              setRenameModalOpen(true);
            }}
            style={styles.titleWrap}>
            <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
              {detailTitle}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.titleWrap}>
            {phase === 'live' ? <BreathingDot size={8} color={colors.danger} /> : null}
            <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
              {phase === 'live' ? `实录中 · ${formatClock(elapsedSec)}` : '课堂实录'}
            </Text>
            {phase === 'list' && mergedRecordings.length > 0 ? (
              <Text style={[typography.caption1, { color: colors.textDim, fontVariant: ['tabular-nums'] }]}>
                ({mergedRecordings.length})
              </Text>
            ) : null}
          </View>
        )}

        <View style={styles.topRight}>
          {phase === 'list' ? (
            <View style={styles.topActions}>
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => {
                  triggerLightHaptic();
                  setStandardsSheetOpen(true);
                }}
                style={[
                  styles.stdTopBtn,
                  {
                    backgroundColor: activeStandardsCount > 0 ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: activeStandardsCount > 0 ? colors.accentBorder : colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <SymbolIcon
                  name="sparkles"
                  size={12}
                  color={activeStandardsCount > 0 ? colors.accent : colors.textMuted}
                />
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: activeStandardsCount > 0 ? colors.accent : colors.textMuted,
                      fontWeight: '600',
                    },
                  ]}>
                  {activeStandardsCount > 0 ? `标准 ${activeStandardsCount}` : '标准'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  setShowSearchBar((v) => !v);
                  if (showSearchBar) setSearchQuery('');
                }}
                style={styles.iconHit}>
                <SymbolIcon
                  name={showSearchBar ? 'xmark' : 'magnifyingglass'}
                  size={17}
                  color={colors.text}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  refreshLocalRecordings();
                  void recordingsQuery.refetch();
                }}
                style={styles.iconHit}>
                <SymbolIcon name="arrow.clockwise" size={16} color={colors.textMuted} />
              </Pressable>
            </View>
          ) : phase === 'live' ? (
            <Pill label={`${sliceCount} 段`} tone="neutral" size="sm" />
          ) : (
            <View style={styles.topActions}>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  setShareSheetOpen(true);
                }}
                style={styles.iconHit}>
                <SymbolIcon name="square.and.arrow.up" size={17} color={colors.accent} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  setMoreSheetOpen(true);
                }}
                style={styles.iconHit}>
                <SymbolIcon name="ellipsis.circle" size={18} color={colors.textMuted} />
              </Pressable>
            </View>
          )}
        </View>
      </View>

      {/* ========================= PHASE 1: SCALABLE HIGH-DENSITY LIST ========================= */}
      {phase === 'list' ? (
        <View style={{ flex: 1 }}>
          {/* Compact Search Bar + Filter Chips */}
          {(showSearchBar || mergedRecordings.length >= 4) ? (
            <View
              style={[
                styles.searchRow,
                { borderBottomColor: colors.separator, backgroundColor: colors.canvasPlain },
              ]}>
              <View
                style={[
                  styles.searchInputWrap,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <SymbolIcon name="magnifyingglass" size={14} color={colors.textDim} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="搜索课题、班级、学科或总结内容…"
                  placeholderTextColor={colors.textDim}
                  style={[typography.footnote, { flex: 1, color: colors.text, paddingVertical: 6 }]}
                  returnKeyType="search"
                />
                {searchQuery ? (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                    <SymbolIcon name="xmark.circle.fill" size={14} color={colors.textDim} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {mergedRecordings.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filterScroll}
              contentContainerStyle={styles.filterContent}>
              {[
                { key: 'all', label: `全部 ${mergedRecordings.length}` },
                ...(mergedRecordings.some(
                  (r) =>
                    r.needsCloudBackup ||
                    r.reviewStatus === 'processing' ||
                    r.reviewStatus === 'failed' ||
                    r.reviewStatus === 'local_only' ||
                    r.reviewStatus === 'uploaded',
                )
                  ? [{ key: 'pending', label: '待同步 / 处理中' }]
                  : []),
                ...distinctSubjects.map((s) => ({ key: s, label: s })),
              ].map((chip) => {
                const active = activeFilter === chip.key;
                return (
                  <Pressable
                    key={chip.key}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setActiveFilter(chip.key);
                    }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        { color: active ? '#FFFFFF' : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingHorizontal: 14,
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 16) + 92,
              gap: 14,
            }}
            keyboardShouldPersistTaps="handled">
            {/* Compact 1-Line Local Rescue Strip (only shown if unbacked-up local recordings exist!) */}
            {unbackedUpLocalItems.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerMediumHaptic();
                  const target = unbackedUpLocalItems[0];
                  void openRecordingDetail({
                    localSessionId: target.localSessionId,
                    recordingId: target.recordingId,
                  });
                  triggerProcessForItem(target, true);
                }}
                style={[
                  styles.rescueBanner,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: colors.accentBorder,
                    borderRadius: radii.md,
                  },
                ]}>
                <SymbolIcon name="icloud.and.arrow.up.fill" size={16} color={colors.accent} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    发现 {unbackedUpLocalItems.length} 节本机录音未同步云端
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                    点击一键上传云端并开启后台高精度转写、润色与思维图谱
                  </Text>
                </View>
                <SymbolIcon name="chevron.right" size={13} color={colors.accent} />
              </Pressable>
            ) : null}

            {/* Grouped High-Density Recording Rows */}
            {groupedSections.length > 0 ? (
              <>
              {groupedSections.map((sec) => (
                <View key={sec.title} style={{ gap: 6 }}>
                  <Text style={[typography.caption1, styles.groupHeader, { color: colors.textDim }]}>
                    {sec.title}
                  </Text>
                  <View
                    style={[
                      styles.groupCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.lg,
                      },
                    ]}>
                    {sec.items.map((item, idx) => {
                      const isProc =
                        item.reviewStatus === 'processing' ||
                        uploadingState?.sessionKey === item.localSessionId;
                      const isFail = item.reviewStatus === 'failed';
                      const isDone = item.reviewStatus === 'reviewed';
                      const missingSlices = Math.max(0, item.localSliceUris.length - item.cloudSliceCount);
                      const isLocalOnly = !isDone && !isProc && item.needsCloudBackup;

                      const statusText = isProc
                        ? `${uploadingState?.sessionKey === item.localSessionId ? uploadingState.stageText : item.processingStage || '云端后台处理中'} ${uploadingState?.sessionKey === item.localSessionId ? uploadingState.progress : item.processingProgress}%`
                        : isFail
                          ? '处理失败 · 点此重试'
                          : isDone
                            ? missingSlices > 0
                              ? `AI总结已就绪 · 差 ${missingSlices} 段原声待补传`
                              : item.hasMindMap
                                ? 'AI总结 · 润色 · 思维图谱'
                                : 'AI总结已就绪'
                            : isLocalOnly
                              ? item.cloudSliceCount > 0
                                ? `已上传 ${item.cloudSliceCount}/${item.localSliceUris.length} 段 · 待补传`
                                : '仅存本机 · 待云端转写'
                              : '已存云端 · 待生成总结';

                      const statusColor = isProc
                        ? colors.accent
                        : isFail
                          ? colors.warning
                          : isDone
                            ? colors.success
                            : isLocalOnly
                              ? colors.accent
                              : colors.textMuted;

                      return (
                        <Pressable
                          key={item.key}
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            void openRecordingDetail({
                              localSessionId: item.localSessionId,
                              recordingId: item.recordingId,
                            });
                          }}
                          style={({ pressed }) => [
                            styles.compactRow,
                            idx > 0 && {
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: colors.separator,
                            },
                            pressed && { backgroundColor: colors.surfaceSoft },
                          ]}>
                          {/* Left Compact Status Icon */}
                          <View
                            style={[
                              styles.rowIconBox,
                              {
                                backgroundColor: isProc
                                  ? colors.accentSoft
                                  : isFail
                                    ? colors.warningSoft
                                    : isDone
                                      ? isDark
                                        ? '#143326'
                                        : '#E8F8F0'
                                      : colors.surfaceSoft,
                                borderRadius: radii.md,
                              },
                            ]}>
                            {isProc ? (
                              <ActivityIndicator size="small" color={colors.accent} />
                            ) : (
                              <SymbolIcon
                                name={
                                  isFail
                                    ? 'exclamationmark.triangle.fill'
                                    : isDone
                                      ? 'waveform.badge.checkmark'
                                      : isLocalOnly
                                        ? 'icloud.and.arrow.up'
                                        : 'waveform'
                                }
                                size={16}
                                color={statusColor}
                              />
                            )}
                          </View>

                          {/* Middle High-Density 2-Line Info */}
                          <View style={{ flex: 1, gap: 3 }}>
                            <View style={styles.rowTitleLine}>
                              <Text
                                numberOfLines={1}
                                style={[typography.subheadline, { color: colors.text, fontWeight: '600', flexShrink: 1 }]}>
                                {item.lessonTitle}
                              </Text>
                              {item.className ? (
                                <View
                                  style={[
                                    styles.miniTag,
                                    { backgroundColor: colors.surfaceSoft, borderRadius: 5 },
                                  ]}>
                                  <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                                    {item.className}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            <View style={styles.rowMetaLine}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  typography.caption2,
                                  { color: colors.textDim, fontVariant: ['tabular-nums'] },
                                ]}>
                                {[
                                  formatTimeHm(item.recordedAtMs),
                                  formatClock(item.durationSec),
                                  item.totalSliceCount > 1 ? `${item.totalSliceCount}段` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                              <Text style={[typography.caption2, { color: colors.textDim }]}>·</Text>
                              <Text
                                numberOfLines={1}
                                style={[typography.caption2, { color: statusColor, fontWeight: '500', flex: 1 }]}>
                                {statusText}
                              </Text>
                            </View>
                          </View>

                          <SymbolIcon name="chevron.right" size={12} color={colors.textDim} />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
              <ListFoldFooter
                visibleCount={paginatedRecordings.visibleCount}
                totalCount={paginatedRecordings.totalCount}
                initialSize={paginatedRecordings.initialSize}
                nextStep={paginatedRecordings.nextStep}
                hasMore={paginatedRecordings.hasMore}
                canCollapse={paginatedRecordings.canCollapse}
                currentPage={paginatedRecordings.currentPage}
                totalPages={paginatedRecordings.totalPages}
                unitLabel="节实录"
                onLoadMore={paginatedRecordings.loadMore}
                onCollapse={paginatedRecordings.collapse}
              />
            </>) : recordingsQuery.isLoading ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  正在加载课堂录音库…
                </Text>
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <SymbolIcon name="waveform.circle" size={40} color={colors.textDim} />
                <Text style={[typography.headline, { color: colors.text }]}>
                  {searchQuery ? '没有找到匹配的课堂录音' : '还没有课堂录音'}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center', maxWidth: 270 }]}>
                  {searchQuery
                    ? '试试换一个课题、班级或学科关键词'
                    : '点击下方红色按钮即可免填开录，支持 45–90 分钟锁屏连录，下课自动云端后台转写、润色与生成思维图谱。'}
                </Text>
              </View>
            )}
          </ScrollView>

          {/* Floating Bottom Record Dock (Apple Voice Memos Signature — always 1 tap away, never blocks list!) */}
          <View
            style={[
              styles.bottomDock,
              {
                paddingBottom: Math.max(insets.bottom, 12),
                backgroundColor: colors.surface,
                borderTopColor: colors.separator,
              },
            ]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setMetaModalOpen(true);
              }}
              style={styles.dockMetaBtn}>
              <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                {lessonTitle}
              </Text>
              <View style={styles.rowMetaLine}>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  {className} · {subject}
                </Text>
                <SymbolIcon name="pencil" size={10} color={colors.textDim} />
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => void handleStartClass()}
              style={({ pressed }) => [
                styles.recordPillBtn,
                {
                  backgroundColor: colors.danger,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}>
              <View style={styles.recordInnerDot} />
              <Text style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700' }]}>
                开始录课
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* ========================= PHASE 2: CALM PODIUM LIVE RECORDER ========================= */}
      {phase === 'live' ? (
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 20) + 24,
            gap: spacing.md,
          }}>
          <Card variant="elevated" padding="lg">
            <View style={{ gap: spacing.md }}>
              <View style={styles.rowBetween}>
                <Pill
                  label={MODE_META[currentMetric?.mode ?? 'silence'].label}
                  tone={
                    currentMetric?.mode === 'student' || currentMetric?.mode === 'discuss'
                      ? 'accent'
                      : 'neutral'
                  }
                  pulseDot
                />
                <Text
                  style={[
                    typography.title1,
                    { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                  ]}>
                  {formatClock(elapsedSec)}
                </Text>
              </View>

              <View style={[styles.waveBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                {waveHistory.length === 0 ? (
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    安静聆听中…可直接锁屏放在讲台
                  </Text>
                ) : (
                  waveHistory.map((pt, idx) => {
                    const modeTone = MODE_META[pt.mode].tone;
                    const barColor =
                      modeTone === 'success'
                        ? colors.success
                        : modeTone === 'accent'
                          ? colors.accent
                          : modeTone === 'muted'
                            ? colors.textDim
                            : colors.text;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.waveBar,
                          {
                            height: Math.max(8, Math.round((pt.score / 100) * 58)),
                            backgroundColor: barColor,
                          },
                        ]}
                      />
                    );
                  })
                )}
              </View>

              <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                {liveTranscript
                  ? liveTranscript.slice(-140)
                  : onDeviceSpeechActive
                    ? '每 2 分钟安全分段落盘，下课自动转入云端后台高精度转写与总结。'
                    : '16kHz 稳态分段录制中，支持 45–90 分钟锁屏连续录制。'}
              </Text>

              {interrupted || statusNotice ? (
                <View
                  style={[
                    styles.noticePill,
                    {
                      backgroundColor: interrupted ? colors.warningSoft : colors.surfaceSoft,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <SymbolIcon
                    name={interrupted ? 'exclamationmark.triangle.fill' : 'checkmark.shield.fill'}
                    size={13}
                    color={interrupted ? colors.warning : colors.success}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption2,
                      { color: interrupted ? colors.warning : colors.textMuted, flex: 1 },
                    ]}>
                    {statusNotice ||
                      (interrupted
                        ? '音频被临时打断，结束后自动续录'
                        : `稳态保活中 · 已自动续录 ${recoveryCount} 次`)}
                  </Text>
                </View>
              ) : null}
            </View>
          </Card>

          {latestNudge ? (
            <Card variant="tinted" padding="md">
              <View style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
                    {latestNudge.nudge}
                  </Text>
                  <Pressable onPress={() => setLatestNudge(null)} hitSlop={8}>
                    <SymbolIcon name="xmark" size={12} color={colors.textDim} />
                  </Pressable>
                </View>
                {latestNudge.detail ? (
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>{latestNudge.detail}</Text>
                ) : null}
              </View>
            </Card>
          ) : null}

          {/* M110: High-Contrast Blind-Tap Live Timestamp Markers Dock */}
          <Card variant="surface" padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                  课中一键打点（盲按留锚点）
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  {liveMarkers.length > 0 ? `已记 ${liveMarkers.length} 处` : '复盘可一键跳播'}
                </Text>
              </View>
              <View style={styles.markerDockRow}>
                {(['keypoint', 'highlight', 'homework'] as ClassroomLiveMarkerKind[]).map((kind) => {
                  const meta = CLASSROOM_MARKER_META[kind];
                  const kindCount = liveMarkers.filter((m) => m.kind === kind).length;
                  return (
                    <Pressable
                      key={kind}
                      accessibilityRole="button"
                      accessibilityLabel={`课中打点 ${meta.label}`}
                      onPress={() => handleAddLiveMarker(kind)}
                      style={({ pressed }) => [
                        styles.markerDockBtn,
                        {
                          backgroundColor: pressed ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: kindCount > 0 ? colors.accent : colors.border,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <SymbolIcon
                        name={meta.icon}
                        size={17}
                        color={kind === 'homework' ? colors.accent : colors.text}
                      />
                      <Text
                        numberOfLines={1}
                        style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                        {meta.label}
                        {kindCount > 0 ? ` (${kindCount})` : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {liveMarkers.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.segStrip}>
                  {liveMarkers.slice(-8).map((mk) => (
                    <View
                      key={mk.id}
                      style={[
                        styles.markerChip,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accentBorder,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: colors.accent,
                            fontWeight: '600',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}>
                        {`${formatMarkerClock(mk.sec)} · ${mk.label}`}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          </Card>

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Button
                title={boardSnaps.length > 0 ? `拍板书 (${boardSnaps.length})` : '拍板书'}
                icon="camera"
                variant="secondary"
                onPress={() => void handleSilentBoardSnap()}
                fullWidth
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={nudgeLoading ? '聆听中…' : '小派轻提示'}
                icon="waveform"
                variant="secondary"
                loading={nudgeLoading}
                onPress={() => void triggerLowTokenNudge()}
                fullWidth
              />
            </View>
          </View>

          <Button
            title="下课 · 备份并后台自动总结"
            icon="stop.circle.fill"
            variant="accent"
            onPress={handleFinishClass}
            fullWidth
            size="lg"
          />
        </ScrollView>
      ) : null}

      {/* ========================= PHASE 3: SINGLE RECORDING WORKSPACE ========================= */}
      {phase === 'detail' && selectedMerged ? (
        <View style={{ flex: 1 }}>
          {/* Sticky Compact Speed-Adjustable Audio Player */}
          <View
            style={[
              styles.stickyPlayer,
              {
                backgroundColor: colors.surface,
                borderBottomColor: colors.separator,
              },
            ]}>
            <View style={styles.playerTopRow}>
              <Pressable
                accessibilityRole="button"
                disabled={playableSlices.length === 0 || playerLoading}
                onPress={handleTogglePlayPause}
                style={[
                  styles.playCircle,
                  {
                    backgroundColor: colors.accent,
                    opacity: playableSlices.length === 0 ? 0.45 : 1,
                  },
                ]}>
                {playerLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <SymbolIcon
                    name={isPlaying ? 'pause.fill' : 'play.fill'}
                    size={16}
                    color="#FFFFFF"
                  />
                )}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => handleSeekRelative(-15)}
                style={styles.skipBtn}>
                <SymbolIcon name="gobackward.15" size={18} color={colors.textMuted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => handleSeekRelative(15)}
                style={styles.skipBtn}>
                <SymbolIcon name="goforward.15" size={18} color={colors.textMuted} />
              </Pressable>

              {/* Unified Full-Lesson Draggable Scrubber with Circular Thumb & Live Timestamp Tooltip */}
              <View style={{ flex: 1, gap: 3 }}>
                <View
                  style={styles.scrubberWrap}
                  onLayout={(e) => {
                    const w = Math.max(80, e.nativeEvent.layout.width);
                    scrubTrackWRef.current = w;
                    setScrubTrackW(w);
                  }}
                  onStartShouldSetResponder={() => playableSlices.length > 0}
                  onMoveShouldSetResponder={() => playableSlices.length > 0}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={(e) => {
                    const w = Math.max(40, scrubTrackWRef.current);
                    const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / w));
                    scrubDragStartRatioRef.current = ratio;
                    scrubDragStartPageXRef.current = e.nativeEvent.pageX;
                    const sec = ratio * Math.max(1, totalLessonDurSec);
                    scrubLatestSecRef.current = sec;
                    setIsScrubbing(true);
                    setScrubPreviewSec(sec);
                    triggerLightHaptic();
                  }}
                  onResponderMove={(e) => {
                    const w = Math.max(40, scrubTrackWRef.current);
                    const dx = e.nativeEvent.pageX - scrubDragStartPageXRef.current;
                    const ratio = Math.max(0, Math.min(1, scrubDragStartRatioRef.current + dx / w));
                    const sec = ratio * Math.max(1, totalLessonDurSec);
                    scrubLatestSecRef.current = sec;
                    setScrubPreviewSec(sec);
                  }}
                  onResponderRelease={() => {
                    setIsScrubbing(false);
                    seekToGlobalSec(scrubLatestSecRef.current);
                  }}
                  onResponderTerminate={() => {
                    setIsScrubbing(false);
                    seekToGlobalSec(scrubLatestSecRef.current);
                  }}>
                  {/* Live Floating Timestamp Bubble While Dragging */}
                  {isScrubbing ? (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.scrubTooltip,
                        {
                          backgroundColor: colors.accent,
                          left: Math.max(
                            0,
                            Math.min(scrubTrackW - 50, globalProgressRatio * scrubTrackW - 25),
                          ),
                        },
                      ]}>
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: '700',
                          color: '#FFFFFF',
                          fontVariant: ['tabular-nums'],
                        }}>
                        {formatClock(scrubPreviewSec)}
                      </Text>
                    </View>
                  ) : null}

                  {/* Full-Lesson Track Bar + Slice Boundary Ticks */}
                  <View style={[styles.trackBg, { backgroundColor: colors.surfaceSoft }]}>
                    <View
                      style={[
                        styles.trackFill,
                        {
                          backgroundColor: colors.accent,
                          width: `${Math.min(100, Math.max(0, globalProgressRatio * 100))}%`,
                        },
                      ]}
                    />
                    {sliceTimeline.starts.slice(1).map((stSec, idx) => {
                      const tickPct = (stSec / Math.max(1, totalLessonDurSec)) * 100;
                      if (tickPct <= 2 || tickPct >= 98) return null;
                      return (
                        <View
                          key={`tick-${idx}`}
                          pointerEvents="none"
                          style={[
                            styles.sliceTick,
                            {
                              left: `${tickPct}%`,
                              backgroundColor: colors.surface,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>

                  {/* Circular Draggable Thumb Knob */}
                  {(() => {
                    const thumbSize = isScrubbing ? 22 : 16;
                    const thumbLeft = Math.max(
                      0,
                      Math.min(scrubTrackW - thumbSize, globalProgressRatio * scrubTrackW - thumbSize / 2),
                    );
                    return (
                      <View
                        pointerEvents="none"
                        style={[
                          styles.scrubThumb,
                          {
                            width: thumbSize,
                            height: thumbSize,
                            borderRadius: thumbSize / 2,
                            left: thumbLeft,
                            borderColor: colors.accent,
                          },
                        ]}
                      />
                    );
                  })()}
                </View>

                <View style={styles.rowBetween}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: isScrubbing ? colors.accent : colors.textMuted,
                        fontWeight: isScrubbing ? '700' : '500',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {formatClock(displayedGlobalPosSec)} / {formatClock(totalLessonDurSec)}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {activeSliceInfo
                      ? `第 ${activeSliceInfo.index}/${playableSlices.length} 段 · ${activeSliceInfo.sourceKind === 'local' ? '本机' : '云端'}`
                      : detailLoading
                        ? '加载中…'
                        : '暂无音频'}
                  </Text>
                </View>
              </View>

              {/* Playback Speed Pill (0.75x - 2.0x!) */}
              <Pressable
                accessibilityRole="button"
                onPress={handleCycleSpeed}
                style={[
                  styles.speedBtn,
                  {
                    backgroundColor: playbackSpeed !== 1 ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: playbackSpeed !== 1 ? colors.accentBorder : colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: playbackSpeed !== 1 ? colors.accent : colors.text,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {playbackSpeed}x
                </Text>
              </Pressable>
            </View>

            {/* Compact Scrollable 2-Min Segment Jump Strip (only when multi-slice!) */}
            {playableSlices.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.segStrip}>
                {playableSlices.map((sl, idx) => {
                  const active = idx === activePlaySliceIdx;
                  return (
                    <Pressable
                      key={sl.index}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        void playSliceAt(idx, 0);
                      }}
                      style={[
                        styles.segPill,
                        {
                          backgroundColor: active ? colors.accent : colors.surfaceSoft,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: active ? '#FFFFFF' : colors.textMuted,
                            fontWeight: active ? '700' : '500',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}>
                        {formatClock(Math.round(sliceTimeline.starts[idx] ?? idx * 120))}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* M110: Interactive Saved Live Markers Jump Bar */}
            {detailMarkers.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.segStrip}>
                {detailMarkers.map((mk) => (
                  <Pressable
                    key={mk.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      seekToGlobalSec(mk.sec);
                      showToast(`已跳转至 ${formatMarkerClock(mk.sec)} · ${mk.label}`, 'info');
                    }}
                    style={[
                      styles.markerChip,
                      {
                        backgroundColor: colors.accentSoft,
                        borderColor: colors.accentBorder,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <SymbolIcon
                      name={CLASSROOM_MARKER_META[mk.kind].icon}
                      size={11}
                      color={colors.accent}
                    />
                    <Text
                      style={[
                        typography.caption2,
                        {
                          color: colors.accent,
                          fontWeight: '600',
                          fontVariant: ['tabular-nums'],
                        },
                      ]}>
                      {`${formatMarkerClock(mk.sec)} · ${mk.label}`}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            {/* 4-Segment Clean Tab Switcher */}
            <View style={[styles.tabBar, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
              {(
                [
                  { key: 'summary', label: 'AI 总结' },
                  { key: 'mindmap', label: '思维图谱' },
                  { key: 'transcript', label: '逐字稿' },
                  { key: 'analysis', label: '课堂分析' },
                ] as { key: DetailTab; label: string }[]
              ).map((tab) => {
                const active = detailTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    accessibilityRole="tab"
                    onPress={() => {
                      triggerLightHaptic();
                      setDetailTab(tab.key);
                    }}
                    style={[
                      styles.tabItem,
                      active && {
                        backgroundColor: colors.surface,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: active ? colors.text : colors.textMuted,
                          fontWeight: active ? '700' : '500',
                        },
                      ]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Scrollable Tab Workspace */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              padding: 14,
              paddingBottom: Math.max(insets.bottom, 20) + 28,
              gap: spacing.md,
            }}
            keyboardShouldPersistTaps="handled">
            <HeadlessJobsBanner workspaceId={workspaceId} />
            {/* Inline Non-Blocking Cloud Background Job Status Banner */}
            {effectiveStatus === 'uploading' || effectiveStatus === 'processing' ? (
              <Card variant="tinted" padding="md">
                <View style={{ gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.rowMetaLine}>
                      <ActivityIndicator size="small" color={colors.accent} />
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                        {effectiveStatus === 'uploading' ? '正在同步原声到云端' : '云端后台自动处理中'}
                      </Text>
                    </View>
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.accent, fontWeight: '700', fontVariant: ['tabular-nums'] },
                      ]}>
                      {effectiveProgress}%
                    </Text>
                  </View>
                  <View style={[styles.trackBg, { backgroundColor: colors.surface }]}>
                    <View
                      style={[
                        styles.trackFill,
                        {
                          backgroundColor: colors.accent,
                          width: `${Math.max(6, Math.min(100, effectiveProgress))}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {effectiveStage || '云端正在自动高精度转写、润色逐字稿与生成思维图谱…'} · 你可以继续回听或锁屏切微信，完成后第一时间通知你。
                  </Text>
                </View>
              </Card>
            ) : effectiveStatus === 'failed' ? (
              <Card variant="tinted" padding="md">
                <View style={{ gap: 10 }}>
                  <View style={styles.rowMetaLine}>
                    <SymbolIcon name="exclamationmark.triangle.fill" size={15} color={colors.warning} />
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                      云端后台处理未完成（原声已安全保留）
                    </Text>
                  </View>
                  {effectiveError ? (
                    <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                      原因：{effectiveError}
                    </Text>
                  ) : null}
                  <Button
                    title="重新启动云端后台转写与总结"
                    icon="arrow.clockwise"
                    size="sm"
                    variant="accent"
                    fullWidth
                    onPress={() => triggerProcessForItem(selectedMerged, true)}
                  />
                </View>
              </Card>
            ) : effectiveStatus === 'reviewed' && detailNeedsBackup ? (
              <View
                style={[
                  styles.compactSyncStrip,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <SymbolIcon name="icloud.and.arrow.up" size={14} color={colors.textMuted} />
                <Text
                  numberOfLines={1}
                  style={[typography.caption2, { color: colors.textMuted, flex: 1 }]}>
                  云端已存 {detailCloudSlices}/{selectedMerged.localSliceUris.length} 段 · 剩余 {detailMissingSlices} 段可一键补传
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    triggerProcessForItem(selectedMerged, true);
                  }}
                  style={[
                    styles.compactSyncBtn,
                    { backgroundColor: colors.accentSoft, borderRadius: radii.pill },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                    补传并补全
                  </Text>
                </Pressable>
              </View>
            ) : effectiveStatus !== 'reviewed' ? (
              <Card variant="tinted" padding="md">
                <View style={{ gap: 10 }}>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    {detailNeedsBackup
                      ? detailCloudSlices > 0
                        ? `云端已同步 ${detailCloudSlices}/${selectedMerged.localSliceUris.length} 段，还差 ${detailMissingSlices} 段待直传，补传后将由云端后台自动完成整节高精度转写与分析。`
                        : `本节共 ${selectedMerged.localSliceUris.length} 段本机原声，直传云端后将由后台自动完成高精度转写、润色与全维度课堂分析。`
                      : '音频已在云端就绪，点击即可启动后台高精度转写（gpt-4o-mini-transcribe）并自动生成 AI 总结、思维图谱与全维度分析。'}
                  </Text>
                  <Button
                    title={
                      detailNeedsBackup
                        ? detailCloudSlices > 0
                          ? `直传剩余 ${detailMissingSlices} 段并后台转写总结`
                          : '同步云端并自动后台转写总结'
                        : '开启云端后台转写与 AI 总结'
                    }
                    icon="icloud.and.arrow.up.fill"
                    size="sm"
                    variant="accent"
                    fullWidth
                    onPress={() => triggerProcessForItem(selectedMerged, true)}
                  />
                </View>
              </Card>
            ) : null}

            {/* TAB 1: AI 总结 */}
            {detailTab === 'summary' ? (
              <View style={{ gap: spacing.md }}>
                <Card variant="surface" padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.headline, { color: colors.text }]}>课程总览</Text>
                      <Pill
                        label={
                          detailCloud?.asr_model
                            ? `ASR · ${detailCloud.asr_model}`
                            : selectedMerged.cloudSliceCount > 0
                              ? '云端已存档'
                              : '本机存档'
                        }
                        tone="neutral"
                        size="sm"
                      />
                    </View>
                    <Text style={[typography.body, { color: colors.text, lineHeight: 23 }]}>
                      {detailNarrative ||
                        (effectiveStatus === 'processing'
                          ? '云端后台正在自动分析本节内容，完成后立即呈现在这里…'
                          : '点击上方按钮开启云端后台自动转写，将在此生成精炼课程摘要、核心知识点与教学脉络。')}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textDim }]}>
                      {[
                        selectedMerged.className,
                        selectedMerged.subject,
                        formatDateTimeFull(selectedMerged.recordedAtMs),
                        `${formatClock(totalLessonDurSec)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </Card>

                {/* Core Knowledge Points */}
                {detailKps.length > 0 ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader title={`核心知识点（${detailKps.length}）`} />
                    <View style={{ gap: 8 }}>
                      {detailKps.map((kp, idx) => (
                        <Card key={`kp-${idx}`} variant="surface" padding="md">
                          <View style={{ gap: 3 }}>
                            <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700' }]}>
                              {kp.title}
                            </Text>
                            {kp.desc ? (
                              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                                {kp.desc}
                              </Text>
                            ) : null}
                          </View>
                        </Card>
                      ))}
                    </View>
                  </View>
                ) : null}

                {/* Clickable Timestamped Chapters */}
                {detailChapters.length > 0 ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader title="教学流程脉络" />
                    <Card variant="surface" padding="md">
                      <View style={{ gap: 12 }}>
                        {detailChapters.map((ch, idx) => (
                          <Pressable
                            key={`ch-${idx}`}
                            accessibilityRole="button"
                            onPress={() => {
                              triggerLightHaptic();
                              jumpToTimeLabel(ch.time_label);
                            }}
                            style={[
                              styles.chapterRow,
                              idx > 0 && {
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderTopColor: colors.separator,
                                paddingTop: 10,
                              },
                            ]}>
                            <View
                              style={[
                                styles.tsBadge,
                                { backgroundColor: colors.accentSoft, borderRadius: 6 },
                              ]}>
                              <Text
                                style={[
                                  typography.caption2,
                                  { color: colors.accent, fontWeight: '700', fontVariant: ['tabular-nums'] },
                                ]}>
                                {ch.time_label}
                              </Text>
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                                {ch.title}
                              </Text>
                              {ch.summary ? (
                                <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                                  {ch.summary}
                                </Text>
                              ) : null}
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    </Card>
                  </View>
                ) : null}

                {/* Adaptive Signal Cards */}
                {(detailCloud?.signal_cards?.length ?? 0) > 0 ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader title="AI 课堂观察信号" />
                    {detailCloud!.signal_cards.map((card, idx) => {
                      const meta = SIGNAL_KIND_META[card.kind] || SIGNAL_KIND_META.highlight;
                      return (
                        <Card key={`sc-${idx}`} variant="surface" padding="md">
                          <View style={{ gap: 5 }}>
                            <View style={styles.rowMetaLine}>
                              <SymbolIcon name={meta.icon} size={13} color={colors.accent} />
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                {meta.label}
                              </Text>
                            </View>
                            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                              {card.title}
                            </Text>
                            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                              {card.body}
                            </Text>
                            {card.evidence ? (
                              <Text style={[typography.caption2, { color: colors.textDim }]}>
                                依据：{card.evidence}
                              </Text>
                            ) : null}
                            {/* M129 (P6): 1-tap write-back from classroom recording AI signal into Student/Classroom Archive */}
                            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                              <Pressable
                                accessibilityRole="button"
                                disabled={Boolean(savedSignalKeys[`sc-${idx}`]) || createStudentEventMutation.isPending}
                                onPress={() => {
                                  triggerLightHaptic();
                                  const roster = rosterStudents ?? [];
                                  const hay = `${card.title} ${card.body} ${card.evidence || ''}`;
                                  const matchedIds = roster
                                    .filter((s) => s.name && s.name.trim().length >= 2 && hay.includes(s.name.trim()))
                                    .map((s) => s.student_id)
                                    .slice(0, 6);
                                  const targetIds = matchedIds.length > 0 ? matchedIds : roster.slice(0, 1).map((s) => s.student_id);
                                  if (targetIds.length === 0) {
                                    showToast('当前班级暂无学生花名册，请先录入名单后再归档', 'warning');
                                    return;
                                  }
                                  void createStudentEventMutation
                                    .mutateAsync({
                                      studentIds: targetIds,
                                      kind: 'interaction',
                                      topic: `课堂实录·${card.title.slice(0, 24)}`,
                                      summary: `${card.title}：${card.body}${card.evidence ? `（依据：${card.evidence}）` : ''}`.slice(0, 480),
                                      observedOn: getTodayIso(),
                                      className: selectedMerged?.className || null,
                                    })
                                    .then(() => {
                                      setSavedSignalKeys((prev) => ({ ...prev, [`sc-${idx}`]: true }));
                                      triggerSuccessHaptic();
                                      showToast(
                                        matchedIds.length > 0
                                          ? `已写入 ${matchedIds.length} 名相关学生档案`
                                          : '已写入本班课堂观察档案',
                                        'success',
                                      );
                                    })
                                    .catch((err) => {
                                      triggerErrorHaptic();
                                      showToast(err instanceof Error ? err.message : '写入观察失败', 'error');
                                    });
                                }}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                  borderRadius: radii.pill,
                                  backgroundColor: savedSignalKeys[`sc-${idx}`] ? colors.surfaceSoft : colors.accentSoft,
                                }}>
                                <SymbolIcon
                                  name={savedSignalKeys[`sc-${idx}`] ? 'checkmark.circle.fill' : 'note.text.badge.plus'}
                                  size={12}
                                  color={savedSignalKeys[`sc-${idx}`] ? colors.textMuted : colors.accent}
                                />
                                <Text
                                  style={[
                                    typography.caption2,
                                    {
                                      color: savedSignalKeys[`sc-${idx}`] ? colors.textMuted : colors.accent,
                                      fontWeight: '600',
                                    },
                                  ]}>
                                  {savedSignalKeys[`sc-${idx}`] ? '已写入档案' : '写入学生档案'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        </Card>
                      );
                    })}
                  </View>
                ) : null}

                {/* Progressive Teacher Adaptation Proposals */}
                {(detailCloud?.proposed_adaptations?.length ?? 0) > 0 ? (
                  <View style={{ gap: spacing.xs }}>
                    <SectionHeader title="以后要不要帮你持续留意？" />
                    {detailCloud!.proposed_adaptations.map((dim) => {
                      const st = handledProposalKeys[dim.key];
                      return (
                        <Card key={dim.key} variant="tinted" padding="md">
                          <View style={{ gap: 8 }}>
                            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                              {dim.label}
                            </Text>
                            <Text style={[typography.caption1, { color: colors.textMuted }]}>
                              {dim.reason}
                            </Text>
                            {st ? (
                              <Pill
                                label={st === 'adopted' ? '已加入我的专属关注' : '已忽略'}
                                tone={st === 'adopted' ? 'accent' : 'neutral'}
                                size="sm"
                              />
                            ) : (
                              <View style={styles.twoCol}>
                                <View style={{ flex: 1 }}>
                                  <Button
                                    title="以后留意"
                                    size="sm"
                                    variant="primary"
                                    fullWidth
                                    onPress={() => handleAdaptationAction(dim, 'adopt')}
                                  />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Button
                                    title="不用"
                                    size="sm"
                                    variant="secondary"
                                    fullWidth
                                    onPress={() => handleAdaptationAction(dim, 'dismiss')}
                                  />
                                </View>
                              </View>
                            )}
                          </View>
                        </Card>
                      );
                    })}
                  </View>
                ) : null}

                {/* M110: One-Tap Extract Lesson Homework -> Task / Parent Group Notice */}
                <Card variant="surface" padding="md">
                  <View style={{ gap: 10 }}>
                    <View style={styles.rowBetween}>
                      <View style={styles.rowMetaLine}>
                        <SymbolIcon name="doc.badge.plus" size={14} color={colors.accent} />
                        <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                          一键提取本课作业
                        </Text>
                      </View>
                      <Pill
                        label={`${lessonHomeworkDraft.items.length} 条要点`}
                        tone="neutral"
                        size="sm"
                      />
                    </View>
                    <View style={{ gap: 4 }}>
                      {lessonHomeworkDraft.items.map((item, idx) => (
                        <Text
                          key={`hw-draft-${idx}`}
                          numberOfLines={2}
                          style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                          {`${idx + 1}. ${item}`}
                        </Text>
                      ))}
                    </View>
                    <View style={styles.twoCol}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title={creatingHwTask ? '创建中…' : '建班级任务'}
                          icon="checkmark.square"
                          size="sm"
                          variant="primary"
                          loading={creatingHwTask}
                          onPress={() => void handleCreateLessonHomeworkTask()}
                          fullWidth
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="复制家长群通知"
                          icon="doc.on.doc"
                          size="sm"
                          variant="secondary"
                          onPress={() => {
                            void copyTextToClipboard(lessonHomeworkDraft.parentWeChatNotice).then(
                              () => {
                                triggerSuccessHaptic();
                                showToast('已复制家长群作业通知，可直接粘贴发微信', 'success');
                              },
                            );
                          }}
                          fullWidth
                        />
                      </View>
                    </View>
                  </View>
                </Card>

                <RecordingHomeworkSyncCard
                  workspaceId={workspaceId}
                  recordingId={selectedRecordingId || selectedMerged?.recordingId || null}
                  quickQuizPrompt={
                    detailNarrative
                      ? `这是我《${detailTitle}》（${selectedMerged.className}）的课堂实录总结，请帮我直接生成下节课 3 题随堂小练 Word 试卷：\n\n${detailNarrative}`
                      : null
                  }
                  onOpenChatWithPrompt={(prompt) => {
                    router.push({
                      pathname: '/chat',
                      params: { prompt },
                    } as unknown as Href);
                  }}
                />
              </View>
            ) : null}

            {/* TAB 2: 思维图谱 (Interactive Horizontal SVG Mind Map) */}
            {detailTab === 'mindmap' ? (
              <ClassroomMindMap data={detailCloud?.mind_map} lessonTitle={detailTitle} />
            ) : null}

            {/* TAB 3: 逐字稿 (AI 润色版 & 原始转写对照 + 点时间戳跳播) */}
            {detailTab === 'transcript' ? (
              <View style={{ gap: spacing.sm }}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowMetaLine}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setTranscriptMode('polished');
                      }}
                      style={[
                        styles.subPill,
                        {
                          backgroundColor:
                            transcriptMode === 'polished' ? colors.accentSoft : colors.surfaceSoft,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: transcriptMode === 'polished' ? colors.accent : colors.textMuted,
                            fontWeight: '600',
                          },
                        ]}>
                        AI 润色版
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setTranscriptMode('raw');
                      }}
                      style={[
                        styles.subPill,
                        {
                          backgroundColor:
                            transcriptMode === 'raw' ? colors.accentSoft : colors.surfaceSoft,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: transcriptMode === 'raw' ? colors.accent : colors.textMuted,
                            fontWeight: '600',
                          },
                        ]}>
                        原始转写
                      </Text>
                    </Pressable>
                  </View>

                  {activeTranscriptText ? (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={() => {
                        void copyTextToClipboard(activeTranscriptText).then((ok) => {
                          if (ok) {
                            triggerSuccessHaptic();
                            showToast('已复制逐字稿', 'success');
                          }
                        });
                      }}>
                      <Pill label={`复制 (${activeTranscriptText.length}字)`} icon="doc.on.doc" tone="neutral" size="sm" />
                    </Pressable>
                  ) : null}
                </View>

                {activeTranscriptText ? (
                  <View
                    style={[
                      styles.searchInputWrap,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <SymbolIcon name="magnifyingglass" size={14} color={colors.textDim} />
                    <TextInput
                      value={transcriptSearch}
                      onChangeText={setTranscriptSearch}
                      placeholder="搜索课堂原话关键词…"
                      placeholderTextColor={colors.textDim}
                      style={[typography.caption1, { flex: 1, color: colors.text, paddingVertical: 6 }]}
                    />
                  </View>
                ) : null}

                {transcriptBlocks.length > 0 ? (
                  <Card variant="surface" padding="md">
                    <View style={{ gap: 12 }}>
                      {transcriptBlocks.map((blk) => (
                        <View key={blk.id} style={{ gap: 4 }}>
                          {blk.timeLabel ? (
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={6}
                              onPress={() => {
                                triggerLightHaptic();
                                jumpToTimeLabel(blk.timeLabel!);
                              }}
                              style={{ alignSelf: 'flex-start' }}>
                              <Text
                                style={[
                                  typography.caption2,
                                  {
                                    color: colors.accent,
                                    fontWeight: '700',
                                    fontVariant: ['tabular-nums'],
                                  },
                                ]}>
                                ▶ {blk.timeLabel}
                              </Text>
                            </Pressable>
                          ) : null}
                          <Text selectable style={[typography.footnote, { color: colors.text, lineHeight: 22 }]}>
                            {blk.body}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </Card>
                ) : (
                  <Card variant="soft" padding="lg">
                    <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
                      {transcriptSearch
                        ? '没有匹配该关键词的片段'
                        : '云端转写完成后，将自动提供「AI 润色版」与「原始转写」，点击任意时间戳即可跳播原声。'}
                    </Text>
                  </Card>
                )}
              </View>
            ) : null}

            {/* TAB 4: 课堂分析 (EduPi Original Real-Data Charts + School Standard Evaluation) */}
            {detailTab === 'analysis' ? (
              <ClassroomAnalyticsCharts
                analysis={detailCloud?.teaching_analysis}
                onJumpToTimeLabel={jumpToTimeLabel}
                onOpenStandards={() => setStandardsSheetOpen(true)}
                onRescoreWithStandards={
                  selectedMerged && (detailRawTranscript.length > 0 || selectedMerged.transcriptChars > 0)
                    ? () => triggerProcessForItem(selectedMerged, false)
                    : undefined
                }
                isRescoring={effectiveStatus === 'uploading' || effectiveStatus === 'processing'}
                activeStandardsCount={activeStandardsCount}
              />
            ) : null}
          </ScrollView>
        </View>
      ) : null}

      {/* Comprehensive Customizable Export & Share Sheet */}
      <Sheet visible={shareSheetOpen} onClose={() => setShareSheetOpen(false)} title="自定义导出与分享">
        <View style={{ gap: spacing.md, paddingBottom: spacing.lg }}>
          {/* 3 Quick Presets */}
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              快捷导出方案
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(
                [
                  { id: 'full', label: '完整教研版', preset: EXPORT_PRESET_FULL },
                  { id: 'compact', label: '精简复盘版', preset: EXPORT_PRESET_COMPACT },
                  { id: 'std', label: '仅校本标准', preset: EXPORT_PRESET_STANDARDS_ONLY },
                ] as const
              ).map((p) => {
                const isMatched = JSON.stringify(exportOptions) === JSON.stringify(p.preset);
                return (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setExportOptions({ ...p.preset });
                    }}
                    style={[
                      styles.exportPresetBtn,
                      {
                        backgroundColor: isMatched ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: isMatched ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: isMatched ? colors.accent : colors.text, fontWeight: '600' },
                      ]}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Module Toggles */}
          <View
            style={[
              styles.exportToggleBox,
              { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
            ]}>
            {(
              [
                { key: 'includeOverviewAndKp', label: '课程总览、核心知识点与流程脉络' },
                { key: 'includeStandards', label: '本校评价标准评估结果' },
                { key: 'includeStandardSubDetails', label: '  ↳ 包含各维度二级指标细节得分', sub: true },
                { key: 'includeMindMap', label: '思维图谱（矢量高清图）' },
                { key: 'includeTimeAndPta', label: '课堂时间脉络与 PTA 教学过程' },
                { key: 'includePyramidAndCurriculum', label: '学习投入留存、新课标与流程重构' },
                { key: 'includeQuestions', label: '课堂提问有效性清单与追问建议' },
                { key: 'includeInteractionModels', label: '弗兰德斯常模与 S-T / Rt-Ch 模式' },
                { key: 'includeSuggestions', label: '下节课互动优化建议' },
              ] as const
            ).map((row, idx) => {
              const disabledRow =
                'sub' in row && row.sub && !exportOptions.includeStandards;
              return (
                <View
                  key={row.key}
                  style={[
                    styles.exportToggleRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                    },
                    disabledRow && { opacity: 0.45 },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: colors.text, flex: 1, fontWeight: 'sub' in row ? '500' : '600' },
                    ]}>
                    {row.label}
                  </Text>
                  <Switch
                    value={Boolean(exportOptions[row.key])}
                    disabled={disabledRow}
                    onValueChange={(v) => {
                      triggerLightHaptic();
                      setExportOptions((prev) => ({ ...prev, [row.key]: v }));
                    }}
                    trackColor={{ false: colors.border, true: colors.accent }}
                  />
                </View>
              );
            })}
          </View>

          {/* 4-Way Transcript Export Mode */}
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              课堂逐字稿导出方式
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(
                [
                  { id: 'none', label: '不导出' },
                  { id: 'polished', label: 'AI 润色版' },
                  { id: 'raw', label: '原始转写' },
                  { id: 'both', label: '润色+原稿' },
                ] as { id: TranscriptExportMode; label: string }[]
              ).map((m) => {
                const active = exportOptions.transcriptMode === m.id;
                return (
                  <Pressable
                    key={m.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setExportOptions((prev) => ({ ...prev, transcriptMode: m.id }));
                    }}
                    style={[
                      styles.exportPresetBtn,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        { color: active ? '#FFFFFF' : colors.text, fontWeight: '700' },
                      ]}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Button
              title={exportingPdf ? '正在生成自定义报告 PDF…' : '导出自定义报告 PDF'}
              icon="doc.richtext"
              variant="accent"
              loading={exportingPdf}
              onPress={() => void handleExportPdfReport()}
              fullWidth
            />
            <Button
              title="按所选内容分享文字（微信 / 备忘录）"
              icon="square.and.arrow.up"
              variant="secondary"
              onPress={() => void handleShareTextSummary()}
              fullWidth
            />
            <Button
              title="按所选内容复制纯文本"
              icon="doc.on.doc"
              variant="secondary"
              onPress={() => {
                setShareSheetOpen(false);
                const txt = buildClassroomTextExport(buildExportInput());
                if (!txt) {
                  showToast('暂无可复制的导出内容', 'warning');
                  return;
                }
                void copyTextToClipboard(txt).then((ok) => {
                  if (ok) {
                    triggerSuccessHaptic();
                    showToast('已按所选模块复制文本', 'success');
                  }
                });
              }}
              fullWidth
            />
          </View>
        </View>
      </Sheet>

      {/* More Actions Sheet in Detail */}
      <Sheet visible={moreSheetOpen} onClose={() => setMoreSheetOpen(false)} title="录音管理">
        <View style={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
          <Button
            title="重命名课题"
            icon="pencil"
            variant="secondary"
            onPress={() => {
              setMoreSheetOpen(false);
              setRenameDraft(detailTitle);
              setRenameModalOpen(true);
            }}
            fullWidth
          />
          {selectedMerged && detailNeedsBackup ? (
            <Button
              title={`仅补传剩余 ${detailMissingSlices} 段音频到云端`}
              icon="icloud.and.arrow.up"
              variant="secondary"
              onPress={() => {
                setMoreSheetOpen(false);
                triggerProcessForItem(selectedMerged, false, true);
              }}
              fullWidth
            />
          ) : null}
          <Button
            title={
              activeStandardsCount > 0
                ? `校本课堂评价标准（已启用 ${activeStandardsCount} 项）`
                : '配置本校 / 集团课堂评价标准'
            }
            icon="sparkles"
            variant="secondary"
            onPress={() => {
              setMoreSheetOpen(false);
              setStandardsSheetOpen(true);
            }}
            fullWidth
          />
          {selectedMerged &&
          activeStandardsCount > 0 &&
          (detailRawTranscript.length > 0 || selectedMerged.transcriptChars > 0) ? (
            <Button
              title="按最新本校标准快速重评（免重转写，约15秒）"
              icon="wand.and.stars"
              variant="accent"
              onPress={() => {
                setMoreSheetOpen(false);
                triggerProcessForItem(selectedMerged, false);
              }}
              fullWidth
            />
          ) : null}
          {selectedMerged ? (
            <Button
              title="重新云端后台转写、润色与生成图谱"
              icon="arrow.clockwise"
              variant="secondary"
              onPress={() => {
                setMoreSheetOpen(false);
                triggerProcessForItem(selectedMerged, true);
              }}
              fullWidth
            />
          ) : null}
          <Button
            title="删除这条课堂录音"
            icon="trash"
            variant="destructive"
            onPress={handleDeleteSelected}
            fullWidth
          />
        </View>
      </Sheet>

      {/* Pre-Recording Quick Lesson Meta Modal */}
      <Modal
        visible={metaModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMetaModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.xl },
            ]}>
            <Text style={[typography.headline, { color: colors.text }]}>下一节录课信息（选填）</Text>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              不填也可以直接点开始录课，云端总结时会自动按上课内容提炼准确课题。
            </Text>
            <TextInput
              value={lessonTitle}
              onChangeText={setLessonTitle}
              placeholder="课题名（如：3.3 判断游戏的公平性）"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.modalInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
            <View style={styles.twoCol}>
              <TextInput
                value={className}
                onChangeText={setClassName}
                placeholder="班级"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.modalInput,
                  {
                    flex: 1,
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
              <TextInput
                value={subject}
                onChangeText={setSubject}
                placeholder="学科"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.modalInput,
                  {
                    flex: 1,
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Button title="保存" variant="accent" fullWidth onPress={() => setMetaModalOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title="立即开录"
                  variant="primary"
                  fullWidth
                  onPress={() => {
                    setMetaModalOpen(false);
                    void handleStartClass();
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* School / Group Classroom Evaluation Standards Sheet */}
      <ClassroomStandardsSheet
        visible={standardsSheetOpen}
        onClose={() => setStandardsSheetOpen(false)}
        workspaceId={workspaceId}
      />

      {/* Rename Modal */}
      <Modal
        visible={renameModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.xl },
            ]}>
            <Text style={[typography.headline, { color: colors.text }]}>重命名课堂录音</Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="输入新的课题名称"
              placeholderTextColor={colors.textDim}
              autoFocus
              style={[
                typography.body,
                styles.modalInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Button
                  title="取消"
                  variant="secondary"
                  fullWidth
                  onPress={() => setRenameModalOpen(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title="确认"
                  variant="accent"
                  fullWidth
                  disabled={!renameDraft.trim()}
                  onPress={() => void handleRenameSubmit()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Keep profile query active for adaptive dimension sync */}
      {profile ? null : null}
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
    minWidth: 68,
  },
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 4,
  },
  topRight: {
    minWidth: 68,
    alignItems: 'flex-end',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconHit: {
    padding: 4,
  },
  searchRow: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    minHeight: 36,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterScroll: {
    flexGrow: 0,
  },
  filterContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rescueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  groupHeader: {
    paddingLeft: 4,
    fontWeight: '600',
  },
  groupCard: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  rowIconBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  rowMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  emptyBox: {
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dockMetaBtn: {
    flex: 1,
    gap: 2,
  },
  recordPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 21,
  },
  recordInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
  },
  waveBox: {
    height: 74,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  waveBar: {
    width: 6,
    borderRadius: 3,
  },
  noticePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  stickyPlayer: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 9,
  },
  playerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    padding: 3,
  },
  scrubberWrap: {
    height: 30,
    justifyContent: 'center',
    position: 'relative',
  },
  scrubTooltip: {
    position: 'absolute',
    top: -22,
    width: 50,
    paddingVertical: 2,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  trackBg: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  trackFill: {
    height: '100%',
    borderRadius: 3,
  },
  sliceTick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    opacity: 0.7,
  },
  scrubThumb: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 3,
  },
  exportPresetBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  exportToggleBox: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  exportToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    gap: 10,
  },
  speedBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 46,
    alignItems: 'center',
  },
  segStrip: {
    flexDirection: 'row',
    gap: 6,
  },
  segPill: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  tabBar: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tsBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  subPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalInput: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stdTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  compactSyncStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  compactSyncBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  markerDockRow: {
    flexDirection: 'row',
    gap: 8,
  },
  markerDockBtn: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderWidth: 1,
  },
  markerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
