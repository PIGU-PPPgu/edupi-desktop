import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  cancelMobileChatTurn,
  fetchChatMessages,
  fetchChatSessions,
  getSupabaseClient,
  sendMobileChatMessage,
  type ChatRuntimeSummary,
  type MobileChatMessage,
  type MobileChatSession,
} from '@/api';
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
  '总结本周班级学情亮点与薄弱知识点',
  '生成一次函数随堂小测（含参考答案）',
  '整理明天家长会发言提纲与重点学生案例',
];

export default function ChatModalScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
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

  const draftScopeKey = useMemo(() => {
    if (linkedTaskId) return `task:${workspaceId || 'ws'}:${linkedTaskId}`;
    if (activeSessionId) return `session:${workspaceId || 'ws'}:${activeSessionId}`;
    return `new:${workspaceId || 'ws'}`;
  }, [activeSessionId, linkedTaskId, workspaceId]);

  const [draft, setDraftState] = useState(() => initialPrompt || getDraftSync(draftScopeKey));
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const setDraft = useCallback(
    (next: string) => {
      setDraftState(next);
      saveDraft(draftScopeKey, next);
    },
    [draftScopeKey],
  );

  // Restore saved draft when switching session / task scope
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
    try {
      const res = await fetchChatSessions(workspaceId);
      setSessions(res.sessions);
      setRuntime(res.runtime);
    } catch {
      // ignore transient error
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
    }, 1500);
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

  const runtimeLabel = runtime.desktop_online
    ? `${runtime.active_runner_label || '桌面端'}在线 · 优先本机执行`
    : runtime.cloud_online
      ? '云端执行器待命'
      : '桌面端离线 · 消息将排队自动执行';

  const headerTitle = linkedTaskTitle ? `续聊 · ${linkedTaskTitle.slice(0, 12)}` : 'AI 对话';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 0}
      style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      {/* Custom Crash-Free Modal Header Bar (Zero navigation.setOptions) */}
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
        <Text numberOfLines={1} style={[typography.headline, styles.headerTitle, { color: colors.text }]}>
          {headerTitle}
        </Text>
        <View style={styles.headerActions}>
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
          <Pill
            label={runtimeLabel}
            tone={runtime.desktop_online || runtime.cloud_online ? 'accent' : 'neutral'}
            dot
          />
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
                state={runtime.desktop_online ? 'idle' : 'searching'}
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
                    { color: colors.textMuted, textAlign: 'center', maxWidth: 280 },
                  ]}>
                  桌面端在线时直接调用本机工具与完整模型；离线时自动排队接管。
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
                      <Text style={[typography.body, { color: colors.canvas }]}>{msg.content}</Text>
                    </View>
                  </View>
                );
              }

              const isPending = msg.status === 'queued' || msg.status === 'streaming';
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
                          ? 'EduPi · 云端'
                          : 'EduPi AI'}
                    </Text>
                    {msg.tool_name ? <Pill label={`调用 ${msg.tool_name}`} tone="accent" /> : null}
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

                  {msg.content ? (
                    <Text selectable style={[typography.body, { color: colors.text }]}>
                      {msg.content}
                    </Text>
                  ) : msg.status === 'queued' ? (
                    <View style={styles.inlineStatus}>
                      <DotMatrixLoader size={24} grid={5} />
                      <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                        {runtime.desktop_online
                          ? '已送达桌面端，等待开始生成…'
                          : '已入云端队列，桌面端上线后自动继续执行…'}
                      </Text>
                    </View>
                  ) : msg.status === 'streaming' ? (
                    <View style={styles.inlineStatus}>
                      <DotMatrixLoader size={24} grid={5} />
                      <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                        正在思考与整理教学上下文…
                      </Text>
                    </View>
                  ) : msg.status === 'cancelled' ? (
                    <Text style={[typography.footnote, { color: colors.textDim }]}>
                      已取消本次生成。
                    </Text>
                  ) : msg.status === 'error' ? (
                    <Text style={[typography.footnote, { color: colors.danger }]}>
                      {msg.error_message || '执行遇到问题，请重试。'}
                    </Text>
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
                  : '问 EduPi 任何教学或班级问题…'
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

      <Sheet visible={historyOpen} title="历史对话" onClose={() => setHistoryOpen(false)}>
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
            <GroupedList variant="flat">
              {sessions.map((s) => (
                <Row
                  key={s.session_id}
                  title={s.title}
                  subtitle={s.last_message_preview || undefined}
                  subtitleLines={1}
                  icon={s.linked_task_id ? 'link' : 'bubble.left'}
                  trailing={
                    s.session_id === activeSessionId ? <Pill label="当前" tone="accent" /> : undefined
                  }
                  onPress={() => {
                    setHistoryOpen(false);
                    setActiveSessionId(s.session_id);
                  }}
                />
              ))}
            </GroupedList>
          ) : (
            <EmptyState icon="bubble.left.and.bubble.right" title="暂无历史对话" />
          )}
        </View>
      </Sheet>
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
    left: 84,
    right: 84,
    bottom: 13,
    textAlign: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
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
});
