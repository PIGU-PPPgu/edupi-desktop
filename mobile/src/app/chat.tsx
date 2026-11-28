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
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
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
  type ChatAttachmentPayload,
  type ChatRuntimeSummary,
  type ExecutionTarget,
  type MobileChatMessage,
  type MobileChatSession,
  type ThinkingLevel,
} from '@/api';
import { wslhApi } from '@/api/wslh';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import { ChinaConnectorsSheet } from '@/components/ChinaConnectorsSheet';
import {
  ConnectorActionBatchGroup,
  extractConnectorActionsFromMarkdown,
} from '@/components/ConnectorActionCard';
import { HarnessSkillsMcpSheet } from '@/components/HarnessSkillsMcpSheet';
import { RealtimeCallModal } from '@/components/RealtimeCallModal';
import { VoiceCallModal } from '@/components/VoiceCallModal';
import {
  extractWslhActionsFromMarkdown,
  WslhActionBatchGroup,
} from '@/components/WslhActionConfirmCard';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import {
  playBase64Audio,
  prepareCallAudioSession,
  readRecordingUriAsBase64,
  stopActiveAudioPlayback,
} from '@/utils/audioPlayback';
import { patchEduPiWidgetSnapshot } from '@/utils/queryCachePersist';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  BorderBeamCard,
  Button,
  DissolveOrb,
  DotMatrixLoader,
  EmptyState,
  GroupedList,
  IconButton,
  MarkdownText,
  Pill,
  ReasoningEffortSlider,
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  ThinkingMorphCard,
  VoiceGlowBar,
  extractThinkingFromMarkdown,
  getThinkingDisplayModeSync,
  loadThinkingDisplayMode,
  saveThinkingDisplayMode,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useKeyboardOverlap,
  useToast,
  type ParsedThinkingBlock,
  type ThinkingDisplayMode,
} from '@/ui';
import { getDraftSync, loadDraft, saveDraft } from '@/utils/chatDrafts';
import { extractFilesFromMarkdown } from '@/utils/chatFileBlocks';
import { mergeMonotonicMessages, mergeRealtimeMessage } from '@/utils/chatStreamMerge';
import { copyTextToClipboard } from '@/utils/copyTemplates';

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
    label: 'Word 试卷',
    icon: 'doc.text.fill',
    prompt: '请用 edupi_generate_word 帮我出一份七年级数学随堂小测 Word 试卷（含班级姓名得分栏与独立分页参考答案）。',
  },
  {
    label: 'PPT 课件',
    icon: 'rectangle.on.rectangle.angled',
    prompt: '请用 edupi_generate_ppt 帮我制作一套 6 页 16:9 教学公开课 PPT 课件（含互动题与演讲者讲稿）。',
  },
  {
    label: '中文脑图',
    icon: 'point.3.connected.trianglepath.dotted',
    prompt: '请用 edupi_generate_diagram 生成一张清晰的中文单元知识思维导图 PNG，方便打印发给学生。',
  },
  {
    label: '英语听力 MP3',
    icon: 'waveform',
    prompt: '请用 edupi_generate_audio 制作一段 0.88 倍速的男女双角色初中英语听力对话 MP3（附听力脚本和 2 道理解题）。',
  },
  {
    label: 'Python 验算',
    icon: 'function',
    prompt: '请调用 edupi_python_compute 用 SymPy/NumPy 帮我精确验算题目或统计本次班级成绩均分、标准差与分档率。',
  },
  {
    label: '智学网诊断',
    icon: 'chart.bar.doc.horizontal.fill',
    prompt: '请调用 zhixue_class_report 分析最新智学网班级学情、薄弱作业与需重点关注学生，并给出分层辅导建议。',
  },
];

