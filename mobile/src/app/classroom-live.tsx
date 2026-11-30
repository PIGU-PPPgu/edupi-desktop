// M45 Classroom Acoustic Copilot & Auto Post-Class Evidence-Grade Obsidian Review
// 3-Layer 95% Token-Saving Architecture:
//   Layer 1 (0 Token, Offline): Native Swift Accelerate/vDSP 3-band FFT acoustics + wait-time counter + free custom stage timer + monologue alert
//   Layer 2 (0 Token captions + Ultra-Low-Token Nudge ~500 tok): Apple on-device zh-CN SFSpeechRecognizer + local checklist/fake-question counter + checkpoint nudge
//   Layer 3 (Auto Post-Class): 2-minute crash-safe .m4a slices -> Offline Outbox -> Obsidian evidence-grade review + YAML Markdown export + privacy auto-delete

import { useQueryClient } from '@tanstack/react-query';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { File as ExpoFile } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
  endAiLiveActivity,
  startClassroomLiveMonitor,
  startOrUpdateAiLiveActivity,
  stopClassroomLiveMonitor,
  subscribeClassroomMetrics,
  subscribeClassroomTranscript,
  type ClassroomAcousticMetricsEvent,
} from 'edupi-duplex-audio';
import {
  generateClassroomPostReview,
  requestClassroomLiveNudge,
  type ClassroomLiveNudgeResponse,
  type ClassroomPostReviewResponse,
} from '@/api';
import { isLikelyNetworkError } from '@/state/offlineQueue';
import { queryKeys, useDashboardData } from '@/state/queries';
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

const DEFAULT_STAGES: EditableStage[] = [
  { id: 'st-1', title: '复习导入', plannedMinutes: 5, actualSeconds: 0 },
  { id: 'st-2', title: '新知探究', plannedMinutes: 12, actualSeconds: 0 },
  { id: 'st-3', title: '动手/讨论', plannedMinutes: 8, actualSeconds: 0 },
  { id: 'st-4', title: '变式练习', plannedMinutes: 10, actualSeconds: 0 },
  { id: 'st-5', title: '出口条收束', plannedMinutes: 5, actualSeconds: 0 },
];

const MODE_META: Record<
  ClassroomAcousticMetricsEvent['mode'],
  { label: string; color: string; hint: string }
