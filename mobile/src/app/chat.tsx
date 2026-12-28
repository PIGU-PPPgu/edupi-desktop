import { useQueryClient } from '@tanstack/react-query';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { endAiLiveActivity, startOrUpdateAiLiveActivity } from 'edupi-duplex-audio';
import {
  cancelMobileChatTurn,
  compactChatSession,
  deleteChatSession,
  fetchChatMessages,
  fetchChatSessions,
  forkChatSession,
  getSupabaseClient,
  parseUploadedAttachment,
  renameChatSession,
  retryMobileChatTurn,
  sendMobileChatMessage,
  setExecutionTarget,
  setThinkingLevel,
  synthesizeVoiceTts,
  transcribeVoiceAsr,
  upsertMemory,
  type ChatAttachmentPayload,
  type ChatRuntimeSummary,
  type ExecutionTarget,
  type MobileChatMessage,
  type MobileChatSession,
  type ThinkingLevel,
} from '@/api';
import { wslhApi } from '@/api/wslh';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ChatMessageBubble } from '@/components/ChatMessageBubble';
import { ChatSkillPickerSheet } from '@/components/ChatSkillPickerSheet';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { RealtimeCallModal } from '@/components/RealtimeCallModal';
import { VoiceCallModal } from '@/components/VoiceCallModal';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import {
  playBase64Audio,
  prepareCallAudioSession,
  readRecordingUriAsBase64,
  releaseCallAudioSession,
  stopActiveAudioPlayback,
} from '@/utils/audioPlayback';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import { makeUniqueRealtimeTopic, safeRemoveRealtimeChannel } from '@/utils/realtimeChannel';
import { extractAppActionBlocks } from '@/components/ChatAppActionCard';
import {
  collectAppControlSnapshot,
  consumePendingChatAttachFile,
  executeAppControlCommands,
  hasExecutedAppAction,
  markAppActionExecuted,
  subscribeAppControlEvents,
} from '@/state/appControl';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import { subscribeThinkingDisplayMode } from '@/ui/ThinkingMorphCard';
import {
  BreathingDot,
  Button,
  configureSpringLayout,
  DissolveOrb,
  EmptyState,
  extractThinkingFromMarkdown,
  GroupedList,
  IconButton,
  ListFoldFooter,
  Pill,
  ReasoningEffortSlider,
  Row,
  SearchField,
  SectionHeader,
  Sheet,
  SymbolIcon,
  VoiceGlowBar,
  getThinkingDisplayModeSync,
  loadThinkingDisplayMode,
  saveThinkingDisplayMode,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useKeyboardOverlap,
  usePaginatedList,
  useReducedMotion,
  useToast,
  type ThinkingDisplayMode,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import { getDraftSync, loadDraft, saveDraft } from '@/utils/chatDrafts';
import { extractFilesFromMarkdown } from '@/utils/chatFileBlocks';
import { mergeMonotonicMessages, mergeRealtimeMessage } from '@/utils/chatStreamMerge';

const EDITORIAL_STARTER_DECK = [
  {
    id: 'open_qb',
    icon: 'globe.asia.australia.fill' as const,
    title: '全网免登录组卷',
    sub: '搜公开真题 · 勾选直出 PDF',
    route: '/question-bank',
    prompt: null,
  },
  {
    id: 'lesson_plan',
    icon: 'doc.richtext' as const,
    title: '40 分钟备课教案',
    sub: '含重难点、提问链与随堂小测',
    route: null,
    prompt: '请帮我写一份 40 分钟教案（课题：），包含导入、例题精讲、课堂提问和 3 道随堂小测。',
  },
  {
    id: 'variant_quiz',
    icon: 'wand.and.stars' as const,
    title: '薄弱点变式小练',
    sub: '梯度出题 + Python 精确验算',
    route: null,
    prompt: '请针对薄弱知识点（ ）免登录检索 4 道梯度变式题，Python 验算后排成 A4 印刷版 PDF。',
  },
  {
    id: 'parent_msg',
    icon: 'bubble.left.and.bubble.right' as const,
    title: '高情商家长沟通',
    sub: '温和有据 · 可直接发微信',
    route: null,
    prompt: '请帮我拟一段发给家长的温和沟通消息：先肯定孩子进步，再具体说明近期需要配合的点。',
  },
] as const;

const STARTER_PROMPTS = [
  '总结本周班级学情亮点与需要重点关注的学生',
  '结合我的周课表，准备下一节课的教案与随堂小测（含答案）',
  '帮我新建一条明天截止的任务：整理期中错题讲义',
];

const WSLH_STARTER_PROMPTS = [
  '汇总今日考勤、作业缺交、值日验收、体考预警与活跃风险台账，给我一份放学前重点关注清单',
  '结合近期成绩分析、行为积分与 EduPi 学生图谱，推荐 3 位表扬对象和 1 组可优化的座位调整方案',
  '一句话批量记班务：帮我把「表扬进步学生 + 记行为分 + 新建家长跟进」一次拆成多张确认卡片',
];

const QUICK_SKILL_CHIPS: readonly { label: string; icon: string; prompt: string }[] = [
  {
    label: '全网找真题出卷',
    icon: 'globe.asia.australia.fill',
    prompt: '请全网免登录检索近三年公开真题，验算答案后直接帮我排一份可打印 PDF 练习卷（含独立解析页）。',
  },
  {
    label: 'Word 试卷',
    icon: 'doc.text.fill',
    prompt: '请帮我出一份七年级数学随堂小测可编辑 Word 试卷（含班级姓名得分栏与独立分页参考答案）。',
  },
  {
    label: 'PPT 课件',
    icon: 'rectangle.on.rectangle.angled',
    prompt: '请帮我制作一套 6 页 16:9 教学公开课 PPT 课件（含互动题与演讲者讲稿）。',
  },
  {
    label: '中文脑图',
    icon: 'point.3.connected.trianglepath.dotted',
    prompt: '请帮我生成一张清晰的中文单元知识思维导图 PNG，方便打印发给学生。',
  },
  {
    label: '英语听力 MP3',
    icon: 'waveform',
    prompt: '请帮我制作一段 0.88 倍速的男女双角色初中英语听力对话 MP3（附听力脚本和 2 道理解题）。',
  },
  {
    label: 'Python 验算',
    icon: 'function',
    prompt: '帮我精确验算题目答案，或者统计这次班级成绩的均分、波动情况和各分数段人数。',
  },
  {
    label: '智学网诊断',
    icon: 'chart.bar.doc.horizontal.fill',
    prompt: '请分析最新智学网班级学情、薄弱作业与需重点关注学生，并给出分层辅导建议。',
  },
];

const TOOL_LABELS: Record<string, string> = {
  read_skill: '加载教学 Skill',
  edupi_produce_teaching_doc: '整理并排版教学文档',
  edupi_generate_word: '生成 Word 原生公式文档 (.docx)',
  edupi_edit_docx: '原位无损精排 Word',
  edupi_generate_ppt: '制作 PPT 课件 (.pptx)',
  edupi_generate_excel: '生成 Excel 公式表 (.xlsx)',
  edupi_generate_pdf_latex: '排版印刷版 PDF',
  edupi_generate_image: '生成教学配图/图表',
  edupi_parse_document: '深度解析文档',
  edupi_python_compute: 'Python 精确验算',
  edupi_fetch_webpage: '提取网页正文',
  edupi_generate_diagram: '绘制教学图表',
  edupi_generate_audio: '生成教学音频 (.mp3)',
  edupi_bundle_files: '打包/合并备课文件',
  edupi_open_question_search: '免登录全网公开搜题',
  edupi_web_search: '免登录全网检索',
  zhixue_sync_now: '同步智学网学情',
  zhixue_class_report: '分析智学网班级成绩',
  zhixue_student_trend: '追踪智学网学生趋势',
  lookup_student: '查询学生档案',
  edupi_student_records: '读写学生图谱记录',
  edupi_update_student_profile: '新建/更新学生档案',
  edupi_create_task: '新建教学任务',
  edupi_update_task: '更新任务状态',
  edupi_calendar: '管理课表与校历',
  edupi_memory_write: '写入教学记忆',
  edupi_memory_forget: '归档教学记忆',
  edupi_facts: '捕获教学事实',
  edupi_preparation_artifact: '保存教学产物',
  edupi_classroom: '读写班级方案',
  edupi_materials: '检索材料库',
  edupi_reminders: '安排主动提醒',
  edupi_subconscious_note: '记录长期观察笔记',
  edupi_subconscious_review: '翻看近期教学发现',
  edupi_get_deliverable_policy: '查看主动交付权限与版式偏好',
  edupi_save_deliverable_spec: '记住交付版式偏好',
  edupi_propose_classroom_standard: '提炼校本评价标准',
  edupi_connectors_list: '查看中国生态连接器',
  edupi_connector_read: '检索外部生态连接器',
  edupi_connector_propose_send: '起草连接器确认卡',
  // 万事留痕班务引擎工具（12只读 + 8人工确认写入提案）
  wslh_class_brief: '读取今日班情概况',
  wslh_attendance_query: '查询班级考勤明细',
  wslh_behavior_summary: '查询行为积分排行',
  wslh_student_dossier: '查询万事留痕学生档案',
  wslh_homework_and_tasks: '查询作业与通知进度',
  wslh_risks_and_followups: '查询风险与待跟进',
  wslh_notes_and_recordings: '查询留痕与录音库',
  wslh_grades_overview: '查询成绩分析榜单',
  wslh_seating_and_timetable: '查询座位表与班级课表',
  wslh_duty_and_pe: '查询值日与体育考勤',
  wslh_praises_and_shop: '查询成长表扬与积分商城',
  wslh_heartbeat_and_reminders: '查询班务主动脉搏',
  wslh_propose_behavior_points: '起草行为积分确认卡',
  wslh_propose_praise: '起草成长表扬确认卡',
  wslh_propose_quick_note: '起草随手留痕确认卡',
  wslh_propose_followup: '起草待跟进确认卡',
  wslh_propose_risk_record: '起草风险跟进确认卡',
  wslh_propose_notice_task: '起草班级通知确认卡',
  wslh_propose_duty_verify: '起草值日验收确认卡',
  wslh_propose_seat_swap: '起草座位互换确认卡',
  // Legacy fallback names
  create_task: '新建教学任务',
  record_student_observation: '写入学情观察',
  save_teaching_memory: '保存教学记忆',
};

const THINKING_LABEL: Record<ThinkingLevel, string> = {
  off: '极速直答',
  low: '轻量思考',
  medium: '均衡思考',
  high: '深度思考',
};

const TARGET_LABEL: Record<ExecutionTarget, string> = {
  auto: '自动',
  cloud: '云端空间',
  desktop: '电脑端',
};

interface LocalAttachment extends ChatAttachmentPayload {
  id: string;
  previewUri?: string;
  parsedChars?: number;
}

interface QueuedTurn {
  id: string;
  content: string;
  attachments: LocalAttachment[];
}

function formatToolLabel(rawName: string | null): string | null {
  if (!rawName) return null;
  if (TOOL_LABELS[rawName]) return TOOL_LABELS[rawName];
  if (rawName.startsWith('mcp__')) {
    const parts = rawName.slice(5).split('__');
    return `MCP · ${parts.join('/')}`;
  }
  return rawName;
}

let localIdCounter = 0;
function nextLocalId(prefix: string): string {
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}`;
}

function isReadableTextFile(name: string, mime?: string | null): boolean {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('text/') || m.includes('json') || m.includes('xml') || m.includes('csv')) {
    return true;
  }
  return /\.(txt|md|markdown|csv|tsv|json|yaml|yml|xml|html|htm|css|js|ts|tsx|jsx|py|tex|sql|log|ics)$/iu.test(
    name,
  );
}

function isParsableBinaryDocument(name: string, mime?: string | null): boolean {
  const m = (mime || '').toLowerCase();
  if (
    m.includes('wordprocessingml') ||
    m.includes('spreadsheetml') ||
    m.includes('presentationml') ||
    m.includes('application/pdf')
  ) {
    return true;
  }
  return /\.(docx|xlsx|pptx|pdf)$/iu.test(name);
}

function isImageDocument(name: string, mime?: string | null): boolean {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|heic|heif)$/iu.test(name);
}

export default function ChatModalScreen() {
  const { colors, isDark, isPiPlanet, radii, shadows, spacing, typography } = useTheme();
  const reducedMotion = useReducedMotion();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const wslh = useWslhSession();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    sessionId?: string;
    taskId?: string;
    taskTitle?: string;
    prompt?: string;
    autoSend?: string;
    call?: string;
    sharedUri?: string;
    sharedName?: string;
    sharedMime?: string;
    extraImageUris?: string;
  }>();

  const linkedTaskId =
    typeof params.taskId === 'string' && params.taskId.trim() ? params.taskId.trim() : null;
  const linkedTaskTitle =
    typeof params.taskTitle === 'string' && params.taskTitle.trim()
      ? params.taskTitle.trim()
      : null;
  const initialPrompt =
    typeof params.prompt === 'string' && params.prompt.trim() ? params.prompt.trim() : null;
  const shouldAutoSendInitial = params.autoSend === '1' && Boolean(initialPrompt);
  const autoSentPromptRef = useRef<string | null>(null);
  const initialSessionParam =
    typeof params.sessionId === 'string' && params.sessionId.trim()
      ? params.sessionId.trim()
      : null;

  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialSessionParam);
  const [sessions, setSessions] = useState<MobileChatSession[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'running' | 'desktop'>('all');
  const [exportingSessionPdf, setExportingSessionPdf] = useState(false);
  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sessions.filter((s) => {
      if (historyFilter === 'running' && !(s.is_running || s.status === 'running')) return false;
      if (historyFilter === 'desktop' && s.source_kind !== 'desktop') return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.last_message_preview || '').toLowerCase().includes(q)
      );
    });
  }, [historyFilter, historySearch, sessions]);
  const paginatedSessions = usePaginatedList(filteredSessions, {
    initialSize: 8,
    pageSize: 8,
    resetKey: `${historyFilter}:${historySearch.trim()}`,
  });
  const [messages, setMessages] = useState<MobileChatMessage[]>([]);
  const [runtime, setRuntime] = useState<ChatRuntimeSummary>({
    desktop_online: false,
    cloud_online: false,
    execution_target: 'auto',
    thinking_level: 'off',
    active_runner_kind: null,
    active_runner_label: null,
  });
  const [thinkingLevel, setThinkingLevelState] = useState<ThinkingLevel>('off');
  const [executionTarget, setExecutionTargetState] = useState<ExecutionTarget>('auto');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [syncingHistory, setSyncingHistory] = useState(false);
  const [modelConfigOpen, setModelConfigOpen] = useState(false);
  const [harnessOpen, setHarnessOpen] = useState(false);
  const [wslhConnectOpen, setWslhConnectOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const [elapsedTick, setElapsedTick] = useState(() => Date.now());
  const isNearBottomRef = useRef(true);
  const userDraggingRef = useRef(false);
  const userScrolledAwayRef = useRef(false);
  const [callMode, setCallMode] = useState<'closed' | 'realtime' | 'deep'>(() =>
    params.call === 'realtime' ? 'realtime' : params.call === 'deep' ? 'deep' : 'closed',
  );
  const [prevCallParam, setPrevCallParam] = useState(params.call);
  if (params.call !== prevCallParam) {
    setPrevCallParam(params.call);
    if (params.call === 'realtime') {
      setCallMode('realtime');
    } else if (params.call === 'deep') {
      setCallMode('deep');
    }
  }
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [savingMemoryMsgId, setSavingMemoryMsgId] = useState<string | null>(null);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [thinkingSliderOpen, setThinkingSliderOpen] = useState(false);
  const [renamingSession, setRenamingSession] = useState<MobileChatSession | null>(null);
  const [renameText, setRenameText] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [parsingAttachment, setParsingAttachment] = useState(false);
  const [queuedTurns, setQueuedTurns] = useState<QueuedTurn[]>([]);
  const [compacting, setCompacting] = useState(false);
  const [forkingMsgId, setForkingMsgId] = useState<string | null>(null);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [thinkingDisplayMode, setThinkingDisplayMode] = useState<ThinkingDisplayMode>(() =>
    getThinkingDisplayModeSync(),
  );
  const [replayNonces, setReplayNonces] = useState<Record<string, number>>({});
  const [appActionUndoTokens, setAppActionUndoTokens] = useState<Record<string, string>>({});
  const sentTurnMessageIdsRef = useRef<Set<string>>(new Set());
  const messagesRef = useRef<MobileChatMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    let active = true;
    const unsub = subscribeThinkingDisplayMode((mode) => {
      if (active) setThinkingDisplayMode(mode);
    });
    void loadThinkingDisplayMode().then((saved) => {
      if (active) setThinkingDisplayMode(saved);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Auto-execute newly completed edupi-app-action commands once (zero replay on historical sessions!)
  useEffect(() => {
    const freshToRun: { actionId: string; summary: string; commands: Parameters<typeof executeAppControlCommands>[0] }[] = [];
    for (const msg of messages) {
      if (msg.role !== 'assistant' || msg.status !== 'completed') continue;
      if (!sentTurnMessageIdsRef.current.has(msg.message_id)) continue;
      if (!msg.content || !msg.content.includes('edupi-app-action')) continue;
      const { actions } = extractAppActionBlocks(msg.content);
      for (const act of actions) {
        if (hasExecutedAppAction(act.action_id)) continue;
        markAppActionExecuted(act.action_id);
        freshToRun.push({
          actionId: act.action_id,
          summary: act.summary,
          commands: act.commands,
        });
      }
    }
    if (freshToRun.length === 0) return;
    void (async () => {
      for (const item of freshToRun) {
        const res = await executeAppControlCommands(item.commands, {
          actionId: item.actionId,
          summary: item.summary,
        });
        if (res.undoToken) {
          setAppActionUndoTokens((prev) => ({
            ...prev,
            [item.actionId]: res.undoToken!,
          }));
        }
      }
    })();
  }, [messages]);

  // Allow Voice / Text Agent to control Chat screen drawers & close local modals cleanly
  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type === 'close_sheet') {
        const t = ev.sheet;
        if (t === 'all' || t === 'current') {
          setHistoryOpen(false);
          setSkillPickerOpen(false);
          setAttachMenuOpen(false);
          setSpaceMenuOpen(false);
          setThinkingSliderOpen(false);
          setRenamingSession(null);
        }
        if (t === 'all' || t === 'current' || t === 'ai_config') setModelConfigOpen(false);
        if (t === 'all' || t === 'current' || t === 'harness_skills') setHarnessOpen(false);
        if (t === 'all' || t === 'current' || t === 'wslh_connect') setWslhConnectOpen(false);
        if (t === 'all' || t === 'current' || t === 'connectors') setConnectorsOpen(false);
        return;
      }
      if (ev.type !== 'chat') return;
      if (ev.command.action === 'open_history') {
        setHistoryOpen(true);
      } else if (ev.command.action === 'close_history') {
        setHistoryOpen(false);
      } else if (ev.command.action === 'new_session') {
        setActiveSessionId(null);
        setMessages([]);
        setHistoryOpen(false);
      } else if (ev.command.action === 'cancel_turn') {
        const pending = [...messagesRef.current]
          .reverse()
          .find((m) => m.role === 'assistant' && (m.status === 'streaming' || m.status === 'queued'));
        if (pending && workspaceId) {
          void cancelMobileChatTurn(workspaceId, pending.message_id)
            .then(() => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.message_id === pending.message_id ? { ...m, status: 'cancelled' } : m,
                ),
              );
              showToast('已停止生成', 'info');
            })
            .catch(() => {
              showToast('取消失败', 'error');
            });
        }
      }
    });
  }, [showToast, workspaceId]);

  const handleToggleThinkingDisplay = useCallback(() => {
    triggerSelectionHaptic();
    setThinkingDisplayMode((prev) => {
      const next: ThinkingDisplayMode = prev === 'show' ? 'hide' : 'show';
      saveThinkingDisplayMode(next);
      showToast(
        next === 'show'
          ? '已开启思考过程粒子动画（完成后自动折叠）'
          : '已默认隐藏思考过程（随时可点按展开）',
        'info',
      );
      return next;
    });
  }, [showToast]);

  const composerVoiceOptions = useMemo<RecordingOptions>(
    () => ({
      extension: '.wav',
      sampleRate: 16000,
      numberOfChannels: 1,
      bitRate: 256000,
      isMeteringEnabled: true,
      android: { outputFormat: 'default', audioEncoder: 'default' },
      ios: {
        outputFormat: IOSOutputFormat.LINEARPCM,
        audioQuality: AudioQuality.HIGH,
        linearPCMBitDepth: 16,
        linearPCMIsBigEndian: false,
        linearPCMIsFloat: false,
      },
      web: { mimeType: 'audio/wav' },
    }),
    [],
  );
  const voiceRecorder = useAudioRecorder(composerVoiceOptions);
  const voiceRecorderState = useAudioRecorderState(voiceRecorder, 250);

  useEffect(() => {
    return () => {
      stopActiveAudioPlayback();
    };
  }, []);

  const handleSpeakAssistantMessage = useCallback(
    async (msgId: string, content: string) => {
      if (!workspaceId) return;
      if (speakingMsgId === msgId) {
        stopActiveAudioPlayback();
        setSpeakingMsgId(null);
        triggerLightHaptic();
        return;
      }
      stopActiveAudioPlayback();
      setSpeakingMsgId(msgId);
      triggerLightHaptic();
      try {
        const res = await synthesizeVoiceTts(workspaceId, { text: content });
        await playBase64Audio(res.audio_base64, res.mime, { keepCallSession: false });
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '语音朗读失败', 'error');
      } finally {
        setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
      }
    },
    [showToast, speakingMsgId, workspaceId],
  );

  const handleSaveMessageAsMemory = useCallback(
    async (msgId: string, content: string) => {
      if (!workspaceId) return;
      const trimmed = content.trim();
      if (!trimmed) return;
      setSavingMemoryMsgId(msgId);
      triggerLightHaptic();
      try {
        const snippet = trimmed.length > 500 ? `${trimmed.slice(0, 497)}…` : trimmed;
        await upsertMemory(workspaceId, { category: 'teaching', content: snippet });
        triggerSuccessHaptic();
        showToast('已存入工作区教学记忆库', 'success');
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '存入记忆失败', 'error');
      } finally {
        setSavingMemoryMsgId((cur) => (cur === msgId ? null : cur));
      }
    },
    [queryClient, showToast, workspaceId],
  );

  const handleReplayThinking = useCallback((msgId: string) => {
    setReplayNonces((prev) => ({
      ...prev,
      [msgId]: (prev[msgId] ?? 0) + 1,
    }));
  }, []);

  const handleOpenConnectorsSheet = useCallback(() => {
    setConnectorsOpen(true);
  }, []);

  const handleOpenModelConfigSheet = useCallback(() => {
    setModelConfigOpen(true);
  }, []);

  const draftScopeKey = useMemo(() => {
    if (linkedTaskId) return `task:${workspaceId || 'ws'}:${linkedTaskId}`;
    if (activeSessionId) return `session:${workspaceId || 'ws'}:${activeSessionId}`;
    return `new:${workspaceId || 'ws'}`;
  }, [activeSessionId, linkedTaskId, workspaceId]);

  const [draft, setDraftState] = useState(() => initialPrompt || getDraftSync(draftScopeKey));
  const draftRef = useRef(draft);
  const draftScopeRef = useRef(draftScopeKey);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const prevPendingRef = useRef(false);
  const drainingQueueRef = useRef(false);
  const lastRealtimeAtRef = useRef(0);
  const pollGenRef = useRef(0);
  const pollInFlightRef = useRef(false);
  const latestVoiceSessionIdRef = useRef<string | null>(initialSessionParam);
  const keyboardOverlap = useKeyboardOverlap(rootRef);

  useEffect(() => {
    latestVoiceSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  const syncRuntimeControls = useCallback((nextRuntime: ChatRuntimeSummary) => {
    setRuntime(nextRuntime);
    if (nextRuntime.thinking_level) {
      setThinkingLevelState(nextRuntime.thinking_level);
    }
    if (nextRuntime.execution_target) {
      setExecutionTargetState(nextRuntime.execution_target);
    }
  }, []);

  const setDraft = useCallback(
    (next: string) => {
      draftRef.current = next;
      setDraftState(next);
      saveDraft(draftScopeKey, next);
    },
    [draftScopeKey],
  );

  const appendDraft = useCallback(
    (chunk: string) => {
      const clean = chunk.trim();
      if (!clean) return;
      const base = draftRef.current.trim();
      const next = base ? `${base}\n${clean}` : clean;
      draftRef.current = next;
      setDraftState(next);
      saveDraft(draftScopeKey, next);
    },
    [draftScopeKey],
  );

  useEffect(() => {
    const scopeChanged = draftScopeRef.current !== draftScopeKey;
    draftScopeRef.current = draftScopeKey;
    if (initialPrompt && !getDraftSync(draftScopeKey)) {
      return;
    }
    let mounted = true;
    const scopeSnap = draftScopeKey;
    void loadDraft(scopeSnap).then((saved) => {
      if (!mounted || draftScopeRef.current !== scopeSnap) return;
      // Never clobber text the user just dictated/typed while async SecureStore load was in flight
      if (!scopeChanged && draftRef.current.trim().length > 0 && saved.length === 0) return;
      draftRef.current = saved;
      setDraftState(saved);
    });
    return () => {
      mounted = false;
    };
  }, [draftScopeKey, initialPrompt]);

  const handledSharedUriRef = useRef<string | null>(null);

  const ingestIncomingLocalFile = useCallback(
    async (input: { uri: string; fileName: string; mime: string; sourceLabel?: string }) => {
      if (!workspaceId || !input.uri) return;
      const { uri, fileName, mime } = input;
      const srcTag = input.sourceLabel || '分享';
      try {
        const f = new ExpoFile(uri);
        const isImg = mime.startsWith('image/') || /\.(jpg|jpeg|png|heic|webp)$/i.test(fileName);
        if (isImg) {
          if (/\.(heic|heif)$/iu.test(fileName) || mime.toLowerCase().includes('heic') || mime.toLowerCase().includes('heif')) {
            showToast(`「${fileName}」为苹果 HEIC 原图，请在对话中点「+ → 从相册选择图片」自动转码发送`, 'warning');
            return;
          }
          const b64 = await f.base64();
          const finalMime = mime.startsWith('image/')
            ? mime
            : /\.png$/iu.test(fileName)
              ? 'image/png'
              : /\.webp$/iu.test(fileName)
                ? 'image/webp'
                : 'image/jpeg';
          const dataUrl = `data:${finalMime};base64,${b64}`;
          if (dataUrl.length > 4_400_000) {
            showToast(`${srcTag}图片「${fileName}」过大（超过 4.4MB），请改从相册选取压缩导入`, 'warning');
            return;
          }
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: nextLocalId('share-img'),
              kind: 'image',
              name: fileName,
              mime_type: finalMime,
              data_url: dataUrl,
              previewUri: uri,
            },
          ]);
          showToast(`已载入${srcTag}图片「${fileName}」`, 'info');
          return;
        }
        if (isReadableTextFile(fileName, mime)) {
          let textContent = '';
          try {
            textContent = (await f.text()).trim();
          } catch {
            textContent = '';
          }
          if ((!textContent || textContent.includes('\uFFFD')) && workspaceId) {
            try {
              const b64 = await f.base64();
              const parsed = await parseUploadedAttachment(workspaceId, fileName, b64);
              const extracted = (parsed.extracted_text || '').trim();
              if (parsed.char_count > 0 && extracted) textContent = extracted;
            } catch {
              // keep local decode fallback
            }
          }
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: nextLocalId('share-txt'),
              kind: 'file',
              name: fileName,
              mime_type: mime,
              text_content: textContent.slice(0, 14_000),
            },
          ]);
          showToast(`已载入${srcTag}文档「${fileName}」`, 'info');
          return;
        }
        if (isParsableBinaryDocument(fileName, mime)) {
          const fileSize = typeof f.size === 'number' ? f.size : 0;
          if (fileSize <= 10 * 1024 * 1024) {
            setParsingAttachment(true);
            showToast(`正在深度解析「${fileName}」…`, 'info');
            try {
              const b64 = await f.base64();
              const parsed = await parseUploadedAttachment(workspaceId, fileName, b64);
              const extracted = (parsed.extracted_text || '').trim();
              const isScannedOrEmpty =
                !extracted ||
                parsed.char_count <= 0 ||
                extracted.startsWith('（未能从该文件提取到可读文本');
              setAttachments((prev) => [
                ...prev.slice(0, 3),
                {
                  id: nextLocalId('share-bin'),
                  kind: 'file',
                  name: fileName,
                  mime_type: mime,
                  text_content: isScannedOrEmpty
                    ? `[${srcTag}文档「${fileName}」未检测到可选中文本（疑似图片扫描件），建议截屏或拍照后发送图片给小派识别。]`
                    : extracted.slice(0, 14_000),
                  size_bytes: fileSize || undefined,
                  ...(parsed.source_storage_path ? { source_storage_path: parsed.source_storage_path } : {}),
                  ...(isScannedOrEmpty ? {} : { parsedChars: parsed.char_count }),
                },
              ]);
              showToast(
                isScannedOrEmpty
                  ? `「${fileName}」疑似纯图片扫描件，建议截屏发图片给小派识别`
                  : `已解析「${fileName}」（${parsed.char_count} 字），可直接让小派改题或出变式`,
                isScannedOrEmpty ? 'warning' : 'success',
              );
              return;
            } catch (parseErr) {
              const msg = parseErr instanceof Error ? parseErr.message : '解析失败';
              setAttachments((prev) => [
                ...prev.slice(0, 3),
                {
                  id: nextLocalId('share-bin-fallback'),
                  kind: 'file',
                  name: fileName,
                  mime_type: mime,
                  text_content: `[${srcTag}的文档：${fileName} (${mime})；云端直解析失败：${msg}]`,
                },
              ]);
              showToast(`已附加「${fileName}」（未能直提取正文）`, 'warning');
              return;
            } finally {
              setParsingAttachment(false);
            }
          }
        }
        setAttachments((prev) => [
          ...prev.slice(0, 3),
          {
            id: nextLocalId('share-doc'),
            kind: 'file',
            name: fileName,
            mime_type: mime,
            text_content: `[${srcTag}的附件：${fileName} (${mime})]`,
          },
        ]);
        showToast(`已附加「${fileName}」`, 'info');
      } catch {
        showToast(`已接收${srcTag}文件，但本地读取受限`, 'warning');
      }
    },
    [showToast, workspaceId],
  );

  // Auto-attach incoming image/file shared from WeChat/Files via iOS Share Extension
  // and M130: also attach extra photos (pages #2..#4) forwarded from QuickSnapSheet.
  useEffect(() => {
    const uri = typeof params.sharedUri === 'string' ? params.sharedUri.trim() : '';
    const extraRaw = typeof params.extraImageUris === 'string' ? params.extraImageUris.trim() : '';
    const dedupeKey = `${uri}|${extraRaw}`;
    if (!uri || !workspaceId || handledSharedUriRef.current === dedupeKey) return;
    handledSharedUriRef.current = dedupeKey;
    const fileName =
      typeof params.sharedName === 'string' && params.sharedName.trim()
        ? params.sharedName.trim()
        : 'shared-attachment';
    const mime =
      typeof params.sharedMime === 'string' && params.sharedMime.trim()
        ? params.sharedMime.trim()
        : 'application/octet-stream';

    let extraUris: string[] = [];
    if (extraRaw) {
      try {
        const parsed = JSON.parse(extraRaw);
        if (Array.isArray(parsed)) {
          extraUris = parsed
            .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
            .map((item) => item.trim())
            .filter((item) => item !== uri)
            .slice(0, 3);
        }
      } catch {
        extraUris = [];
      }
    }

    void (async () => {
      await ingestIncomingLocalFile({ uri, fileName, mime, sourceLabel: '分享' });
      for (let i = 0; i < extraUris.length; i += 1) {
        const nextUri = extraUris[i];
        const lower = nextUri.toLowerCase();
        const nextMime = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
        const nextExt = nextMime === 'image/png' ? 'png' : nextMime === 'image/webp' ? 'webp' : 'jpg';
        await ingestIncomingLocalFile({
          uri: nextUri,
          fileName: `附页_${i + 2}.${nextExt}`,
          mime: nextMime,
          sourceLabel: '续拍',
        });
      }
    })();
  }, [
    ingestIncomingLocalFile,
    params.extraImageUris,
    params.sharedMime,
    params.sharedName,
    params.sharedUri,
    workspaceId,
  ]);

  // M62: Receive downloaded paper/resource files sent back from InAppBrowserSheet
  useEffect(() => {
    if (!workspaceId) return;
    const drainTimer = setTimeout(() => {
      const pending = consumePendingChatAttachFile();
      if (pending) {
        void ingestIncomingLocalFile({
          uri: pending.uri,
          fileName: pending.fileName,
          mime: pending.mimeType,
          sourceLabel: '题库下载',
        });
      }
    }, 0);
    const unsub = subscribeAppControlEvents((ev) => {
      if (ev.type !== 'chat_attach_file') return;
      const target = consumePendingChatAttachFile() ?? ev.file;
      void ingestIncomingLocalFile({
        uri: target.uri,
        fileName: target.fileName,
        mime: target.mimeType,
        sourceLabel: '题库下载',
      });
    });
    return () => {
      clearTimeout(drainTimer);
      unsub();
    };
  }, [ingestIncomingLocalFile, workspaceId]);

  // Smoothly scroll conversation into view whenever the software keyboard rises
  useEffect(() => {
    if (keyboardOverlap > 0 && messages.length > 0) {
      const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 90);
      return () => clearTimeout(timer);
    }
  }, [keyboardOverlap, messages.length]);

  const refreshSessions = useCallback(async () => {
    if (!workspaceId) return;
    setSyncingHistory(true);
    try {
      const res = await fetchChatSessions(workspaceId);
      setSessions(res.sessions);
      syncRuntimeControls(res.runtime);
    } catch {
      // ignore transient error
    } finally {
      setSyncingHistory(false);
    }
  }, [syncRuntimeControls, workspaceId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!workspaceId) {
        if (active) setLoading(false);
        return;
      }
      try {
        if (linkedTaskId) {
          const res = await fetchChatMessages(workspaceId, { taskId: linkedTaskId });
          if (!active) return;
          syncRuntimeControls(res.runtime);
          if (res.session) {
            setActiveSessionId(res.session.session_id);
            setMessages(res.messages);
          } else {
            setMessages([]);
          }
        } else if (activeSessionId) {
          const res = await fetchChatMessages(workspaceId, { sessionId: activeSessionId });
          if (!active) return;
          syncRuntimeControls(res.runtime);
          setMessages(res.messages);
        } else {
          const res = await fetchChatSessions(workspaceId);
          if (!active) return;
          setSessions(res.sessions);
          syncRuntimeControls(res.runtime);
          setMessages([]);
        }
      } catch (err) {
        if (active) {
          showToast(err instanceof Error ? err.message : '加载对话失败', 'error');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeSessionId, linkedTaskId, showToast, syncRuntimeControls, workspaceId]);

  const activePendingMessage = useMemo(
    () =>
      [...messages]
        .reverse()
        .find((m) => m.role === 'assistant' && (m.status === 'queued' || m.status === 'streaming')) ??
      null,
    [messages],
  );
  const hasPendingTurn = Boolean(activePendingMessage);

  // Supabase Realtime subscription + monotonic resilient polling fallback (zero end-of-stream flicker!)
  useEffect(() => {
    if (!workspaceId || !activeSessionId) return;
    pollGenRef.current += 1;
    lastRealtimeAtRef.current = 0;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(makeUniqueRealtimeTopic(`mobile-chat:${workspaceId}:${activeSessionId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'edupi',
          table: 'chat_messages',
          filter: `session_id=eq.${activeSessionId}`,
        },
        (payload) => {
          const row = payload.new as MobileChatMessage | undefined;
          if (!row?.message_id) return;
          lastRealtimeAtRef.current = Date.now();
          setMessages((prev) => mergeRealtimeMessage(prev, row));
        },
      )
      .subscribe();

    return () => {
      safeRemoveRealtimeChannel(supabase, channel);
    };
  }, [activeSessionId, workspaceId]);

  useEffect(() => {
    if (!workspaceId || !activeSessionId || !hasPendingTurn) return;
    const sessionSnap = activeSessionId;
    const interval = setInterval(() => {
      // M105: Faster 900ms resilient fallback poll whenever Realtime hasn't pushed in the last 750ms
      if (Date.now() - lastRealtimeAtRef.current < 750) return;
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      const gen = pollGenRef.current;
      void fetchChatMessages(workspaceId, { sessionId: sessionSnap })
        .then((res) => {
          if (gen !== pollGenRef.current) return;
          setMessages((prev) => mergeMonotonicMessages(prev, res.messages));
          setRuntime((prev) =>
            prev.cloud_online === res.runtime.cloud_online &&
            prev.desktop_online === res.runtime.desktop_online &&
            prev.active_runner_label === res.runtime.active_runner_label
              ? prev
              : res.runtime,
          );
        })
        .catch(() => {})
        .finally(() => {
          pollInFlightRef.current = false;
        });
    }, 900);
    return () => clearInterval(interval);
  }, [activeSessionId, hasPendingTurn, workspaceId]);

  const lastMessageRole = messages.length > 0 ? messages[messages.length - 1]?.role : null;
  useEffect(() => {
    if (messages.length === 0) {
      userScrolledAwayRef.current = false;
      isNearBottomRef.current = true;
      return;
    }
    if (lastMessageRole === 'user') {
      userScrolledAwayRef.current = false;
      isNearBottomRef.current = true;
      const t = setTimeout(() => {
        setShowScrollBottomBtn(false);
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 60);
      return () => clearTimeout(t);
    }
    if (isNearBottomRef.current && !userScrolledAwayRef.current && !userDraggingRef.current) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [lastMessageRole, messages.length]);

  // 1s live elapsed timer while AI is actively working on a turn
  useEffect(() => {
    if (!hasPendingTurn) return;
    const t0 = setTimeout(() => setElapsedTick(Date.now()), 0);
    const id = setInterval(() => setElapsedTick(Date.now()), 1000);
    return () => {
      clearTimeout(t0);
      clearInterval(id);
    };
  }, [hasPendingTurn]);

  // REAL iOS Dynamic Island & Lock Screen Live Activity sync directly from active chat turn!
  // Deduplicated by signature so streaming chunks do NOT spam Swift ActivityKit IPC or App Group disk writes.
  const lastLiveMsgIdRef = useRef<string | null>(null);
  const lastLiveSessionIdRef = useRef<string | null>(null);
  const lastLiveSigRef = useRef<string>('');
  useEffect(() => {
    const activeSessTitle =
      sessions.find((s) => s.session_id === activeSessionId)?.title ||
      linkedTaskTitle ||
      '小派 AI 协作';

    if (activePendingMessage && activeSessionId) {
      lastLiveMsgIdRef.current = activePendingMessage.message_id;
      lastLiveSessionIdRef.current = activeSessionId;
      const liveToolProgress =
        activePendingMessage.tool_status && activePendingMessage.tool_status !== 'running'
          ? activePendingMessage.tool_status
          : null;
      const toolLabel =
        liveToolProgress ||
        (activePendingMessage.tool_name && TOOL_LABELS[activePendingMessage.tool_name]
          ? TOOL_LABELS[activePendingMessage.tool_name]
          : activePendingMessage.status === 'queued'
            ? '已入队等待执行…'
            : '正在思考与生成…');
      const runnerLabel = activePendingMessage.runner_kind === 'desktop' ? '电脑端' : '云端';
      const progress =
        activePendingMessage.status === 'queued'
          ? 0.2
          : activePendingMessage.tool_name
            ? 0.68
            : activePendingMessage.content.length > 60
              ? 0.82
              : 0.45;
      const liveSig = `${activeSessionId}|${activePendingMessage.message_id}|${activePendingMessage.status}|${toolLabel}|${progress}`;
      if (liveSig !== lastLiveSigRef.current) {
        lastLiveSigRef.current = liveSig;
        const startedMs = Date.parse(activePendingMessage.created_at || '');
        startOrUpdateAiLiveActivity({
          sessionId: activeSessionId,
          activityKind: activePendingMessage.tool_name?.startsWith('zhixue_') ? 'zhixue_sync' : 'ai_task',
          status: activePendingMessage.status === 'queued' ? 'queued' : 'running',
          taskTitle: activeSessTitle,
          stepText: toolLabel,
          runnerLabel,
          progress,
          startedAtEpoch: Number.isFinite(startedMs) ? startedMs / 1000 : Date.now() / 1000,
        });
        patchEduPiWidgetSnapshot({
          aiRunningTitle: activeSessTitle,
          aiRunningStep: toolLabel,
          aiRunningSessionId: activeSessionId,
        });
      }
      return;
    }

    if (lastLiveMsgIdRef.current) {
      lastLiveSigRef.current = '';
      const finishedMsg = messages.find((m) => m.message_id === lastLiveMsgIdRef.current);
      const sid = lastLiveSessionIdRef.current || activeSessionId || '';
      lastLiveMsgIdRef.current = null;
      lastLiveSessionIdRef.current = null;
      if (finishedMsg?.status === 'completed') {
        const files = extractFilesFromMarkdown(finishedMsg.content || '').files;
        const firstFileName = files[0]?.file_name || files[0]?.title || null;
        endAiLiveActivity({
          sessionId: sid,
          status: 'completed',
          taskTitle: activeSessTitle,
          stepText: firstFileName ? `已生成 ${firstFileName} · 点此查看或发微信` : '回答已完成 · 点此查看',
          fileName: firstFileName,
          dismissAfterSeconds: 25,
        });
        patchEduPiWidgetSnapshot({
          aiRunningTitle: undefined,
          aiRunningStep: undefined,
          aiRunningSessionId: undefined,
          ...(firstFileName ? { aiLastFileName: firstFileName } : {}),
        });
      } else if (finishedMsg?.status === 'cancelled') {
        endAiLiveActivity({
          sessionId: sid,
          status: 'error',
          taskTitle: activeSessTitle,
          stepText: '已停止生成',
          dismissAfterSeconds: 0,
        });
        patchEduPiWidgetSnapshot({
          aiRunningTitle: undefined,
          aiRunningStep: undefined,
          aiRunningSessionId: undefined,
        });
      } else if (finishedMsg?.status === 'error') {
        endAiLiveActivity({
          sessionId: sid,
          status: 'error',
          taskTitle: activeSessTitle,
          stepText: finishedMsg.error_message || '执行遇到错误，可点重刷',
          dismissAfterSeconds: 10,
        });
        patchEduPiWidgetSnapshot({
          aiRunningTitle: undefined,
          aiRunningStep: undefined,
          aiRunningSessionId: undefined,
        });
      }
    }
  }, [activePendingMessage, activeSessionId, linkedTaskTitle, messages, sessions]);

  const dispatchTurn = useCallback(
    async (opts: {
      content: string;
      attachments?: LocalAttachment[];
      steerMessageId?: string | null;
      clearComposer?: boolean;
    }) => {
      const content = opts.content.trim();
      const atts = opts.attachments ?? [];
      if ((!content && atts.length === 0) || !workspaceId) return;

      if (executionTarget === 'cloud' && !runtime.cloud_online) {
        showToast('云端空间尚未配置模型 API，请先配置', 'warning');
        setModelConfigOpen(true);
        return;
      }
      if (executionTarget === 'auto' && !runtime.desktop_online && !runtime.cloud_online) {
        showToast('请先配置云端 AI 模型，或开启桌面端', 'warning');
        setModelConfigOpen(true);
        return;
      }

      setSending(true);
      triggerLightHaptic();
      isNearBottomRef.current = true;

      // 0ms Optimistic User + Pending Assistant bubbles so Send feels instantaneous!
      const optUserId = `opt-u-${Date.now()}`;
      const optAssistantId = `opt-a-${Date.now()}`;
      const nowIso = new Date().toISOString();
      const prevDraft = opts.clearComposer ? content : null;
      const prevAtts = opts.clearComposer ? atts : null;
      if (opts.clearComposer) {
        setDraft('');
        setAttachments([]);
      }
      const optAttBadges = atts.map((a) => `${a.kind === 'image' ? '🖼' : '📄'} ${a.name}`);
      const optUserContent = [
        content || (atts.length > 0 ? `请查看并分析我上传的 ${atts.length} 份附件。` : ''),
        ...(optAttBadges.length > 0 ? [`\n📎 附件：${optAttBadges.join(' · ')}`] : []),
      ].join('\n');
      setMessages((prev) => {
        const updatedPrev = opts.steerMessageId
          ? prev.map((m) =>
              m.message_id === opts.steerMessageId ? { ...m, status: 'cancelled' as const } : m,
            )
          : prev;
        return [
          ...updatedPrev,
          {
            message_id: optUserId,
            session_id: activeSessionId || 'pending',
            role: 'user',
            content: optUserContent,
            status: 'completed',
            runner_kind: null,
            runner_id: null,
            tool_name: null,
            tool_status: null,
            error_message: null,
            created_at: nowIso,
            updated_at: nowIso,
          },
          {
            message_id: optAssistantId,
            session_id: activeSessionId || 'pending',
            role: 'assistant',
            content: '',
            status: 'queued',
            runner_kind: executionTarget === 'desktop' ? 'desktop' : 'cloud',
            runner_id: null,
            tool_name: null,
            tool_status: '正在发送指令并唤醒小派…',
            error_message: null,
            created_at: nowIso,
            updated_at: nowIso,
          },
        ];
      });
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);

      try {
        const res = await sendMobileChatMessage(workspaceId, {
          content,
          sessionId: activeSessionId,
          linkedTaskId,
          title: linkedTaskTitle || undefined,
          thinkingLevel,
          executionTarget,
          steerMessageId: opts.steerMessageId || undefined,
          attachments: atts.map(({ id: _id, previewUri: _uri, ...rest }) => rest),
          wslhSessionToken: wslh.getSessionToken(),
          clientAppState: collectAppControlSnapshot() as unknown as Record<string, unknown>,
        });
        if (res.assistant_message?.message_id) {
          sentTurnMessageIdsRef.current.add(res.assistant_message.message_id);
        }
        setActiveSessionId(res.session.session_id);
        setRuntime(res.runtime);
        setMessages((prev) => {
          const withoutOpt = prev.filter(
            (m) => m.message_id !== optUserId && m.message_id !== optAssistantId,
          );
          const ids = new Set(withoutOpt.map((m) => m.message_id));
          const next = [...withoutOpt];
          if (!ids.has(res.user_message.message_id)) next.push(res.user_message);
          if (!ids.has(res.assistant_message.message_id)) next.push(res.assistant_message);
          return next;
        });
        triggerSuccessHaptic();
        if (executionTarget === 'desktop' && !res.runtime.desktop_online) {
          showToast('已排队等待电脑端上线，也可点击消息中的「立即云端执行」', 'info');
        }
      } catch (err) {
        // Before rolling back optimistic bubbles on a flaky network/timeout error, check whether the server
        // actually committed our message — prevents the "disappeared from chat UI but arrived on server" ghost state!
        let reconciledFromServer = false;
        if (activeSessionId && workspaceId) {
          try {
            const verifyRes = await fetchChatMessages(workspaceId, { sessionId: activeSessionId });
            const matchedUser = [...verifyRes.messages]
              .reverse()
              .find(
                (m) =>
                  m.role === 'user' &&
                  m.content.trim().startsWith(content.slice(0, 60)) &&
                  Date.now() - Date.parse(m.created_at || '') < 90_000,
              );
            if (matchedUser) {
              reconciledFromServer = true;
              setRuntime(verifyRes.runtime);
              setMessages((prev) => {
                const withoutOpt = prev.filter(
                  (m) => m.message_id !== optUserId && m.message_id !== optAssistantId,
                );
                return mergeMonotonicMessages(withoutOpt, verifyRes.messages);
              });
              triggerSuccessHaptic();
              showToast('网络波动后已自动找回并同步刚才的消息', 'info');
            }
          } catch {
            // Truly offline — fall through to normal rollback
          }
        }
        if (!reconciledFromServer) {
          // Roll back optimistic bubbles & restore draft so zero user text is lost
          setMessages((prev) =>
            prev.filter((m) => m.message_id !== optUserId && m.message_id !== optAssistantId),
          );
          if (prevDraft !== null) setDraft(prevDraft);
          if (prevAtts !== null) setAttachments(prevAtts);
          triggerErrorHaptic();
          const errMsg = err instanceof Error ? err.message : '发送失败，草稿已保留';
          if (errMsg.includes('API Key') || errMsg.includes('byok_required')) {
            Alert.alert('需先配置您的模型 API Key', errMsg, [
              { text: '稍后', style: 'cancel' },
              { text: '去配置 Key', onPress: () => setModelConfigOpen(true) },
            ]);
          } else {
            showToast(errMsg, 'error');
          }
        }
      } finally {
        setSending(false);
      }
    },
    [
      activeSessionId,
      executionTarget,
      linkedTaskId,
      linkedTaskTitle,
      runtime.cloud_online,
      runtime.desktop_online,
      setDraft,
      showToast,
      thinkingLevel,
      workspaceId,
      wslh,
    ],
  );

  // When a pending turn finishes: refresh workspace data + auto-drain next queued follow-up message!
  useEffect(() => {
    const justFinished = prevPendingRef.current && !hasPendingTurn;
    prevPendingRef.current = hasPendingTurn;

    if (justFinished && workspaceId) {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.facts(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reminders(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.chatSessions(workspaceId) }),
      ]);
    }

    if (justFinished && queuedTurns.length > 0 && !drainingQueueRef.current && !sending) {
      drainingQueueRef.current = true;
      const [nextItem, ...rest] = queuedTurns;
      setQueuedTurns(rest);
      void dispatchTurn({
        content: nextItem.content,
        attachments: nextItem.attachments,
      }).finally(() => {
        drainingQueueRef.current = false;
      });
    }
  }, [dispatchTurn, hasPendingTurn, queryClient, queuedTurns, sending, workspaceId]);

  const handlePrimarySend = async (overrideText?: string) => {
    const content = (overrideText ?? draft).trim();
    if (!content && attachments.length === 0) return;
    if (sending) return;
    if (parsingAttachment && !overrideText) {
      showToast('正在解析上传的文档，请稍候片刻再发送…', 'info');
      return;
    }

    // If a turn is already streaming/queued and user taps primary send, queue as follow-up!
    if (hasPendingTurn && !overrideText) {
      const nextItem: QueuedTurn = {
        id: nextLocalId('q'),
        content,
        attachments: [...attachments],
      };
      setQueuedTurns((prev) => [...prev, nextItem]);
      setDraft('');
      setAttachments([]);
      triggerSelectionHaptic();
      showToast('已加入发送队列，本轮结束后自动发送', 'info');
      return;
    }

    await dispatchTurn({
      content,
      attachments: overrideText ? [] : attachments,
      clearComposer: !overrideText,
    });
  };

  // M107: Auto-dispatch structured prompts sent from Open Question Workbench / Student Dossier / Homework Remediation
  useEffect(() => {
    if (!shouldAutoSendInitial || !initialPrompt || !workspaceId || loading || sending || hasPendingTurn) {
      return;
    }
    if (autoSentPromptRef.current === initialPrompt) return;
    autoSentPromptRef.current = initialPrompt;
    const t = setTimeout(() => {
      void dispatchTurn({ content: initialPrompt, clearComposer: true });
    }, 120);
    return () => clearTimeout(t);
  }, [dispatchTurn, hasPendingTurn, initialPrompt, loading, sending, shouldAutoSendInitial, workspaceId]);

  const handleSteerNow = async () => {
    const content = draft.trim();
    if ((!content && attachments.length === 0) || sending) return;
    if (parsingAttachment) {
      showToast('正在解析上传的文档，请稍候片刻再发送…', 'info');
      return;
    }
    await dispatchTurn({
      content,
      attachments,
      steerMessageId: activePendingMessage?.message_id ?? null,
      clearComposer: true,
    });
  };

  const handleSteerQueuedItem = async (item: QueuedTurn) => {
    if (sending) return;
    setQueuedTurns((prev) => prev.filter((q) => q.id !== item.id));
    await dispatchTurn({
      content: item.content,
      attachments: item.attachments,
      steerMessageId: activePendingMessage?.message_id ?? null,
    });
  };

  const handleSelectThinking = async (next: ThinkingLevel) => {
    setThinkingLevelState(next);
    if (!workspaceId) return;
    try {
      await setThinkingLevel(workspaceId, next);
      void queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
      showToast(`已切换${THINKING_LABEL[next]}`, 'info');
    } catch {
      showToast('思考深度将在本轮生效', 'info');
    }
  };

  const handleSelectExecutionTarget = async (next: ExecutionTarget) => {
    if (!workspaceId) return;
    setExecutionTargetState(next);
    setSpaceMenuOpen(false);
    triggerSelectionHaptic();
    try {
      const res = await setExecutionTarget(workspaceId, next);
      if (res.runtime) setRuntime(res.runtime);
      void queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) });
      showToast(`运行空间已切换为：${TARGET_LABEL[next]}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换失败', 'error');
    }
  };

  const handlePickPhotos = async (fromCamera: boolean) => {
    setAttachMenuOpen(false);
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(fromCamera ? '请在系统设置中允许访问相机' : '请在系统设置中允许访问相册', 'warning');
        return;
      }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.65,
            base64: true,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.65,
            base64: true,
            allowsMultipleSelection: true,
            selectionLimit: Math.max(1, 4 - attachments.length),
          });
      if (res.canceled || !res.assets?.length) return;
      const added: LocalAttachment[] = [];
      for (const asset of res.assets) {
        const mime = asset.mimeType || 'image/jpeg';
        const name = asset.fileName || `照片_${Date.now().toString().slice(-4)}.jpg`;
        const dataUrl = asset.base64 ? `data:${mime};base64,${asset.base64}` : undefined;
        if (dataUrl && dataUrl.length > 4_400_000) {
          showToast(`「${name}」图片过大（超过 4.4MB），请裁切后再发`, 'warning');
          continue;
        }
        added.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'image',
          name,
          mime_type: mime,
          data_url: dataUrl,
          previewUri: asset.uri,
          size_bytes: asset.fileSize,
        });
      }
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '选取照片失败', 'error');
    }
  };

  const handlePickDocument = async () => {
    setAttachMenuOpen(false);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (res.canceled || !res.assets?.length) return;
      setParsingAttachment(true);
      const added: LocalAttachment[] = [];
      for (const asset of res.assets.slice(0, 4)) {
        const name = asset.name || '未命名文件';
        const mime = asset.mimeType || 'application/octet-stream';
        const sizeBytes = asset.size ?? 0;

        // 1. Image picked via Files app -> attach as native vision image so OCR/VLM can read it!
        if (isImageDocument(name, mime)) {
          if (/\.(heic|heif)$/iu.test(name) || mime.toLowerCase().includes('heic') || mime.toLowerCase().includes('heif')) {
            showToast(`「${name}」为苹果 HEIC 原图，请改用「从相册选择图片」自动转码发送`, 'warning');
            continue;
          }
          if (sizeBytes > 3.2 * 1024 * 1024) {
            showToast(`「${name}」图片过大，请用「从相册选择图片」压缩导入`, 'warning');
            continue;
          }
          try {
            const b64 = await new ExpoFile(asset.uri).base64();
            const resolvedMime = mime.startsWith('image/')
              ? mime
              : /\.png$/iu.test(name)
                ? 'image/png'
                : /\.webp$/iu.test(name)
                  ? 'image/webp'
                  : 'image/jpeg';
            const dataUrl = `data:${resolvedMime};base64,${b64}`;
            if (dataUrl.length > 4_400_000) {
              showToast(`「${name}」图片过大，请改用「从相册选择图片」压缩导入`, 'warning');
              continue;
            }
            added.push({
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'image',
              name,
              mime_type: resolvedMime,
              data_url: dataUrl,
              previewUri: asset.uri,
              size_bytes: asset.size,
            });
            showToast(`已附加图片「${name}」`, 'success');
            continue;
          } catch {
            showToast(`读取图片「${name}」失败，请重试`, 'warning');
            continue;
          }
        }

        // 2. Legacy .doc binary warning
        if (/\.doc$/iu.test(name) && !/\.docx$/iu.test(name)) {
          showToast(`「${name}」为旧版 .doc 格式，请先另存为 .docx 或截图发给小派`, 'warning');
          continue;
        }

        let textContent: string | undefined;
        let parsedChars: number | undefined;
        let sourceStoragePath: string | undefined;
        if (isReadableTextFile(name, mime)) {
          let needsCloudDecode = false;
          try {
            const resp = await fetch(asset.uri);
            const rawText = await resp.text();
            if (rawText.trim()) {
              if (rawText.includes('\uFFFD') && workspaceId && sizeBytes <= 10 * 1024 * 1024) {
                needsCloudDecode = true;
              } else {
                textContent = rawText.slice(0, 14_000);
                parsedChars = rawText.trim().length;
              }
            }
          } catch {
            needsCloudDecode = Boolean(workspaceId);
          }
          if (needsCloudDecode && workspaceId) {
            try {
              const b64 = await new ExpoFile(asset.uri).base64();
              const parsed = await parseUploadedAttachment(workspaceId, name, b64);
              const extracted = (parsed.extracted_text || '').trim();
              if (parsed.source_storage_path) {
                sourceStoragePath = parsed.source_storage_path;
              }
              if (parsed.char_count > 0 && extracted) {
                textContent = extracted.slice(0, 14_000);
                parsedChars = parsed.char_count;
              }
            } catch {
              // keep fallback below
            }
          }
        } else if (isParsableBinaryDocument(name, mime) && workspaceId) {
          if (sizeBytes > 10 * 1024 * 1024) {
            textContent = `[文件「${name}」超过 10MB 聊天直传上限，建议在「积累 → 材料库」上传后让小派深度解析。]`;
            showToast(`「${name}」超过 10MB，建议传至材料库`, 'warning');
          } else {
            showToast(`正在解析「${name}」…`, 'info');
            try {
              const b64 = await new ExpoFile(asset.uri).base64();
              const parsed = await parseUploadedAttachment(workspaceId, name, b64);
              const extracted = (parsed.extracted_text || '').trim();
              if (parsed.source_storage_path) {
                sourceStoragePath = parsed.source_storage_path;
              }
              const isScannedOrEmpty =
                !extracted ||
                parsed.char_count <= 0 ||
                extracted.startsWith('（未能从该文件提取到可读文本');
              if (isScannedOrEmpty) {
                textContent = `[文档「${name}」未检测到可选中文字（疑似图片扫描版 PDF），建议截屏或拍照后点「选图片」发送给小派做视觉识别。]`;
                showToast(`「${name}」疑似纯图片扫描件，建议截屏发图片给小派识别`, 'warning');
              } else {
                textContent = extracted.slice(0, 14_000);
                parsedChars = parsed.char_count;
                showToast(`已解析「${name}」（${parsed.char_count} 字）`, 'success');
              }
            } catch (parseErr) {
              const errMsg = parseErr instanceof Error ? parseErr.message : '解析失败';
              textContent = `[文档：${name} (${mime}${sizeBytes ? `, ${Math.round(sizeBytes / 1024)}KB` : ''})；直解析失败：${errMsg}]`;
              showToast(`「${name}」解析未完成，已附加文件信息`, 'warning');
            }
          }
        } else {
          textContent = `[附件：${name} (${mime}${asset.size ? `, ${Math.round(asset.size / 1024)}KB` : ''})]`;
        }
        added.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'file',
          name,
          mime_type: mime,
          text_content: textContent,
          size_bytes: asset.size,
          ...(sourceStoragePath ? { source_storage_path: sourceStoragePath } : {}),
          ...(parsedChars ? { parsedChars } : {}),
        });
      }
      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added].slice(0, 6));
        triggerSuccessHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导入文件失败', 'error');
    } finally {
      setParsingAttachment(false);
    }
  };

  const handleRetry = async (messageId: string) => {
    if (!workspaceId) return;
    if (messageId.startsWith('opt-')) {
      showToast('正在等待服务端确认上一条消息，请稍候片刻', 'info');
      return;
    }
    try {
      pollGenRef.current += 1;
      lastRealtimeAtRef.current = 0;
      sentTurnMessageIdsRef.current.add(messageId);
      await retryMobileChatTurn(
        workspaceId,
        messageId,
        wslh.getSessionToken(),
        collectAppControlSnapshot() as unknown as Record<string, unknown>,
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === messageId
            ? {
                ...m,
                status: 'streaming',
                content: '',
                error_message: null,
                runner_kind: 'cloud',
                updated_at: new Date().toISOString(),
              }
            : m,
        ),
      );
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '重试失败', 'error');
    }
  };

  const handleCancel = async (messageId: string) => {
    if (!workspaceId) return;
    if (messageId.startsWith('opt-')) {
      setMessages((prev) =>
        prev.map((m) => (m.message_id === messageId ? { ...m, status: 'cancelled' } : m)),
      );
      showToast('已停止生成', 'info');
      return;
    }
    try {
      await cancelMobileChatTurn(workspaceId, messageId);
      setMessages((prev) =>
        prev.map((m) => (m.message_id === messageId ? { ...m, status: 'cancelled' } : m)),
      );
      showToast('已停止生成', 'info');
    } catch {
      showToast('取消失败', 'error');
    }
  };

  const handleDeleteSession = (session: MobileChatSession) => {
    if (!workspaceId) return;
    Alert.alert('删除对话', `确认删除「${session.title}」？删除后不可恢复。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteChatSession(workspaceId, session.session_id);
              setSessions((prev) => prev.filter((s) => s.session_id !== session.session_id));
              if (activeSessionId === session.session_id) {
                setActiveSessionId(null);
                setMessages([]);
              }
              triggerSuccessHaptic();
              showToast('已删除对话', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const handleSaveRename = async () => {
    if (!workspaceId || !renamingSession || !renameText.trim()) return;
    try {
      await renameChatSession(workspaceId, renamingSession.session_id, renameText.trim());
      setSessions((prev) =>
        prev.map((s) =>
          s.session_id === renamingSession.session_id ? { ...s, title: renameText.trim() } : s,
        ),
      );
      setRenamingSession(null);
      triggerSuccessHaptic();
      showToast('已重命名对话', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重命名失败', 'error');
    }
  };

  const handleCompactSession = () => {
    if (!workspaceId || !activeSessionId || compacting || messages.length < 6) return;
    Alert.alert(
      '压缩早期上下文',
      `将把本对话前 ${messages.length - 4} 条消息压缩为结构化摘要，保留最近 4 条完整记录，提升长对话速度与精度。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '开始压缩',
          onPress: () => {
            void (async () => {
              setCompacting(true);
              try {
                const res = await compactChatSession(workspaceId, activeSessionId);
                const refreshed = await fetchChatMessages(workspaceId, {
                  sessionId: activeSessionId,
                });
                setMessages(refreshed.messages);
                triggerSuccessHaptic();
                showToast(
                  res.compacted
                    ? `已压缩 ${res.compressed_count ?? 0} 条早期消息`
                    : res.reason || '暂无需压缩',
                  'success',
                );
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '压缩上下文失败', 'error');
              } finally {
                setCompacting(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleForkFromMessage = async (msgId: string) => {
    if (!workspaceId || !activeSessionId || forkingMsgId) return;
    setForkingMsgId(msgId);
    try {
      const res = await forkChatSession(workspaceId, activeSessionId, msgId);
      setActiveSessionId(res.session.session_id);
      const loaded = await fetchChatMessages(workspaceId, { sessionId: res.session.session_id });
      setMessages(loaded.messages);
      setQueuedTurns([]);
      void refreshSessions();
      triggerSuccessHaptic();
      showToast(`已从此处创建分支会话（保留 ${res.copied_count} 条记录）`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建分支失败', 'error');
    } finally {
      setForkingMsgId(null);
    }
  };

  // Referentially stable action proxy for React.memo ChatMessageBubble items
  const bubbleCallbacksRef = useRef({
    handleCancel,
    handleRetry,
    handleForkFromMessage,
    handleSpeakAssistantMessage,
    dispatchTurn,
  });
  useEffect(() => {
    bubbleCallbacksRef.current = {
      handleCancel,
      handleRetry,
      handleForkFromMessage,
      handleSpeakAssistantMessage,
      dispatchTurn,
    };
  });
  const stableBubbleActions = useMemo(
    () => ({
      onCancel: (id: string) => void bubbleCallbacksRef.current.handleCancel(id),
      onRetry: (id: string) => void bubbleCallbacksRef.current.handleRetry(id),
      onFork: (id: string) => void bubbleCallbacksRef.current.handleForkFromMessage(id),
      onSpeak: (id: string, text: string) =>
        void bubbleCallbacksRef.current.handleSpeakAssistantMessage(id, text),
      onQuickConvert: (prompt: string) =>
        void bubbleCallbacksRef.current.dispatchTurn({ content: prompt, clearComposer: false }),
    }),
    [],
  );

  const handleToggleComposerVoice = async () => {
    if (voiceProcessing) return;
    try {
      if (voiceRecorder.isRecording || voiceRecorderState.isRecording) {
        await voiceRecorder.stop();
        const uri = voiceRecorder.uri;
        if (!uri) return;
        setVoiceProcessing(true);
        try {
          const base64 = await readRecordingUriAsBase64(uri);
          let primaryAsrErr: string | null = null;
          // Primary fast path: Cloud ASR (OpenAI fast -> Qwen HTTP -> Qwen WS, works for ALL teachers!)
          if (workspaceId) {
            try {
              const asr = await transcribeVoiceAsr(workspaceId, base64);
              const transcript = (asr.transcript || '').trim();
              if (transcript) {
                appendDraft(transcript);
                setTimeout(() => inputRef.current?.focus(), 60);
                triggerSuccessHaptic();
                showToast('语音已转写并填入输入框，确认后点发送', 'success');
                return;
              }
            } catch (asrErr) {
              primaryAsrErr = asrErr instanceof Error ? asrErr.message : '云端语音转写服务暂不可用';
              // Fallback to Wslh recording pipeline if linked
            }
          }
          if (!wslh.linked) {
            triggerLightHaptic();
            showToast(
              primaryAsrErr
                ? `语音转写失败：${primaryAsrErr}，请稍后重试`
                : '未识别到清晰语音，请贴近麦克风重试或点右上角电话图标开启实时通话',
              primaryAsrErr ? 'error' : 'info',
            );
            return;
          }
          const title = `AI 对话口述 ${new Date().toTimeString().slice(0, 5)}`;
          const up = await wslhApi.recordings.upload({
            title,
            category: 'AI口述',
            tags: ['AI口述'],
            recordedAt: new Date().toISOString(),
            file: { name: `chat_voice_${Date.now()}.wav`, type: 'audio/wav', dataBase64: base64 },
          });
          const recId = up.item?.id;
          let transcript = '';
          if (recId) {
            const listRes = await wslhApi.recordings.list();
            const providerId = listRes.capability?.parseProvider?.id;
            if (listRes.capability?.canParse && providerId) {
              await wslhApi.recordings.parse(recId, up.item.version, providerId);
              for (let attempt = 0; attempt < 6; attempt += 1) {
                await new Promise((r) => setTimeout(r, 1800));
                const st = await wslhApi.recordings.status(recId);
                if (st.item?.parse?.transcript) {
                  transcript = st.item.parse.transcript.trim();
                  break;
                }
                if (st.item?.parse?.status === 'failed') break;
              }
            }
          }
          if (transcript) {
            appendDraft(transcript);
            setTimeout(() => inputRef.current?.focus(), 60);
            triggerSuccessHaptic();
            showToast('语音已转写并填入输入框，确认后点发送', 'success');
          } else {
            const fallback = `[已上传语音口述「${title}」至万事留痕录音库，请结合录音库内容帮我整理要点]`;
            appendDraft(fallback);
            setTimeout(() => inputRef.current?.focus(), 60);
            triggerSuccessHaptic();
            showToast('录音已上传录音库（云端转写处理中）', 'info');
          }
        } catch (err) {
          triggerErrorHaptic();
          showToast(err instanceof Error ? err.message : '语音识别失败', 'error');
        } finally {
          setVoiceProcessing(false);
          void releaseCallAudioSession();
        }
        return;
      }

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showToast('请在系统设置中允许 EduPi 使用麦克风', 'warning');
        return;
      }
      await prepareCallAudioSession();
      await voiceRecorder.prepareToRecordAsync();
      voiceRecorder.record();
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '语音录制失败', 'error');
    }
  };

  const runtimePillLabel =
    executionTarget === 'desktop'
      ? runtime.desktop_online
        ? `${runtime.desktop_label || '电脑端'} · 在线`
        : '电脑端 · 等待上线'
      : executionTarget === 'cloud'
        ? runtime.cloud_online
          ? runtime.active_runner_label || '云端空间 · 就绪'
          : '云端空间 · 未配置'
        : runtime.desktop_online
          ? `${runtime.desktop_label || '电脑端'}在线 · 优先本机`
          : runtime.cloud_online
            ? runtime.active_runner_label || '云端空间 · 就绪'
            : '未配置云端模型 · 点此配置';

  const headerTitle = linkedTaskTitle ? `续聊 · ${linkedTaskTitle.slice(0, 12)}` : 'AI 协作';
  const hasComposerContent = draft.trim().length > 0 || attachments.length > 0;
  const handleExportSessionPdf = useCallback(async () => {
    if (exportingSessionPdf || messages.length === 0) return;
    setExportingSessionPdf(true);
    try {
      const blocks: string[] = [];
      let turnIndex = 0;
      for (const m of messages) {
        if (m.status !== 'completed' && m.role !== 'user') continue;
        const raw = (m.content || '').trim();
        if (!raw) continue;
        if (m.role === 'user') {
          turnIndex += 1;
          blocks.push(`## 第 ${turnIndex} 轮 · 老师提问\n\n${raw}`);
        } else {
          const cleaned = extractThinkingFromMarkdown(raw).cleanMarkdown
            .replace(/```edupi-[a-z-]+\n[\s\S]*?\n```/gu, '')
            .trim();
          if (cleaned) {
            blocks.push(`### EduPi 回复\n\n${cleaned}`);
          }
        }
      }
      if (blocks.length === 0) {
        showToast('当前会话暂无可导出的正文内容', 'warning');
        return;
      }
      await exportArtifactPdfAndShare({
        title: headerTitle && headerTitle !== '与小派对话' ? headerTitle : 'EduPi 对话记录',
        subtitle: `共 ${blocks.length} 段记录`,
        markdown: blocks.join('\n\n---\n\n'),
      });
      triggerSuccessHaptic();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出对话 PDF 失败', 'error');
    } finally {
      setExportingSessionPdf(false);
    }
  }, [exportingSessionPdf, headerTitle, messages, showToast]);

  const normalizedInChatQuery = inChatSearchQuery.trim().toLowerCase();
  const visibleChatMessages = useMemo(() => {
    if (!inChatSearchOpen || !normalizedInChatQuery) return messages;
    return messages.filter((m) => (m.content || '').toLowerCase().includes(normalizedInChatQuery));
  }, [inChatSearchOpen, messages, normalizedInChatQuery]);

  const anyBackgroundSessionRunning = sessions.some((s) => s.is_running || s.status === 'running');
  const pendingToolLabel = formatToolLabel(activePendingMessage?.tool_name ?? null);
  const pendingElapsedSec = activePendingMessage
    ? Math.max(
        1,
        Math.floor(
          (elapsedTick - Date.parse(activePendingMessage.created_at || activePendingMessage.updated_at || '')) /
            1000,
        ) || 1,
      )
    : 0;
  const pendingStageText = activePendingMessage
    ? pendingToolLabel
      ? `正在${pendingToolLabel}`
      : activePendingMessage.status === 'queued'
        ? runtime.desktop_online
          ? '已送达电脑端，等待开始…'
          : '正在排队等待云端执行…'
        : '小派正在深度思考与整理…'
    : '';

  return (
    <View
      ref={rootRef}
      collapsable={false}
      style={[
        styles.root,
        {
          backgroundColor: colors.canvasPlain,
          paddingBottom: keyboardOverlap,
        },
      ]}>
      <View
        style={[
          styles.modalHeader,
          {
            paddingTop: Platform.OS === 'ios' ? Math.max(insets.top * 0.35, 14) : insets.top + 10,
            borderBottomColor: colors.separator,
            backgroundColor: colors.canvasPlain,
          },
        ]}>
        <IconButton
          icon="xmark"
          accessibilityLabel="关闭对话"
          variant="surface"
          size={30}
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(tabs)' as Href);
            }
          }}
        />
        <Text
          numberOfLines={1}
          style={[typography.headline, styles.headerTitle, { color: colors.text }]}>
          {headerTitle}
        </Text>
        <View style={styles.headerActions}>
          <IconButton
            icon="phone.fill"
            accessibilityLabel="与小派实时通话"
            variant="accent"
            size={30}
            onPress={() => {
              triggerLightHaptic();
              stopActiveAudioPlayback();
              setCallMode('realtime');
            }}
          />
          <View style={styles.historyBtnWrap}>
            <IconButton
              icon="clock.arrow.circlepath"
              accessibilityLabel="历史会话"
              variant="ghost"
              size={30}
              onPress={() => {
                void refreshSessions();
                setHistoryOpen(true);
              }}
            />
            {anyBackgroundSessionRunning ? (
              <View
                pointerEvents="none"
                style={[styles.runningCornerDot, { backgroundColor: colors.accent }]}
              />
            ) : null}
          </View>
          <IconButton
            icon="square.and.pencil"
            accessibilityLabel="新建对话"
            variant="ghost"
            size={30}
            onPress={() => {
              setActiveSessionId(null);
              setMessages([]);
              setQueuedTurns([]);
              triggerSelectionHaptic();
            }}
          />
          <IconButton
            icon="ellipsis"
            accessibilityLabel="更多工具与配置"
            variant="ghost"
            size={30}
            onPress={() => {
              triggerLightHaptic();
              setMoreMenuOpen(true);
            }}
          />
        </View>
      </View>

      {/* M108: In-Conversation Quick Search Bar */}
      {inChatSearchOpen ? (
        <View
          style={[
            styles.inChatSearchBar,
            {
              backgroundColor: colors.canvasPlain,
              borderBottomColor: colors.separator,
            },
          ]}>
          <View style={{ flex: 1 }}>
            <SearchField
              value={inChatSearchQuery}
              onChangeText={setInChatSearchQuery}
              placeholder="在本段对话中查找题目、学生或关键词…"
            />
          </View>
          {normalizedInChatQuery ? (
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
              命中 {visibleChatMessages.length} 条
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭对话内搜索"
            hitSlop={8}
            onPress={() => {
              triggerLightHaptic();
              setInChatSearchOpen(false);
              setInChatSearchQuery('');
            }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              完成
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={100}
          onScrollBeginDrag={() => {
            userDraggingRef.current = true;
          }}
          onScrollEndDrag={() => {
            userDraggingRef.current = false;
          }}
          onMomentumScrollEnd={() => {
            userDraggingRef.current = false;
          }}
          onScroll={(evt) => {
            const { contentOffset, contentSize, layoutMeasurement } = evt.nativeEvent;
            const distanceFromBottom =
              contentSize.height - (contentOffset.y + layoutMeasurement.height);
            const nearBottom = distanceFromBottom < 88;
            isNearBottomRef.current = nearBottom;
            if (nearBottom) {
              userScrolledAwayRef.current = false;
            } else if (userDraggingRef.current || distanceFromBottom > 120) {
              userScrolledAwayRef.current = true;
            }
            setShowScrollBottomBtn(!nearBottom && messages.length > 0);
          }}
          onContentSizeChange={() => {
            if (
              isNearBottomRef.current &&
              !userDraggingRef.current &&
              !userScrolledAwayRef.current &&
              (hasPendingTurn || messages.length > 0)
            ) {
              scrollRef.current?.scrollToEnd({ animated: false });
            }
          }}
          contentContainerStyle={{
            paddingTop: isPiPlanet && !loading && messages.length === 0 ? 28 : spacing.md,
            paddingHorizontal: spacing.md,
            paddingBottom:
              isPiPlanet && !loading && messages.length === 0
                ? Math.max(36, insets.bottom + 24)
                : spacing.xl,
            gap: spacing.md,
            flexGrow: 1,
          }}>
        {/* Live Runtime Target & Harness Status Strip (slimmed in active chats to maximize viewport) */}
        {!(isPiPlanet && !loading && messages.length === 0) ? (
        <View style={styles.statusRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setSpaceMenuOpen(true);
            }}>
            <Pill
              label={runtimePillLabel}
              icon={
                executionTarget === 'desktop' ||
                (executionTarget === 'auto' && runtime.desktop_online)
                  ? 'desktopcomputer'
                  : 'icloud'
              }
              tone={
                (executionTarget === 'desktop' && runtime.desktop_online) ||
                (executionTarget !== 'desktop' && (runtime.cloud_online || runtime.desktop_online))
                  ? 'accent'
                  : 'neutral'
              }
              dot
            />
          </Pressable>
          {messages.length === 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setHarnessOpen(true);
              }}>
              <Pill label="教学技能" icon="square.grid.2x2" tone="neutral" />
            </Pressable>
          ) : null}
          {wslh.linked ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setWslhConnectOpen(true);
              }}>
              <Pill
                label={`班务 · ${wslh.activeClassName || '已连'}`}
                icon="person.3.sequence"
                tone="neutral"
              />
            </Pressable>
          ) : null}
          {linkedTaskTitle ? (
            <Pill label={`任务：${linkedTaskTitle}`} tone="neutral" icon="link" />
          ) : null}
        </View>
        ) : null}

        {loading ? (
          <View style={styles.centerBlock}>
            <DissolveOrb variant="pi" state="thinking" size={116} dots={80} />
          </View>
        ) : messages.length === 0 && isPiPlanet ? (
          <View style={styles.piEmptyWrap}>
            {/* Minimalist Apple/Linear Geometric π Monogram (Zero Cartoon Clutter) */}
            <View style={{ alignItems: 'center', gap: 12, marginTop: 18 }}>
              <View
                style={[
                  styles.piMonogramBadge,
                  !isDark && shadows.sm,
                  {
                    backgroundColor: colors.surface,
                    borderColor: isDark ? colors.border : 'transparent',
                    borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
                  },
                ]}>
                <Text style={[styles.piMonogramGlyph, { color: colors.accent }]}>π</Text>
              </View>
              <Text style={[styles.piHeroTitle, { color: colors.text }]}>
                今天想准备什么？
              </Text>
            </View>

            {/* 4 Minimal Quiet Mode Pills */}
            <View style={styles.piModeChipGrid}>
              {EDITORIAL_STARTER_DECK.map((card) => (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    if (card.route) {
                      router.push(card.route as Href);
                    } else if (card.prompt) {
                      setDraft(card.prompt);
                      inputRef.current?.focus();
                    }
                  }}
                  style={({ pressed }) => [
                    styles.piModeChip,
                    {
                      backgroundColor: pressed ? colors.accentSoft : colors.surface,
                      borderColor: isDark ? colors.border : 'transparent',
                      borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    {card.title.replace(/^40 分钟|^全网免登录|^高情商/, '').trim() || card.title}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Center-Stage Borderless Floating Composer (Linear × Apple Craft) */}
            <View style={styles.piComposerAnchor}>
              <View
                style={[
                  styles.piComposerCard,
                  shadows.md,
                  {
                    backgroundColor: colors.surface,
                    borderColor:
                      hasComposerContent || sending
                        ? colors.accentBorder
                        : isDark
                          ? colors.border
                          : 'transparent',
                    borderWidth: hasComposerContent || sending || isDark ? StyleSheet.hairlineWidth : 0,
                  },
                ]}>
                {attachments.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[styles.attachStrip, { paddingHorizontal: 14, paddingTop: 10 }]}>
                    {attachments.map((att) => (
                      <View
                        key={att.id}
                        style={[
                          styles.attachChip,
                          { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
                        ]}>
                        <SymbolIcon
                          name={att.kind === 'image' ? 'photo' : 'doc.text'}
                          size={13}
                          color={colors.accent}
                        />
                        <Text
                          numberOfLines={1}
                          style={[typography.caption1, { color: colors.text, maxWidth: 140 }]}>
                          {att.name}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={6}
                          onPress={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}>
                          <SymbolIcon name="xmark" size={10} color={colors.textDim} />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}

                <TextInput
                  ref={inputRef}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={
                    linkedTaskTitle
                      ? `围绕「${linkedTaskTitle}」继续提问…`
                      : '今天教学想准备什么？'
                  }
                  placeholderTextColor={colors.textDim}
                  multiline
                  style={[typography.body, styles.piComposerInput, { color: colors.text }]}
                />

                {/* Scheme C Signature Periwinkle-Lavender Action Footer Bar */}
                <View
                  style={[
                    styles.piComposerTray,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderTopColor: colors.separator,
                    },
                  ]}>
                  <View style={styles.piTrayGroup}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="导入照片或文件"
                      hitSlop={6}
                      onPress={() => {
                        triggerLightHaptic();
                        setAttachMenuOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.piTrayIconBtn,
                        { opacity: pressed ? 0.65 : 1 },
                      ]}>
                      <SymbolIcon name="plus" size={16} color={colors.textMuted} weight="semibold" />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="调用教学技能"
                      hitSlop={6}
                      onPress={() => {
                        triggerLightHaptic();
                        setSkillPickerOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.piTrayTagBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          opacity: pressed ? 0.72 : 1,
                        },
                      ]}>
                      <SymbolIcon name="sparkles" size={11} color={colors.accent} weight="semibold" />
                      <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                        教学技能
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.piTrayGroup}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={voiceRecorderState.isRecording ? '停止语音输入' : '语音输入'}
                      disabled={voiceProcessing}
                      hitSlop={6}
                      onPress={() => void handleToggleComposerVoice()}
                      style={({ pressed }) => [
                        styles.piTrayIconBtn,
                        { opacity: pressed ? 0.65 : 1 },
                      ]}>
                      <SymbolIcon
                        name={voiceRecorderState.isRecording ? 'stop.fill' : 'mic.fill'}
                        size={16}
                        color={voiceRecorderState.isRecording ? colors.danger : colors.textMuted}
                        weight="semibold"
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="发送"
                      disabled={!hasComposerContent || sending || parsingAttachment}
                      onPress={() => void handlePrimarySend()}
                      style={({ pressed }) => [
                        styles.piSendCircle,
                        {
                          backgroundColor:
                            hasComposerContent && !parsingAttachment
                              ? colors.accent
                              : colors.accentBorder,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}>
                      <SymbolIcon name="paperplane.fill" size={13} color="#FFFFFF" weight="semibold" />
                    </Pressable>
                  </View>
                </View>
              </View>
            </View>

            {/* 3 Crisp Rounded Suggestion Pills with Trailing ↗ */}
            <View style={styles.piPromptList}>
              {(wslh.linked ? WSLH_STARTER_PROMPTS.slice(0, 3) : STARTER_PROMPTS.slice(0, 3)).map(
                (prompt) => (
                  <Pressable
                    key={prompt}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      void handlePrimarySend(prompt);
                    }}
                    style={({ pressed }) => [
                      styles.piPromptPill,
                      {
                        backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[typography.caption1, { color: colors.text, fontWeight: '500', flexShrink: 1 }]}>
                      {prompt}
                    </Text>
                    <SymbolIcon name="arrow.up.right" size={11} color={colors.textMuted} weight="semibold" />
                  </Pressable>
                ),
              )}
            </View>
          </View>
        ) : messages.length === 0 ? (
          <View style={{ gap: spacing.lg, marginTop: 4 }}>
            <View style={styles.heroCentered}>
              <DissolveOrb
                variant="pi"
                state={runtime.desktop_online || runtime.cloud_online ? 'idle' : 'searching'}
                size={96}
                dots={72}
                interactive
              />
              <View style={styles.heroTextCentered}>
                <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
                  有什么教学或班务需要帮忙？
                </Text>
              </View>
            </View>

            {/* M114: 2x2 Editorial Visual Starter Deck */}
            <View style={styles.starterDeckGrid}>
              {EDITORIAL_STARTER_DECK.map((card) => (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    if (card.route) {
                      router.push(card.route as Href);
                    } else if (card.prompt) {
                      setDraft(card.prompt);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.starterDeckCard,
                    {
                      backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.lg,
                    },
                  ]}>
                  <View
                    style={[
                      styles.starterDeckIcon,
                      {
                        backgroundColor: colors.accentSoft,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <SymbolIcon name={card.icon} size={16} color={colors.accent} weight="semibold" />
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    {card.title}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={[typography.caption2, { color: colors.textMuted, lineHeight: 15 }]}>
                    {card.sub}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* 1-Tap Quick Production Skill Chips */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="快捷制作" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickSkillRow}>
                {QUICK_SKILL_CHIPS.map((chip) => (
                  <Pressable
                    key={chip.label}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setDraft(chip.prompt);
                    }}
                    style={[
                      styles.quickSkillChip,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <SymbolIcon name={chip.icon as never} size={13} color={colors.textMuted} />
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      {chip.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>

            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="常用指令" />
              <GroupedList variant="flat">
                {(wslh.linked ? WSLH_STARTER_PROMPTS.slice(0, 2) : STARTER_PROMPTS.slice(0, 2)).map(
                  (prompt) => (
                    <Row
                      key={prompt}
                      title={prompt}
                      icon="arrow.up.right"
                      chevron
                      onPress={() => void handlePrimarySend(prompt)}
                    />
                  ),
                )}
              </GroupedList>
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {inChatSearchOpen && normalizedInChatQuery && visibleChatMessages.length === 0 ? (
              <EmptyState
                icon="magnifyingglass"
                title="未在本段对话中找到匹配内容"
                message="换个关键词试试，或点右上角「完成」恢复全部消息。"
              />
            ) : null}
            {visibleChatMessages.map((msg, idx) => (
              <ChatMessageBubble
                key={msg.message_id}
                msg={msg}
                workspaceId={workspaceId}
                activeSessionId={activeSessionId}
                isLatestMessage={
                  !normalizedInChatQuery && idx === visibleChatMessages.length - 1
                }
                hasPendingTurn={hasPendingTurn}
                isSpeaking={speakingMsgId === msg.message_id}
                isForking={forkingMsgId === msg.message_id}
                isSavingMemory={savingMemoryMsgId === msg.message_id}
                replayNonce={replayNonces[msg.message_id] ?? 0}
                thinkingDisplayMode={thinkingDisplayMode}
                appActionUndoTokens={appActionUndoTokens}
                runtime={runtime}
                executionTarget={executionTarget}
                onCancel={stableBubbleActions.onCancel}
                onRetry={stableBubbleActions.onRetry}
                onFork={stableBubbleActions.onFork}
                onSpeak={stableBubbleActions.onSpeak}
                onSaveMemory={handleSaveMessageAsMemory}
                onReplayThinking={handleReplayThinking}
                onQuickConvert={stableBubbleActions.onQuickConvert}
                onOpenConnectors={handleOpenConnectorsSheet}
                onOpenModelConfig={handleOpenModelConfigSheet}
                onToast={showToast}
              />
            ))}
          </View>
        )}
        </ScrollView>

        {showScrollBottomBtn ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hasPendingTurn ? '查看底部最新回复' : '滚动到底部'}
            onPress={() => {
              triggerLightHaptic();
              userScrolledAwayRef.current = false;
              isNearBottomRef.current = true;
              setShowScrollBottomBtn(false);
              scrollRef.current?.scrollToEnd({ animated: true });
            }}
            style={[
              styles.scrollBottomPill,
              {
                backgroundColor: hasPendingTurn ? colors.accent : colors.surface,
                borderColor: hasPendingTurn ? colors.accent : colors.borderStrong,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <Text
              style={[
                typography.caption2,
                {
                  color: hasPendingTurn ? '#FFFFFF' : colors.text,
                  fontWeight: '700',
                },
              ]}>
              {hasPendingTurn ? '新内容' : '回到最新'}
            </Text>
            <SymbolIcon
              name="arrow.down"
              size={12}
              color={hasPendingTurn ? '#FFFFFF' : colors.accent}
              weight="semibold"
            />
          </Pressable>
        ) : null}
      </View>

      {/* Queued Follow-Up Messages Tray (排队与插队控制) */}
      {queuedTurns.length > 0 ? (
        <View
          style={[
            styles.queueTray,
            { backgroundColor: colors.surfaceSoft, borderTopColor: colors.separator },
          ]}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
            待发送队列（{queuedTurns.length}）
          </Text>
          {queuedTurns.map((q, idx) => (
            <View
              key={q.id}
              style={[
                styles.queueRow,
                { backgroundColor: colors.surface, borderColor: colors.separator },
              ]}>
              <Text
                numberOfLines={1}
                style={[typography.caption1, { color: colors.text, flex: 1 }]}>
                #{idx + 1} {q.content || `${q.attachments.length} 份附件`}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSteerQueuedItem(q)}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  立即插队
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => setQueuedTurns((prev) => prev.filter((x) => x.id !== q.id))}>
                <SymbolIcon name="xmark" size={11} color={colors.textDim} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {/* Composer Dock — Mathematically Positioned Above Keyboard via useKeyboardOverlap */}
      {!(isPiPlanet && !loading && messages.length === 0) ? (
      <View
        style={[
          styles.composerWrap,
          {
            borderTopColor: colors.separator,
            backgroundColor: colors.canvasPlain,
            paddingBottom: keyboardOverlap > 0 ? 12 : Math.max(insets.bottom, 12),
          },
        ]}>
        {/* Pending Attachments Preview Strip */}
        {attachments.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.attachStrip}>
            {attachments.map((att) => (
              <View
                key={att.id}
                style={[
                  styles.attachChip,
                  { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
                ]}>
                {att.kind === 'image' && att.previewUri ? (
                  <Image source={{ uri: att.previewUri }} style={styles.attachThumb} contentFit="cover" />
                ) : (
                  <SymbolIcon name="doc.text" size={14} color={colors.accent} />
                )}
                <Text
                  numberOfLines={1}
                  style={[typography.caption1, { color: colors.text, maxWidth: 150 }]}>
                  {att.parsedChars ? `${att.name} · ${att.parsedChars}字` : att.name}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}>
                  <SymbolIcon name="xmark" size={10} color={colors.textDim} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}

        {/* Collapsible LeiBox Reasoning Effort Slider + Thinking Visibility Toggle */}
        {thinkingSliderOpen ? (
          <View
            style={[
              styles.thinkingTray,
              {
                backgroundColor: colors.surface,
                borderColor: colors.separator,
                borderRadius: radii.md,
                gap: 8,
              },
            ]}>
            <ReasoningEffortSlider
              value={thinkingLevel}
              onChange={(next) => void handleSelectThinking(next)}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="切换思考过程显示或隐藏"
              onPress={handleToggleThinkingDisplay}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: 6,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.separator,
              }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
                回复中展示思考过程条
              </Text>
              <Pill
                label={thinkingDisplayMode === 'show' ? '已展示' : '已隐藏'}
                tone={thinkingDisplayMode === 'show' ? 'accent' : 'neutral'}
              />
            </Pressable>
          </View>
        ) : null}

        {/* Composer Utility Row: Thinking Depth + Execution Space + Attach Hint */}
        {voiceRecorderState.isRecording || voiceProcessing ? (
          <View
            style={[
              styles.voiceBarWrap,
              {
                backgroundColor: colors.surface,
                borderColor: colors.accent,
                borderRadius: radii.md,
              },
            ]}>
            <VoiceGlowBar active={voiceRecorderState.isRecording} />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              {voiceProcessing
                ? '正在上传并转写语音…'
                : `正在聆听口述 ${Math.max(0, Math.round((voiceRecorderState.durationMillis || 0) / 1000))}s · 再点麦克风结束`}
            </Text>
          </View>
        ) : null}

        <View style={styles.composerMetaRow}>
          {/* M105: 1-Tap Fast vs Deep Thinking Toggle (long-press or tap chevron for full 4-level slider) */}
          <View style={styles.speedToggleGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                thinkingLevel === 'off' || thinkingLevel === 'low'
                  ? '当前极速直答，点按切换深度思考'
                  : '当前深度思考，点按切换极速直答'
              }
              onPress={() => {
                triggerSelectionHaptic();
                const isFastNow = thinkingLevel === 'off' || thinkingLevel === 'low';
                void handleSelectThinking(isFastNow ? 'high' : 'off');
              }}
              style={[
                styles.metaChip,
                {
                  backgroundColor:
                    thinkingLevel === 'high' || thinkingLevel === 'medium'
                      ? colors.accentSoft
                      : colors.surfaceSoft,
                  borderColor:
                    thinkingLevel === 'high' || thinkingLevel === 'medium'
                      ? colors.accent
                      : colors.border,
                },
              ]}>
              <SymbolIcon
                name={
                  thinkingLevel === 'high' || thinkingLevel === 'medium'
                    ? 'brain.head.profile'
                    : 'bolt.fill'
                }
                size={11}
                color={
                  thinkingLevel === 'high' || thinkingLevel === 'medium'
                    ? colors.accent
                    : colors.textMuted
                }
              />
              <Text
                style={[
                  typography.caption1,
                  {
                    color:
                      thinkingLevel === 'high' || thinkingLevel === 'medium'
                        ? colors.accent
                        : colors.text,
                    fontWeight: '600',
                  },
                ]}>
                {thinkingLevel === 'off'
                  ? '极速'
                  : thinkingLevel === 'high'
                    ? '深度'
                    : THINKING_LABEL[thinkingLevel]}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="展开思考强度四档滑块"
              hitSlop={4}
              onPress={() => {
                triggerLightHaptic();
                configureSpringLayout(reducedMotion, 220);
                setThinkingSliderOpen((prev) => !prev);
              }}
              style={[
                styles.metaIconChip,
                {
                  backgroundColor: thinkingSliderOpen ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: thinkingSliderOpen ? colors.accent : colors.border,
                },
              ]}>
              <SymbolIcon
                name={thinkingSliderOpen ? 'chevron.down' : 'slider.horizontal.3'}
                size={10}
                color={thinkingSliderOpen ? colors.accent : colors.textDim}
                weight="semibold"
              />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setSpaceMenuOpen(true);
            }}
            style={[
              styles.metaChip,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
            ]}>
            <SymbolIcon
              name={executionTarget === 'desktop' ? 'desktopcomputer' : 'icloud'}
              size={11}
              color={colors.textMuted}
            />
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
              {TARGET_LABEL[executionTarget]}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="调用教学技能与模板"
            onPress={() => {
              triggerLightHaptic();
              setSkillPickerOpen(true);
            }}
            style={[
              styles.metaChip,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
            ]}>
            <SymbolIcon name="square.grid.2x2" size={11} color={colors.textMuted} />
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
              技能
            </Text>
          </Pressable>

          <View style={{ flex: 1 }} />
          {hasPendingTurn ? (
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              生成中可排队或插队
            </Text>
          ) : null}
        </View>

        {/* Inline Document Parsing Progress Strip */}
        {parsingAttachment ? (
          <View
            style={[
              styles.workingBar,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.accentBorder,
                borderRadius: radii.md,
              },
            ]}>
            <BreathingDot size={6} color={colors.accent} />
            <Text
              numberOfLines={1}
              style={[typography.caption1, { color: colors.accent, fontWeight: '600', flex: 1 }]}>
              正在解析上传的文档全文，解析完成后即可发送…
            </Text>
          </View>
        ) : null}

        {/* Quiet Live Working Status Strip Above Composer */}
        {hasPendingTurn && activePendingMessage ? (
          <View
            style={[
              styles.workingBar,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}>
            <BreathingDot size={6} color={colors.accent} />
            <Text
              numberOfLines={1}
              style={[typography.caption1, { color: colors.text, fontWeight: '600', flex: 1 }]}>
              {pendingStageText}
            </Text>
            <Text
              style={[
                typography.caption2,
                { color: colors.textMuted, fontWeight: '600', fontVariant: ['tabular-nums'] },
              ]}>
              {pendingElapsedSec}s
            </Text>
            {pendingElapsedSec >= 45 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重试本轮生成"
                hitSlop={6}
                onPress={() => {
                  triggerLightHaptic();
                  stableBubbleActions.onRetry(activePendingMessage.message_id);
                }}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                  重试
                </Text>
              </Pressable>
            ) : null}
            <Pill
              label={activePendingMessage.runner_kind === 'desktop' ? '电脑端' : '云端'}
              tone="neutral"
            />
          </View>
        ) : null}

        <View
          style={[
            styles.composerBox,
            {
              backgroundColor: colors.surface,
              borderColor: hasComposerContent || sending ? colors.borderStrong : colors.border,
              borderWidth: StyleSheet.hairlineWidth,
              borderRadius: radii.lg,
            },
          ]}>
            <IconButton
              icon="plus"
              accessibilityLabel="导入照片或文件"
              variant="ghost"
              size={30}
              onPress={() => setAttachMenuOpen(true)}
            />
            <IconButton
              icon={voiceRecorderState.isRecording ? 'stop.fill' : 'mic.fill'}
              accessibilityLabel={voiceRecorderState.isRecording ? '停止语音输入' : '语音直录'}
              variant={voiceRecorderState.isRecording ? 'accent' : 'ghost'}
              size={30}
              disabled={voiceProcessing}
              onPress={() => void handleToggleComposerVoice()}
            />
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={setDraft}
              placeholder={
                hasPendingTurn
                  ? '输入补充指令，可排队或插队…'
                  : linkedTaskTitle
                    ? `围绕「${linkedTaskTitle}」继续提问…`
                    : '问 EduPi 任何教学、学生或备课问题…'
              }
              placeholderTextColor={colors.textDim}
              multiline
              style={[typography.body, styles.input, { color: colors.text }]}
            />
            {hasPendingTurn && hasComposerContent ? (
              <View style={styles.dualSendRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={sending || parsingAttachment}
                  onPress={() => void handlePrimarySend()}
                  style={[
                    styles.sendPill,
                    { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                  ]}>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    排队
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={sending || parsingAttachment}
                  onPress={() => void handleSteerNow()}
                  style={[
                    styles.sendPill,
                    { backgroundColor: colors.accent, borderColor: colors.accent },
                  ]}>
                  <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '600' }]}>
                    插队
                  </Text>
                </Pressable>
                {activePendingMessage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="停止生成"
                    onPress={() => {
                      triggerLightHaptic();
                      void handleCancel(activePendingMessage.message_id);
                    }}
                    style={[styles.stopSquareBtnSmall, { backgroundColor: colors.text }]}>
                    <View style={[styles.stopInnerSquareSmall, { backgroundColor: colors.canvas }]} />
                  </Pressable>
                ) : null}
              </View>
            ) : hasPendingTurn && activePendingMessage ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="停止当前 AI 生成"
                onPress={() => {
                  triggerLightHaptic();
                  void handleCancel(activePendingMessage.message_id);
                }}
                style={[
                  styles.stopSquareBtn,
                  {
                    backgroundColor: colors.accent,
                    borderColor: colors.accentSoft,
                  },
                ]}>
                <View style={styles.stopInnerSquare} />
              </Pressable>
            ) : (
              <IconButton
                icon="arrow.up"
                accessibilityLabel="发送"
                variant={hasComposerContent && !parsingAttachment ? 'accent' : 'ghost'}
                size={32}
                disabled={!hasComposerContent || sending || parsingAttachment}
                onPress={() => void handlePrimarySend()}
              />
            )}
          </View>
      </View>
      ) : null}

      {/* Attach Photo / File Sheet */}
      <Sheet
        visible={attachMenuOpen}
        title="导入照片或文件"
        onClose={() => setAttachMenuOpen(false)}>
        <GroupedList
          variant="flat"
          footer="支持图片视觉识别；Word (.docx) / Excel (.xlsx) / PPT (.pptx) / PDF（≤10MB）及文本文件将自动解析全文随对话发送。">
          <Row
            title="拍摄照片"
            subtitle="拍摄试卷、作业、黑板或手写教案"
            icon="camera"
            iconTone="accent"
            chevron
            onPress={() => void handlePickPhotos(true)}
          />
          <Row
            title="从相册选择图片"
            subtitle="最多同时附带 4 张图片"
            icon="photo.on.rectangle"
            chevron
            onPress={() => void handlePickPhotos(false)}
          />
          <Row
            title="导入本地文件"
            subtitle="选取讲义、教案、成绩表或文本资料"
            icon="doc.badge.plus"
            chevron
            onPress={() => void handlePickDocument()}
          />
        </GroupedList>
      </Sheet>

      {/* Execution Space Switcher Sheet (云端空间 vs 电脑桌面端) */}
      <Sheet
        visible={spaceMenuOpen}
        title="选择运行空间"
        onClose={() => setSpaceMenuOpen(false)}>
        <GroupedList
          variant="flat"
          footer="可在「云端空间」和「电脑桌面端」之间随时切换；历史会话与工作区数据始终保持同步。">
          <Row
            title="云端空间"
            subtitle={
              runtime.cloud_online
                ? '直连云端文档工坊、教学技能、智学网与联网检索'
                : '需先配置云端模型 API'
            }
            icon="icloud"
            iconTone={executionTarget === 'cloud' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectExecutionTarget('cloud')}
            trailing={
              executionTarget === 'cloud' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : null
            }
          />
          <Row
            title="电脑桌面端"
            subtitle={
              runtime.desktop_online
                ? `${runtime.desktop_label || 'EduPi Mac'} 在线 · 解锁本机文件、终端与 PPT 生成`
                : '当前电脑离线，打开桌面端云模式后自动接管'
            }
            icon="desktopcomputer"
            iconTone={executionTarget === 'desktop' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectExecutionTarget('desktop')}
            trailing={
              executionTarget === 'desktop' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : (
                <Pill
                  label={runtime.desktop_online ? '在线' : '离线'}
                  tone={runtime.desktop_online ? 'accent' : 'neutral'}
                />
              )
            }
          />
          <Row
            title="自动选择（电脑优先）"
            subtitle="电脑在线优先本机，离线无缝切换云端空间"
            icon="arrow.triangle.2.circlepath"
            iconTone={executionTarget === 'auto' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectExecutionTarget('auto')}
            trailing={
              executionTarget === 'auto' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : null
            }
          />
        </GroupedList>

        <View style={{ marginTop: spacing.lg }}>
          <ReasoningEffortSlider
            value={thinkingLevel}
            onChange={(next) => void handleSelectThinking(next)}
          />
        </View>
      </Sheet>

      <Sheet
        visible={historyOpen}
        title={`对话历史（${sessions.length}）`}
        onClose={() => {
          setHistoryOpen(false);
          setHistorySearch('');
          setHistoryFilter('all');
        }}
        trailingLabel={syncingHistory ? '同步中…' : '刷新同步'}
        trailingDisabled={syncingHistory}
        onTrailingPress={() => void refreshSessions()}>
        <View style={{ gap: spacing.md }}>
          <Button
            title="开启新对话"
            icon="plus"
            onPress={() => {
              setHistoryOpen(false);
              setHistorySearch('');
              setHistoryFilter('all');
              setActiveSessionId(null);
              setMessages([]);
              setQueuedTurns([]);
            }}
            fullWidth
          />
          {sessions.length > 2 ? (
            <View style={{ gap: spacing.xs }}>
              <SearchField
                value={historySearch}
                onChangeText={setHistorySearch}
                placeholder="搜索历史对话标题或内容摘要…"
              />
              <View style={styles.historyFilterRow}>
                {(
                  [
                    { id: 'all', label: `全部 (${sessions.length})` },
                    { id: 'running', label: '进行中' },
                    { id: 'desktop', label: '电脑端' },
                  ] as const
                ).map((item) => {
                  const active = historyFilter === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setHistoryFilter(item.id);
                      }}
                      style={[
                        styles.metaChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: active ? colors.accent : colors.textMuted,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          {paginatedSessions.visibleItems.length > 0 ? (
            <View style={{ gap: 2 }}>
              {paginatedSessions.visibleItems.map((s) => (
                <View
                  key={s.session_id}
                  style={[styles.historyRow, { borderBottomColor: colors.separator }]}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setHistoryOpen(false);
                      setHistorySearch('');
                      setActiveSessionId(s.session_id);
                    }}
                    style={styles.historyMain}>
                    <View style={styles.historyTitleRow}>
                      <Text
                        numberOfLines={1}
                        style={[typography.body, { color: colors.text, fontWeight: '500', flex: 1 }]}>
                        {s.title}
                      </Text>
                      {s.is_running || s.status === 'running' ? (
                        <Pill label="进行中" tone="accent" dot />
                      ) : null}
                      {s.session_id === activeSessionId ? <Pill label="当前" tone="neutral" /> : null}
                      {s.source_kind === 'desktop' ? <Pill label="电脑端" tone="neutral" /> : null}
                      {s.linked_task_id ? <Pill label="任务" tone="neutral" /> : null}
                    </View>
                    {s.last_message_preview ? (
                      <Text
                        numberOfLines={1}
                        style={[typography.footnote, { color: colors.textMuted }]}>
                        {s.last_message_preview}
                      </Text>
                    ) : null}
                  </Pressable>
                  <View style={styles.historyActions}>
                    <IconButton
                      icon="pencil"
                      accessibilityLabel="重命名"
                      variant="ghost"
                      size={28}
                      onPress={() => {
                        setRenamingSession(s);
                        setRenameText(s.title);
                      }}
                    />
                    <IconButton
                      icon="trash"
                      accessibilityLabel="删除对话"
                      variant="ghost"
                      size={28}
                      onPress={() => handleDeleteSession(s)}
                    />
                  </View>
                </View>
              ))}
              <ListFoldFooter
                visibleCount={paginatedSessions.visibleCount}
                totalCount={paginatedSessions.totalCount}
                initialSize={paginatedSessions.initialSize}
                nextStep={paginatedSessions.nextStep}
                hasMore={paginatedSessions.hasMore}
                canCollapse={paginatedSessions.canCollapse}
                currentPage={paginatedSessions.currentPage}
                totalPages={paginatedSessions.totalPages}
                unitLabel="条对话"
                onLoadMore={paginatedSessions.loadMore}
                onCollapse={paginatedSessions.collapse}
              />
            </View>
          ) : (
            <EmptyState
              icon="bubble.left.and.bubble.right"
              title={historySearch.trim() ? '未匹配到相关对话' : '暂无历史对话'}
              message={
                historySearch.trim()
                  ? '换个关键词试试，或清空搜索查看全部历史对话。'
                  : '手机端与电脑端云模式下的对话会自动同步到这里。'
              }
            />
          )}
        </View>
      </Sheet>

      <Sheet
        visible={Boolean(renamingSession)}
        title="重命名对话"
        onClose={() => setRenamingSession(null)}
        trailingLabel="保存"
        onTrailingPress={() => void handleSaveRename()}>
        <View style={{ gap: spacing.md }}>
          <TextInput
            value={renameText}
            onChangeText={setRenameText}
            placeholder="输入新的对话标题"
            placeholderTextColor={colors.textDim}
            autoFocus
            style={[
              typography.body,
              styles.renameInput,
              {
                color: colors.text,
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          />
          <Button title="保存标题" onPress={() => void handleSaveRename()} fullWidth size="lg" />
        </View>
      </Sheet>

      <AiModelConfigSheet
        visible={modelConfigOpen}
        onClose={() => {
          setModelConfigOpen(false);
          void refreshSessions();
        }}
      />

      <HarnessSkillsMcpSheet
        visible={harnessOpen}
        onClose={() => {
          setHarnessOpen(false);
          void refreshSessions();
        }}
      />

      {/* More Tools & Settings Overflow Sheet */}
      <Sheet
        visible={moreMenuOpen}
        title="对话工具与配置"
        onClose={() => setMoreMenuOpen(false)}>
        <GroupedList variant="flat">
          <Row
            title="公开搜题与选题组卷台"
            subtitle="按年级/学科/题型筛选免登录公开真题，勾选一键排 PDF/Word"
            icon="globe.asia.australia.fill"
            iconTone="accent"
            chevron
            onPress={() => {
              setMoreMenuOpen(false);
              setTimeout(() => {
                router.push('/question-bank' as Href);
              }, 160);
            }}
          />
          <Row
            title="智学网双通直连"
            subtitle="手机网页登录云端抓取 + 桌面端同步上云，AI 诊断并出分层卷"
            icon="chart.bar.doc.horizontal.fill"
            iconTone="accent"
            chevron
            onPress={() => {
              setMoreMenuOpen(false);
              setTimeout(() => {
                router.push('/zhixue' as Href);
              }, 160);
            }}
          />
          <Row
            title="中国生态连接器"
            subtitle="飞书、钉钉、企业微信、flomo、语雀、高德天气、WPS MCP"
            icon="link"
            chevron
            onPress={() => {
              setMoreMenuOpen(false);
              setTimeout(() => setConnectorsOpen(true), 180);
            }}
          />
          <Row
            title="教学技能与工具扩展"
            subtitle="管理内置教学技能、文档工具与外部连接"
            icon="square.grid.2x2"
            chevron
            onPress={() => {
              setMoreMenuOpen(false);
              setTimeout(() => setHarnessOpen(true), 180);
            }}
          />
          <Row
            title="云端模型与密钥库"
            subtitle="切换供应商、思考模型与独立 API Key"
            icon="slider.horizontal.3"
            chevron
            onPress={() => {
              setMoreMenuOpen(false);
              setTimeout(() => setModelConfigOpen(true), 180);
            }}
          />
          {messages.length >= 2 ? (
            <Row
              title="在本段对话中查找"
              subtitle="按关键词快速筛选当前长对话中的题目、结论或学生名"
              icon="magnifyingglass"
              chevron
              onPress={() => {
                setMoreMenuOpen(false);
                setTimeout(() => setInChatSearchOpen(true), 160);
              }}
            />
          ) : null}
          {messages.length >= 2 && !hasPendingTurn ? (
            <Row
              title={exportingSessionPdf ? '正在生成对话 PDF…' : '导出本对话 PDF'}
              subtitle="将本轮完整问答与教学方案整理为 A4 PDF 分享或打印"
              icon="doc.richtext"
              chevron
              onPress={() => {
                setMoreMenuOpen(false);
                setTimeout(() => {
                  void handleExportSessionPdf();
                }, 180);
              }}
            />
          ) : null}
          {activeSessionId && messages.length >= 6 && !hasPendingTurn ? (
            <Row
              title={compacting ? '正在压缩上下文…' : '压缩早期上下文'}
              subtitle="提炼前序消息摘要，提升长对话速度与精度"
              icon="arrow.down.right.and.arrow.up.left"
              chevron
              onPress={() => {
                setMoreMenuOpen(false);
                handleCompactSession();
              }}
            />
          ) : null}
        </GroupedList>
      </Sheet>

      <WslhConnectSheet visible={wslhConnectOpen} onClose={() => setWslhConnectOpen(false)} />
      <ChinaConnectorsSheet visible={connectorsOpen} onClose={() => setConnectorsOpen(false)} />
      <ChatSkillPickerSheet
        visible={skillPickerOpen}
        onClose={() => setSkillPickerOpen(false)}
        onSelectPrompt={(prompt, sendNow) => {
          if (sendNow) {
            void dispatchTurn({ content: prompt, clearComposer: false });
          } else {
            setDraft(prompt);
          }
        }}
      />
      <RealtimeCallModal
        visible={callMode === 'realtime'}
        workspaceId={workspaceId}
        sessionId={activeSessionId}
        screenContext={
          linkedTaskTitle
            ? `对话页 · 当前关联任务：${linkedTaskTitle}`
            : 'AI 协作对话页'
        }
        onSessionCreated={(sid) => {
          latestVoiceSessionIdRef.current = sid;
          setActiveSessionId(sid);
          void refreshSessions();
        }}
        onMessagesUpdated={(sid) => {
          const targetSid = sid || latestVoiceSessionIdRef.current || activeSessionId;
          if (workspaceId && targetSid) {
            if (targetSid !== activeSessionId) {
              latestVoiceSessionIdRef.current = targetSid;
              setActiveSessionId(targetSid);
            }
            void fetchChatMessages(workspaceId, { sessionId: targetSid }).then((loaded) => {
              setMessages((prev) => mergeMonotonicMessages(prev, loaded.messages));
            });
          }
          void refreshSessions();
        }}
        onSwitchToDeepCall={() => setCallMode('deep')}
        onClose={() => {
          setCallMode('closed');
          const targetSid = latestVoiceSessionIdRef.current || activeSessionId;
          if (workspaceId && targetSid) {
            if (targetSid !== activeSessionId) {
              setActiveSessionId(targetSid);
            }
            void fetchChatMessages(workspaceId, { sessionId: targetSid }).then((loaded) => {
              setMessages((prev) => mergeMonotonicMessages(prev, loaded.messages));
            });
          }
          void refreshSessions();
        }}
      />
      <VoiceCallModal
        visible={callMode === 'deep'}
        workspaceId={workspaceId}
        sessionId={activeSessionId}
        wslhSessionToken={wslh.getSessionToken()}
        onSessionChanged={(nextId) => {
          setActiveSessionId(nextId);
          void refreshSessions();
        }}
        onMessagesUpdated={() => {
          if (workspaceId && activeSessionId) {
            void fetchChatMessages(workspaceId, { sessionId: activeSessionId }).then((loaded) => {
              setMessages((prev) => mergeMonotonicMessages(prev, loaded.messages));
            });
          }
          void refreshSessions();
        }}
        onSwitchToRealtimeCall={() => setCallMode('realtime')}
        onClose={() => {
          setCallMode('closed');
          if (workspaceId && activeSessionId) {
            void fetchChatMessages(workspaceId, { sessionId: activeSessionId }).then((loaded) => {
              setMessages((prev) => mergeMonotonicMessages(prev, loaded.messages));
            });
          }
          void refreshSessions();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inChatSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  historyBtnWrap: {
    position: 'relative',
  },
  runningCornerDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  quickSkillRow: {
    gap: 8,
    paddingVertical: 2,
  },
  quickSkillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  msgFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 8,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  msgFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  convertChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  convertChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scrollBottomBtn: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  scrollBottomPill: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  workingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stopSquareBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopInnerSquare: {
    width: 11,
    height: 11,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  stopSquareBtnSmall: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopInnerSquareSmall: {
    width: 9,
    height: 9,
    borderRadius: 2,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingVertical: 48,
  },
  heroCentered: {
    alignItems: 'center',
    gap: 14,
    paddingTop: 10,
  },
  heroTextCentered: {
    alignItems: 'center',
    gap: 6,
  },
  userRow: {
    alignItems: 'flex-end',
  },
  userBubble: {
    maxWidth: '86%',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  assistantBlock: {
    padding: 14,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  assistantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  inlineStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  queueTray: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  composerWrap: {
    paddingHorizontal: 14,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  attachStrip: {
    gap: 8,
    paddingBottom: 2,
  },
  attachChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  attachThumb: {
    width: 22,
    height: 22,
    borderRadius: 4,
  },
  composerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  speedToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaIconChip: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceBarWrap: {
    position: 'relative',
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thinkingTray: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 6,
    paddingRight: 8,
    paddingVertical: 6,
    gap: 6,
  },
  input: {
    flex: 1,
    maxHeight: 112,
    paddingVertical: 6,
  },
  dualSendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingBottom: 2,
  },
  sendPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  historyFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  historyMain: {
    flex: 1,
    gap: 3,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  historyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  renameInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  starterDeckGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  starterDeckCard: {
    width: '48%',
    flexGrow: 1,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  starterDeckIcon: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piEmptyWrap: {
    gap: 18,
  },
  piMonogramBadge: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piMonogramGlyph: {
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 32,
  },
  piHeroTitle: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  piModeChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignSelf: 'center',
    maxWidth: 348,
    gap: 8,
  },
  piModeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  piComposerAnchor: {
    position: 'relative',
    marginTop: 4,
  },
  piComposerCard: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  piComposerInput: {
    minHeight: 72,
    maxHeight: 140,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  piComposerTray: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  piTrayGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  piTrayIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piTrayTagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  piSendCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piPromptList: {
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 4,
  },
  piPromptPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '100%',
  },
  piPinnedFooterWave: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 0,
  },
});
