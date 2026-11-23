import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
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

import {
  cancelMobileChatTurn,
  deleteChatSession,
  fetchChatMessages,
  fetchChatSessions,
  getSupabaseClient,
  renameChatSession,
  retryMobileChatTurn,
  sendMobileChatMessage,
  type ChatRuntimeSummary,
  type MobileChatMessage,
  type MobileChatSession,
} from '@/api';
import { AiModelConfigSheet } from '@/components/AiModelConfigSheet';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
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
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getDraftSync, loadDraft, saveDraft } from '@/utils/chatDrafts';

const STARTER_PROMPTS = [
  '总结本周班级学情亮点与需要重点关注的学生',
  '结合我的周课表，准备下一节课的教案与随堂小测（含答案）',
  '帮我新建一条明天截止的任务：整理期中错题讲义',
];

const TOOL_LABELS: Record<string, string> = {
  lookup_student: '查询学生档案',
  create_task: '新建教学任务',
  record_student_observation: '写入学情观察',
  save_teaching_memory: '保存教学记忆',
};

export default function ChatModalScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    sessionId?: string;
    taskId?: string;
    taskTitle?: string;
    prompt?: string;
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
    active_runner_kind: null,
    active_runner_label: null,
  });
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [syncingHistory, setSyncingHistory] = useState(false);
  const [modelConfigOpen, setModelConfigOpen] = useState(false);
  const [renamingSession, setRenamingSession] = useState<MobileChatSession | null>(null);
  const [renameText, setRenameText] = useState('');

  const draftScopeKey = useMemo(() => {
    if (linkedTaskId) return `task:${workspaceId || 'ws'}:${linkedTaskId}`;
    if (activeSessionId) return `session:${workspaceId || 'ws'}:${activeSessionId}`;
    return `new:${workspaceId || 'ws'}`;
  }, [activeSessionId, linkedTaskId, workspaceId]);

  const [draft, setDraftState] = useState(() => initialPrompt || getDraftSync(draftScopeKey));
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const prevPendingRef = useRef(false);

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

  const refreshSessions = useCallback(async () => {
    if (!workspaceId) return;
    setSyncingHistory(true);
    try {
      const res = await fetchChatSessions(workspaceId);
      setSessions(res.sessions);
      setRuntime(res.runtime);
    } catch {
      // ignore transient error
    } finally {
      setSyncingHistory(false);
    }
  }, [workspaceId]);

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
          setRuntime(res.runtime);
          if (res.session) {
            setActiveSessionId(res.session.session_id);
            setMessages(res.messages);
          } else {
            setMessages([]);
          }
        } else if (activeSessionId) {
          const res = await fetchChatMessages(workspaceId, { sessionId: activeSessionId });
          if (!active) return;
          setRuntime(res.runtime);
          setMessages(res.messages);
        } else {
          const res = await fetchChatSessions(workspaceId);
          if (!active) return;
          setSessions(res.sessions);
          setRuntime(res.runtime);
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
  }, [activeSessionId, linkedTaskId, showToast, workspaceId]);

  const hasPendingTurn = useMemo(
    () =>
      messages.some(
        (m) => m.role === 'assistant' && (m.status === 'queued' || m.status === 'streaming'),
      ),
    [messages],
  );

  // When a pending turn finishes, refresh dashboard/memories in case AI executed workspace tools
  useEffect(() => {
    if (prevPendingRef.current && !hasPendingTurn && workspaceId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) });
    }
    prevPendingRef.current = hasPendingTurn;
  }, [hasPendingTurn, queryClient, workspaceId]);

  // Supabase Realtime subscription + resilient polling fallback while a turn is active
  useEffect(() => {
    if (!workspaceId || !activeSessionId) return;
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
          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.message_id === row.message_id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = row;
              return next;
            }
            return [...prev, row];
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeSessionId, workspaceId]);

  useEffect(() => {
    if (!workspaceId || !activeSessionId || !hasPendingTurn) return;
    const interval = setInterval(() => {
      void fetchChatMessages(workspaceId, { sessionId: activeSessionId })
        .then((res) => {
          setMessages(res.messages);
          setRuntime(res.runtime);
        })
        .catch(() => {});
    }, 1200);
    return () => clearInterval(interval);
  }, [activeSessionId, hasPendingTurn, workspaceId]);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [messages.length]);

  const handleSend = async (overrideText?: string) => {
    const content = (overrideText ?? draft).trim();
    if (!content || !workspaceId || sending) return;
    if (!runtime.desktop_online && !runtime.cloud_online) {
      showToast('请先配置云端 AI 模型，或开启桌面端', 'warning');
      setModelConfigOpen(true);
      return;
    }
    setSending(true);
    triggerLightHaptic();
    try {
      const res = await sendMobileChatMessage(workspaceId, {
        content,
        sessionId: activeSessionId,
        linkedTaskId,
        title: linkedTaskTitle || undefined,
      });
      setActiveSessionId(res.session.session_id);
      setRuntime(res.runtime);
      setMessages((prev) => {
        const ids = new Set(prev.map((m) => m.message_id));
        const next = [...prev];
        if (!ids.has(res.user_message.message_id)) next.push(res.user_message);
        if (!ids.has(res.assistant_message.message_id)) next.push(res.assistant_message);
        return next;
      });
      setDraft('');
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发送失败，草稿已保留', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRetry = async (messageId: string) => {
    if (!workspaceId) return;
    try {
      await retryMobileChatTurn(workspaceId, messageId);
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === messageId
            ? { ...m, status: 'streaming', content: '', error_message: null, runner_kind: 'cloud' }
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

  const runtimeLabel = runtime.desktop_online
    ? `${runtime.active_runner_label || '桌面端'}在线 · 优先本机`
    : runtime.cloud_online
      ? `${runtime.active_runner_label || '云端 AI'}已就绪`
      : '未配置云端模型 · 点此配置';

  const headerTitle = linkedTaskTitle ? `续聊 · ${linkedTaskTitle.slice(0, 12)}` : 'AI 对话';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 0}
      style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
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
            icon="slider.horizontal.3"
            accessibilityLabel="云端模型配置"
            variant="ghost"
            size={32}
            onPress={() => setModelConfigOpen(true)}
          />
          <IconButton
            icon="clock.arrow.circlepath"
            accessibilityLabel="历史会话"
            variant="ghost"
            size={32}
            onPress={() => {
              void refreshSessions();
              setHistoryOpen(true);
            }}
          />
          <IconButton
            icon="square.and.pencil"
            accessibilityLabel="新建对话"
            variant="ghost"
            size={32}
            onPress={() => {
              setActiveSessionId(null);
              setMessages([]);
              triggerSelectionHaptic();
            }}
          />
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: spacing.md,
          paddingHorizontal: spacing.md,
          paddingBottom: spacing.xl,
          gap: spacing.md,
          flexGrow: 1,
        }}>
        {/* Live Runtime Status & Task Binding Strip */}
        <View style={styles.statusRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setModelConfigOpen(true);
            }}>
            <Pill
              label={runtimeLabel}
              tone={runtime.desktop_online || runtime.cloud_online ? 'accent' : 'neutral'}
              dot
            />
          </Pressable>
          {linkedTaskTitle ? (
            <Pill label={`绑定任务：${linkedTaskTitle}`} tone="neutral" icon="link" />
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
                size={128}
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
                    { color: colors.textMuted, textAlign: 'center', maxWidth: 290 },
                  ]}>
                  {runtime.desktop_online
                    ? '桌面端已在线，优先调用本机工具；所有记录自动云端同步。'
                    : runtime.cloud_online
                      ? '云端 AI 已直连，可实时查询学生档案、新建任务、记录学情并与桌面端同步历史。'
                      : '点击上方状态条或右上角设置，配置 DeepSeek 等云端模型即可随时使用。'}
                </Text>
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="常用指令" />
              <GroupedList variant="flat">
                {STARTER_PROMPTS.map((prompt) => (
                  <Row
                    key={prompt}
                    title={prompt}
                    icon="sparkles"
                    chevron
                    onPress={() => void handleSend(prompt)}
                  />
                ))}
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
              const toolLabel = msg.tool_name ? TOOL_LABELS[msg.tool_name] || msg.tool_name : null;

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
                        ? 'EduPi · 桌面端'
                        : msg.runner_kind === 'cloud'
                          ? 'EduPi · 云端 AI'
                          : 'EduPi AI'}
                    </Text>
                    {toolLabel ? <Pill label={toolLabel} tone="accent" /> : null}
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
                    ) : msg.content ? (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          triggerLightHaptic();
                          void Share.share({ message: msg.content });
                        }}>
                        <SymbolIcon name="square.and.arrow.up" size={14} color={colors.textDim} />
                      </Pressable>
                    ) : null}
                  </View>

                  {msg.content ? (
                    <MarkdownText content={msg.content} />
                  ) : null}

                  {msg.status === 'queued' ? (
                    <View style={styles.inlineStatus}>
                      <DotMatrixLoader size={24} grid={5} />
                      <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                        {runtime.desktop_online
                          ? '已送达桌面端，等待开始生成…'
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
                  ) : msg.status === 'streaming' && !msg.content ? (
                    <View style={styles.inlineStatus}>
                      <DotMatrixLoader size={24} grid={5} />
                      <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                        {toolLabel ? `正在${toolLabel}…` : '正在思考并读取工作区上下文…'}
                      </Text>
                    </View>
                  ) : msg.status === 'cancelled' ? (
                    <Text style={[typography.footnote, { color: colors.textDim }]}>
                      已取消本次生成。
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

      <View
        style={[
          styles.composerWrap,
          {
            borderTopColor: colors.separator,
            backgroundColor: colors.canvasPlain,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}>
        <BorderBeamCard radius={14} active={draft.trim().length > 0 || sending}>
          <View
            style={[
              styles.composerBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: 14,
              },
            ]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={
                linkedTaskTitle
                  ? `围绕「${linkedTaskTitle}」继续提问…`
                  : '问 EduPi 任何教学、学生或备课问题…'
              }
              placeholderTextColor={colors.textDim}
              multiline
              style={[typography.body, styles.input, { color: colors.text }]}
            />
            <IconButton
              icon="arrow.up"
              accessibilityLabel="发送"
              variant={draft.trim() ? 'accent' : 'ghost'}
              size={32}
              disabled={!draft.trim() || sending}
              onPress={() => void handleSend()}
            />
          </View>
        </BorderBeamCard>
      </View>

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
                      {s.session_id === activeSessionId ? <Pill label="当前" tone="accent" /> : null}
                      {s.source_kind === 'desktop' ? <Pill label="桌面端" tone="neutral" /> : null}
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
              message="手机端与桌面端云端模式下的对话会自动同步到这里。"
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
            placeholder="输入对话标题"
            placeholderTextColor={colors.textDim}
            style={[
              typography.body,
              {
                color: colors.text,
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: StyleSheet.hairlineWidth * 1.5,
                borderRadius: radii.md,
                paddingHorizontal: 12,
                paddingVertical: 11,
              },
            ]}
          />
          <Button title="确认修改" onPress={() => void handleSaveRename()} fullWidth />
        </View>
      </Sheet>

      <AiModelConfigSheet
        visible={modelConfigOpen}
        onClose={() => setModelConfigOpen(false)}
        onSaved={() => {
          void refreshSessions();
        }}
      />
    </KeyboardAvoidingView>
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
    position: 'absolute',
    left: 108,
    right: 108,
    bottom: 13,
    textAlign: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  centerBlock: {
    paddingVertical: 56,
    alignItems: 'center',
    gap: 12,
  },
  heroCentered: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  heroTextCentered: {
    alignItems: 'center',
    gap: 4,
  },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  userBubble: {
    maxWidth: '84%',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  assistantBlock: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  assistantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  composerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
    gap: 8,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    paddingVertical: 4,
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
    minWidth: 0,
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
});
