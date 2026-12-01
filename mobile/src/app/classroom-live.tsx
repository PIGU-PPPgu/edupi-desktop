// M50/M55/M56 Adaptive Classroom Live Copilot, Permanent Cloud Audio Archive & Multi-Slice Playback
// Core Guarantees:
//   1. 45-90 min locked-screen native iOS recording (.m4a 2-min safe slices in Documents/edupi-classroom-slices/).
//   2. Save-to-Cloud-FIRST pipeline: audio slices & transcript persist to WorkClaw Storage + edupi.classroom_recordings
//      BEFORE post-class LLM runs. Failed/timed-out reviews NEVER lose audio or drop back to blank setup!
//   3. Full merged Local + Cloud "课堂录音历史" library with multi-slice audio playback, 1-tap cloud backup,
//      and 1-tap re-transcribe / re-analyze on any historical or previously failed recording.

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
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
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
  type ClassroomNativeAcoustics,
  type LocalClassroomSessionRecord,
} from 'edupi-duplex-audio';
import {
  deleteClassroomRecording,
  fetchClassroomRecordingDetail,
  generateClassroomPostReview,
  requestClassroomLiveNudge,
  transcribeClassroomSlice,
  uploadClassroomAudioSlice,
  upsertClassroomRecording,
  type ClassroomAdaptiveDimension,
  type ClassroomLiveNudgeResponse,
  type ClassroomPostReviewResponse,
  type ClassroomRecordingDetail,
  type ClassroomRecordingListItem,
  type ClassroomSignalCard,
} from '@/api';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import {
  queryKeys,
  useClassroomProfileFeedbackMutation,
  useClassroomProfileQuery,
  useClassroomRecordingsQuery,
  useDashboardData,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  BreathingDot,
  Button,
  Card,
  IconButton,
  MarkdownText,
  Pill,
  SectionHeader,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerMediumHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import { readRecordingUriAsBase64 } from '@/utils/audioPlayback';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  enqueueOfflineOutbox,
  persistFileForOutbox,
  type ClassroomAcousticSummary,
  type ClassroomBoardSnap,
  type ClassroomStageSnapshot,
} from '@/utils/offlineOutbox';

type ScreenPhase = 'setup' | 'live' | 'reviewing' | 'review' | 'detail';

interface EditableStage {
  id: string;
  title: string;
  plannedMinutes: number;
  actualSeconds: number;
}

interface ChecklistPoint {
  id: string;
  text: string;
  covered: boolean;
}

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
  reviewStatus: 'local_only' | 'uploaded' | 'reviewed' | 'failed';
  narrativeSummary: string;
  reviewError: string | null;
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

function formatDateTimeShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function countPatternMatches(text: string, regex: RegExp): number {
  const m = text.match(regex);
  return m ? m.length : 0;
}

