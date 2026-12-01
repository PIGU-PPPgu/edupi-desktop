// M50 Adaptive Classroom Live Copilot & Post-Class Observation
// Core Principle: AI adapts to the teacher progressively across lessons — NEVER force rigid templates on Day 1.
//   - Day 1 (observing): 1-tap calm recording with zero required upfront form/stages/checklist.
//   - Lessons 2-4 (adapting): AI surfaces 1-2 optional dimensions backed by real classroom signals for 1-tap adopt/dismiss.
//   - Lessons 5+ (tailored): Post-class view reflects ONLY the teacher's confirmed focus dimensions + real lesson evidence.

import { useQueryClient } from '@tanstack/react-query';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { File as ExpoFile } from 'expo-file-system';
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
  listRecoverableClassroomSessions,
  setClassroomLiveMetadata,
  startClassroomLiveMonitor,
  startOrUpdateAiLiveActivity,
  stopClassroomLiveMonitor,
  subscribeClassroomMetrics,
  subscribeClassroomStateChange,
  subscribeClassroomTranscript,
  type ClassroomAcousticMetricsEvent,
  type ClassroomNativeAcoustics,
  type RecoverableClassroomSession,
} from 'edupi-duplex-audio';
import {
  generateClassroomPostReview,
  requestClassroomLiveNudge,
  transcribeClassroomSlice,
  type ClassroomAdaptiveDimension,
  type ClassroomLiveNudgeResponse,
  type ClassroomPostReviewResponse,
  type ClassroomSignalCard,
} from '@/api';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import {
  queryKeys,
  useClassroomProfileFeedbackMutation,
  useClassroomProfileQuery,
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

type ScreenPhase = 'setup' | 'live' | 'reviewing' | 'review';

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
  { label: string; icon: 'star' | 'clock' | 'bubble.left.and.bubble.right' | 'person.2' | 'arrow.right.circle' }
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
  const [autoDeleteDays, setAutoDeleteDays] = useState<number>(7);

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
  const [recoverableSessions, setRecoverableSessions] = useState<RecoverableClassroomSession[]>([]);
  const [reviewProgressText, setReviewProgressText] = useState('小派正在评估本节课的有效信号…');

  // Post-class adaptive review state
  const [reviewResult, setReviewResult] = useState<ClassroomPostReviewResponse | null>(null);
  const [handledProposalKeys, setHandledProposalKeys] = useState<Record<string, 'adopted' | 'dismissed'>>({});
  const [showFullMarkdown, setShowFullMarkdown] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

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

  // Sync authoritative native Swift classroom state on mount & foreground return
  // (ensures 45-90 min locked-screen recordings & tab switches NEVER lose timer, slices, or transcript!)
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
    setRecoverableSessions(listRecoverableClassroomSessions());
  }, []);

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
  // NOTE: Uses stagesRef instead of stages in deps so custom stages NEVER tear down native listeners every second!
  // NOTE: Intentionally does NOT stop native recording on screen unmount — teachers can freely leave & return!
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
    showToast('已开始课堂实录，直接锁屏放讲台即可（支持 45–90 分钟连录）', 'success');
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

  const submitClassroomReviewPipeline = async (opts: {
    sessionId: string;
    title: string;
    subj: string;
    clsName: string;
    durationSec: number;
    nativeAcoustics?: ClassroomNativeAcoustics;
    sliceUris: string[];
    rawTranscript: string;
    stageSnapshots: ClassroomStageSnapshot[];
    isRecovered?: boolean;
  }) => {
    if (!workspaceId) {
      setPhase('setup');
      return;
    }

    setPhase('reviewing');
    setReviewProgressText('小派正在整理课堂语音与有效信号…');

    let finalTranscript = opts.rawTranscript.trim();
    const durationMin = Math.max(1, opts.durationSec / 60);
    const charsPerMin = finalTranscript.length / durationMin;

    // For long lessons (45-90 min), if on-device speech had low coverage or was paused by iOS background throttling,
    // transcribe ALL saved 2-minute slices in batches of 2 so ZERO minutes are dropped (no 2-slice truncation!).
    const needsCloudCatchup =
      opts.sliceUris.length > 0 &&
      (finalTranscript.length < 40 || (opts.durationSec >= 180 && charsPerMin < 18));

    let sliceNetworkFailed = false;
    if (needsCloudCatchup) {
      const targetSlices = opts.sliceUris.slice(0, 45); // up to 90 minutes
      const total = targetSlices.length;
      const results: string[] = new Array(total).fill('');
      let completed = 0;

      for (let i = 0; i < total; i += 2) {
        const batchIndices = [i, ...(i + 1 < total ? [i + 1] : [])];
        setReviewProgressText(`正在补全长录音转写（${completed} / ${total} 段）…`);
        await Promise.all(
          batchIndices.map(async (idx) => {
            try {
              const b64 = await readRecordingUriAsBase64(targetSlices[idx]);
              if (!b64 || b64.length < 200) return;
              const tr = await transcribeClassroomSlice(workspaceId, {
                audioBase64: b64,
                sliceIndex: idx + 1,
                totalSlices: total,
              });
              if (tr.transcript?.trim()) {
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
      if (mergedCloud.length > finalTranscript.length) {
        finalTranscript = mergedCloud;
      }
    }

    const counts = modeCountsRef.current;
    const totalTicks = Math.max(1, counts.teacher + counts.student + counts.discuss + counts.silence);
    const mergedFakeQ = countPatternMatches(finalTranscript, /是不是|对吧|对不对|好不好|懂了吗|明白了吗/gu);
    const mergedRealQ = countPatternMatches(
      finalTranscript,
      /为什么|怎么证明|依据是什么|反例|说一下理由|怎么判断|[？?]/gu,
    );

    const acoustics: ClassroomAcousticSummary = opts.nativeAcoustics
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

    const enqueueForWeakNetwork = () => {
      const durableSlices = opts.sliceUris.map((u, i) =>
        persistFileForOutbox(u, `${opts.sessionId}-slice-${i + 1}.m4a`),
      );
      enqueueOfflineOutbox({
        workspaceId,
        kind: 'classroom_review_upload',
        label: `待补传课堂实录：《${opts.title}》(${formatClock(acoustics.durationSec)})`,
        payload: {
          sessionTitle: opts.title,
          subject: opts.subj,
          className: opts.clsName,
          audioUris: durableSlices,
          liveTranscript: finalTranscript,
          checklistItems: checklist.map((c) => ({ text: c.text, covered: c.covered })),
          stages: opts.stageSnapshots,
          acoustics,
          boardSnaps,
          autoDeleteAudioDays: autoDeleteDays,
        },
      });
      if (opts.isRecovered) {
        discardRecoverableClassroomSession(opts.sessionId);
        setRecoverableSessions(listRecoverableClassroomSessions());
      }
      triggerSuccessHaptic();
      showToast('当前信号弱：完整录音已安全存本机，联网后自动整理观察', 'info');
      router.back();
    };

    if (sliceNetworkFailed && finalTranscript.length < 40) {
      enqueueForWeakNetwork();
      return;
    }

    setReviewProgressText('小派正在结合整节课堂实录整理简洁观察…');

    try {
      const review = await generateClassroomPostReview(workspaceId, {
        lessonTitle: opts.title,
        subject: opts.subj,
        className: opts.clsName,
        durationSec: acoustics.durationSec,
        liveTranscript: finalTranscript,
        audioSlicesBase64: [],
        stages: opts.stageSnapshots,
        checklist: checklist.map((c) => ({ text: c.text, covered: c.covered })),
        acoustics: acoustics as unknown as Record<string, unknown>,
        boardSnaps: boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
        autoDeleteAudioDays: autoDeleteDays,
      });

      if (opts.isRecovered) {
        discardRecoverableClassroomSession(opts.sessionId);
        setRecoverableSessions(listRecoverableClassroomSessions());
      } else if (autoDeleteDays === 0) {
        for (const u of opts.sliceUris) {
          try {
            const f = new ExpoFile(u);
            if (f.exists) f.delete();
          } catch {
            // non-fatal
          }
        }
      }

      setReviewResult(review);
      if (review.profile) {
        queryClient.setQueryData(queryKeys.classroomProfile(workspaceId), review.profile);
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.classroomProfile(workspaceId) });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(workspaceId) });
      setPhase('review');
      triggerSuccessHaptic();
      showToast('本节观察已整理完成', 'success');
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        enqueueForWeakNetwork();
        return;
      }
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '整理观察失败', 'error');
      setPhase('setup');
    }
  };

  const handleFinishClassAndReview = async () => {
    Alert.alert('结束本节课堂实录？', '小派将结合真实课堂内容先评估有效信号，整理简洁的课后观察。', [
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
              taskTitle: `${lessonTitle} · 正在整理观察`,
              stepText: '音频已安全封存 · AI 评估中',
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

  const handleRecoverSession = (rec: RecoverableClassroomSession) => {
    triggerMediumHaptic();
    setLessonTitle(rec.lessonTitle || '恢复的课堂实录');
    if (rec.subject) setSubject(rec.subject);
    if (rec.className) setClassName(rec.className);
    void submitClassroomReviewPipeline({
      sessionId: rec.sessionId,
      title: rec.lessonTitle || '恢复的课堂实录',
      subj: rec.subject || subject.trim(),
      clsName: rec.className || className.trim(),
      durationSec: Math.max(1, rec.elapsedSec || rec.sliceCount * 120),
      nativeAcoustics: rec.acoustics,
      sliceUris: rec.sliceUris,
      rawTranscript: rec.transcript || '',
      stageSnapshots: [],
      isRecovered: true,
    });
  };

  const stageLabel = profile?.stage_label || '初识观察期';
  const stageHint =
    profile?.stage_hint ||
    '不用提前填表，先自然录一节课；我先听懂你的上课风格，再慢慢浮现适合你的关注维度。';
  const recordedCount = profile?.recorded_sessions_count ?? 0;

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
            router.back();
          }}
          style={styles.backBtn}>
          <SymbolIcon name="chevron.left" size={16} color={colors.text} weight="semibold" />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>返回</Text>
        </Pressable>

        <View style={styles.titleWrap}>
          {phase === 'live' ? <BreathingDot size={8} color={colors.accent} /> : null}
          <Text numberOfLines={1} style={[typography.headline, { color: colors.text }]}>
            {phase === 'live'
              ? `实录中 · ${formatClock(elapsedSec)}`
              : phase === 'review'
                ? '本节课堂观察'
                : '课堂实录'}
          </Text>
        </View>

        <View style={styles.topRight}>
          {phase === 'live' ? (
            <Pill label={`${sliceCount} 段`} tone="neutral" />
          ) : (
            <Pill
              label={recordedCount > 0 ? `已录 ${recordedCount} 节` : '免填开录'}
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
            {/* #1 Hero Focal Card: 1-Tap Natural Start (Zero Upfront Form Wall) */}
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
                      {className} · {subject} · 录音仅存本机，息屏放讲台即可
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

            {/* Crash / Interrupted Long-Recording Recovery Card (ONLY shown if unfinished recording exists on disk!) */}
            {recoverableSessions.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="发现上次未完成的课堂录音" />
                {recoverableSessions.slice(0, 2).map((rec) => (
                  <Card key={rec.sessionId} variant="tinted" padding="md">
                    <View style={{ gap: 10 }}>
                      <View style={styles.liveStageHeader}>
                        <SymbolIcon name="arrow.clockwise.circle.fill" size={16} color={colors.accent} />
                        <Text
                          numberOfLines={1}
                          style={[typography.headline, { color: colors.text, flex: 1 }]}>
                          {rec.lessonTitle || '未完成课堂实录'}
                        </Text>
                        <Pill label={`${formatClock(rec.elapsedSec)} · ${rec.sliceCount}段`} tone="accent" />
                      </View>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        本机已按每 2 分钟安全落盘，可直接补全转写并整理课后观察。
                      </Text>
                      <View style={styles.twoCol}>
                        <View style={{ flex: 1 }}>
                          <Button
                            title="恢复并整理观察"
                            size="sm"
                            variant="primary"
                            fullWidth
                            onPress={() => handleRecoverSession(rec)}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Button
                            title="删除旧片段"
                            size="sm"
                            variant="secondary"
                            fullWidth
                            onPress={() => {
                              triggerLightHaptic();
                              discardRecoverableClassroomSession(rec.sessionId);
                              setRecoverableSessions(listRecoverableClassroomSessions());
                              showToast('已清理未完成的录音片段', 'info');
                            }}
                          />
                        </View>
                      </View>
                    </View>
                  </Card>
                ))}
              </View>
            ) : null}

            {/* AI-Proposed Emerging Dimensions (ONLY appears once AI detects patterns across recordings!) */}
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

            {/* Teacher-Adopted Personal Focus Dimensions (ONLY shown when teacher has opted in) */}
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

            {/* Optional Collapsed Drawer (Stages / Checklist / Privacy — ZERO upfront clutter) */}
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
                    按需自定义本节环节、要点与音频清理
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {stages.length > 0 || checklist.length > 0
                      ? `已自定 ${stages.length} 个环节 · ${checklist.length} 条要点 · ${autoDeleteDays === 0 ? '复盘后即清理' : `${autoDeleteDays}天清理`}`
                      : `默认无需填写 · 录音 ${autoDeleteDays === 0 ? '复盘后即清理' : `${autoDeleteDays}天后自动清理`}`}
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
                  {/* Optional custom stages */}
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
                        <Text style={[typography.footnote, { flex: 1, color: colors.text, fontWeight: '600' }]}>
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

                  {/* Optional custom points */}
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

                  {/* Privacy retention toggle */}
                  <View style={styles.toggleRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        本机录音保留周期
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        仅存教师本机，不外发家长
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setAutoDeleteDays((d) => (d === 0 ? 7 : d === 7 ? 30 : 0));
                      }}>
                      <Pill
                        label={autoDeleteDays === 0 ? '复盘后即清理' : `${autoDeleteDays}天后清理`}
                        tone="neutral"
                      />
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </Card>

            {/* Recent Classroom Records Peek */}
            {(profile?.recent_reviews?.length ?? 0) > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="近期课堂观察" />
                <View style={{ gap: spacing.sm }}>
                  {profile!.recent_reviews.slice(0, 3).map((rec) => (
                    <Card key={rec.artifact_id} variant="surface" padding="md">
                      <View style={{ gap: 4 }}>
                        <View style={styles.liveStageHeader}>
                          <Text
                            numberOfLines={1}
                            style={[typography.subheadline, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                            {rec.title}
                          </Text>
                          {rec.duration_sec ? (
                            <Text style={[typography.caption2, { color: colors.textDim }]}>
                              {Math.max(1, Math.round(rec.duration_sec / 60))} 分钟
                            </Text>
                          ) : null}
                        </View>
                        {rec.summary ? (
                          <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                            {rec.summary}
                          </Text>
                        ) : null}
                      </View>
                    </Card>
                  ))}
                </View>
              </View>
            ) : null}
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
                      ? '本机离线字幕就绪，下课后小派只提取真正有价值的观察。'
                      : '每 2 分钟 16kHz 稳态分段落盘，支持 45–90 分钟锁屏连续录制。'}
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

            {/* Optional Stage Switcher: ONLY rendered if teacher explicitly added custom stages */}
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
                    <Text style={[typography.caption1, { color: colors.textMuted, fontVariant: ['tabular-nums'] }]}>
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

            {/* Optional Checklist: ONLY rendered if teacher explicitly added points */}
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

            {/* Quiet On-Demand Nudge Card */}
            {latestNudge ? (
              <Card variant="tinted">
                <View style={{ gap: 4 }}>
                  <View style={styles.liveStageHeader}>
                    <SymbolIcon name="lightbulb" size={14} color={colors.accent} />
                    <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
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
              title="下课 · 结束实录并整理观察"
              icon="stop.circle.fill"
              onPress={() => void handleFinishClassAndReview()}
              fullWidth
              size="lg"
            />
          </View>
        ) : phase === 'reviewing' ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[typography.headline, { color: colors.text, marginTop: 14 }]}>
              {reviewProgressText}
            </Text>
            <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
              长录音会按每 2 分钟分段补齐转写，弱网时自动暂存本机不丢失。
            </Text>
          </View>
        ) : reviewResult ? (
          <View style={{ gap: spacing.md }}>
            {/* 1. Warm Colleague-Style Narrative Takeaway */}
            <Card variant="elevated" padding="lg">
              <View style={{ gap: 8 }}>
                <View style={styles.liveStageHeader}>
                  <Pill label={reviewResult.profile?.stage_label || stageLabel} tone="accent" />
                  <Pill label="仅教师可见" tone="neutral" />
                </View>
                <Text style={[typography.body, { color: colors.text, lineHeight: 23, fontWeight: '500' }]}>
                  {reviewResult.narrative_summary || '本节课堂观察已整理完成。'}
                </Text>
              </View>
            </Card>

            {/* 2. Evidence-Backed Signal Cards (ONLY rendered when AI detected genuine signals!) */}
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

            {/* 3. Progressive AI Adaptation Proposals (ONLY appears when AI spots a pattern worth adapting!) */}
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
                      .catch(() =>
                        void Share.share({ message: reviewResult.obsidian_markdown }),
                      )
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
    minWidth: 64,
  },
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  topRight: {
    minWidth: 64,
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
});
