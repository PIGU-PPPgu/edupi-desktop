// M145: "3-Second High-EQ Parent WeChat Reply" Sheet
// Paste a parent's WeChat message OR pick a WeChat chat screenshot ->
//   1. Automatically detects which student the parent is asking about (manual chip picker fallback)
//   2. Silently pulls real 30-day student strengths/concerns via `fetchStudentParentTalkBriefApi`
//   3. Instantly offers 3 authentic human tones (温暖鼓励 / 客观专业 / 礼貌守边界)
//   4. 1-tap copy for WeChat + optional 1-tap log into parent communication archive (never auto-sends!)

import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchStudentParentTalkBriefApi,
  parseBatchIntakePhotoApi,
  recordParentTalkLogApi,
  type MobileStudent,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
  makeOutboxId,
} from '@/utils/offlineOutbox';
import {
  buildThreeToneParentReplies,
  detectParentIntent,
  detectStudentFromParentMessage,
  getParentIntentLabel,
  type ParentReplyOption,
} from '@/utils/parentReplyMagic';

const SAMPLE_PARENT_MESSAGES = [
  '老师您好，孩子这次数学好像没考好，回家情绪有点低落，在家怎么帮他？',
  '老师，今晚这道应用题孩子想了半小时还是不会做，作业是不是有点难呀？',
  '老师您好，孩子今晚有点发烧，明天上午想请半天假去医院看看。',
] as const;

export interface ParentReplyMagicSheetProps {
  visible: boolean;
  workspaceId: string | null;
  students: readonly MobileStudent[];
  defaultClassName?: string | null;
  initialMessage?: string;
  initialStudentName?: string | null;
  onClose: () => void;
  onOpenChatWithPrompt?: (prompt: string) => void;
}