const TOOL_LABELS: Record<string, string> = {
  read_skill: '加载教学 Skill',
  edupi_generate_word: '生成 Word (.docx)',
  edupi_generate_ppt: '制作 PPT 课件 (.pptx)',
  edupi_generate_excel: '生成 Excel 公式表 (.xlsx)',
  edupi_generate_pdf_latex: 'LaTeX 排版 PDF',
  edupi_generate_image: '生成教学配图/图表',
  edupi_parse_document: '深度解析文档',
  edupi_python_compute: 'Python 精确验算',
  edupi_fetch_webpage: '提取网页正文',
  edupi_generate_diagram: '绘制教学图表',
  edupi_generate_audio: '生成教学音频 (.mp3)',
  edupi_bundle_files: '打包/合并备课文件',
  edupi_web_search: '联网检索资料',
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
  edupi_subconscious_note: '记录潜意识弱信号',
  edupi_subconscious_review: '查看潜意识洞察',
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
  off: '思考: 关',
  low: '思考: 低',
  medium: '思考: 中',
  high: '思考: 高',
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

export default function ChatModalScreen() {
  const { colors, radii, spacing, typography } = useTheme();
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
    call?: string;
    sharedUri?: string;
    sharedName?: string;
    sharedMime?: string;
  }>();

  const linkedTaskId =
    typeof params.taskId === 'string' && params.taskId.trim() ? params.taskId.trim() : null;
  const linkedTaskTitle =
    typeof params.taskTitle === 'string' && params.taskTitle.trim()
      ? params.taskTitle.trim()
      : null;
  const initialPrompt =
    typeof params.prompt === 'string' && params.prompt.trim() ? params.prompt.trim() : null;
  const initialSessionParam =
    typeof params.sessionId === 'string' && params.sessionId.trim()
      ? params.sessionId.trim()
      : null;

  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialSessionParam);
  const [sessions, setSessions] = useState<MobileChatSession[]>([]);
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
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const [elapsedTick, setElapsedTick] = useState(() => Date.now());
  const isNearBottomRef = useRef(true);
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
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [thinkingSliderOpen, setThinkingSliderOpen] = useState(false);
  const [renamingSession, setRenamingSession] = useState<MobileChatSession | null>(null);
  const [renameText, setRenameText] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [queuedTurns, setQueuedTurns] = useState<QueuedTurn[]>([]);
  const [compacting, setCompacting] = useState(false);
  const [forkingMsgId, setForkingMsgId] = useState<string | null>(null);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [thinkingDisplayMode, setThinkingDisplayMode] = useState<ThinkingDisplayMode>(() =>
    getThinkingDisplayModeSync(),
  );
  const [replayNonces, setReplayNonces] = useState<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    void loadThinkingDisplayMode().then((saved) => {
      if (active) setThinkingDisplayMode(saved);
    });
    return () => {
      active = false;
    };
  }, []);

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

  const draftScopeKey = useMemo(() => {
    if (linkedTaskId) return `task:${workspaceId || 'ws'}:${linkedTaskId}`;
    if (activeSessionId) return `session:${workspaceId || 'ws'}:${activeSessionId}`;
    return `new:${workspaceId || 'ws'}`;
  }, [activeSessionId, linkedTaskId, workspaceId]);

  const [draft, setDraftState] = useState(() => initialPrompt || getDraftSync(draftScopeKey));
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const prevPendingRef = useRef(false);
  const drainingQueueRef = useRef(false);
  const lastRealtimeAtRef = useRef(0);
  const pollGenRef = useRef(0);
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
      setDraftState(next);
      saveDraft(draftScopeKey, next);
    },
    [draftScopeKey],
  );

  useEffect(() => {
    if (initialPrompt && !getDraftSync(draftScopeKey)) {
      return;
    }
    let mounted = true;
    void loadDraft(draftScopeKey).then((saved) => {
      if (mounted) {
        setDraftState(saved);
      }
    });
    return () => {
      mounted = false;
    };
  }, [draftScopeKey, initialPrompt]);

  const handledSharedUriRef = useRef<string | null>(null);

  // Auto-attach incoming image/file shared from WeChat/Files via iOS Share Extension
  useEffect(() => {
    const uri = typeof params.sharedUri === 'string' ? params.sharedUri.trim() : '';
    if (!uri || !workspaceId || handledSharedUriRef.current === uri) return;
    handledSharedUriRef.current = uri;
    const fileName =
      typeof params.sharedName === 'string' && params.sharedName.trim()
        ? params.sharedName.trim()
        : 'shared-attachment';
    const mime =
      typeof params.sharedMime === 'string' && params.sharedMime.trim()
        ? params.sharedMime.trim()
        : 'application/octet-stream';

    void (async () => {
      try {
        const f = new ExpoFile(uri);
        const isImg = mime.startsWith('image/') || /\.(jpg|jpeg|png|heic|webp)$/i.test(fileName);
        if (isImg) {
          const b64 = await f.base64();
          const finalMime = mime.startsWith('image/') ? mime : 'image/jpeg';
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: nextLocalId('share-img'),
              kind: 'image',
              name: fileName,
              mime_type: finalMime,
              data_url: `data:${finalMime};base64,${b64}`,
              previewUri: uri,
            },
          ]);
          showToast(`已载入分享图片「${fileName}」`, 'info');
          return;
        }
        if (isReadableTextFile(fileName, mime)) {
          const textContent = (await f.text()).slice(0, 14_000);
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: nextLocalId('share-txt'),
              kind: 'file',
              name: fileName,
              mime_type: mime,
              text_content: textContent,
            },
          ]);
          showToast(`已载入分享文档「${fileName}」`, 'info');
          return;
        }
        if (isParsableBinaryDocument(fileName, mime)) {
          const fileSize = typeof f.size === 'number' ? f.size : 0;
          if (fileSize <= 10 * 1024 * 1024) {
            showToast(`正在深度解析「${fileName}」…`, 'info');
            try {
              const b64 = await f.base64();
              const parsed = await parseUploadedAttachment(workspaceId, fileName, b64);
              const extracted = (parsed.extracted_text || '').trim().slice(0, 14_000);
              setAttachments((prev) => [
                ...prev.slice(0, 3),
                {
                  id: nextLocalId('share-bin'),
                  kind: 'file',
                  name: fileName,
                  mime_type: mime,
                  text_content:
                    extracted || `[已解析文档 ${fileName}，正文为空或为纯图片扫描件]`,
                  size_bytes: fileSize || undefined,
                  parsedChars: parsed.char_count || extracted.length,
                },
              ]);
              showToast(`已解析「${fileName}」（${parsed.char_count} 字）`, 'success');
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
                  text_content: `[外部应用分享的文档：${fileName} (${mime})；云端直解析失败：${msg}]`,
                },
              ]);
              showToast(`已附加「${fileName}」（未能直提取正文）`, 'warning');
              return;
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
            text_content: `[外部应用分享的附件：${fileName} (${mime})]`,
          },
        ]);
        showToast(`已附加「${fileName}」`, 'info');
      } catch {
        showToast('已接收分享提示，但附件读取受限', 'warning');
      }
    })();
  }, [params.sharedMime, params.sharedName, params.sharedUri, showToast, workspaceId]);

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
      .channel(`mobile-chat:${workspaceId}:${activeSessionId}`)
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
      void supabase.removeChannel(channel);
    };
  }, [activeSessionId, workspaceId]);

  useEffect(() => {
    if (!workspaceId || !activeSessionId || !hasPendingTurn) return;
    const sessionSnap = activeSessionId;
    const interval = setInterval(() => {
      // Skip redundant HTTP poll right after a fresh Realtime push to prevent dual-source race
      if (Date.now() - lastRealtimeAtRef.current < 1000) return;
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
        .catch(() => {});
    }, 1500);
    return () => clearInterval(interval);
  }, [activeSessionId, hasPendingTurn, workspaceId]);

  useEffect(() => {
    if (messages.length > 0 && isNearBottomRef.current) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [messages.length]);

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
  const lastLiveMsgIdRef = useRef<string | null>(null);
  const lastLiveSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    const activeSessTitle =
      sessions.find((s) => s.session_id === activeSessionId)?.title ||
      linkedTaskTitle ||
      '小派 AI 协作';

    if (activePendingMessage && activeSessionId) {
      lastLiveMsgIdRef.current = activePendingMessage.message_id;
      lastLiveSessionIdRef.current = activeSessionId;
      const toolLabel =
        activePendingMessage.tool_name && TOOL_LABELS[activePendingMessage.tool_name]
          ? TOOL_LABELS[activePendingMessage.tool_name]
          : activePendingMessage.tool_status ||
            (activePendingMessage.status === 'queued' ? '已入队等待执行…' : '正在思考与生成…');
      const runnerLabel = activePendingMessage.runner_kind === 'desktop' ? '电脑端' : '云端';
      const progress =
        activePendingMessage.status === 'queued'
          ? 0.2
          : activePendingMessage.tool_name
            ? 0.68
            : activePendingMessage.content.length > 60
              ? 0.82
              : 0.45;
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
      return;
    }

    if (lastLiveMsgIdRef.current) {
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
            content: content || (atts.length > 0 ? `[附件：${atts.map((a) => a.name).join('、')}]` : ''),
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
        });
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

  const handleSteerNow = async () => {
    const content = draft.trim();
    if ((!content && attachments.length === 0) || sending) return;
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
      const added: LocalAttachment[] = [];
      for (const asset of res.assets.slice(0, 4)) {
        const name = asset.name || '未命名文件';
        const mime = asset.mimeType || 'application/octet-stream';
        let textContent: string | undefined;
        let parsedChars: number | undefined;
        if (isReadableTextFile(name, mime)) {
          try {
            const resp = await fetch(asset.uri);
            const rawText = await resp.text();
            if (rawText.trim()) {
              textContent = rawText.slice(0, 14_000);
              parsedChars = rawText.trim().length;
            }
          } catch {
            // fallback to metadata-only attachment
          }
        } else if (isParsableBinaryDocument(name, mime) && workspaceId) {
          const sizeBytes = asset.size ?? 0;
          if (sizeBytes > 10 * 1024 * 1024) {
            textContent = `[文件「${name}」超过 10MB 聊天直传上限，建议在「积累 → 材料库」上传后让小派深度解析。]`;
            showToast(`「${name}」超过 10MB，建议传至材料库`, 'warning');
          } else {
            showToast(`正在解析「${name}」…`, 'info');
            try {
              const b64 = await new ExpoFile(asset.uri).base64();
              const parsed = await parseUploadedAttachment(workspaceId, name, b64);
              textContent =
                (parsed.extracted_text || '').trim().slice(0, 14_000) ||
                `[已解析「${name}」，但未检测到可选中文本（可能是纯图片扫描件）]`;
              parsedChars = parsed.char_count || textContent.length;
              showToast(`已解析「${name}」（${parsed.char_count} 字）`, 'success');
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
          ...(parsedChars ? { parsedChars } : {}),
        });
      }
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导入文件失败', 'error');
    }
  };

  const handleRetry = async (messageId: string) => {
    if (!workspaceId) return;
    try {
      pollGenRef.current += 1;
      lastRealtimeAtRef.current = 0;
      await retryMobileChatTurn(workspaceId, messageId, wslh.getSessionToken());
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
          // Primary fast path: Alibaba Cloud Qwen Fun-ASR (works for ALL teachers, no Wslh required!)
          if (workspaceId) {
            try {
              const asr = await transcribeVoiceAsr(workspaceId, base64);
              const transcript = (asr.transcript || '').trim();
              if (transcript) {
                setDraft(draft ? `${draft}\n${transcript}` : transcript);
                triggerSuccessHaptic();
                showToast('Qwen 语音已转写并填入输入框', 'success');
                return;
              }
            } catch {
              // Fallback to Wslh recording pipeline if linked
            }
          }
          if (!wslh.linked) {
            triggerLightHaptic();
            showToast('未识别到清晰语音，请贴近麦克风重试或点右上角电话图标开启实时通话', 'info');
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
            setDraft(draft ? `${draft}\n${transcript}` : transcript);
            triggerSuccessHaptic();
            showToast('语音已转写并填入输入框', 'success');
          } else {
            const fallback = `[已上传语音口述「${title}」至万事留痕录音库，请结合录音库内容帮我整理要点]`;
            setDraft(draft ? `${draft}\n${fallback}` : fallback);
            triggerSuccessHaptic();
            showToast('录音已上传录音库（云端转写处理中）', 'info');
          }
        } catch (err) {
          triggerErrorHaptic();
          showToast(err instanceof Error ? err.message : '语音识别失败', 'error');
        } finally {
          setVoiceProcessing(false);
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
          onPress={() => router.back()}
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

      <View style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={120}
          onScroll={(evt) => {
            const { contentOffset, contentSize, layoutMeasurement } = evt.nativeEvent;
            const distanceFromBottom =
              contentSize.height - (contentOffset.y + layoutMeasurement.height);
            const nearBottom = distanceFromBottom < 96;
            isNearBottomRef.current = nearBottom;
            setShowScrollBottomBtn(!nearBottom && messages.length > 0);
          }}
          onContentSizeChange={() => {
            if (isNearBottomRef.current && (hasPendingTurn || messages.length > 0)) {
              scrollRef.current?.scrollToEnd({ animated: false });
            }
          }}
          contentContainerStyle={{
            paddingTop: spacing.md,
            paddingHorizontal: spacing.md,
            paddingBottom: spacing.xl,
            gap: spacing.md,
            flexGrow: 1,
          }}>
        {/* Live Runtime Target & Harness Status Strip */}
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
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setHarnessOpen(true);
            }}>
            <Pill label="Skills · MCP" icon="cpu" tone="neutral" />
          </Pressable>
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
                tone="accent"
              />
            </Pressable>
          ) : null}
          {linkedTaskTitle ? (
            <Pill label={`任务：${linkedTaskTitle}`} tone="neutral" icon="link" />
          ) : null}
        </View>

        {loading ? (
          <View style={styles.centerBlock}>
            <DissolveOrb state="thinking" size={116} dots={80} />
            <DotMatrixLoader size={28} grid={5} />
          </View>
        ) : messages.length === 0 ? (
          <View style={{ gap: spacing.xl, marginTop: 4 }}>
            <View style={styles.heroCentered}>
              <DissolveOrb
                state={runtime.desktop_online || runtime.cloud_online ? 'idle' : 'searching'}
                size={120}
                dots={84}
                interactive
              />
              <View style={styles.heroTextCentered}>
                <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
                  EduPi AI 协作
                </Text>
                <Text
                  style={[
                    typography.footnote,
                    { color: colors.textMuted, textAlign: 'center', maxWidth: 300 },
                  ]}>
                  {wslh.linked
                    ? '已打通教学工作区 + 万事留痕班务 + 云端文档工坊（支持 Word / PPT / Excel / LaTeX PDF / AI 绘图与图表）。'
                    : '已接入云端文档工坊（Word / PPT / Excel / LaTeX PDF / AI 绘图与图表）、教学技能与联网检索。'}
                </Text>
              </View>
            </View>

            {/* 1-Tap Quick Production Skill Chips */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="一秒出活" />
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
                    <SymbolIcon name={chip.icon as never} size={13} color={colors.accent} />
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
                {(wslh.linked ? [...WSLH_STARTER_PROMPTS, ...STARTER_PROMPTS.slice(0, 1)] : STARTER_PROMPTS).map(
                  (prompt) => (
                    <Row
                      key={prompt}
                      title={prompt}
                      icon="sparkles"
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
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              if (isUser) {
                return (
                  <View key={msg.message_id} style={styles.userRow}>
                    <View
                      style={[
                        styles.userBubble,
                        {
                          backgroundColor: colors.text,
                          borderRadius: radii.lg,
                        },
                      ]}>
                      <Text selectable style={[typography.body, { color: colors.canvas }]}>
                        {msg.content}
                      </Text>
                    </View>
                  </View>
                );
              }

              const isPending = msg.status === 'queued' || msg.status === 'streaming';
              const toolLabel = formatToolLabel(msg.tool_name);
              const parsedThinking = extractThinkingFromMarkdown(msg.content || '');
              const parsedWslhActions = extractWslhActionsFromMarkdown(parsedThinking.cleanMarkdown);
              const parsedConnectorActions = extractConnectorActionsFromMarkdown(
                parsedWslhActions.cleanMarkdown,
              );
              const parsedFiles = extractFilesFromMarkdown(parsedConnectorActions.cleanMarkdown);
              const cleanAnswerMarkdown = parsedFiles.cleanMarkdown;
              const actions = parsedWslhActions.actions;
              const connectorActions = parsedConnectorActions.actions;
              const generatedFiles = parsedFiles.files;
              const activeToolRunning = Boolean(msg.tool_name && msg.tool_status === 'running');

              // Synthesize a live particle morph stage while streaming before the first token arrives
              const effectiveThinking: ParsedThinkingBlock | null =
                parsedThinking.thinking ??
                (msg.status === 'streaming' && !cleanAnswerMarkdown
                  ? {
                      state: 'thinking',
                      elapsedMs: 0,
                      steps: [
                        {
                          label: toolLabel ? `正在${toolLabel}` : '理解问题与读取工作区上下文',
                          shape: toolLabel ? 'bricks' : 'magnifier',
                          status: 'active',
                        },
                      ],
                      reasoning: '',
                    }
                  : null);

              return (
                <View
                  key={msg.message_id}
                  style={[
                    styles.assistantBlock,
                    {
                      borderColor: colors.separator,
                      backgroundColor: colors.surface,
                      borderRadius: radii.lg,
                    },
                  ]}>
                  <View style={styles.assistantHeader}>
                    <SymbolIcon
                      name="sparkles"
                      size={13}
                      color={isPending ? colors.accent : colors.textMuted}
                    />
                    <Text
                      style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      {msg.runner_kind === 'desktop'
                        ? 'EduPi · 电脑端'
                        : msg.runner_kind === 'cloud'
                          ? 'EduPi · 云端空间'
                          : 'EduPi AI'}
                    </Text>
                    {toolLabel && !effectiveThinking ? <Pill label={toolLabel} tone="accent" /> : null}
                    <View style={{ flex: 1 }} />
                    {isPending ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleCancel(msg.message_id)}>
                        <Text
                          style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          停止
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {effectiveThinking ? (
                    <ThinkingMorphCard
                      thinking={effectiveThinking}
                      isStreaming={isPending}
                      answerStarted={cleanAnswerMarkdown.length > 0}
                      activeToolRunning={activeToolRunning}
                      displayMode={thinkingDisplayMode}
                      replayNonce={replayNonces[msg.message_id] ?? 0}
                    />
                  ) : null}

                  {cleanAnswerMarkdown ||
                  actions.length > 0 ||
                  connectorActions.length > 0 ||
                  generatedFiles.length > 0 ? (
                    <View style={{ gap: spacing.xs }}>
                      {cleanAnswerMarkdown ? <MarkdownText content={cleanAnswerMarkdown} /> : null}
                      {generatedFiles.length > 0 ? (
                        <ChatFileCardGroup files={generatedFiles} workspaceId={workspaceId} />
                      ) : null}
                      {actions.length > 0 ? <WslhActionBatchGroup actions={actions} /> : null}
                      {connectorActions.length > 0 ? (
                        <ConnectorActionBatchGroup
                          actions={connectorActions}
                          onOpenConnectors={() => setConnectorsOpen(true)}
                        />
                      ) : null}
                    </View>
                  ) : null}

                  {/* Breathable Bottom Action Strip on Completed AI Replies (with 1-tap Regenerate) */}
                  {!isPending && msg.status === 'completed' && (cleanAnswerMarkdown || msg.content) ? (
                    <View style={[styles.msgFooterBar, { borderTopColor: colors.separator }]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="复制回复正文"
                        hitSlop={6}
                        onPress={() => {
                          void copyTextToClipboard(cleanAnswerMarkdown || msg.content).then((ok) => {
                            if (ok) {
                              triggerSuccessHaptic();
                              showToast('已复制纯净正文，可直接粘贴至微信', 'success');
                            }
                          });
                        }}
                        style={styles.msgFooterBtn}>
                        <SymbolIcon name="doc.on.doc" size={12} color={colors.textMuted} />
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>复制</Text>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={speakingMsgId === msg.message_id ? '停止朗读' : '朗读回复'}
                        hitSlop={6}
                        onPress={() =>
                          void handleSpeakAssistantMessage(
                            msg.message_id,
                            cleanAnswerMarkdown || msg.content,
                          )
                        }
                        style={styles.msgFooterBtn}>
                        <SymbolIcon
                          name={speakingMsgId === msg.message_id ? 'stop.circle.fill' : 'speaker.wave.2'}
                          size={12}
                          color={speakingMsgId === msg.message_id ? colors.accent : colors.textMuted}
                        />
                        <Text
                          style={[
                            typography.caption2,
                            { color: speakingMsgId === msg.message_id ? colors.accent : colors.textMuted },
                          ]}>
                          {speakingMsgId === msg.message_id ? '停止' : '朗读'}
                        </Text>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="重新生成此回复"
                        hitSlop={6}
                        onPress={() => void handleRetry(msg.message_id)}
                        style={styles.msgFooterBtn}>
                        <SymbolIcon name="arrow.clockwise" size={12} color={colors.textMuted} />
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>重刷</Text>
                      </Pressable>

                      {activeSessionId ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="从此处分叉新会话"
                          disabled={forkingMsgId === msg.message_id}
                          hitSlop={6}
                          onPress={() => void handleForkFromMessage(msg.message_id)}
                          style={styles.msgFooterBtn}>
                          <SymbolIcon
                            name="arrow.branch"
                            size={12}
                            color={forkingMsgId === msg.message_id ? colors.accent : colors.textMuted}
                          />
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>分叉</Text>
                        </Pressable>
                      ) : null}

                      {effectiveThinking ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="重播思考动画"
                          hitSlop={6}
                          onPress={() => {
                            triggerLightHaptic();
                            setReplayNonces((prev) => ({
                              ...prev,
                              [msg.message_id]: (prev[msg.message_id] ?? 0) + 1,
                            }));
                          }}
                          style={styles.msgFooterBtn}>
                          <SymbolIcon name="sparkles" size={12} color={colors.textMuted} />
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>思考</Text>
                        </Pressable>
                      ) : null}

                      <View style={{ flex: 1 }} />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="分享回复"
                        hitSlop={6}
                        onPress={() => {
                          triggerLightHaptic();
                          void Share.share({ message: cleanAnswerMarkdown || msg.content });
                        }}
                        style={styles.msgFooterBtn}>
                        <SymbolIcon name="square.and.arrow.up" size={12} color={colors.textMuted} />
                      </Pressable>
                    </View>
                  ) : null}

                  {/* 1-Tap Document Export Chips below latest substantial text reply (zero typing!) */}
                  {!isPending &&
                  !hasPendingTurn &&
                  msg.status === 'completed' &&
                  msg.message_id === messages[messages.length - 1]?.message_id &&
                  generatedFiles.length === 0 &&
                  (cleanAnswerMarkdown || msg.content).length >= 110 ? (
                    <View style={styles.convertChipRow}>
                      {[
                        { label: '转为 Word', icon: 'doc.text' as const, prompt: '请把你上一条回复直接排版生成一份精美的 Word (.docx) 文档发给我。' },
                        { label: '做成 PPT', icon: 'play.rectangle' as const, prompt: '请把你上一条回复直接制作成一份 16:9 教学课件 PPT (.pptx) 发给我。' },
                        { label: '排 LaTeX PDF', icon: 'doc.richtext' as const, prompt: '请把你上一条回复排版成适合 A4 打印的 LaTeX PDF (.pdf) 发给我。' },
                      ].map((item) => (
                        <Pressable
                          key={item.label}
                          accessibilityRole="button"
                          onPress={() => void dispatchTurn({ content: item.prompt, clearComposer: false })}
                          style={[
                            styles.convertChip,
                            {
                              backgroundColor: colors.surfaceSoft,
                              borderColor: colors.separator,
                              borderRadius: radii.pill,
                            },
                          ]}>
                          <SymbolIcon name={item.icon} size={11} color={colors.accent} />
                          <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                            {item.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {msg.status === 'queued' ? (
                    <View style={styles.inlineStatus}>
                      <DotMatrixLoader size={24} grid={5} />
                      <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                        {runtime.desktop_online
                          ? '已送达电脑端，等待开始生成…'
                          : executionTarget === 'desktop'
                            ? '当前选择了「电脑端」，等待电脑上线…'
                            : '正在排队等待执行…'}
                      </Text>
                      {runtime.cloud_online ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleRetry(msg.message_id)}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: colors.accent, fontWeight: '600' },
                            ]}>
                            立即云端执行
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : msg.status === 'cancelled' ? (
                    <Text style={[typography.footnote, { color: colors.textDim }]}>
                      已中断本次生成。
                    </Text>
                  ) : msg.status === 'error' ? (
                    <View style={{ gap: 8 }}>
                      <Text style={[typography.footnote, { color: colors.danger }]}>
                        {msg.error_message || '执行遇到问题，请重试。'}
                      </Text>
                      <View style={styles.errorActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleRetry(msg.message_id)}>
                          <Text
                            style={[
                              typography.footnote,
                              { color: colors.accent, fontWeight: '600' },
                            ]}>
                            重新生成
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setModelConfigOpen(true)}>
                          <Text style={[typography.footnote, { color: colors.textMuted }]}>
                            检查模型配置
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        </ScrollView>

        {showScrollBottomBtn ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="滚动到底部"
            onPress={() => {
              triggerLightHaptic();
              isNearBottomRef.current = true;
              setShowScrollBottomBtn(false);
              scrollRef.current?.scrollToEnd({ animated: true });
            }}
            style={[
              styles.scrollBottomBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                shadowColor: colors.shadowColor,
              },
            ]}>
            <SymbolIcon name="arrow.down" size={14} color={colors.text} weight="semibold" />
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

        {/* Collapsible LeiBox Reasoning Effort Slider */}
        {thinkingSliderOpen ? (
          <View
            style={[
              styles.thinkingTray,
              {
                backgroundColor: colors.surface,
                borderColor: colors.separator,
                borderRadius: radii.md,
              },
            ]}>
            <ReasoningEffortSlider
              value={thinkingLevel}
              onChange={(next) => void handleSelectThinking(next)}
            />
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="调节模型思考强度"
            onPress={() => {
              triggerLightHaptic();
              setThinkingSliderOpen((prev) => !prev);
            }}
            style={[
              styles.metaChip,
              {
                backgroundColor:
                  thinkingSliderOpen || thinkingLevel !== 'off'
                    ? colors.accentSoft
                    : colors.surfaceSoft,
                borderColor:
                  thinkingSliderOpen || thinkingLevel !== 'off' ? colors.accent : colors.border,
              },
            ]}>
            <SymbolIcon
              name="brain.head.profile"
              size={11}
              color={
                thinkingSliderOpen || thinkingLevel !== 'off' ? colors.accent : colors.textMuted
              }
            />
            <Text
              style={[
                typography.caption1,
                {
                  color:
                    thinkingSliderOpen || thinkingLevel !== 'off' ? colors.accent : colors.textMuted,
                  fontWeight: '600',
                },
              ]}>
              {THINKING_LABEL[thinkingLevel]}
            </Text>
            <SymbolIcon
              name={thinkingSliderOpen ? 'chevron.down' : 'chevron.up'}
              size={9}
              color={
                thinkingSliderOpen || thinkingLevel !== 'off' ? colors.accent : colors.textDim
              }
              weight="semibold"
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换思考过程显示或隐藏"
            onPress={handleToggleThinkingDisplay}
            style={[
              styles.metaChip,
              {
                backgroundColor:
                  thinkingDisplayMode === 'hide' ? colors.surfaceSoft : colors.surface,
                borderColor:
                  thinkingDisplayMode === 'hide' ? colors.border : colors.borderStrong,
              },
            ]}>
            <SymbolIcon
              name={thinkingDisplayMode === 'show' ? 'eye' : 'eye.slash'}
              size={11}
              color={thinkingDisplayMode === 'show' ? colors.text : colors.textDim}
            />
            <Text
              style={[
                typography.caption1,
                {
                  color: thinkingDisplayMode === 'show' ? colors.text : colors.textDim,
                  fontWeight: '500',
                },
              ]}>
              {thinkingDisplayMode === 'show' ? '显示思考' : '隐藏思考'}
            </Text>
          </Pressable>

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

          <View style={{ flex: 1 }} />
          {hasPendingTurn ? (
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              生成中可排队或插队
            </Text>
          ) : null}
        </View>

        {/* Live Working Status Strip Above Composer (Always visible during AI generation / tool execution) */}
        {hasPendingTurn && activePendingMessage ? (
          <View
            style={[
              styles.workingBar,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.accent,
                borderRadius: radii.md,
              },
            ]}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text
              numberOfLines={1}
              style={[typography.caption1, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
              {pendingStageText}
            </Text>
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
              {pendingElapsedSec}s
            </Text>
            <Pill
              label={activePendingMessage.runner_kind === 'desktop' ? '电脑端' : '云端'}
              tone="accent"
            />
          </View>
        ) : null}

        <BorderBeamCard radius={14} active={hasComposerContent || sending || hasPendingTurn}>
          <View
            style={[
              styles.composerBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: 14,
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
                  disabled={sending}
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
                  disabled={sending}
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
                variant={hasComposerContent ? 'accent' : 'ghost'}
                size={32}
                disabled={!hasComposerContent || sending}
                onPress={() => void handlePrimarySend()}
              />
            )}
          </View>
        </BorderBeamCard>
      </View>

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
                ? '直连云端 Harness（34 项工具 + 16 项内置技能 + 智学网 + HTTP MCP）'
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
        title="对话历史（云端同步）"
        onClose={() => setHistoryOpen(false)}
        trailingLabel={syncingHistory ? '同步中…' : '刷新同步'}
        trailingDisabled={syncingHistory}
        onTrailingPress={() => void refreshSessions()}>
        <View style={{ gap: spacing.md }}>
          <Button
            title="开启新对话"
            icon="plus"
            onPress={() => {
              setHistoryOpen(false);
              setActiveSessionId(null);
              setMessages([]);
              setQueuedTurns([]);
            }}
            fullWidth
          />
          {sessions.length > 0 ? (
            <View style={{ gap: 2 }}>
              {sessions.map((s) => (
                <View
                  key={s.session_id}
                  style={[styles.historyRow, { borderBottomColor: colors.separator }]}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setHistoryOpen(false);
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
            </View>
          ) : (
            <EmptyState
              icon="bubble.left.and.bubble.right"
              title="暂无历史对话"
              message="手机端与电脑端云模式下的对话会自动同步到这里。"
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
            title="Harness 技能与 MCP"
            subtitle="管理 16 项内置技能、34 项云端工具与远程 HTTP MCP"
            icon="cpu"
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
        onClose={() => setCallMode('closed')}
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
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.16,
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
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
});