export default function ClassroomLiveScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const { todayTimetable } = useDashboardData();

  const profileQuery = useClassroomProfileQuery(true);
  const recordingsQuery = useClassroomRecordingsQuery(true);
  const feedbackMutation = useClassroomProfileFeedbackMutation();
  const profile = profileQuery.data;

  const defaultSlot = todayTimetable[0] ?? null;

  const [phase, setPhase] = useState<ScreenPhase>('setup');
  const [lessonTitle, setLessonTitle] = useState(
    defaultSlot?.subject ? `${defaultSlot.subject}常态课` : '本节课堂实录',
  );
  const [subject, setSubject] = useState(defaultSlot?.subject || '数学');
  const [className, setClassName] = useState(
    defaultSlot?.class_name || wslh.activeClassName || '当前班级',
  );
  const [editingMeta, setEditingMeta] = useState(false);

  // Zero rigid defaults: stages & checklist start EMPTY unless the teacher actively opts in!
  const [stages, setStages] = useState<EditableStage[]>([]);
  const [newStageTitle, setNewStageTitle] = useState('');
  const [checklist, setChecklist] = useState<ChecklistPoint[]>([]);
  const [newCheckText, setNewCheckText] = useState('');
  const [showOptionalPrefs, setShowOptionalPrefs] = useState(false);
  const [autoDeleteDays, setAutoDeleteDays] = useState<number>(30);

  // Live acoustic & transcript state (0-Token Swift vDSP + on-device zh-CN captions)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [stageElapsedSec, setStageElapsedSec] = useState(0);
  const [currentMetric, setCurrentMetric] = useState<ClassroomAcousticMetricsEvent | null>(null);
  const [waveHistory, setWaveHistory] = useState<
    { score: number; mode: ClassroomAcousticMetricsEvent['mode'] }[]
  >([]);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [onDeviceSpeechActive, setOnDeviceSpeechActive] = useState(false);
  const [boardSnaps, setBoardSnaps] = useState<ClassroomBoardSnap[]>([]);
  const [nudgeLoading, setNudgeLoading] = useState(false);
  const [latestNudge, setLatestNudge] = useState<ClassroomLiveNudgeResponse | null>(null);
  const [sliceCount, setSliceCount] = useState(0);
  const [interrupted, setInterrupted] = useState(false);
  const [recoveryCount, setRecoveryCount] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [localSessions, setLocalSessions] = useState<LocalClassroomSessionRecord[]>([]);
  const [reviewProgressText, setReviewProgressText] = useState('小派正在整理课堂录音与有效信号…');

  // Post-class adaptive review state
  const [reviewResult, setReviewResult] = useState<ClassroomPostReviewResponse | null>(null);
  const [lastCompletedSessionId, setLastCompletedSessionId] = useState<string | null>(null);
  const [handledProposalKeys, setHandledProposalKeys] = useState<
    Record<string, 'adopted' | 'dismissed'>
  >({});
  const [showFullMarkdown, setShowFullMarkdown] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Detail & Multi-Slice Audio Player state
  const [selectedSessionKey, setSelectedSessionKey] = useState<string | null>(null);
  const [detailCloud, setDetailCloud] = useState<ClassroomRecordingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailErrorNote, setDetailErrorNote] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupProgressText, setBackupProgressText] = useState('');
  const [showDetailTranscript, setShowDetailTranscript] = useState(false);
  const [showDetailMarkdown, setShowDetailMarkdown] = useState(false);

  // Player state
  const [activePlaySliceIdx, setActivePlaySliceIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playPosSec, setPlayPosSec] = useState(0);
  const [playDurSec, setPlayDurSec] = useState(120);
  const [playerLoading, setPlayerLoading] = useState(false);

  const playerRef = useRef<AudioPlayer | null>(null);
  const playerSubRef = useRef<{ remove: () => void } | null>(null);
  const loadedSliceKeyRef = useRef<string | null>(null);
  const playableSlicesRef = useRef<PlayableSlice[]>([]);
  const playSliceAtRef = useRef<(idx: number) => Promise<void>>(async () => {});

  // Refs for low-overhead aggregation across 45-90 minute lessons
  const sessionIdRef = useRef('cls-pending');
  const modeCountsRef = useRef({ teacher: 0, student: 0, discuss: 0, silence: 0 });
  const longestMonologueRef = useRef(0);
  const monologueStreakRef = useRef(0);
  const prevWaitTimeRef = useRef(false);
  const waitTimeTotalRef = useRef(0);
  const activeStageIdxRef = useRef(0);
  const stageElapsedRef = useRef(0);
  const timelineBinsRef = useRef<ClassroomAcousticSummary['timelineBins']>([]);
  const liveTranscriptRef = useRef('');
  const stagesRef = useRef<EditableStage[]>(stages);

  useEffect(() => {
    activeStageIdxRef.current = activeStageIdx;
  }, [activeStageIdx]);

  useEffect(() => {
    stagesRef.current = stages;
  }, [stages]);

  useEffect(() => {
    liveTranscriptRef.current = liveTranscript;
  }, [liveTranscript]);

  const stopAudioPlayer = useCallback(() => {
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

  // Sync authoritative native Swift classroom state + scan ALL local saved recordings (container-UUID safe!)
  const refreshLocalRecordings = useCallback(() => {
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
        setStatusNotice('系统音频被临时打断（来电/相机/通知），结束后将自动恢复续录');
      } else if (snap.recoveryCount > 0) {
        setStatusNotice(`后台稳态保护生效中 · 已自动续录 ${snap.recoveryCount} 次`);
      }
      setPhase((cur) => (cur === 'setup' ? 'live' : cur));
      return;
    }
    refreshLocalRecordings();
  }, [refreshLocalRecordings]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      syncFromNativeState();
    }, 0);
    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncFromNativeState();
      }
    });
    return () => {
      clearTimeout(initTimer);
      appSub.remove();
    };
  }, [syncFromNativeState]);

  // Merge Local Disk Recordings + Cloud edupi.classroom_recordings into ONE unified sorted history library
  const mergedRecordings = useMemo<MergedClassroomRecording[]>(() => {
    const byKey = new Map<string, MergedClassroomRecording>();
    const cloudList = recordingsQuery.data ?? [];

    for (const c of cloudList) {
      const sid = c.local_session_id || c.recording_id;
      const recMs = Date.parse(c.recorded_at || c.updated_at || '') || 0;
      const status: MergedClassroomRecording['reviewStatus'] =
        c.review_status === 'reviewed'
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
        narrativeSummary: c.narrative_summary || '',
        reviewError: c.review_error || null,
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
          narrativeSummary: '',
          reviewError: null,
          transcriptChars: (loc.transcript || '').length,
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      // Prioritize unbacked-up local recordings so a teacher's rescued class is ALWAYS immediately visible at top!
      if (a.needsCloudBackup !== b.needsCloudBackup) {
        return a.needsCloudBackup ? -1 : 1;
      }
      return b.recordedAtMs - a.recordedAtMs;
    });
  }, [localSessions, recordingsQuery.data]);

  const selectedMerged = useMemo(
    () =>
      selectedSessionKey
        ? (mergedRecordings.find((r) => r.key === selectedSessionKey) ?? null)
        : null,
    [mergedRecordings, selectedSessionKey],
  );

  // Build unified playable slice list (prefers instant local file:// URI, seamlessly falls back to cloud signed_url!)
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
    async (idx: number) => {
      const list = playableSlicesRef.current;
      const target = list[idx];
      if (!target || !target.uri) {
        showToast('该分段音频暂未就绪，请稍候刷新或重新同步', 'warning');
        return;
      }

      stopAudioPlayer();
      setActivePlaySliceIdx(idx);
      setPlayerLoading(true);
      setPlayPosSec(0);
      setPlayDurSec(120);

      try {
        await setIsAudioActiveAsync(true).catch(() => {});
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
          interruptionMode: 'doNotMix',
        });

        const player = createAudioPlayer(
          { uri: target.uri },
          { updateInterval: 250, keepAudioSessionActive: true },
        );
        player.volume = 1.0;
        player.muted = false;
        playerRef.current = player;
        loadedSliceKeyRef.current = `${idx}:${target.uri}`;

        playerSubRef.current = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
          if (typeof status.currentTime === 'number' && Number.isFinite(status.currentTime)) {
            setPlayPosSec(status.currentTime);
          }
          if (typeof status.duration === 'number' && status.duration > 0) {
            setPlayDurSec(status.duration);
          }
          setIsPlaying(Boolean(status.playing));
          if (status.isLoaded) {
            setPlayerLoading(false);
          }
          if (status.didJustFinish) {
            const nextIdx = idx + 1;
            if (nextIdx < playableSlicesRef.current.length && playableSlicesRef.current[nextIdx]?.uri) {
              void playSliceAtRef.current(nextIdx);
            } else {
              setIsPlaying(false);
              setPlayPosSec(0);
            }
          }
        });

        player.play();
        setIsPlaying(true);
        setPlayerLoading(false);
      } catch (err) {
        stopAudioPlayer();
        showToast(err instanceof Error ? err.message : '音频播放失败', 'error');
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
        playerRef.current.play();
        setIsPlaying(true);
      }
      return;
    }
    void playSliceAt(activePlaySliceIdx);
  }, [activePlaySliceIdx, isPlaying, playSliceAt, playableSlices]);

  const openRecordingDetail = useCallback(
    async (
      target: { localSessionId: string; recordingId?: string },
      options?: { errorNote?: string | null },
    ) => {
      stopAudioPlayer();
      setSelectedSessionKey(target.localSessionId);
      setDetailCloud(null);
      setDetailErrorNote(options?.errorNote ?? null);
      setActivePlaySliceIdx(0);
      setShowDetailTranscript(false);
      setShowDetailMarkdown(false);
      setPhase('detail');

      if (!workspaceId) return;
      setDetailLoading(true);
      try {
        const det = await fetchClassroomRecordingDetail(workspaceId, {
          recordingId: target.recordingId,
          localSessionId: target.localSessionId,
        });
        setDetailCloud(det);
      } catch {
        // Pure local-only recording (not yet uploaded to cloud) returns 404 — totally normal!
        setDetailCloud(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [stopAudioPlayer, workspaceId],
  );

  const fakeQuestionCount = useMemo(
    () => countPatternMatches(liveTranscript, /是不是|对吧|对不对|好不好|懂了吗|明白了吗/gu),
    [liveTranscript],
  );

  const matchChecklistWithSpeech = useCallback((spokenText: string) => {
    if (!spokenText) return;
    setChecklist((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((pt) => {
        if (pt.covered) return pt;
        const keywords = pt.text
          .replace(/[，。、；：（）()0-9]+/g, ' ')
          .split(/\s+/)
          .filter((k) => k.length >= 2);
        const hit = keywords.some((k) => spokenText.includes(k.slice(0, 3)));
        if (hit) {
          changed = true;
          return { ...pt, covered: true };
        }
        return pt;
      });
      return changed ? next : prev;
    });
  }, []);

  const currentStage = stages[activeStageIdx] ?? null;
  const totalPlannedMin = useMemo(
    () => stages.reduce((acc, s) => acc + s.plannedMinutes, 0) || 40,
    [stages],
  );

  const handleAdaptationAction = useCallback(
    (dim: ClassroomAdaptiveDimension, op: 'adopt' | 'dismiss' | 'remove') => {
      triggerLightHaptic();
      if (op === 'adopt' || op === 'dismiss') {
        setHandledProposalKeys((prev) => ({
          ...prev,
          [dim.key]: op === 'adopt' ? 'adopted' : 'dismissed',
        }));
      }
      void feedbackMutation
        .mutateAsync({
          op,
          dimensionKey: dim.key,
          label: dim.label,
          reason: dim.reason,
        })
        .then(() => {
          triggerSuccessHaptic();
          if (op === 'adopt') showToast(`已记住：后续复盘会重点留意「${dim.label}」`, 'success');
          else if (op === 'dismiss') showToast(`已忽略「${dim.label}」，后续不再打扰`, 'info');
          else showToast(`已移出「${dim.label}」`, 'info');
        })
        .catch(() => {
          showToast('更新偏好失败，请稍后重试', 'error');
        });
    },
    [feedbackMutation, showToast],
  );

  const triggerLowTokenNudge = useCallback(async () => {
    if (!workspaceId || nudgeLoading) return;
    const st = stages[activeStageIdxRef.current];
    const uncovered = checklist.filter((c) => !c.covered).map((c) => c.text);
    setNudgeLoading(true);
    try {
      const res = await requestClassroomLiveNudge(workspaceId, {
        lessonTitle: lessonTitle.trim() || '本节课堂',
        subject: subject.trim(),
        className: className.trim(),
        currentStage: st?.title || '自然讲授',
        remainingMin: st
          ? Math.max(0, Math.round((st.plannedMinutes * 60 - stageElapsedRef.current) / 60))
          : Math.max(0, Math.round((40 * 60 - elapsedSec) / 60)),
        uncoveredPoints: uncovered,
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
  }, [
    checklist,
    className,
    elapsedSec,
    fakeQuestionCount,
    lessonTitle,
    nudgeLoading,
    showToast,
    stages,
    subject,
    workspaceId,
  ]);

  // Subscribe to 1Hz native acoustic metrics + on-device captions + self-healing state events while live.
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

      if (stagesRef.current.length > 0) {
        stageElapsedRef.current += 1;
        setStageElapsedSec(stageElapsedRef.current);
        setStages((prev) =>
          prev.map((s, idx) =>
            idx === activeStageIdxRef.current ? { ...s, actualSeconds: s.actualSeconds + 1 } : s,
          ),
        );
      }

      if (ev.elapsedSec > 0 && ev.elapsedSec % 60 === 0) {
        timelineBinsRef.current.push({
          minute: Math.floor(ev.elapsedSec / 60),
          energyDb: ev.energyDb,
          participationScore: ev.participationScore,
          mode: ev.mode,
        });
      }

      if (ev.elapsedSec % 10 === 0) {
        const st = stagesRef.current[activeStageIdxRef.current];
        startOrUpdateAiLiveActivity({
          sessionId: sessionIdRef.current,
          activityKind: 'ai_task',
          status: 'running',
          taskTitle: `${className} · ${st?.title || lessonTitle}`,
          stepText: `${MODE_META[ev.mode].label} · 已录 ${formatClock(ev.elapsedSec)} · ${ev.sliceCount} 段`,
          runnerLabel: '息屏实录',
          progress: Math.min(0.98, ev.elapsedSec / Math.max(60, totalPlannedMin * 60)),
        });
      }
    });

    const transcriptSub = subscribeClassroomTranscript((ev) => {
      if (ev.text) {
        setLiveTranscript(ev.text);
        matchChecklistWithSpeech(ev.text);
      }
      if (ev.onDevice) setOnDeviceSpeechActive(true);
    });

    const stateSub = subscribeClassroomStateChange((ev) => {
      setInterrupted(Boolean(ev.interrupted));
      if (typeof ev.recoveryCount === 'number') setRecoveryCount(ev.recoveryCount);
      if (typeof ev.sliceCount === 'number') setSliceCount(ev.sliceCount);
      if (ev.event === 'interrupted') {
        setStatusNotice(ev.message || '系统音频被临时打断，结束后将自动继续录制');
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
  }, [className, lessonTitle, matchChecklistWithSpeech, phase, totalPlannedMin]);

  const handleStartClass = async () => {
    stopAudioPlayer();
    triggerMediumHaptic();
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      showToast('请开启麦克风权限后再开始课堂实录', 'warning');
      return;
    }
    sessionIdRef.current = `cls-${Date.now().toString(36)}`;
    modeCountsRef.current = { teacher: 0, student: 0, discuss: 0, silence: 0 };
    longestMonologueRef.current = 0;
    monologueStreakRef.current = 0;
    waitTimeTotalRef.current = 0;
    prevWaitTimeRef.current = false;
    stageElapsedRef.current = 0;
    timelineBinsRef.current = [];
    setElapsedSec(0);
    setActiveStageIdx(0);
    setStageElapsedSec(0);
    setWaveHistory([]);
    setLiveTranscript('');
    setBoardSnaps([]);
    setLatestNudge(null);
    setHandledProposalKeys({});
    setShowFullMarkdown(false);
    setSliceCount(1);
    setInterrupted(false);
    setRecoveryCount(0);
    setStatusNotice(null);
    setStages((prev) => prev.map((s) => ({ ...s, actualSeconds: 0 })));

    const res = await startClassroomLiveMonitor(sessionIdRef.current, true);
    if (!res.ok) {
      triggerErrorHaptic();
      showToast(res.error || '启动课堂录音引擎失败', 'error');
      return;
    }
    setClassroomLiveMetadata(
      lessonTitle.trim() || '本节课堂实录',
      subject.trim(),
      className.trim(),
    );
    setOnDeviceSpeechActive(Boolean(res.onDeviceSpeechSupported));
    setPhase('live');
    startOrUpdateAiLiveActivity({
      sessionId: sessionIdRef.current,
      activityKind: 'ai_task',
      status: 'running',
      taskTitle: `${className} · ${lessonTitle}`,
      stepText: '息屏稳态实录已启动，锁屏或切出页面也不会中断',
      runnerLabel: '息屏实录',
      progress: 0.05,
    });
    showToast('已开始课堂实录，直接锁屏放讲台即可（下课自动备份云端）', 'success');
  };

  const handleSilentBoardSnap = async () => {
    triggerLightHaptic();
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showToast('需要相机权限才能拍板书', 'warning');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.78,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        const durable = persistFileForOutbox(res.assets[0].uri, `board-${elapsedSec}s.jpg`);
        const snap: ClassroomBoardSnap = {
          id: `brd-${Date.now().toString(36)}`,
          timestampSec: elapsedSec,
          localUri: durable,
          note: currentStage ? `${currentStage.title}板书` : '课堂板书',
        };
        setBoardSnaps((prev) => [...prev, snap]);
        triggerSuccessHaptic();
        showToast(`已记录板书 [${formatClock(elapsedSec)}]`, 'success');
      }
    } catch {
      showToast('拍照取消或失败', 'warning');
    }
  };

  // Upload local audio slices to WorkClaw Storage & edupi.classroom_recordings (idempotent, batches of 2)
  const backupSlicesToCloud = useCallback(
    async (opts: {
      localSessionId: string;
      lessonTitle: string;
      subject: string;
      className: string;
      durationSec: number;
      sliceUris: string[];
      existingPathsByIndex?: Map<number, string>;
      rawTranscript?: string;
      acoustics?: Record<string, unknown>;
      recordedAtIso?: string;
      onProgress?: (text: string) => void;
    }): Promise<{
      recordingId?: string;
      pathsByIndex: Map<number, string>;
      uploadedCount: number;
      networkFailed: boolean;
    }> => {
      const pathsByIndex = new Map<number, string>(opts.existingPathsByIndex ?? []);
      if (!workspaceId) {
        return { pathsByIndex, uploadedCount: pathsByIndex.size, networkFailed: false };
      }

      const targetSlices = opts.sliceUris.slice(0, 45);
      const total = Math.max(targetSlices.length, pathsByIndex.size);
      let recordingId: string | undefined;
      let networkFailed = false;

      try {
        const upMeta = await upsertClassroomRecording(workspaceId, {
          localSessionId: opts.localSessionId,
          lessonTitle: opts.lessonTitle,
          subject: opts.subject,
          className: opts.className,
          durationSec: opts.durationSec,
          sliceCount: total,
          transcript: opts.rawTranscript,
          acoustics: opts.acoustics,
          recordedAt: opts.recordedAtIso,
        });
        recordingId = upMeta.recording?.recording_id;
        for (const p of upMeta.recording?.audio_storage_paths ?? []) {
          if (p?.index && p?.path && !pathsByIndex.has(p.index)) {
            pathsByIndex.set(p.index, p.path);
          }
        }
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          networkFailed = true;
        }
      }

      const missingIndices: number[] = [];
      for (let idx = 0; idx < targetSlices.length; idx += 1) {
        if (!pathsByIndex.has(idx + 1)) {
          missingIndices.push(idx);
        }
      }

      if (!networkFailed && missingIndices.length > 0) {
        let done = targetSlices.length - missingIndices.length;
        for (let i = 0; i < missingIndices.length; i += 2) {
          const batch = missingIndices.slice(i, i + 2);
          opts.onProgress?.(`正在将录音备份到云端（${done} / ${targetSlices.length} 段）…`);
          await Promise.all(
            batch.map(async (idx) => {
              try {
                const b64 = await readRecordingUriAsBase64(targetSlices[idx]);
                if (!b64 || b64.length < 200) return;
                const up = await uploadClassroomAudioSlice(workspaceId, {
                  localSessionId: opts.localSessionId,
                  sliceIndex: idx + 1,
                  totalSlices: targetSlices.length,
                  audioBase64: b64,
                  lessonTitle: opts.lessonTitle,
                  subject: opts.subject,
                  className: opts.className,
                  durationSec: opts.durationSec,
                });
                pathsByIndex.set(idx + 1, up.storage_path);
                if (!recordingId && up.recording_id) recordingId = up.recording_id;
              } catch (err) {
                if (isLikelyNetworkError(err)) {
                  networkFailed = true;
                }
              } finally {
                done += 1;
              }
            }),
          );
          if (networkFailed) break;
        }
      }

      return {
        recordingId,
        pathsByIndex,
        uploadedCount: pathsByIndex.size,
        networkFailed,
      };
    },
    [workspaceId],
  );

  // SAVE-TO-CLOUD-FIRST Review Pipeline:
  //   1. Persist metadata + upload all .m4a slices to WorkClaw Storage FIRST (audio is permanently safe!).
  //   2. Per-slice Cloud ASR (directly from cloud storage_path so zero duplicate upload, with retry!).
  //   3. Persist merged transcript to edupi.classroom_recordings BEFORE calling LLM.
  //   4. Generate adaptive review (timeoutMs = 110s) and link back to recording_id.
  //   5. On ANY error: NEVER delete local files, NEVER drop back to blank setup — open Detail screen so teacher
  //      can immediately listen back and retry 1-tap!
  const submitClassroomReviewPipeline = async (opts: {
    sessionId: string;
    recordingId?: string;
    title: string;
    subj: string;
    clsName: string;
    durationSec: number;
    recordedAtIso?: string;
    nativeAcoustics?: ClassroomNativeAcoustics;
    sliceUris: string[];
    existingCloudPaths?: { index: number; path: string }[];
    rawTranscript: string;
    stageSnapshots: ClassroomStageSnapshot[];
    forceCloudAsr?: boolean;
  }) => {
    if (!workspaceId) {
      setPhase('setup');
      return;
    }

    stopAudioPlayer();
    setPhase('reviewing');
    setReviewProgressText('正在将课堂录音备份到云端…');

    const counts = modeCountsRef.current;
    const totalTicks = Math.max(1, counts.teacher + counts.student + counts.discuss + counts.silence);
    let finalTranscript = opts.rawTranscript.trim();

    const buildAcoustics = (transcriptText: string): ClassroomAcousticSummary => {
      const mergedFakeQ = countPatternMatches(
        transcriptText,
        /是不是|对吧|对不对|好不好|懂了吗|明白了吗/gu,
      );
      const mergedRealQ = countPatternMatches(
        transcriptText,
        /为什么|怎么证明|依据是什么|反例|说一下理由|怎么判断|[？?]/gu,
      );
      return opts.nativeAcoustics
        ? {
            durationSec: Math.max(1, opts.nativeAcoustics.durationSec || opts.durationSec),
            teacherSpeakPct: opts.nativeAcoustics.teacherSpeakPct,
            studentTurnPct: opts.nativeAcoustics.studentTurnPct,
            choralOrDiscussPct: opts.nativeAcoustics.choralOrDiscussPct,
            silenceThinkPct: opts.nativeAcoustics.silenceThinkPct,
            waitTimeCount: opts.nativeAcoustics.waitTimeCount,
            longestTeacherMonologueSec: opts.nativeAcoustics.longestTeacherMonologueSec,
            fakeQuestionCount: mergedFakeQ,
            realQuestionCount: mergedRealQ,
            timelineBins: opts.nativeAcoustics.timelineBins ?? [],
          }
        : {
            durationSec: Math.max(1, opts.durationSec),
            teacherSpeakPct: Math.round((counts.teacher / totalTicks) * 100),
            studentTurnPct: Math.round((counts.student / totalTicks) * 100),
            choralOrDiscussPct: Math.round((counts.discuss / totalTicks) * 100),
            silenceThinkPct: Math.round((counts.silence / totalTicks) * 100),
            waitTimeCount: waitTimeTotalRef.current,
            longestTeacherMonologueSec: longestMonologueRef.current,
            fakeQuestionCount: mergedFakeQ,
            realQuestionCount: mergedRealQ,
            timelineBins: timelineBinsRef.current,
          };
    };

    const initialAcoustics = buildAcoustics(finalTranscript);

    // STAGE 1: Save metadata + audio slices to Cloud Storage FIRST!
    const existingMap = new Map<number, string>();
    for (const p of opts.existingCloudPaths ?? []) {
      if (p?.index && p?.path) existingMap.set(p.index, p.path);
    }

    const backupRes = await backupSlicesToCloud({
      localSessionId: opts.sessionId,
      lessonTitle: opts.title,
      subject: opts.subj,
      className: opts.clsName,
      durationSec: initialAcoustics.durationSec,
      sliceUris: opts.sliceUris,
      existingPathsByIndex: existingMap,
      rawTranscript: finalTranscript,
      acoustics: initialAcoustics as unknown as Record<string, unknown>,
      recordedAtIso: opts.recordedAtIso,
      onProgress: (txt) => setReviewProgressText(txt),
    });

    const activeRecordingId = opts.recordingId || backupRes.recordingId;
    const totalAvailableSlices = Math.max(opts.sliceUris.length, backupRes.pathsByIndex.size);

    // If totally offline before even backing up slices, enqueue outbox AND open detail (never lose audio!)
    if (backupRes.networkFailed && backupRes.uploadedCount === 0 && opts.sliceUris.length > 0) {
      const durableSlices = opts.sliceUris.map((u, i) =>
        persistFileForOutbox(u, `${opts.sessionId}-slice-${i + 1}.m4a`),
      );
      enqueueOfflineOutbox({
        workspaceId,
        kind: 'classroom_review_upload',
        label: `待补传课堂实录：《${opts.title}》(${formatClock(initialAcoustics.durationSec)})`,
        payload: {
          localSessionId: opts.sessionId,
          sessionTitle: opts.title,
          subject: opts.subj,
          className: opts.clsName,
          audioUris: durableSlices,
          liveTranscript: finalTranscript,
          checklistItems: checklist.map((c) => ({ text: c.text, covered: c.covered })),
          stages: opts.stageSnapshots,
          acoustics: initialAcoustics,
          boardSnaps,
          autoDeleteAudioDays: autoDeleteDays,
        },
      });
      refreshLocalRecordings();
      triggerSuccessHaptic();
      showToast('当前信号弱：完整录音已安全存本机，联网后自动备份与整理', 'info');
      void openRecordingDetail(
        { localSessionId: opts.sessionId, recordingId: activeRecordingId },
        { errorNote: '当前网络较弱，完整音频已安全保存在本机并加入自动补传队列；联网后也可点下方按钮立即重试。' },
      );
      return;
    }

    // STAGE 2: Per-slice Cloud ASR (uses cloud storage_path when already uploaded, else local base64)
    const durationMin = Math.max(1, initialAcoustics.durationSec / 60);
    const charsPerMin = finalTranscript.length / durationMin;
    const needsCloudCatchup =
      totalAvailableSlices > 0 &&
      (opts.forceCloudAsr ||
        finalTranscript.length < 40 ||
        (initialAcoustics.durationSec >= 180 && charsPerMin < 18));

    let sliceNetworkFailed = false;
    if (needsCloudCatchup) {
      const total = Math.min(45, totalAvailableSlices);
      const results: string[] = new Array(total).fill('');
      let completed = 0;

      for (let i = 0; i < total; i += 2) {
        const batchIndices = [i, ...(i + 1 < total ? [i + 1] : [])];
        setReviewProgressText(`正在云端高精度转写（${completed} / ${total} 段）…`);
        await Promise.all(
          batchIndices.map(async (idx) => {
            const sliceNum = idx + 1;
            const storagePath = backupRes.pathsByIndex.get(sliceNum);
            const runOnce = async () => {
              if (storagePath) {
                return transcribeClassroomSlice(workspaceId, {
                  storagePath,
                  sliceIndex: sliceNum,
                  totalSlices: total,
                });
              }
              const localUri = opts.sliceUris[idx];
              if (!localUri) return null;
              const b64 = await readRecordingUriAsBase64(localUri);
              if (!b64 || b64.length < 200) return null;
              return transcribeClassroomSlice(workspaceId, {
                audioBase64: b64,
                sliceIndex: sliceNum,
                totalSlices: total,
              });
            };

            try {
              let tr = await runOnce();
              if (!tr?.transcript?.trim()) {
                // Retry once for transient ASR hiccup
                tr = await runOnce();
              }
              if (tr?.transcript?.trim()) {
                const startMin = idx * 2;
                const tag = `[${String(startMin).padStart(2, '0')}:00]`;
                results[idx] = `${tag} ${tr.transcript.trim()}`;
              }
            } catch (err) {
              if (isLikelyNetworkError(err)) {
                sliceNetworkFailed = true;
              }
            } finally {
              completed += 1;
            }
          }),
        );
        if (sliceNetworkFailed) break;
      }

      const mergedCloud = results.filter(Boolean).join('\n').trim();
      if (mergedCloud.length > finalTranscript.length || (opts.forceCloudAsr && mergedCloud.length > 0)) {
        finalTranscript = mergedCloud;
        // Persist newly transcribed full text immediately BEFORE calling LLM!
        try {
          await upsertClassroomRecording(workspaceId, {
            localSessionId: opts.sessionId,
            lessonTitle: opts.title,
            subject: opts.subj,
            className: opts.clsName,
            durationSec: initialAcoustics.durationSec,
            sliceCount: totalAvailableSlices,
            transcript: finalTranscript,
            asrSource: 'cloud_slice_asr',
            acoustics: buildAcoustics(finalTranscript) as unknown as Record<string, unknown>,
            recordedAt: opts.recordedAtIso,
          });
        } catch {
          // non-fatal
        }
      }
    }

    const finalAcoustics = buildAcoustics(finalTranscript);

    // STAGE 3: Generate Post-Class Adaptive Review (timeoutMs: 110s)
    setReviewProgressText('录音与逐字稿已存云端，小派正在整理简洁课后观察…');

    try {
      const review = await generateClassroomPostReview(workspaceId, {
        recordingId: activeRecordingId,
        localSessionId: opts.sessionId,
        lessonTitle: opts.title,
        subject: opts.subj,
        className: opts.clsName,
        durationSec: finalAcoustics.durationSec,
        liveTranscript: finalTranscript,
        audioSlicesBase64: [],
        stages: opts.stageSnapshots,
        checklist: checklist.map((c) => ({ text: c.text, covered: c.covered })),
        acoustics: finalAcoustics as unknown as Record<string, unknown>,
        boardSnaps: boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
        autoDeleteAudioDays: autoDeleteDays,
      });

      setReviewResult(review);
      setLastCompletedSessionId(opts.sessionId);
      if (review.profile) {
        queryClient.setQueryData(queryKeys.classroomProfile(workspaceId), review.profile);
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.classroomProfile(workspaceId) });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.classroomRecordings(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(workspaceId) });
      refreshLocalRecordings();

      setPhase('review');
      triggerSuccessHaptic();
      showToast('录音已存云端，本节观察已整理完成', 'success');
    } catch (err) {
      // NEVER delete local audio & NEVER discard user to blank setup!
      void queryClient.invalidateQueries({ queryKey: queryKeys.classroomRecordings(workspaceId) });
      refreshLocalRecordings();
      triggerErrorHaptic();
      const errMsg = err instanceof Error ? err.message : '整理观察暂未完成';
      showToast('录音已安全保存，可随时回听或重新解析', 'warning');
      void openRecordingDetail(
        { localSessionId: opts.sessionId, recordingId: activeRecordingId },
        {
          errorNote: `本次课后解析未完成（${errMsg}）。完整录音已安全保存在${backupRes.uploadedCount > 0 ? '云端与本机' : '本机'}，你可以直接回听，或随时点击下方重新转写与解析。`,
        },
      );
    }
  };

  const handleFinishClassAndReview = async () => {
    Alert.alert('结束本节课堂实录？', '录音会先安全备份到云端，再由小派转写并整理简洁的课后观察。', [
      { text: '继续录制', style: 'cancel' },
      {
        text: '下课整理',
        style: 'default',
        onPress: () => {
          void (async () => {
            setPhase('reviewing');
            const stopRes = await stopClassroomLiveMonitor();
            endAiLiveActivity({
              sessionId: sessionIdRef.current,
              status: 'completed',
              taskTitle: `${lessonTitle} · 正在备份与整理`,
              stepText: '音频已封存 · 正在上传云端并转写',
              dismissAfterSeconds: 20,
            });

            const stageSnapshots: ClassroomStageSnapshot[] = stagesRef.current.map((s) => ({
              id: s.id,
              title: s.title,
              plannedMinutes: s.plannedMinutes,
              actualSeconds: s.actualSeconds,
            }));

            await submitClassroomReviewPipeline({
              sessionId: stopRes.sessionId || sessionIdRef.current,
              title: lessonTitle.trim() || '课堂实录',
              subj: subject.trim(),
              clsName: className.trim(),
              durationSec: Math.max(1, stopRes.elapsedSec || elapsedSec),
              recordedAtIso: new Date().toISOString(),
              nativeAcoustics: stopRes.acoustics,
              sliceUris: stopRes.sliceUris,
              rawTranscript: stopRes.finalTranscript || liveTranscriptRef.current || '',
              stageSnapshots,
            });
          })();
        },
      },
    ]);
  };

  const handleBackupOnlyInDetail = async () => {
    if (!selectedMerged || !workspaceId || backupBusy) return;
    if (selectedMerged.localSliceUris.length === 0) {
      showToast('当前设备没有待上传的本地切片', 'info');
      return;
    }
    triggerMediumHaptic();
    setBackupBusy(true);
    setBackupProgressText('正在准备上传到云端…');
    try {
      const existingMap = new Map<number, string>();
      for (const s of detailCloud?.audio_storage_paths ?? []) {
        if (s?.index && s?.path) existingMap.set(s.index, s.path);
      }
      const res = await backupSlicesToCloud({
        localSessionId: selectedMerged.localSessionId,
        lessonTitle: selectedMerged.lessonTitle,
        subject: selectedMerged.subject,
        className: selectedMerged.className,
        durationSec: selectedMerged.durationSec,
        sliceUris: selectedMerged.localSliceUris,
        existingPathsByIndex: existingMap,
        rawTranscript: detailCloud?.transcript || selectedMerged.localRecord?.transcript || '',
        acoustics:
          (selectedMerged.localRecord?.acoustics as unknown as Record<string, unknown>) ||
          detailCloud?.acoustics,
        recordedAtIso: new Date(selectedMerged.recordedAtMs || Date.now()).toISOString(),
        onProgress: (txt) => setBackupProgressText(txt),
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.classroomRecordings(workspaceId) });
      try {
        const fresh = await fetchClassroomRecordingDetail(workspaceId, {
          recordingId: res.recordingId || selectedMerged.recordingId,
          localSessionId: selectedMerged.localSessionId,
        });
        setDetailCloud(fresh);
      } catch {
        // non-fatal
      }
      if (res.networkFailed) {
        showToast(`已备份 ${res.uploadedCount} 段，网络波动后可继续点击补传`, 'warning');
      } else {
        triggerSuccessHaptic();
        showToast(`全部 ${res.uploadedCount} 段录音已永久保存到云端`, 'success');
      }
    } finally {
      setBackupBusy(false);
      setBackupProgressText('');
    }
  };

  const handleReparseRecording = (item: MergedClassroomRecording, cloudDetail?: ClassroomRecordingDetail | null) => {
    triggerMediumHaptic();
    setLessonTitle(item.lessonTitle || '课堂实录');
    if (item.subject) setSubject(item.subject);
    if (item.className) setClassName(item.className);
    const existingTranscript = cloudDetail?.transcript || item.localRecord?.transcript || '';
    const existingPaths = (cloudDetail?.audio_storage_paths ?? []).map((p) => ({
      index: p.index,
      path: p.path,
    }));
    void submitClassroomReviewPipeline({
      sessionId: item.localSessionId,
      recordingId: item.recordingId || cloudDetail?.recording_id,
      title: item.lessonTitle || '课堂实录',
      subj: item.subject || subject.trim(),
      clsName: item.className || className.trim(),
      durationSec: Math.max(1, item.durationSec),
      recordedAtIso: new Date(item.recordedAtMs || Date.now()).toISOString(),
      nativeAcoustics: item.localRecord?.acoustics,
      sliceUris: item.localSliceUris,
      existingCloudPaths: existingPaths,
      rawTranscript: existingTranscript,
      stageSnapshots: [],
      forceCloudAsr: existingTranscript.trim().length < 120 || item.reviewStatus !== 'reviewed',
    });
  };

  const handleDeleteSelectedRecording = () => {
    if (!selectedMerged) return;
    Alert.alert(
      '删除这条课堂录音？',
      '将同时清除云端备份与本机 audio 切片，删除后无法恢复。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              stopAudioPlayer();
              if (workspaceId && (selectedMerged.recordingId || selectedMerged.cloudRecord)) {
                try {
                  await deleteClassroomRecording(workspaceId, {
                    recordingId: selectedMerged.recordingId,
                    localSessionId: selectedMerged.localSessionId,
                  });
                } catch {
                  // still proceed with local cleanup if requested
                }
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
              setDetailCloud(null);
              setPhase('setup');
              showToast('已删除该条课堂录音', 'info');
            })();
          },
        },
      ],
    );
  };

  const stageLabel = profile?.stage_label || '初识观察期';
  const stageHint =
    profile?.stage_hint ||
    '不用提前填表，先自然录一节课；我先听懂你的上课风格，再慢慢浮现适合你的关注维度。';
  const recordedCount = Math.max(profile?.recorded_sessions_count ?? 0, mergedRecordings.length);

  const detailTranscript = (
    detailCloud?.transcript ||
    selectedMerged?.localRecord?.transcript ||
    ''
  ).trim();
  const detailNarrative = (
    detailCloud?.narrative_summary ||
    selectedMerged?.narrativeSummary ||
    ''
  ).trim();
  const detailMarkdown = (detailCloud?.review_markdown || '').trim();
  const detailObsidian = (detailCloud?.obsidian_markdown || detailMarkdown).trim();
  const detailSignalCards = detailCloud?.signal_cards ?? [];
  const activeSliceInfo = playableSlices[activePlaySliceIdx] ?? null;
  const detailCloudSliceCount = Math.max(
    selectedMerged?.cloudSliceCount ?? 0,
    detailCloud?.audio_storage_paths?.length ?? 0,
  );
  const detailNeedsBackup =
    Boolean(selectedMerged) &&
    (selectedMerged?.localSliceUris.length ?? 0) > detailCloudSliceCount;

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      {/* Clean Top Bar */}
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
                { text: '下课整理', onPress: () => void handleFinishClassAndReview() },
              ]);
              return;
            }
            if (phase === 'detail' || phase === 'review') {
              stopAudioPlayer();
              setPhase('setup');
              return;
            }
            router.back();
          }}
          style={styles.backBtn}>
          <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            {phase === 'detail' || phase === 'review' ? '历史列表' : '返回'}
          </Text>
        </Pressable>

        <View style={styles.titleWrap}>
          {phase === 'live' ? <BreathingDot size={8} color={colors.accent} /> : null}
          <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
            {phase === 'live'
              ? `实录中 · ${formatClock(elapsedSec)}`
              : phase === 'review'
                ? '本节课堂观察'
                : phase === 'detail'
                  ? '录音回听与详情'
                  : '课堂实录'}
          </Text>
        </View>

        <View style={styles.topRight}>
          {phase === 'live' ? (
            <Pill label={`${sliceCount} 段`} tone="neutral" />
          ) : phase === 'detail' ? (
            <Pill
              label={
                detailCloudSliceCount > 0
                  ? `云端 ${detailCloudSliceCount} 段`
                  : `本机 ${selectedMerged?.localSliceUris.length ?? 0} 段`
              }
              tone={detailCloudSliceCount > 0 ? 'success' : 'accent'}
            />
          ) : (
            <Pill
              label={recordedCount > 0 ? `共 ${recordedCount} 节` : '免填开录'}
              tone={recordedCount > 0 ? 'accent' : 'neutral'}
            />
          )}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        keyboardShouldPersistTaps="handled">
        {phase === 'setup' ? (
          <View style={{ gap: spacing.lg }}>
            {/* #1 Hero Focal Card: 1-Tap Natural Start */}
            <Card variant="elevated" padding="lg">
              <View style={{ gap: spacing.md }}>
                <View style={styles.liveStageHeader}>
                  <Pill label={stageLabel} tone="accent" />
                  <View style={{ flex: 1 }} />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setEditingMeta((v) => !v);
                    }}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      {editingMeta ? '完成' : '改课题'}
                    </Text>
                  </Pressable>
                </View>

                {editingMeta ? (
                  <View style={{ gap: spacing.xs }}>
                    <TextInput
                      value={lessonTitle}
                      onChangeText={setLessonTitle}
                      placeholder="本节课题（可选）"
                      placeholderTextColor={colors.textDim}
                      style={[
                        typography.headline,
                        styles.input,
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
                          styles.input,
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
                          styles.input,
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
                  </View>
                ) : (
                  <View style={{ gap: 4 }}>
                    <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                      {lessonTitle}
                    </Text>
                    <Text style={[typography.footnote, { color: colors.textMuted }]}>
                      {className} · {subject} · 本机分段保存 + 下课自动备份云端，随时回听
                    </Text>
                  </View>
                )}

                <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                  {stageHint}
                </Text>

                <Button
                  title="开始录这节课"
                  icon="waveform.path.ecg"
                  variant="accent"
                  onPress={() => void handleStartClass()}
                  fullWidth
                  size="lg"
                />
              </View>
            </Card>

            {/* #2 Unified Local + Cloud Recording History Library (Rescues ALL local slices + shows Cloud Archive!) */}
            <View style={{ gap: spacing.xs }}>
              <View style={styles.liveStageHeader}>
                <View style={{ flex: 1 }}>
                  <SectionHeader
                    title={
                      mergedRecordings.length > 0
                        ? `课堂录音历史（${mergedRecordings.length} 节）`
                        : '课堂录音历史'
                    }
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    triggerLightHaptic();
                    refreshLocalRecordings();
                    void recordingsQuery.refetch();
                  }}
                  style={styles.refreshBtn}>
                  <SymbolIcon name="arrow.clockwise" size={13} color={colors.textMuted} />
                  <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                    刷新
                  </Text>
                </Pressable>
              </View>

              {mergedRecordings.length > 0 ? (
                <View style={{ gap: spacing.sm }}>
                  {mergedRecordings.map((item) => {
                    const pillMeta: { label: string; tone: 'accent' | 'success' | 'warning' | 'neutral' } =
                      item.isUnfinishedLocal
                        ? { label: '本机未结束 · 已找回', tone: 'warning' }
                        : item.needsCloudBackup && !item.cloudRecord
                          ? { label: '已存本机 · 待备份云端', tone: 'accent' }
                          : item.reviewStatus === 'reviewed'
                            ? { label: '云端已存 · 已生成观察', tone: 'success' }
                            : item.reviewStatus === 'failed'
                              ? { label: '音频已存 · 待重新解析', tone: 'warning' }
                              : { label: '云端已存 · 待生成观察', tone: 'accent' };

                    const metaBits = [
                      formatDateTimeShort(item.recordedAtMs),
                      formatClock(item.durationSec),
                      `${item.totalSliceCount} 段`,
                      formatBytesMb(item.localBytes),
                    ].filter(Boolean);

                    return (
                      <Card
                        key={item.key}
                        variant={item.needsCloudBackup ? 'tinted' : 'surface'}
                        padding="md">
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            void openRecordingDetail({
                              localSessionId: item.localSessionId,
                              recordingId: item.recordingId,
                            });
                          }}
                          style={{ gap: 8 }}>
                          <View style={styles.liveStageHeader}>
                            <SymbolIcon
                              name={item.cloudSliceCount > 0 ? 'icloud.fill' : 'waveform'}
                              size={15}
                              color={item.needsCloudBackup ? colors.accent : colors.textMuted}
                            />
                            <Text
                              numberOfLines={1}
                              style={[typography.headline, { color: colors.text, flex: 1 }]}>
                              {item.lessonTitle}
                            </Text>
                            <SymbolIcon name="chevron.right" size={13} color={colors.textDim} />
                          </View>

                          <View style={styles.liveStageHeader}>
                            <Pill label={pillMeta.label} tone={pillMeta.tone} size="sm" />
                            <Text
                              numberOfLines={1}
                              style={[
                                typography.caption2,
                                { color: colors.textMuted, flex: 1, fontVariant: ['tabular-nums'] },
                              ]}>
                              {metaBits.join(' · ')}
                            </Text>
                          </View>

                          <Text
                            numberOfLines={2}
                            style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                            {item.narrativeSummary
                              ? item.narrativeSummary
                              : item.needsCloudBackup
                                ? '完整录音片段已安全保存在本机，点击可分段回听、永久备份到云端或重新转写解析。'
                                : '云端原声已保留，点击即可分段回听原声、查看逐字稿或重新生成观察。'}
                          </Text>

                          {item.needsCloudBackup || item.reviewStatus !== 'reviewed' ? (
                            <View style={styles.twoCol}>
                              <View style={{ flex: 1 }}>
                                <Button
                                  title="回听录音"
                                  icon="play.fill"
                                  size="sm"
                                  variant="secondary"
                                  fullWidth
                                  onPress={() =>
                                    void openRecordingDetail({
                                      localSessionId: item.localSessionId,
                                      recordingId: item.recordingId,
                                    })
                                  }
                                />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Button
                                  title={item.needsCloudBackup ? '备份云端并解析' : '重新转写解析'}
                                  icon="icloud.and.arrow.up"
                                  size="sm"
                                  variant="primary"
                                  fullWidth
                                  onPress={() => handleReparseRecording(item)}
                                />
                              </View>
                            </View>
                          ) : null}
                        </Pressable>
                      </Card>
                    );
                  })}
                </View>
              ) : recordingsQuery.isLoading ? (
                <Card variant="soft" padding="md">
                  <View style={styles.checkRow}>
                    <ActivityIndicator size="small" color={colors.accent} />
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      正在同步云端课堂录音历史…
                    </Text>
                  </View>
                </Card>
              ) : (
                <Card variant="soft" padding="md">
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    录完第一堂课后，原声切片、逐字稿和课后观察都会自动保存在云端与本机，随时回来回听或重解析。
                  </Text>
                </Card>
              )}
            </View>

            {/* AI-Proposed Emerging Dimensions */}
            {(profile?.proposed_dimensions?.length ?? 0) > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="AI 从近期课堂中发现的可选关注点" />
                <View style={{ gap: spacing.sm }}>
                  {profile!.proposed_dimensions.map((dim) => (
                    <Card key={dim.key} variant="surface" padding="md">
                      <View style={{ gap: 10 }}>
                        <View style={{ gap: 3 }}>
                          <Text style={[typography.headline, { color: colors.text }]}>{dim.label}</Text>
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>
                            {dim.reason}
                          </Text>
                        </View>
                        <View style={styles.twoCol}>
                          <View style={{ flex: 1 }}>
                            <Button
                              title="以后帮我留意"
                              size="sm"
                              variant="primary"
                              fullWidth
                              onPress={() => handleAdaptationAction(dim, 'adopt')}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Button
                              title="不需要"
                              size="sm"
                              variant="secondary"
                              fullWidth
                              onPress={() => handleAdaptationAction(dim, 'dismiss')}
                            />
                          </View>
                        </View>
                      </View>
                    </Card>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Teacher-Adopted Personal Focus Dimensions */}
            {(profile?.adopted_dimensions?.length ?? 0) > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="已为你适配的专属观察维度" />
                <View style={styles.chipWrap}>
                  {profile!.adopted_dimensions.map((dim) => (
                    <Pressable
                      key={dim.key}
                      accessibilityRole="button"
                      onPress={() => handleAdaptationAction(dim, 'remove')}
                      style={[
                        styles.dimChip,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accentBorder,
                          borderRadius: radii.pill,
                        },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                        {dim.label}
                      </Text>
                      <SymbolIcon name="xmark" size={10} color={colors.accent} />
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Optional Collapsed Drawer (Stages / Checklist / Privacy) */}
            <Card variant="soft" padding="md">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setShowOptionalPrefs((v) => !v);
                }}
                style={styles.toggleRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    按需自定义本节环节与要点
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {stages.length > 0 || checklist.length > 0
                      ? `已自定 ${stages.length} 个环节 · ${checklist.length} 条要点 · 本机缓存 ${autoDeleteDays} 天`
                      : `默认免填开录 · 云端永久保存，本机缓存 ${autoDeleteDays} 天`}
                  </Text>
                </View>
                <SymbolIcon
                  name={showOptionalPrefs ? 'chevron.up' : 'chevron.down'}
                  size={13}
                  color={colors.textDim}
                />
              </Pressable>

              {showOptionalPrefs ? (
                <View style={{ gap: spacing.md, paddingTop: spacing.md }}>
                  <View style={{ gap: 8 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      本节自定义环节（选填）
                    </Text>
                    {stages.map((st, idx) => (
                      <View
                        key={st.id}
                        style={[styles.stageRow, { borderBottomColor: colors.separator }]}>
                        <Text style={[typography.caption1, { color: colors.textDim, width: 18 }]}>
                          {idx + 1}.
                        </Text>
                        <Text
                          style={[typography.footnote, { flex: 1, color: colors.text, fontWeight: '600' }]}>
                          {st.title}（{st.plannedMinutes}分）
                        </Text>
                        <IconButton
                          icon="trash"
                          size={28}
                          variant="ghost"
                          accessibilityLabel="移除环节"
                          onPress={() => setStages((prev) => prev.filter((x) => x.id !== st.id))}
                        />
                      </View>
                    ))}
                    <View style={styles.addRow}>
                      <TextInput
                        value={newStageTitle}
                        onChangeText={setNewStageTitle}
                        placeholder="添加环节（如：例题精讲）"
                        placeholderTextColor={colors.textDim}
                        style={[
                          typography.footnote,
                          styles.input,
                          {
                            flex: 1,
                            color: colors.text,
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.md,
                          },
                        ]}
                      />
                      <Button
                        title="添加"
                        size="sm"
                        variant="secondary"
                        disabled={!newStageTitle.trim()}
                        onPress={() => {
                          setStages((prev) => [
                            ...prev,
                            {
                              id: `st-${Date.now()}`,
                              title: newStageTitle.trim(),
                              plannedMinutes: 10,
                              actualSeconds: 0,
                            },
                          ]);
                          setNewStageTitle('');
                        }}
                      />
                    </View>
                  </View>

                  <View style={{ gap: 8 }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      本节特别想留意的要点（选填）
                    </Text>
                    {checklist.map((pt) => (
                      <View key={pt.id} style={styles.checkRow}>
                        <SymbolIcon name="circle" size={12} color={colors.textDim} />
                        <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                          {pt.text}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={8}
                          onPress={() => setChecklist((prev) => prev.filter((x) => x.id !== pt.id))}>
                          <SymbolIcon name="xmark" size={12} color={colors.textDim} />
                        </Pressable>
                      </View>
                    ))}
                    <View style={styles.addRow}>
                      <TextInput
                        value={newCheckText}
                        onChangeText={setNewCheckText}
                        placeholder="添加要防漏讲的一句话…"
                        placeholderTextColor={colors.textDim}
                        style={[
                          typography.footnote,
                          styles.input,
                          {
                            flex: 1,
                            color: colors.text,
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.md,
                          },
                        ]}
                      />
                      <Button
                        title="加入"
                        size="sm"
                        variant="secondary"
                        disabled={!newCheckText.trim()}
                        onPress={() => {
                          setChecklist((prev) => [
                            ...prev,
                            { id: `ck-${Date.now()}`, text: newCheckText.trim(), covered: false },
                          ]);
                          setNewCheckText('');
                        }}
                      />
                    </View>
                  </View>

                  <View style={styles.toggleRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        本机缓存保留周期
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        云端已独立保存，本机仅作为离线极速回听缓存
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setAutoDeleteDays((d) => (d === 7 ? 30 : d === 30 ? 90 : 7));
                      }}>
                      <Pill label={`${autoDeleteDays}天缓存`} tone="neutral" />
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </Card>
          </View>
        ) : phase === 'live' ? (
          <View style={{ gap: spacing.md }}>
            {/* Calm Podium Waveform Card */}
            <Card variant="elevated" padding="lg">
              <View style={{ gap: spacing.md }}>
                <View style={styles.liveStageHeader}>
                  <Pill
                    label={MODE_META[currentMetric?.mode ?? 'silence'].label}
                    tone={
                      currentMetric?.mode === 'student' || currentMetric?.mode === 'discuss'
                        ? 'accent'
                        : 'neutral'
                    }
                    pulseDot
                  />
                  <View style={{ flex: 1 }} />
                  <Text
                    style={[
                      typography.title2,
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
                      ? '本机离线字幕就绪，下课后先备份云端再整理观察。'
                      : '每 2 分钟 16kHz 稳态分段落盘，下课自动备份到云端。'}
                </Text>

                {interrupted || statusNotice ? (
                  <View
                    style={[
                      styles.checkRow,
                      {
                        backgroundColor: interrupted ? colors.warningSoft : colors.surfaceSoft,
                        borderRadius: radii.sm,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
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
                          ? '音频被临时打断，结束后自动恢复续录'
                          : `稳态保活中 · 已自动续录 ${recoveryCount} 次`)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Card>

            {currentStage ? (
              <Card>
                <View style={{ gap: 10 }}>
                  <View style={styles.liveStageHeader}>
                    <Pill label={`环节 ${activeStageIdx + 1}/${stages.length}`} tone="accent" />
                    <Text
                      numberOfLines={1}
                      style={[typography.headline, { color: colors.text, flex: 1 }]}>
                      {currentStage.title}
                    </Text>
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                      ]}>
                      {formatClock(stageElapsedSec)} / {currentStage.plannedMinutes}分
                    </Text>
                  </View>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="上一环节"
                        size="sm"
                        variant="secondary"
                        disabled={activeStageIdx <= 0}
                        onPress={() => {
                          triggerLightHaptic();
                          setActiveStageIdx((i) => Math.max(0, i - 1));
                          stageElapsedRef.current = 0;
                          setStageElapsedSec(0);
                        }}
                        fullWidth
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="下一环节"
                        size="sm"
                        disabled={activeStageIdx >= stages.length - 1}
                        onPress={() => {
                          triggerLightHaptic();
                          setActiveStageIdx((i) => Math.min(stages.length - 1, i + 1));
                          stageElapsedRef.current = 0;
                          setStageElapsedSec(0);
                        }}
                        fullWidth
                      />
                    </View>
                  </View>
                </View>
              </Card>
            ) : null}

            {checklist.length > 0 ? (
              <Card>
                <View style={{ gap: 8 }}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                    本节关注要点（{checklist.filter((c) => c.covered).length}/{checklist.length}）
                  </Text>
                  {checklist.map((pt) => (
                    <Pressable
                      key={pt.id}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setChecklist((prev) =>
                          prev.map((x) => (x.id === pt.id ? { ...x, covered: !x.covered } : x)),
                        );
                      }}
                      style={styles.checkRow}>
                      <SymbolIcon
                        name={pt.covered ? 'checkmark.circle.fill' : 'circle'}
                        size={16}
                        color={pt.covered ? colors.success : colors.textDim}
                      />
                      <Text
                        style={[
                          typography.footnote,
                          {
                            color: pt.covered ? colors.textMuted : colors.text,
                            textDecorationLine: pt.covered ? 'line-through' : 'none',
                            flex: 1,
                          },
                        ]}>
                        {pt.text}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </Card>
            ) : null}

            {latestNudge ? (
              <Card variant="tinted">
                <View style={{ gap: 4 }}>
                  <View style={styles.liveStageHeader}>
                    <SymbolIcon name="lightbulb" size={14} color={colors.accent} />
                    <Text
                      style={[typography.subheadline, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
                      {latestNudge.nudge}
                    </Text>
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setLatestNudge(null)}>
                      <SymbolIcon name="xmark" size={12} color={colors.textDim} />
                    </Pressable>
                  </View>
                  {latestNudge.detail ? (
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      {latestNudge.detail}
                    </Text>
                  ) : null}
                </View>
              </Card>
            ) : null}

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
              title="下课 · 备份云端并整理观察"
              icon="stop.circle.fill"
              onPress={() => void handleFinishClassAndReview()}
              fullWidth
              size="lg"
            />
          </View>
        ) : phase === 'reviewing' ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[typography.headline, { color: colors.text, marginTop: 14, textAlign: 'center' }]}>
              {reviewProgressText}
            </Text>
            <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center', lineHeight: 19 }]}>
              音频切片会优先永久存入云端，即使中途网络波动或解析超时，录音也绝对不会丢失。
            </Text>
          </View>
        ) : phase === 'detail' && selectedMerged ? (
          <View style={{ gap: spacing.md }}>
            {/* Failure / Recovery Safety Banner (shown when review failed or needs backup) */}
            {detailErrorNote ? (
              <Card variant="tinted" padding="md">
                <View style={{ gap: 6 }}>
                  <View style={styles.liveStageHeader}>
                    <SymbolIcon name="exclamationmark.triangle.fill" size={15} color={colors.warning} />
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                      录音已安全保留，未丢失
                    </Text>
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    {detailErrorNote}
                  </Text>
                </View>
              </Card>
            ) : null}

            {/* Card 1: Lesson Summary + Multi-Slice Audio Player */}
            <Card variant="elevated" padding="lg">
              <View style={{ gap: spacing.md }}>
                <View style={{ gap: 4 }}>
                  <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                    {selectedMerged.lessonTitle}
                  </Text>
                  <Text
                    style={[
                      typography.caption1,
                      { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                    ]}>
                    {[
                      selectedMerged.className,
                      selectedMerged.subject,
                      formatDateTimeShort(selectedMerged.recordedAtMs),
                      `时长 ${formatClock(selectedMerged.durationSec)}`,
                      `${playableSlices.length || selectedMerged.totalSliceCount} 段`,
                      formatBytesMb(selectedMerged.localBytes),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>

                {/* Playback Controls */}
                <View
                  style={[
                    styles.playerBox,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <View style={styles.liveStageHeader}>
                    <Pill
                      label={
                        activeSliceInfo
                          ? `第 ${activeSliceInfo.index} / ${playableSlices.length} 段 · ${activeSliceInfo.label}`
                          : '准备就绪'
                      }
                      tone="accent"
                      size="sm"
                    />
                    <View style={{ flex: 1 }} />
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                      ]}>
                      {formatClock(playPosSec)} / {formatClock(playDurSec)}
                    </Text>
                  </View>

                  <View style={styles.playerBtnRow}>
                    <IconButton
                      icon="backward.end.fill"
                      size={40}
                      variant="surface"
                      accessibilityLabel="上一段"
                      disabled={activePlaySliceIdx <= 0}
                      onPress={() => void playSliceAt(Math.max(0, activePlaySliceIdx - 1))}
                    />
                    <Pressable
                      accessibilityRole="button"
                      disabled={playableSlices.length === 0 || playerLoading}
                      onPress={handleTogglePlayPause}
                      style={[
                        styles.playMainBtn,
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
                          size={22}
                          color="#FFFFFF"
                        />
                      )}
                    </Pressable>
                    <IconButton
                      icon="forward.end.fill"
                      size={40}
                      variant="surface"
                      accessibilityLabel="下一段"
                      disabled={activePlaySliceIdx >= playableSlices.length - 1}
                      onPress={() =>
                        void playSliceAt(Math.min(playableSlices.length - 1, activePlaySliceIdx + 1))
                      }
                    />
                  </View>

                  {/* Timestamp Slice Jump Bar (2-min segments — jump straight to any minute of a 36–90 min class!) */}
                  {playableSlices.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.sliceChipRow}>
                      {playableSlices.map((sl, idx) => {
                        const active = idx === activePlaySliceIdx;
                        return (
                          <Pressable
                            key={sl.index}
                            accessibilityRole="button"
                            onPress={() => {
                              triggerLightHaptic();
                              void playSliceAt(idx);
                            }}
                            style={[
                              styles.sliceChip,
                              {
                                backgroundColor: active ? colors.accent : colors.surface,
                                borderColor: active ? colors.accent : colors.border,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption2,
                                {
                                  color: active ? '#FFFFFF' : colors.text,
                                  fontWeight: active ? '700' : '500',
                                  fontVariant: ['tabular-nums'],
                                },
                              ]}>
                              {sl.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  ) : detailLoading ? (
                    <Text style={[typography.caption2, { color: colors.textDim, textAlign: 'center' }]}>
                      正在加载云端播放链接…
                    </Text>
                  ) : (
                    <Text style={[typography.caption2, { color: colors.textDim, textAlign: 'center' }]}>
                      暂无可播放音频切片
                    </Text>
                  )}

                  {activeSliceInfo ? (
                    <Text style={[typography.caption2, { color: colors.textDim, textAlign: 'center' }]}>
                      {activeSliceInfo.sourceKind === 'local'
                        ? '本机极速播放 · 播完当前 2 分钟分段自动连播下一段'
                        : activeSliceInfo.sourceKind === 'cloud'
                          ? '云端流式回听 · 播完当前分段自动连播下一段'
                          : '该分段暂未上传到云端'}
                    </Text>
                  ) : null}
                </View>

                {/* Cloud Backup + Re-Transcribe / Re-Analyze Controls */}
                {detailNeedsBackup ? (
                  <Button
                    title={
                      backupBusy
                        ? backupProgressText || '正在备份到云端…'
                        : `一键备份全部 ${selectedMerged.localSliceUris.length} 段原声到云端`
                    }
                    icon="icloud.and.arrow.up"
                    variant="secondary"
                    loading={backupBusy}
                    onPress={() => void handleBackupOnlyInDetail()}
                    fullWidth
                  />
                ) : null}

                <Button
                  title={
                    detailNarrative || detailMarkdown
                      ? '重新云端转写并更新课后观察'
                      : '云端高精度转写并生成课后观察'
                  }
                  icon="waveform.path.ecg"
                  variant="accent"
                  disabled={backupBusy}
                  onPress={() => handleReparseRecording(selectedMerged, detailCloud)}
                  fullWidth
                  size="lg"
                />
              </View>
            </Card>

            {/* Card 2: Saved 课后观察 */}
            {detailNarrative || detailMarkdown ? (
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="已保存的课后观察" />
                {detailNarrative ? (
                  <Card variant="surface" padding="md">
                    <Text style={[typography.body, { color: colors.text, lineHeight: 23 }]}>
                      {detailNarrative}
                    </Text>
                  </Card>
                ) : null}

                {detailSignalCards.map((card, idx) => {
                  const meta = SIGNAL_KIND_META[card.kind] || SIGNAL_KIND_META.highlight;
                  return (
                    <Card key={`${card.kind}-${idx}`} variant="surface" padding="md">
                      <View style={{ gap: 6 }}>
                        <View style={styles.liveStageHeader}>
                          <SymbolIcon name={meta.icon} size={14} color={colors.accent} />
                          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                            {meta.label}
                          </Text>
                        </View>
                        <Text style={[typography.headline, { color: colors.text }]}>{card.title}</Text>
                        <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                          {card.body}
                        </Text>
                        {card.evidence ? (
                          <Text style={[typography.caption2, { color: colors.textDim }]}>
                            依据：{card.evidence}
                          </Text>
                        ) : null}
                      </View>
                    </Card>
                  );
                })}

                {detailMarkdown ? (
                  <Card variant="soft" padding="md">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setShowDetailMarkdown((v) => !v);
                      }}
                      style={styles.toggleRow}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                        {showDetailMarkdown ? '收起完整文字观察' : '展开完整文字观察'}
                      </Text>
                      <SymbolIcon
                        name={showDetailMarkdown ? 'chevron.up' : 'chevron.down'}
                        size={13}
                        color={colors.textDim}
                      />
                    </Pressable>
                    {showDetailMarkdown ? (
                      <View style={{ paddingTop: spacing.sm }}>
                        <MarkdownText content={detailMarkdown} />
                      </View>
                    ) : null}
                  </Card>
                ) : null}

                {detailMarkdown ? (
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="复制观察笔记"
                        icon="doc.on.doc"
                        variant="secondary"
                        fullWidth
                        onPress={() => {
                          void copyTextToClipboard(detailObsidian).then((ok) => {
                            if (ok) {
                              triggerSuccessHaptic();
                              showToast('已复制课后观察笔记', 'success');
                            }
                          });
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        title={exportingPdf ? '生成中…' : '导出 PDF'}
                        icon="square.and.arrow.up"
                        variant="secondary"
                        loading={exportingPdf}
                        fullWidth
                        onPress={() => {
                          if (exportingPdf) return;
                          setExportingPdf(true);
                          void exportArtifactPdfAndShare({
                            title: `课堂观察：${selectedMerged.lessonTitle}`,
                            markdown: detailMarkdown,
                          })
                            .then(() => triggerSuccessHaptic())
                            .catch(() => void Share.share({ message: detailObsidian }))
                            .finally(() => setExportingPdf(false));
                        }}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Card 3: Saved 完整逐字稿 */}
            <Card variant="soft" padding="md">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setShowDetailTranscript((v) => !v);
                }}
                style={styles.toggleRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    课堂完整逐字稿
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {detailTranscript.length > 0
                      ? `已转写 ${detailTranscript.length} 字 · 点击展开查看或复制`
                      : '尚未完成云端逐字稿转写，点上方按钮即可一键转写'}
                  </Text>
                </View>
                <SymbolIcon
                  name={showDetailTranscript ? 'chevron.up' : 'chevron.down'}
                  size={13}
                  color={colors.textDim}
                />
              </Pressable>

              {showDetailTranscript && detailTranscript.length > 0 ? (
                <View style={{ gap: spacing.sm, paddingTop: spacing.sm }}>
                  <Text
                    selectable
                    style={[typography.footnote, { color: colors.text, lineHeight: 22 }]}>
                    {detailTranscript}
                  </Text>
                  <Button
                    title="复制完整逐字稿"
                    icon="doc.on.doc"
                    size="sm"
                    variant="secondary"
                    fullWidth
                    onPress={() => {
                      void copyTextToClipboard(detailTranscript).then((ok) => {
                        if (ok) {
                          triggerSuccessHaptic();
                          showToast('已复制完整课堂逐字稿', 'success');
                        }
                      });
                    }}
                  />
                </View>
              ) : null}
            </Card>

            {/* Danger Delete Button */}
            <Button
              title="删除这条课堂录音"
              icon="trash"
              variant="secondary"
              onPress={handleDeleteSelectedRecording}
              fullWidth
            />
          </View>
        ) : reviewResult ? (
          <View style={{ gap: spacing.md }}>
            {/* 1. Warm Colleague-Style Narrative Takeaway */}
            <Card variant="elevated" padding="lg">
              <View style={{ gap: 8 }}>
                <View style={styles.liveStageHeader}>
                  <Pill label={reviewResult.profile?.stage_label || stageLabel} tone="accent" />
                  <Pill label="原声已存云端" tone="success" />
                </View>
                <Text style={[typography.body, { color: colors.text, lineHeight: 23, fontWeight: '500' }]}>
                  {reviewResult.narrative_summary || '本节课堂观察已整理完成。'}
                </Text>
              </View>
            </Card>

            {lastCompletedSessionId ? (
              <Button
                title="回听本节原声录音与逐字稿"
                icon="play.fill"
                variant="secondary"
                fullWidth
                onPress={() =>
                  void openRecordingDetail({
                    localSessionId: lastCompletedSessionId,
                    recordingId: reviewResult.recording_id || undefined,
                  })
                }
              />
            ) : null}

            {/* 2. Evidence-Backed Signal Cards */}
            {(reviewResult.signal_cards?.length ?? 0) > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {reviewResult.signal_cards!.map((card, idx) => {
                  const meta = SIGNAL_KIND_META[card.kind] || SIGNAL_KIND_META.highlight;
                  return (
                    <Card key={`${card.kind}-${idx}`} variant="surface" padding="md">
                      <View style={{ gap: 6 }}>
                        <View style={styles.liveStageHeader}>
                          <SymbolIcon name={meta.icon} size={14} color={colors.accent} />
                          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                            {meta.label}
                          </Text>
                        </View>
                        <Text style={[typography.headline, { color: colors.text }]}>{card.title}</Text>
                        <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                          {card.body}
                        </Text>
                        {card.evidence ? (
                          <Text style={[typography.caption2, { color: colors.textDim }]}>
                            依据：{card.evidence}
                          </Text>
                        ) : null}
                      </View>
                    </Card>
                  );
                })}
              </View>
            ) : null}

            {/* 3. Progressive AI Adaptation Proposals */}
            {(reviewResult.proposed_adaptations?.length ?? 0) > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="以后要不要帮你持续留意？" />
                {reviewResult.proposed_adaptations!.map((dim) => {
                  const status = handledProposalKeys[dim.key];
                  return (
                    <Card key={dim.key} variant="tinted" padding="md">
                      <View style={{ gap: 10 }}>
                        <View style={{ gap: 3 }}>
                          <Text style={[typography.headline, { color: colors.text }]}>{dim.label}</Text>
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>
                            {dim.reason}
                          </Text>
                        </View>
                        {status ? (
                          <Pill
                            label={status === 'adopted' ? '已加入我的专属关注' : '已忽略，后续不再提示'}
                            tone={status === 'adopted' ? 'accent' : 'neutral'}
                          />
                        ) : (
                          <View style={styles.twoCol}>
                            <View style={{ flex: 1 }}>
                              <Button
                                title="以后也留意"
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

            {/* 4. Optional Expandable Full Note */}
            <Card variant="soft" padding="md">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setShowFullMarkdown((v) => !v);
                }}
                style={styles.toggleRow}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                  {showFullMarkdown ? '收起完整文字记录' : '展开完整文字观察'}
                </Text>
                <SymbolIcon
                  name={showFullMarkdown ? 'chevron.up' : 'chevron.down'}
                  size={13}
                  color={colors.textDim}
                />
              </Pressable>
              {showFullMarkdown ? (
                <View style={{ paddingTop: spacing.sm }}>
                  <MarkdownText content={reviewResult.review_markdown} />
                </View>
              ) : null}
            </Card>

            {/* 5. Clean Export & Next-Step Actions */}
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Button
                  title="复制 Markdown"
                  icon="doc.on.doc"
                  variant="secondary"
                  onPress={() => {
                    void copyTextToClipboard(reviewResult.obsidian_markdown).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('已复制复盘笔记', 'success');
                      }
                    });
                  }}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={exportingPdf ? '生成中…' : '导出 PDF'}
                  icon="square.and.arrow.up"
                  variant="secondary"
                  loading={exportingPdf}
                  onPress={() => {
                    if (exportingPdf) return;
                    setExportingPdf(true);
                    void exportArtifactPdfAndShare({
                      title: `课堂观察：${lessonTitle}（${className}）`,
                      markdown: reviewResult.review_markdown,
                    })
                      .then(() => triggerSuccessHaptic())
                      .catch(() => void Share.share({ message: reviewResult.obsidian_markdown }))
                      .finally(() => setExportingPdf(false));
                  }}
                  fullWidth
                />
              </View>
            </View>

            <Button
              title="按本节观察准备下节课 3 题小练"
              icon="text.bubble"
              onPress={() => {
                router.push({
                  pathname: '/chat',
                  params: {
                    prompt: `这是我刚结束的《${lessonTitle}》（${className}）课堂观察，请帮我直接生成下一节课的 3 题随堂小练 Word 试卷：\n\n${reviewResult.narrative_summary || reviewResult.review_markdown.slice(0, 900)}`,
                  },
                } as unknown as Href);
              }}
              fullWidth
            />
          </View>
        ) : null}
      </ScrollView>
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
    minWidth: 72,
  },
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  topRight: {
    minWidth: 72,
    alignItems: 'flex-end',
  },
  scrollContent: {
    padding: 16,
  },
  input: {
    minHeight: 40,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  liveStageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dimChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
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
  centerBox: {
    paddingVertical: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  playerBox: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  playerBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingVertical: 4,
  },
  playMainBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliceChipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  sliceChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
