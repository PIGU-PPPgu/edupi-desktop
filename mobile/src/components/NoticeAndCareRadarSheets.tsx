// M100 (#5 & #7): School Notice -> Task + 52-Student Collection Checklist Sheet
// & Cross-Source (>=2 independent categories within 14d) Homeroom Care Radar Sheet
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  createNoticeCollectionApi,
  fetchCrossSourceCareRadar,
  fetchNoticeCollections,
  mutateNoticeCollectionApi,
  type NoticeCollectionChecklist,
} from '@/api';
import {
  queryKeys,
  useProactiveRuleMutation,
  useProactiveTransparencyQuery,
} from '@/state/queries';
import { ParentTalkBriefSheet } from '@/components/ParentTalkBriefSheet';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface NoticeCollectionSheetProps {
  visible: boolean;
  onClose: () => void;
  defaultClassName?: string;
  initialCollectionId?: string | null;
}

export function NoticeCollectionSheet({
  visible,
  onClose,
  defaultClassName,
  initialCollectionId,
}: NoticeCollectionSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId, phase } = useSession();
  const queryClient = useQueryClient();

  const [noticeText, setNoticeText] = useState('');
  const [creating, setCreating] = useState(false);
  const [activeIdOverride, setActiveIdOverride] = useState<{
    initKey: string;
    id: string | null;
  } | null>(null);
  const [batchSpoken, setBatchSpoken] = useState('');
  const [mutating, setMutating] = useState(false);

  const initKey = `${visible ? '1' : '0'}:${initialCollectionId ?? ''}`;
  const activeId =
    activeIdOverride && activeIdOverride.initKey === initKey
      ? activeIdOverride.id
      : (initialCollectionId ?? null);
  const setActiveId = (id: string | null) => {
    setActiveIdOverride({ initKey, id });
  };

  const query = useQuery({
    queryKey: ['notice-collections', workspaceId],
    queryFn: () => fetchNoticeCollections(workspaceId!),
    enabled: visible && phase === 'ready' && Boolean(workspaceId),
    staleTime: 15_000,
    retry: false,
  });

  const collections = query.data?.collections ?? [];
  const activeChecklist: NoticeCollectionChecklist | null =
    (activeId ? collections.find((c) => c.collection_id === activeId) : null) ??
    collections[0] ??
    null;

  const handleCreate = async (opts: { text?: string; imageBase64?: string; mimeType?: string }) => {
    if (!workspaceId || creating) return;
    setCreating(true);
    try {
      const res = await createNoticeCollectionApi(workspaceId, {
        text: opts.text,
        imageBase64: opts.imageBase64,
        mimeType: opts.mimeType,
        className: defaultClassName,
        createTask: true,
      });
      setNoticeText('');
      setActiveId(res.checklist.collection_id);
      await Promise.all([
        query.refetch(),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
      triggerSuccessHaptic();
      showToast(
        `已生成「${res.checklist.title}」清点卡（${res.checklist.students.length}人）${res.checklist.linked_task_id ? '并同步待办' : ''}`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '拆解学校通知失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handlePickScreenshot = async () => {
    if (creating) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast('请允许 EduPi 访问相册以选择通知截图', 'warning');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.72 });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      await handleCreate({
        imageBase64: picked.assets[0].base64 ?? undefined,
        mimeType: picked.assets[0].mimeType || 'image/jpeg',
      });
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '读取截图失败', 'error');
    }
  };

  const handleToggleStudent = async (collectionId: string, studentId: string) => {
    if (!workspaceId || mutating) return;
    setMutating(true);
    try {
      await mutateNoticeCollectionApi(workspaceId, {
        collectionId,
        op: 'toggle',
        studentIds: [studentId],
      });
      triggerSelectionHaptic();
      await query.refetch();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    } finally {
      setMutating(false);
    }
  };

  const handleBatchSpoken = async () => {
    if (!workspaceId || !activeChecklist || mutating || batchSpoken.trim().length < 2) return;
    setMutating(true);
    try {
      const res = await mutateNoticeCollectionApi(workspaceId, {
        collectionId: activeChecklist.collection_id,
        op: 'batch_spoken',
        spokenText: batchSpoken.trim(),
        markSubmitted: true,
      });
      const changed = res.changed_names ?? [];
      setBatchSpoken('');
      await query.refetch();
      triggerSuccessHaptic();
      showToast(
        changed.length > 0
          ? `已消名 ${changed.length} 人：${changed.slice(0, 5).join('、')}`
          : '未匹配到待交名单中的新学生姓名',
        changed.length > 0 ? 'success' : 'info',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '批量消名失败', 'error');
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteCollection = (col: NoticeCollectionChecklist) => {
    Alert.alert('归档这张清点卡？', `归档后将从列表隐藏：「${col.title}」`, [
      { text: '取消', style: 'cancel' },
      {
        text: '归档',
        style: 'destructive',
        onPress: () => {
          if (!workspaceId) return;
          void mutateNoticeCollectionApi(workspaceId, {
            collectionId: col.collection_id,
            op: 'delete',
          }).then(async () => {
            setActiveId(null);
            await query.refetch();
            showToast('已归档清点卡', 'info');
          });
        },
      },
    ]);
  };

  const handleCopyReminder = async (col: NoticeCollectionChecklist) => {
    await Clipboard.setStringAsync(col.unsubmitted_reminder_draft);
    triggerSuccessHaptic();
    showToast('已复制未交提醒草稿（仅草稿，不自动外发）', 'success');
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="通知拆待办与全班收齐清点卡">
      <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 20 }}>
        {/* New Notice Intake */}
        <Card padding="md">
          <View style={{ gap: 8 }}>
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
              粘贴学校通知长文或选截图 → 自动建待办 + 全班清点单
            </Text>
            <TextInput
              multiline
              value={noticeText}
              onChangeText={setNoticeText}
              placeholder="例如：本周五下午前收齐家长签字体检回执单，下周三上午第2节改为体检…"
              placeholderTextColor={colors.textMuted}
              style={[
                typography.footnote,
                styles.textArea,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
              ]}
            />
            <View style={styles.btnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  title="选通知截图"
                  icon="photo"
                  size="sm"
                  variant="secondary"
                  disabled={creating}
                  onPress={() => void handlePickScreenshot()}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={creating ? '拆解中…' : '一键生成清点卡'}
                  icon="sparkles"
                  size="sm"
                  loading={creating}
                  disabled={creating || noticeText.trim().length < 4}
                  onPress={() => void handleCreate({ text: noticeText })}
                  fullWidth
                />
              </View>
            </View>
          </View>
        </Card>

        {/* Switcher pills for active checklists */}
        {collections.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {collections.map((col) => {
              const on = col.collection_id === activeChecklist?.collection_id;
              return (
                <Pressable
                  key={col.collection_id}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setActiveId(col.collection_id);
                  }}
                  style={[
                    styles.tabChip,
                    {
                      borderColor: on ? colors.accent : colors.border,
                      backgroundColor: on ? colors.accentSoft : colors.surface,
                    },
                  ]}>
                  <Text style={[typography.caption2, { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '700' : '400' }]}>
                    {col.title.slice(0, 12)} ({col.submitted_count}/{col.students.length})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {query.isLoading && !query.data ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        ) : !activeChecklist ? (
          <EmptyState
            icon="checklist"
            title="还没有收齐清点卡"
            message="把学校微信/钉钉长通知贴到上面或选一张截图，自动拆出截止日、必交材料与全班收齐名单。"
          />
        ) : (
          <Card padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                  {activeChecklist.title}
                </Text>
                <Pressable onPress={() => handleDeleteCollection(activeChecklist)} hitSlop={8}>
                  <SymbolIcon name="trash" size={14} color={colors.danger} />
                </Pressable>
              </View>

              <View style={styles.pillWrap}>
                <Pill
                  label={`已交 ${activeChecklist.submitted_count}/${activeChecklist.students.length}`}
                  tone={activeChecklist.pending_count === 0 ? 'success' : 'accent'}
                />
                {activeChecklist.due_date ? (
                  <Pill label={`截止 ${activeChecklist.due_date}`} tone="warning" />
                ) : null}
                {activeChecklist.required_items.slice(0, 2).map((it) => (
                  <Pill key={it} label={it} tone="neutral" />
                ))}
              </View>

              {activeChecklist.schedule_impact ? (
                <Text style={[typography.caption2, { color: colors.warning, lineHeight: 17 }]}>
                  课表/日程影响：{activeChecklist.schedule_impact}
                </Text>
              ) : null}

              {/* Voice/text quick check-off */}
              <View style={styles.batchRow}>
                <TextInput
                  value={batchSpoken}
                  onChangeText={setBatchSpoken}
                  placeholder="快速消名：张明远、李思涵、王浩然已交"
                  placeholderTextColor={colors.textMuted}
                  style={[
                    typography.caption1,
                    styles.batchInput,
                    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                  ]}
                />
                <Button
                  title="批量消名"
                  size="sm"
                  disabled={mutating || batchSpoken.trim().length < 2}
                  onPress={() => void handleBatchSpoken()}
                />
              </View>

              {/* Tap-to-toggle 52-student grid */}
              <View style={styles.studentGrid}>
                {activeChecklist.students.map((st) => (
                  <Pressable
                    key={st.student_id}
                    disabled={mutating}
                    onPress={() => void handleToggleStudent(activeChecklist.collection_id, st.student_id)}
                    style={[
                      styles.stuChip,
                      {
                        borderColor: st.submitted ? colors.success : colors.border,
                        backgroundColor: st.submitted ? colors.surfaceSoft : colors.surface,
                        opacity: st.submitted ? 0.72 : 1,
                      },
                    ]}>
                    <SymbolIcon
                      name={st.submitted ? 'checkmark.circle.fill' : 'circle'}
                      size={12}
                      color={st.submitted ? colors.success : colors.textDim}
                    />
                    <Text
                      style={[
                        typography.caption2,
                        {
                          color: st.submitted ? colors.textMuted : colors.text,
                          fontWeight: st.submitted ? '400' : '600',
                        },
                      ]}>
                      {st.name}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Button
                title={
                  activeChecklist.pending_count === 0
                    ? '复制全员收齐感谢草稿'
                    : `复制未交提醒草稿（还差 ${activeChecklist.pending_count} 人）`
                }
                icon="doc.on.clipboard"
                size="sm"
                variant="secondary"
                onPress={() => void handleCopyReminder(activeChecklist)}
                fullWidth
              />
            </View>
          </Card>
        )}
      </ScrollView>
    </Sheet>
  );
}

interface CareRadarSheetProps {
  visible: boolean;
  onClose: () => void;
  className?: string;
}

export function CareRadarSheet({ visible, onClose, className }: CareRadarSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId, phase } = useSession();
  const router = useRouter();

  const query = useQuery({
    queryKey: ['cross-source-care-radar', workspaceId, className || 'ALL'],
    queryFn: () => fetchCrossSourceCareRadar(workspaceId!, className),
    enabled: visible && phase === 'ready' && Boolean(workspaceId),
    staleTime: 25_000,
    retry: false,
  });

  const proactiveQuery = useProactiveTransparencyQuery(visible);
  const proactiveRuleMutation = useProactiveRuleMutation();
  const [localMutedNames, setLocalMutedNames] = useState<string[]>([]);
  const [showMutedSection, setShowMutedSection] = useState(false);
  const [mutingName, setMutingName] = useState<string | null>(null);
  const [talkTarget, setTalkTarget] = useState<{
    studentId: string;
    studentName: string;
    className?: string;
  } | null>(null);

  const radar = query.data?.radar ?? null;

  const mutedNameSet = useMemo(() => {
    const set = new Set<string>(localMutedNames);
    const refNowMs = proactiveQuery.dataUpdatedAt;
    for (const rule of proactiveQuery.data?.muted_entities ?? []) {
      const target = String(rule.target || '').trim();
      if (!target) continue;
      if (rule.expires_at && refNowMs > 0) {
        const expMs = Date.parse(rule.expires_at);
        if (Number.isFinite(expMs) && expMs <= refNowMs) continue;
      }
      set.add(target);
    }
    return set;
  }, [localMutedNames, proactiveQuery.data?.muted_entities, proactiveQuery.dataUpdatedAt]);

  const activeCards = useMemo(
    () => (radar?.cards ?? []).filter((c) => !mutedNameSet.has(c.name)),
    [radar?.cards, mutedNameSet],
  );
  const mutedCards = useMemo(
    () => (radar?.cards ?? []).filter((c) => mutedNameSet.has(c.name)),
    [radar?.cards, mutedNameSet],
  );

  const handleCopyDraft = async (name: string, draft: string) => {
    await Clipboard.setStringAsync(draft);
    triggerSuccessHaptic();
    showToast(`已复制 ${name} 家校破冰草稿（仅草稿，请核对后手动发送）`, 'success');
  };

  const handleMarkFollowedUp = async (studentName: string) => {
    if (mutingName) return;
    setMutingName(studentName);
    try {
      await proactiveRuleMutation.mutateAsync({
        op: 'mute_entity',
        target: studentName,
        reason: '已在关心雷达完成跟进',
        days: 14,
      });
      setLocalMutedNames((prev) => (prev.includes(studentName) ? prev : [...prev, studentName]));
      triggerSuccessHaptic();
      showToast(`已标记 ${studentName} 已跟进，14 天内暂不重复提醒`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '标记已跟进失败', 'error');
    } finally {
      setMutingName(null);
    }
  };

  const handleRestoreCare = async (studentName: string) => {
    if (mutingName) return;
    setMutingName(studentName);
    try {
      await proactiveRuleMutation.mutateAsync({
        op: 'unmute_entity',
        target: studentName,
      });
      setLocalMutedNames((prev) => prev.filter((n) => n !== studentName));
      triggerSuccessHaptic();
      showToast(`已恢复关注 ${studentName}`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '恢复关注失败', 'error');
    } finally {
      setMutingName(null);
    }
  };

  return (
    <>
      <Sheet visible={visible} onClose={onClose} title="班主任跨源关心雷达（近 14 天）">
        <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 20 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
            严格遵循「单一事件不打扰」原则：仅当同一学生在近 14 天同时命中 2 类以上独立来源异动时才温和提醒，支持直接跟进或暂缓 14 天。
          </Text>

          {query.isLoading && !radar ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.textMuted }]}>正在交叉扫描近 14 天全源记录…</Text>
            </View>
          ) : query.isError ? (
            <Card variant="soft" padding="md">
              <View style={{ gap: 8 }}>
                <Text style={[typography.subheadline, { color: colors.danger, fontWeight: '700' }]}>
                  关心雷达加载失败
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  {query.error instanceof Error ? query.error.message : '网络或云端服务暂不可用，请重试'}
                </Text>
                <Button
                  title="重试扫描"
                  size="sm"
                  variant="secondary"
                  onPress={() => void query.refetch()}
                  fullWidth
                />
              </View>
            </Card>
          ) : !radar || (activeCards.length === 0 && mutedCards.length === 0) ? (
            <EmptyState
              icon="heart.text.square"
              title="全班近期状态平稳"
              message={radar?.summary_line || '近 14 天暂无同时命中多维异动的学生，无需过度焦虑。'}
            />
          ) : (
            <>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                {activeCards.length > 0
                  ? `当前待跟进 ${activeCards.length} 位${mutedCards.length > 0 ? ` · 已跟进暂缓 ${mutedCards.length} 位` : ''}`
                  : `本轮 ${mutedCards.length} 位关注学生均已标记跟进`}
              </Text>
              {activeCards.map((card) => (
                <Card key={card.student_id} padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <Pressable
                        onPress={() => {
                          triggerLightHaptic();
                          onClose();
                          router.push(`/student/${encodeURIComponent(card.student_id)}` as Href);
                        }}
                        style={styles.titleRow}>
                        <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                          {card.name}
                        </Text>
                        <Pill
                          label={card.care_level === 'priority' ? '优先温和了解' : '多维关注'}
                          tone={card.care_level === 'priority' ? 'danger' : 'warning'}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          triggerLightHaptic();
                          onClose();
                          router.push(`/student/${encodeURIComponent(card.student_id)}` as Href);
                        }}>
                        <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                          看档案 →
                        </Text>
                      </Pressable>
                    </View>

                    <View style={styles.pillWrap}>
                      {card.signal_labels.map((lbl) => (
                        <Pill key={lbl} label={lbl} tone="neutral" />
                      ))}
                    </View>

                    <Text style={[typography.caption1, { color: colors.text, lineHeight: 18 }]}>
                      {card.summary_line}
                    </Text>

                    {/* Chronological timeline */}
                    <View
                      style={[
                        styles.timelineBox,
                        { backgroundColor: colors.surfaceSoft, borderColor: colors.separator, borderRadius: radii.sm },
                      ]}>
                      {card.timeline.slice(0, 4).map((pt, idx) => (
                        <Text key={idx} style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                          • {pt.date} [{pt.category_label}] {pt.summary}
                        </Text>
                      ))}
                    </View>

                    {/* 3-step talk outline */}
                    <View style={{ gap: 3 }}>
                      <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                        温和约谈提纲：
                      </Text>
                      {card.talk_outline.map((step, idx) => (
                        <Text key={idx} style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                          {step}
                        </Text>
                      ))}
                    </View>

                    <View style={styles.actionRow}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="谈话速览"
                          icon="person.2.wave.2"
                          size="sm"
                          variant="primary"
                          onPress={() => {
                            triggerLightHaptic();
                            setTalkTarget({
                              studentId: card.student_id,
                              studentName: card.name,
                              className: card.class_name,
                            });
                          }}
                          fullWidth
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          title={mutingName === card.name ? '处理中…' : '已跟进(14天)'}
                          icon="checkmark.circle"
                          size="sm"
                          variant="secondary"
                          disabled={mutingName === card.name}
                          onPress={() => void handleMarkFollowedUp(card.name)}
                          fullWidth
                        />
                      </View>
                    </View>

                    <Button
                      title="复制温和家校破冰草稿（绝不外发）"
                      icon="doc.on.clipboard"
                      size="sm"
                      variant="secondary"
                      onPress={() => void handleCopyDraft(card.name, card.parent_icebreaker_draft)}
                      fullWidth
                    />
                  </View>
                </Card>
              ))}

              {mutedCards.length > 0 ? (
                <Card variant="soft" padding="sm">
                  <View style={{ gap: 8 }}>
                    <Pressable
                      onPress={() => {
                        triggerSelectionHaptic();
                        setShowMutedSection((v) => !v);
                      }}
                      style={styles.rowBetween}>
                      <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                        已跟进 / 暂缓提醒（{mutedCards.length} 位）
                      </Text>
                      <Text style={[typography.caption2, { color: colors.accent }]}>
                        {showMutedSection ? '收起' : '展开'}
                      </Text>
                    </Pressable>
                    {showMutedSection
                      ? mutedCards.map((mc) => (
                          <View key={mc.student_id} style={styles.rowBetween}>
                            <Text style={[typography.caption1, { color: colors.text }]}>
                              {mc.name} · {mc.signal_labels.slice(0, 2).join(' / ')}
                            </Text>
                            <Pressable
                              disabled={mutingName === mc.name}
                              onPress={() => void handleRestoreCare(mc.name)}>
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                恢复关注
                              </Text>
                            </Pressable>
                          </View>
                        ))
                      : null}
                  </View>
                </Card>
              ) : null}
            </>
          )}
        </ScrollView>
      </Sheet>
      <ParentTalkBriefSheet
        visible={Boolean(talkTarget)}
        workspaceId={workspaceId}
        studentId={talkTarget?.studentId}
        studentName={talkTarget?.studentName ?? ''}
        className={talkTarget?.className}
        onClose={() => setTalkTarget(null)}
        onLogged={() => {
          if (talkTarget?.studentName) {
            void handleMarkFollowedUp(talkTarget.studentName);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  textArea: {
    minHeight: 74,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlignVertical: 'top',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  batchInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  studentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stuChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  timelineBox: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    gap: 3,
  },
});