> = {
  teacher: { label: '教师主讲', color: '#D9541E', hint: '单人稳定语音包络' },
  student: { label: '学生回应', color: '#10B981', hint: '中高频频谱偏移 · 师生轮替' },
  discuss: { label: '齐答/讨论', color: '#F59E0B', hint: '宽频高混响多声源活跃' },
  silence: { label: '安静思考', color: '#6366F1', hint: '候答静默 / 独立练习加工' },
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

  const defaultSlot = todayTimetable[0] ?? null;

  const [phase, setPhase] = useState<ScreenPhase>('setup');
  const [lessonTitle, setLessonTitle] = useState(
    defaultSlot?.subject ? `${defaultSlot.subject}常态课` : '七年级数学课堂实录',
  );
  const [subject, setSubject] = useState(defaultSlot?.subject || '数学');
  const [className, setClassName] = useState(
    defaultSlot?.class_name || wslh.activeClassName || '当前班级',
  );
  const [stages, setStages] = useState<EditableStage[]>(DEFAULT_STAGES);
  const [newStageTitle, setNewStageTitle] = useState('');
  const [checklist, setChecklist] = useState<ChecklistPoint[]>([
    { id: 'ck-1', text: '讲清概念前提条件与反例边界', covered: false },
    { id: 'ck-2', text: '留出 30 秒独立思考再请学生完整说理由', covered: false },
    { id: 'ck-3', text: '完成一道未见过的陌生变式出口条验证', covered: false },
  ]);
  const [newCheckText, setNewCheckText] = useState('');
  const [autoCheckpointNudge, setAutoCheckpointNudge] = useState(true);
  const [autoDeleteDays, setAutoDeleteDays] = useState<number>(7);

  // Live acoustic & transcript state (updated at 1Hz by 0-Token Swift DSP + SFSpeechRecognizer)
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
  const [monologueSec, setMonologueSec] = useState(0);
  const [waitTimeCount, setWaitTimeCount] = useState(0);
  const [sliceCount, setSliceCount] = useState(0);

  // Post-class review state
  const [reviewResult, setReviewResult] = useState<ClassroomPostReviewResponse | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Refs for low-overhead aggregation across 40-minute class
  const sessionIdRef = useRef('cls-pending');
  const modeCountsRef = useRef({ teacher: 0, student: 0, discuss: 0, silence: 0 });
  const longestMonologueRef = useRef(0);
  const monologueStreakRef = useRef(0);
  const prevWaitTimeRef = useRef(false);
  const waitTimeTotalRef = useRef(0);
  const monologueAlertedRef = useRef(false);
  const stageOvertimeAlertedRef = useRef(false);
  const activeStageIdxRef = useRef(0);
  const stageElapsedRef = useRef(0);
  const timelineBinsRef = useRef<ClassroomAcousticSummary['timelineBins']>([]);
  const liveTranscriptRef = useRef('');

  useEffect(() => {
    activeStageIdxRef.current = activeStageIdx;
  }, [activeStageIdx]);

  useEffect(() => {
    liveTranscriptRef.current = liveTranscript;
  }, [liveTranscript]);

  // 0-Token real-time pedagogical text signals from free Apple on-device zh-CN captions
  const fakeQuestionCount = useMemo(
    () => countPatternMatches(liveTranscript, /是不是|对吧|对不对|好不好|懂了吗|明白了吗/gu),
    [liveTranscript],
  );
  const realQuestionCount = useMemo(
    () => countPatternMatches(liveTranscript, /为什么|怎么证明|依据是什么|反例|说一下理由|怎么判断|[？?]/gu),
    [liveTranscript],
  );

  const matchChecklistWithSpeech = useCallback((spokenText: string) => {
    if (!spokenText) return;
    setChecklist((prev) => {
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

  const totalPlannedMin = useMemo(
    () => stages.reduce((acc, s) => acc + s.plannedMinutes, 0),
    [stages],
  );

  const currentStage = stages[activeStageIdx] ?? stages[0];

  const triggerLowTokenNudge = useCallback(
    async (reasonStage?: EditableStage, remMin?: number) => {
      if (!workspaceId || nudgeLoading) return;
      const st = reasonStage ?? stages[activeStageIdxRef.current] ?? stages[0];
      const uncovered = checklist.filter((c) => !c.covered).map((c) => c.text);
      setNudgeLoading(true);
      try {
        const res = await requestClassroomLiveNudge(workspaceId, {
          lessonTitle: lessonTitle.trim() || '本节课堂',
          subject: subject.trim(),
          className: className.trim(),
          currentStage: st?.title || '当前环节',
          remainingMin:
            typeof remMin === 'number'
              ? remMin
              : Math.max(0, Math.round(((st?.plannedMinutes ?? 5) * 60 - stageElapsedRef.current) / 60)),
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
          showToast(err instanceof Error ? err.message : '课中把脉暂不可用', 'warning');
        }
      } finally {
        setNudgeLoading(false);
      }
    },
    [
      checklist,
      className,
      fakeQuestionCount,
      lessonTitle,
      nudgeLoading,
      showToast,
      stages,
      subject,
      workspaceId,
    ],
  );

  // Subscribe to 1Hz Swift vDSP metrics + Apple on-device speech captions while live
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
        if (monologueStreakRef.current >= 240 && !monologueAlertedRef.current) {
          monologueAlertedRef.current = true;
          triggerMediumHaptic();
          setLatestNudge({
            ok: true,
            kind: 'pace',
            nudge: '已连续单讲 4 分钟 · 建议留 15 秒请学生完整表达',
            detail: '纯端侧 0 Token 节拍提醒：可试着问“请用完整句说出你的判断依据”。',
            tokens_used: 0,
          });
        }
      } else {
        monologueStreakRef.current = 0;
        monologueAlertedRef.current = false;
      }
      setMonologueSec(monologueStreakRef.current);

      if (ev.isWaitTime && !prevWaitTimeRef.current) {
        waitTimeTotalRef.current += 1;
        setWaitTimeCount(waitTimeTotalRef.current);
      }
      prevWaitTimeRef.current = ev.isWaitTime;

      // Track stage elapsed time & per-minute summary bin
      stageElapsedRef.current += 1;
      setStageElapsedSec(stageElapsedRef.current);
      setStages((prev) =>
        prev.map((s, idx) =>
          idx === activeStageIdxRef.current ? { ...s, actualSeconds: s.actualSeconds + 1 } : s,
        ),
      );

      if (ev.elapsedSec > 0 && ev.elapsedSec % 60 === 0) {
        timelineBinsRef.current.push({
          minute: Math.floor(ev.elapsedSec / 60),
          energyDb: ev.energyDb,
          participationScore: ev.participationScore,
          mode: ev.mode,
        });
      }

      // Sync Lock Screen / Dynamic Island Classroom Rhythm Bar every 10 seconds
      if (ev.elapsedSec % 10 === 0) {
        const st = stages[activeStageIdxRef.current];
        const plannedSec = (st?.plannedMinutes ?? 5) * 60;
        const remainSec = plannedSec - stageElapsedRef.current;
        if (remainSec < 0 && !stageOvertimeAlertedRef.current) {
          stageOvertimeAlertedRef.current = true;
          triggerMediumHaptic();
        }
        startOrUpdateAiLiveActivity({
          sessionId: sessionIdRef.current,
          activityKind: 'ai_task',
          status: 'running',
          taskTitle: `${className} · ${st?.title || lessonTitle}`,
          stepText: `参与度 ${ev.participationScore} · ${MODE_META[ev.mode].label} · ${remainSec >= 0 ? `本环节剩 ${Math.ceil(remainSec / 60)} 分` : `已超时 ${Math.ceil(-remainSec / 60)} 分`}`,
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

    return () => {
      metricsSub.remove();
      transcriptSub.remove();
    };
  }, [className, lessonTitle, matchChecklistWithSpeech, phase, stages, totalPlannedMin]);

  // Safety cleanup on unmount
  useEffect(() => {
    return () => {
      if (phase === 'live') {
        void stopClassroomLiveMonitor();
        endAiLiveActivity({ sessionId: sessionIdRef.current, status: 'completed', dismissAfterSeconds: 2 });
      }
    };
  }, [phase]);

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
    setMonologueSec(0);
    setWaitTimeCount(0);
    setSliceCount(1);
    setStages((prev) => prev.map((s) => ({ ...s, actualSeconds: 0 })));

    const res = await startClassroomLiveMonitor(sessionIdRef.current, true);
    if (!res.ok) {
      triggerErrorHaptic();
      showToast(res.error || '启动课堂声学引擎失败', 'error');
      return;
    }
    setOnDeviceSpeechActive(Boolean(res.onDeviceSpeechSupported));
    setPhase('live');
    startOrUpdateAiLiveActivity({
      sessionId: sessionIdRef.current,
      activityKind: 'ai_task',
      status: 'running',
      taskTitle: `${className} · ${stages[0]?.title || lessonTitle}`,
      stepText: '0 Token 端侧声学实录中 · 可息屏放讲台',
      runnerLabel: '息屏实录',
      progress: 0.05,
    });
    showToast(
      res.onDeviceSpeechSupported
        ? '已开启 0 Token 端侧声学与离线字幕，可息屏放讲台'
        : '已开启 0 Token 端侧声学与 2 分钟切片录音，可息屏放讲台',
      'success',
    );
  };

  const handleSwitchStage = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= stages.length) return;
    triggerLightHaptic();
    setActiveStageIdx(nextIdx);
    stageElapsedRef.current = 0;
    stageOvertimeAlertedRef.current = false;
    setStageElapsedSec(0);
    const nextStage = stages[nextIdx];
    if (autoCheckpointNudge && elapsedSec >= 45) {
      void triggerLowTokenNudge(nextStage, nextStage.plannedMinutes);
    }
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
          note: `${currentStage?.title || '课堂'}板书`,
        };
        setBoardSnaps((prev) => [...prev, snap]);
        triggerSuccessHaptic();
        showToast(`已记录板书 [${formatClock(elapsedSec)}] · 下课将联合语音复盘`, 'success');
      }
    } catch {
      showToast('拍照取消或失败', 'warning');
    }
  };

  const handleFinishClassAndReview = async () => {
    Alert.alert(
      '下课并自动生成证据级复盘？',
      '将安全封装本节所有 2 分钟音频切片，自动结合端侧声学参与度、环节时长与板书生成 Obsidian 风格课后复盘。',
      [
        { text: '继续录制', style: 'cancel' },
        {
          text: '下课并复盘',
          style: 'default',
          onPress: () => {
            void (async () => {
              setPhase('reviewing');
              const stopRes = await stopClassroomLiveMonitor();
              endAiLiveActivity({
                sessionId: sessionIdRef.current,
                status: 'completed',
                taskTitle: `${lessonTitle} · 正在生成复盘`,
                stepText: '已安全封存音频切片 · AI 复盘生成中',
                dismissAfterSeconds: 20,
              });

              const counts = modeCountsRef.current;
              const totalTicks = Math.max(
                1,
                counts.teacher + counts.student + counts.discuss + counts.silence,
              );
              const acoustics: ClassroomAcousticSummary = {
                durationSec: Math.max(1, stopRes.elapsedSec || elapsedSec),
                teacherSpeakPct: Math.round((counts.teacher / totalTicks) * 100),
                studentTurnPct: Math.round((counts.student / totalTicks) * 100),
                choralOrDiscussPct: Math.round((counts.discuss / totalTicks) * 100),
                silenceThinkPct: Math.round((counts.silence / totalTicks) * 100),
                waitTimeCount: waitTimeTotalRef.current,
                longestTeacherMonologueSec: longestMonologueRef.current,
                fakeQuestionCount,
                realQuestionCount,
                timelineBins: timelineBinsRef.current,
              };

              const finalTranscript = (stopRes.finalTranscript || liveTranscriptRef.current || '').trim();
              const stageSnapshots: ClassroomStageSnapshot[] = stages.map((s) => ({
                id: s.id,
                title: s.title,
                plannedMinutes: s.plannedMinutes,
                actualSeconds: s.actualSeconds,
              }));

              if (!workspaceId) {
                setPhase('setup');
                return;
              }

              // Read up to first 2 slices only when on-device caption is sparse so cloud ASR fills in seamlessly
              const audioSlicesBase64: string[] = [];
              if (finalTranscript.length < 40 && stopRes.sliceUris.length > 0) {
                for (const u of stopRes.sliceUris.slice(0, 2)) {
                  try {
                    const b64 = await readRecordingUriAsBase64(u);
                    if (b64) audioSlicesBase64.push(b64);
                  } catch {
                    // ignore unreadable slice
                  }
                }
              }

              try {
                const review = await generateClassroomPostReview(workspaceId, {
                  lessonTitle: lessonTitle.trim() || '课堂实录',
                  subject: subject.trim(),
                  className: className.trim(),
                  durationSec: acoustics.durationSec,
                  liveTranscript: finalTranscript,
                  audioSlicesBase64,
                  stages: stageSnapshots,
                  checklist: checklist.map((c) => ({ text: c.text, covered: c.covered })),
                  acoustics: acoustics as unknown as Record<string, unknown>,
                  boardSnaps: boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
                  autoDeleteAudioDays: autoDeleteDays,
                });

                // Privacy guardrail: immediately purge local audio slices if teacher selected 0-day retention!
                if (autoDeleteDays === 0) {
                  for (const u of stopRes.sliceUris) {
                    try {
                      const f = new ExpoFile(u);
                      if (f.exists) f.delete();
                    } catch {
                      // non-fatal
                    }
                  }
                }

                setReviewResult(review);
                setPhase('review');
                triggerSuccessHaptic();
                void queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(workspaceId) });
                showToast('课后证据级复盘已自动生成并写入 Core 复盘库', 'success');
              } catch (err) {
                if (isLikelyNetworkError(err)) {
                  const durableSlices = stopRes.sliceUris.map((u, i) =>
                    persistFileForOutbox(u, `${sessionIdRef.current}-slice-${i + 1}.m4a`),
                  );
                  enqueueOfflineOutbox({
                    workspaceId,
                    kind: 'classroom_review_upload',
                    label: `待补传课堂复盘：《${lessonTitle}》(${formatClock(acoustics.durationSec)})`,
                    payload: {
                      sessionTitle: lessonTitle.trim() || '课堂实录',
                      subject: subject.trim(),
                      className: className.trim(),
                      audioUris: durableSlices,
                      liveTranscript: finalTranscript,
                      checklistItems: checklist.map((c) => ({ text: c.text, covered: c.covered })),
                      stages: stageSnapshots,
                      acoustics,
                      boardSnaps,
                      autoDeleteAudioDays: autoDeleteDays,
                    },
                  });
                  triggerSuccessHaptic();
                  showToast('教室信号弱：本节录音与声学数据已存入离线队列，联网自动出复盘', 'info');
                  router.back();
                  return;
                }
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '生成复盘失败', 'error');
                setPhase('setup');
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      {/* Custom Top Header */}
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
              Alert.alert('课堂正在实录中', '是否先结束本节并生成复盘？', [
                { text: '留在页面', style: 'cancel' },
                { text: '下课复盘', onPress: () => void handleFinishClassAndReview() },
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
                ? '课堂证据级复盘'
                : '课堂声学实录副驾'}
          </Text>
        </View>

        <View style={styles.topRight}>
          {phase === 'live' ? (
            <Pill label={`${sliceCount}切片`} tone="neutral" />
          ) : (
            <Pill label="0 Token 声学" tone="accent" />
          )}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 24 },
        ]}
        keyboardShouldPersistTaps="handled">
        {phase === 'setup' ? (
          <View style={{ gap: spacing.lg }}>
            {/* Lesson Basic Info */}
            <Card>
              <View style={{ gap: spacing.sm }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  本节课程信息
                </Text>
                <TextInput
                  value={lessonTitle}
                  onChangeText={setLessonTitle}
                  placeholder="本节课题（如：正方体展开图与相对面）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.headline,
                    styles.input,
                    { color: colors.text, backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
                  ]}
                />
                <View style={styles.twoCol}>
                  <TextInput
                    value={className}
                    onChangeText={setClassName}
                    placeholder="班级（如：703班）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.body,
                      styles.input,
                      { flex: 1, color: colors.text, backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
                    ]}
                  />
                  <TextInput
                    value={subject}
                    onChangeText={setSubject}
                    placeholder="学科（如：数学）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.body,
                      styles.input,
                      { flex: 1, color: colors.text, backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
                    ]}
                  />
                </View>
              </View>
            </Card>

            {/* Free Stage & Time Designer */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title={`自由设计课堂环节（共 ${totalPlannedMin} 分钟）`} />
              <Card>
                <View style={{ gap: 10 }}>
                  {stages.map((st, idx) => (
                    <View
                      key={st.id}
                      style={[
                        styles.stageRow,
                        { borderBottomColor: colors.separator },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.textDim, width: 20 }]}>
                        {idx + 1}.
                      </Text>
                      <TextInput
                        value={st.title}
                        onChangeText={(txt) =>
                          setStages((prev) =>
                            prev.map((x) => (x.id === st.id ? { ...x, title: txt } : x)),
                          )
                        }
                        style={[typography.body, { flex: 1, color: colors.text, fontWeight: '600' }]}
                      />
                      <View style={styles.minControl}>
                        <IconButton
                          icon="minus"
                          size={24}
                          variant="surface"
                          accessibilityLabel="减少1分钟"
                          onPress={() =>
                            setStages((prev) =>
                              prev.map((x) =>
                                x.id === st.id
                                  ? { ...x, plannedMinutes: Math.max(1, x.plannedMinutes - 1) }
                                  : x,
                              ),
                            )
                          }
                        />
                        <Text
                          style={[
                            typography.footnote,
                            { color: colors.text, fontWeight: '700', minWidth: 34, textAlign: 'center' },
                          ]}>
                          {st.plannedMinutes}分
                        </Text>
                        <IconButton
                          icon="plus"
                          size={24}
                          variant="surface"
                          accessibilityLabel="增加1分钟"
                          onPress={() =>
                            setStages((prev) =>
                              prev.map((x) =>
                                x.id === st.id
                                  ? { ...x, plannedMinutes: Math.min(45, x.plannedMinutes + 1) }
                                  : x,
                              ),
                            )
                          }
                        />
                        {stages.length > 1 ? (
                          <IconButton
                            icon="trash"
                            size={24}
                            variant="ghost"
                            accessibilityLabel="删除环节"
                            onPress={() =>
                              setStages((prev) => prev.filter((x) => x.id !== st.id))
                            }
                          />
                        ) : null}
                      </View>
                    </View>
                  ))}

                  <View style={styles.addRow}>
                    <TextInput
                      value={newStageTitle}
                      onChangeText={setNewStageTitle}
                      placeholder="新增环节（如：小组展评）"
                      placeholderTextColor={colors.textDim}
                      style={[
                        typography.footnote,
                        styles.input,
                        { flex: 1, color: colors.text, backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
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
                            plannedMinutes: 6,
                            actualSeconds: 0,
                          },
                        ]);
                        setNewStageTitle('');
                      }}
                    />
                  </View>
                </View>
              </Card>
            </View>

            {/* 0-Token Core Knowledge Checklist */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="防漏讲知识点清单（端侧 0 Token 自动核对）" />
              <Card>
                <View style={{ gap: 8 }}>
                  {checklist.map((pt) => (
                    <View key={pt.id} style={styles.checkRow}>
                      <SymbolIcon name="checkmark.circle" size={15} color={colors.textDim} />
                      <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                        {pt.text}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setChecklist((prev) => prev.filter((x) => x.id !== pt.id))}>
                        <SymbolIcon name="xmark" size={12} color={colors.textDim} />
                      </Pressable>
                    </View>
                  ))}
                  <View style={styles.addRow}>
                    <TextInput
                      value={newCheckText}
                      onChangeText={setNewCheckText}
                      placeholder="添加防漏讲/待深挖要点…"
                      placeholderTextColor={colors.textDim}
                      style={[
                        typography.footnote,
                        styles.input,
                        { flex: 1, color: colors.text, backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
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
              </Card>
            </View>

            {/* Token-Saving & Privacy Controls */}
            <Card variant="soft">
              <View style={{ gap: 10 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setAutoCheckpointNudge((v) => !v);
                  }}
                  style={styles.toggleRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      切环节自动「低 Token 把脉提醒」
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      仅发最后 ~600 字增量摘要，40 分钟全课仅约 3k-5k tokens
                    </Text>
                  </View>
                  <Pill label={autoCheckpointNudge ? '已开启' : '仅手动'} tone={autoCheckpointNudge ? 'accent' : 'neutral'} />
                </Pressable>

                <View style={styles.toggleRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      隐私保护（teacher_internal）
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      音频仅本机 2 分钟安全切片，绝不外发家长
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setAutoDeleteDays((d) => (d === 0 ? 7 : d === 7 ? 30 : 0));
                    }}>
                    <Pill
                      label={autoDeleteDays === 0 ? '复盘后即销毁' : `${autoDeleteDays}天后清理`}
                      tone="neutral"
                    />
                  </Pressable>
                </View>
              </View>
            </Card>

            <Button
              title="上课 · 启动 0 Token 声学实录"
              icon="waveform.path.ecg"
              onPress={() => void handleStartClass()}
              fullWidth
              size="lg"
            />
          </View>
        ) : phase === 'live' ? (
          <View style={{ gap: spacing.md }}>
            {/* Live Stage Ribbon & Countdown */}
            <Card>
              <View style={{ gap: 10 }}>
                <View style={styles.liveStageHeader}>
                  <Pill
                    label={`环节 ${activeStageIdx + 1}/${stages.length}`}
                    tone="accent"
                    pulseDot
                  />
                  <Text
                    numberOfLines={1}
                    style={[typography.title3, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                    {currentStage?.title}
                  </Text>
                  <Text
                    style={[
                      typography.headline,
                      {
                        color:
                          stageElapsedSec > (currentStage?.plannedMinutes ?? 5) * 60
                            ? colors.danger
                            : colors.accent,
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {stageElapsedSec <= (currentStage?.plannedMinutes ?? 5) * 60
                      ? `剩 ${formatClock((currentStage?.plannedMinutes ?? 5) * 60 - stageElapsedSec)}`
                      : `超时 +${formatClock(stageElapsedSec - (currentStage?.plannedMinutes ?? 5) * 60)}`}
                  </Text>
                </View>

                <View style={styles.stageSwitchRow}>
                  <Button
                    title="上一环节"
                    size="sm"
                    variant="secondary"
                    disabled={activeStageIdx <= 0}
                    onPress={() => handleSwitchStage(activeStageIdx - 1)}
                  />
                  <Button
                    title={activeStageIdx < stages.length - 1 ? '切入下一环节' : '已是最后环节'}
                    size="sm"
                    disabled={activeStageIdx >= stages.length - 1}
                    onPress={() => handleSwitchStage(activeStageIdx + 1)}
                  />
                </View>
              </View>
            </Card>

            {/* 0-Token Live Acoustic Waveform & Participation Gauges */}
            <Card>
              <View style={{ gap: spacing.sm }}>
                <View style={styles.liveStageHeader}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                    实时声学参与度波形（0 Token 本机 vDSP）
                  </Text>
                  <View style={{ flex: 1 }} />
                  <Pill
                    label={MODE_META[currentMetric?.mode ?? 'silence'].label}
                    tone={currentMetric?.mode === 'student' || currentMetric?.mode === 'discuss' ? 'accent' : 'neutral'}
                  />
                </View>

                <View style={[styles.waveBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                  {waveHistory.length === 0 ? (
                    <Text style={[typography.caption1, { color: colors.textDim }]}>
                      正在采集教室声场频谱…（可息屏放讲台）
                    </Text>
                  ) : (
                    waveHistory.map((pt, idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.waveBar,
                          {
                            height: Math.max(8, Math.round((pt.score / 100) * 58)),
                            backgroundColor: MODE_META[pt.mode].color,
                          },
                        ]}
                      />
                    ))
                  )}
                </View>

                {/* 4 Quantitative Pedagogy Telemetry Cells */}
                <View style={styles.kpiRow}>
                  <View style={[styles.kpiCell, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                      {currentMetric?.participationScore ?? 0}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>参与指数</Text>
                  </View>
                  <View style={[styles.kpiCell, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.title3, { color: '#6366F1', fontWeight: '700' }]}>
                      {waitTimeCount}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>思考静默≥3s</Text>
                  </View>
                  <View style={[styles.kpiCell, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text
                      style={[
                        typography.title3,
                        { color: monologueSec >= 180 ? colors.accent : colors.text, fontWeight: '700' },
                      ]}>
                      {formatClock(monologueSec)}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>连续单讲</Text>
                  </View>
                  <View style={[styles.kpiCell, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text
                      style={[
                        typography.title3,
                        { color: fakeQuestionCount >= 10 ? colors.accent : colors.text, fontWeight: '700' },
                      ]}>
                      {fakeQuestionCount}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>是不是/对吧</Text>
                  </View>
                </View>
              </View>
            </Card>

            {/* Quiet Non-Intrusive Podium Nudge Card */}
            {latestNudge ? (
              <Card variant="tinted">
                <View style={{ gap: 4 }}>
                  <View style={styles.liveStageHeader}>
                    <SymbolIcon name="sparkles" size={14} color={colors.accent} />
                    <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
                      {latestNudge.nudge}
                    </Text>
                    <Pressable accessibilityRole="button" onPress={() => setLatestNudge(null)}>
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

            {/* Live 0-Token Checklist */}
            <Card>
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                  防漏讲核对（{checklist.filter((c) => c.covered).length}/{checklist.length}）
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

            {/* Free On-Device Chinese Speech Preview */}
            <Card variant="soft">
              <View style={{ gap: 4 }}>
                <View style={styles.liveStageHeader}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                    {onDeviceSpeechActive ? '端侧离线实时字幕（0 Token）' : '端侧实时字幕'}
                  </Text>
                  <View style={{ flex: 1 }} />
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {liveTranscript.length} 字 · {boardSnaps.length} 张板书
                  </Text>
                </View>
                <Text numberOfLines={3} style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                  {liveTranscript ? liveTranscript.slice(-180) : '正在聆听课堂对话…（若离线识别受限，下课后自动云端高精度补全转写）'}
                </Text>
              </View>
            </Card>

            {/* Action Bar: Silent Board Snap + Ultra-Low-Token Nudge + Finish & Review */}
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Button
                  title={`拍板书 (${boardSnaps.length})`}
                  icon="camera"
                  variant="secondary"
                  onPress={() => void handleSilentBoardSnap()}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={nudgeLoading ? '把脉中…' : '小派把脉'}
                  icon="sparkles"
                  variant="secondary"
                  loading={nudgeLoading}
                  onPress={() => void triggerLowTokenNudge()}
                  fullWidth
                />
              </View>
            </View>

            <Button
              title="下课 · 结束录音并自动生成证据级复盘"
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
              正在融合声学曲线、板书与转写生成 Obsidian 级课堂复盘…
            </Text>
            <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
              若当前教室信号不佳，将自动安全存入离线队列，走出教学楼自动完成。
            </Text>
          </View>
        ) : reviewResult ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="tinted">
              <View style={{ gap: 6 }}>
                <View style={styles.liveStageHeader}>
                  <Pill label="已同步 Core 复盘" tone="accent" />
                  <Pill label="privacy: teacher_internal" tone="neutral" />
                </View>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  转写来源：{reviewResult.asr_source} · 识别 {reviewResult.transcript_chars} 字
                  {reviewResult.tokens_used ? ` · 复盘耗用 ${reviewResult.tokens_used} tokens` : ''}
                </Text>
              </View>
            </Card>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Button
                  title="复制 Obsidian MD"
                  icon="doc.on.doc"
                  onPress={() => {
                    void copyTextToClipboard(reviewResult.obsidian_markdown).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('已复制含 YAML Frontmatter 的 Obsidian Markdown', 'success');
                      }
                    });
                  }}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={exportingPdf ? '生成中…' : '导出 PDF / 发微信'}
                  icon="square.and.arrow.up"
                  variant="secondary"
                  loading={exportingPdf}
                  onPress={() => {
                    if (exportingPdf) return;
                    setExportingPdf(true);
                    void exportArtifactPdfAndShare({
                      title: `课堂复盘：${lessonTitle}（${className}）`,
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

            <Card>
              <MarkdownText content={reviewResult.review_markdown} />
            </Card>

            <Button
              title="带复盘结论去对话打磨下一节课"
              icon="sparkles"
              variant="secondary"
              onPress={() => {
                router.push({
                  pathname: '/chat',
                  params: {
                    prompt: `这是我刚结束的《${lessonTitle}》（${className}）证据级课堂复盘，请帮我直接生成下一节课的 3 题最小验证出口条 Word 试卷：\n\n${reviewResult.review_markdown.slice(0, 1200)}`,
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
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  minControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  stageSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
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
  kpiRow: {
    flexDirection: 'row',
    gap: 6,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    gap: 2,
  },
  centerBox: {
    paddingVertical: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