export function ParentReplyMagicSheet({
  visible,
  workspaceId,
  students,
  defaultClassName,
  initialMessage,
  initialStudentName,
  onClose,
  onOpenChatWithPrompt,
}: ParentReplyMagicSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [manualStudentId, setManualStudentId] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<ParentReplyOption['id'] | null>(null);
  const [loggingId, setLoggingId] = useState<ParentReplyOption['id'] | null>(null);

  const messageText = draftMessage ?? (initialMessage?.trim() || '');
  const setMessageText = (next: string) => setDraftMessage(next);

  const handleCloseSheet = () => {
    setDraftMessage(null);
    setManualStudentId(null);
    setCopiedId(null);
    onClose();
  };

  const studentCandidates = useMemo(
    () =>
      students.map((s) => ({
        studentId: s.student_id,
        name: s.name,
        className: s.class_name || defaultClassName || null,
      })),
    [defaultClassName, students],
  );

  const detectedStudent = useMemo(
    () => detectStudentFromParentMessage(messageText, studentCandidates),
    [messageText, studentCandidates],
  );

  const activeStudent = useMemo(() => {
    if (manualStudentId) {
      const hit = studentCandidates.find((s) => s.studentId === manualStudentId);
      if (hit) return hit;
    }
    if (detectedStudent) return detectedStudent;
    if (initialStudentName?.trim()) {
      const hit = studentCandidates.find((s) => s.name.trim() === initialStudentName.trim());
      if (hit) return hit;
    }
    return null;
  }, [detectedStudent, initialStudentName, manualStudentId, studentCandidates]);

  const briefQuery = useQuery({
    queryKey: [
      'parent-reply-magic-brief',
      workspaceId,
      activeStudent?.studentId || '',
      activeStudent?.name || '',
    ],
    queryFn: () =>
      fetchStudentParentTalkBriefApi(workspaceId!, {
        studentId: activeStudent?.studentId,
        studentName: activeStudent?.name,
        className: activeStudent?.className || defaultClassName || null,
        windowDays: 30,
      }),
    enabled: Boolean(visible && workspaceId && activeStudent?.name),
    staleTime: 60_000,
    retry: false,
  });

  const intent = useMemo(() => detectParentIntent(messageText), [messageText]);
  const intentLabel = useMemo(() => getParentIntentLabel(intent), [intent]);

  const replyOptions = useMemo(() => {
    if (!messageText.trim() && !activeStudent) return [];
    const brief = briefQuery.data;
    return buildThreeToneParentReplies({
      messageText: messageText.trim() || '日常关心孩子近况',
      studentName: activeStudent?.name || null,
      intent,
      context: brief
        ? {
            strengths: brief.strengths,
            concerns: [...(brief.concerns || []), ...(brief.weak_points || [])],
            recentObservation: brief.headline,
            suggestedActions: brief.outline?.flatMap((o) => o.bullets).slice(0, 2) || [],
          }
        : null,
    });
  }, [activeStudent, briefQuery.data, intent, messageText]);

  const handlePasteWeChat = async () => {
    triggerLightHaptic();
    const clip = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!clip) {
      showToast('剪贴板里还没有文字，去微信长按复制后再点这里', 'info');
      return;
    }
    setMessageText(clip);
    setCopiedId(null);
    triggerSuccessHaptic();
  };

  const handlePickWeChatScreenshot = async () => {
    if (!workspaceId || ocrBusy) return;
    triggerLightHaptic();
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.72,
      });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      setOcrBusy(true);
      const res = await parseBatchIntakePhotoApi(workspaceId, {
        imageDataUrl: `data:${mime};base64,${asset.base64}`,
        defaultClassName: defaultClassName || undefined,
        hint: '这是家长发来的微信聊天截图，请原样提取家长说的话与涉及的学生姓名',
      });
      const extracted = (res.ocr_text || res.normalized_text || '').trim();
      if (!extracted) {
        showToast('未识别出清晰聊天文字，可直接粘贴消息内容', 'warning');
        return;
      }
      setMessageText(extracted);
      setCopiedId(null);
      triggerSuccessHaptic();
      showToast('已读出微信截图内容并生成 3 种回复', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '识别截图失败，可直接粘贴文字', 'error');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleCopyReply = async (opt: ParentReplyOption) => {
    const ok = await copyTextToClipboard(opt.text);
    if (ok) {
      setCopiedId(opt.id);
      triggerSuccessHaptic();
      showToast(`已复制「${opt.title}」，切回微信直接粘贴发送`, 'success');
    } else {
      triggerErrorHaptic();
      showToast('复制失败，请稍后重试', 'warning');
    }
  };

  const handleCopyAndLog = async (opt: ParentReplyOption) => {
    if (!workspaceId || !activeStudent || loggingId) return;
    setLoggingId(opt.id);
    await copyTextToClipboard(opt.text);
    setCopiedId(opt.id);
    const summary = `微信回复（${intentLabel} · ${opt.title}）：${opt.text.slice(0, 72)}`;
    const idemKey = makeOutboxId('pr');
    try {
      await recordParentTalkLogApi(workspaceId, {
        studentId: activeStudent.studentId || null,
        studentName: activeStudent.name,
        className: activeStudent.className || defaultClassName || null,
        summary,
        createFollowupTask: false,
        idempotencyKey: idemKey,
      });
      triggerSuccessHaptic();
      showToast('已复制回复，并顺手记入该生家校沟通档案', 'success');
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `parent_talk:${idemKey}`,
          workspaceId,
          kind: 'parent_talk_log',
          label: `家校沟通 · ${activeStudent.name}`,
          payload: {
            studentId: activeStudent.studentId || null,
            studentName: activeStudent.name,
            className: activeStudent.className || defaultClassName || null,
            summary,
            createFollowupTask: false,
            idempotencyKey: idemKey,
          },
        });
        triggerSuccessHaptic();
        showToast('已复制回复，档案记录已暂存，联网后自动补传', 'info');
      } else {
        triggerErrorHaptic();
        showToast('已复制回复，但归档失败，稍后可重试', 'warning');
      }
    } finally {
      setLoggingId(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={handleCloseSheet} title="3 秒高情商回家长">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 20 }}>
        <Text style={[typography.footnote, { color: colors.textMuted }]}>
          粘贴家长微信或传一张聊天截图，自动结合孩子近期真实闪光点，给出 3 种得体不内耗的回复（绝不自动发送）。
        </Text>

        {/* Fast Paste + Screenshot Row */}
        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handlePasteWeChat()}
            style={[
              styles.topActionBtn,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="doc.on.clipboard" size={14} color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
              粘贴刚复制的微信
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={ocrBusy}
            onPress={() => void handlePickWeChatScreenshot()}
            style={[
              styles.topActionBtn,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
            ]}>
            {ocrBusy ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <SymbolIcon name="photo.on.rectangle" size={14} color={colors.text} />
            )}
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              {ocrBusy ? '识别截图中…' : '选微信截图'}
            </Text>
          </Pressable>
        </View>

        <TextInput
          value={messageText}
          onChangeText={(v) => {
            setMessageText(v);
            setCopiedId(null);
          }}
          multiline
          placeholder="把家长发来的原话粘在这里，或点上面选微信截图…"
          placeholderTextColor={colors.textDim}
          style={[
            styles.inputBox,
            {
              color: colors.text,
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}
        />

        {/* Quick samples when empty */}
        {!messageText.trim() ? (
          <View style={styles.sampleWrap}>
            {SAMPLE_PARENT_MESSAGES.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setMessageText(s);
                }}
                style={[
                  styles.sampleChip,
                  { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md },
                ]}>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  示例：{s}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Student Context Strip */}
        <View style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                关联学生：
              </Text>
              {activeStudent ? (
                <Pill
                  label={`${activeStudent.name}${briefQuery.isFetching ? ' · 拉取近况…' : briefQuery.data ? ' · 已融真实近况' : ''}`}
                  tone="accent"
                  size="sm"
                />
              ) : (
                <Pill label="通用回复（可选学生带入真实细节）" tone="neutral" size="sm" />
              )}
              {messageText.trim() ? <Pill label={intentLabel} tone="neutral" size="sm" /> : null}
            </View>
            {manualStudentId ? (
              <Pressable onPress={() => setManualStudentId(null)}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>清除</Text>
              </Pressable>
            ) : null}
          </View>

          {studentCandidates.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
              {studentCandidates.slice(0, 14).map((s) => {
                const selected = activeStudent?.studentId === s.studentId;
                return (
                  <Pressable
                    key={s.studentId || s.name}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setManualStudentId(selected ? null : (s.studentId ?? null));
                    }}
                    style={[
                      styles.studentChip,
                      {
                        backgroundColor: selected ? colors.accent : colors.surfaceSoft,
                        borderColor: selected ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        {
                          color: selected ? colors.accentContrast : colors.text,
                          fontWeight: selected ? '700' : '500',
                        },
                      ]}>
                      {s.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* 3 Distinct High-EQ Human Reply Cards */}
        {replyOptions.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            {replyOptions.map((opt) => {
              const isCopied = copiedId === opt.id;
              const isLogging = loggingId === opt.id;
              return (
                <Card key={opt.id} variant="elevated" padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Pill
                          label={opt.title}
                          tone={
                            opt.id === 'warm'
                              ? 'success'
                              : opt.id === 'objective'
                                ? 'accent'
                                : 'neutral'
                          }
                          size="sm"
                        />
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {opt.tagline}
                        </Text>
                      </View>
                      {isCopied ? <Pill label="已复制" tone="success" size="sm" /> : null}
                    </View>

                    <Text
                      selectable
                      style={[typography.footnote, { color: colors.text, lineHeight: 21 }]}>
                      {opt.text}
                    </Text>

                    <View style={styles.actionRow}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title={isCopied ? '再次复制' : '一键复制发微信'}
                          icon="doc.on.doc"
                          size="sm"
                          variant={opt.id === 'warm' ? 'primary' : 'secondary'}
                          fullWidth
                          onPress={() => void handleCopyReply(opt)}
                        />
                      </View>
                      {activeStudent ? (
                        <Button
                          title={isLogging ? '记档中…' : '复制并留档'}
                          size="sm"
                          variant="secondary"
                          disabled={Boolean(loggingId)}
                          onPress={() => void handleCopyAndLog(opt)}
                        />
                      ) : null}
                    </View>
                  </View>
                </Card>
              );
            })}

            {onOpenChatWithPrompt && messageText.trim() ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const prompt = `家长刚发来这条微信消息${activeStudent ? `（关于学生 ${activeStudent.name}）` : ''}：「${messageText.trim()}」。请结合该生真实档案帮我再打磨一版更细致的回复，要求不带分数排名、温和有边界。`;
                  handleCloseSheet();
                  onOpenChatWithPrompt(prompt);
                }}
                style={{ alignSelf: 'center', paddingVertical: 4 }}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  想要更深度定制？进对话让小派逐句润色 →
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  topActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inputBox: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 82,
    textAlignVertical: 'top',
    fontSize: 15,
    lineHeight: 21,
  },
  sampleWrap: {
    gap: 6,
  },
  sampleChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  studentChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
