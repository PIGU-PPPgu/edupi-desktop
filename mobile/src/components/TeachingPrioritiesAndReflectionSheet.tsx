import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  deleteTeachingNote,
  fetchTeachingNotes,
  saveLessonReflection,
  saveTeachingPriority,
  toggleTeachingPriority,
  type LessonReflectionItem,
  type TeachingPriorityItem,
} from '@/api';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Pill,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  TactilePushButton,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

const PACE_OPTIONS = ['进度偏快', '进度正好', '进度偏慢'] as const;
const MASTERY_OPTIONS = ['掌握扎实', '部分薄弱', '需下节重讲'] as const;

interface TeachingPrioritiesAndReflectionSheetProps {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'priorities' | 'reflections';
}

export function TeachingPrioritiesAndReflectionSheet({
  visible,
  onClose,
  initialTab = 'priorities',
}: TeachingPrioritiesAndReflectionSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId } = useSession();
  const { activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'priorities' | 'reflections'>(initialTab);
  const [subject, setSubject] = useState('');
  const [className, setClassName] = useState(activeClassName || '');
  const [topic, setTopic] = useState('');
  const [note, setNote] = useState('');
  const [pace, setPace] = useState<string>('进度正好');
  const [mastery, setMastery] = useState<string>('掌握扎实');
  const [saving, setSaving] = useState(false);

  const notesQuery = useQuery({
    queryKey: ['teaching-notes', workspaceId],
    queryFn: () => fetchTeachingNotes(workspaceId!),
    enabled: visible && Boolean(workspaceId),
    staleTime: 20_000,
  });

  const priorities = notesQuery.data?.priorities ?? [];
  const reflections = notesQuery.data?.reflections ?? [];

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['teaching-notes', workspaceId] });
    if (workspaceId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.memories(workspaceId) });
    }
  };

  const handleSavePriority = async () => {
    if (!workspaceId || !topic.trim() || saving) {
      triggerErrorHaptic();
      showToast('请填写本周教学重点内容', 'warning');
      return;
    }
    setSaving(true);
    try {
      await saveTeachingPriority(workspaceId, {
        subject: subject.trim() || '教学',
        className: className.trim() || activeClassName || '',
        topic: topic.trim(),
        note: note.trim(),
      });
      setTopic('');
      setNote('');
      invalidateAll();
      triggerSuccessHaptic();
      showToast('已记录本周教学重点，L4 主动备课将自动参考', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReflection = async () => {
    if (!workspaceId || (!topic.trim() && !note.trim()) || saving) {
      triggerErrorHaptic();
      showToast('请简短填写本节主题或反思要点', 'warning');
      return;
    }
    setSaving(true);
    try {
      await saveLessonReflection(workspaceId, {
        subject: subject.trim() || '教学',
        className: className.trim() || activeClassName || '',
        topic: topic.trim(),
        pace,
        mastery,
        note: note.trim(),
      });
      setTopic('');
      setNote('');
      invalidateAll();
      triggerSuccessHaptic();
      showToast('课后 30 秒反思已写入长期教学记忆', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePriority = async (item: TeachingPriorityItem) => {
    if (!workspaceId) return;
    try {
      await toggleTeachingPriority(workspaceId, item.memory_id, !item.done);
      invalidateAll();
      triggerSelectionHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    }
  };

  const handleDeleteItem = (memoryId: string, label: string) => {
    if (!workspaceId) return;
    Alert.alert('删除教学记录', `确认移除「${label.slice(0, 24)}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteTeachingNote(workspaceId, memoryId);
              invalidateAll();
              triggerSuccessHaptic();
              showToast('已删除', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const openPrepForPriority = (item: TeachingPriorityItem) => {
    triggerLightHaptic();
    onClose();
    router.push({
      pathname: '/chat',
      params: {
        prompt: `请围绕本周教学重点「${[item.class_name, item.subject, item.topic].filter(Boolean).join(' · ')}」${item.note ? `（补充：${item.note}）` : ''}，结合我的近期课后反思与班级学情，生成一份 40 分钟教案、分层练习与 3 道随堂检测题（含标准答案）。`,
      },
    } as unknown as Href);
  };

  return (
    <Sheet
      visible={visible}
      title="教学重点与课后反思"
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'priorities' | 'reflections'>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'priorities',
              label: '本周教学重点',
              badge: priorities.filter((p) => !p.done).length || undefined,
            },
            {
              value: 'reflections',
              label: '课后 30 秒反思',
              badge: reflections.length || undefined,
            },
          ]}
        />

        {tab === 'priorities' ? (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="新增本周教学重点" />
                <View style={styles.row2}>
                  <TextInput
                    value={subject}
                    onChangeText={setSubject}
                    placeholder="学科（如 数学）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                  <TextInput
                    value={className}
                    onChangeText={setClassName}
                    placeholder="班级（可选）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                </View>
                <TextInput
                  value={topic}
                  onChangeText={setTopic}
                  placeholder="核心目标 / 单元重难点（例：二次函数配方法与应用题）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="易错点或分层关注备注（可选）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.footnote,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}
                />
                <TactilePushButton
                  title={saving ? '正在保存…' : '加入本周教学重点'}
                  icon="flag.fill"
                  loading={saving}
                  disabled={saving || !topic.trim()}
                  onPress={() => void handleSavePriority()}
                />
              </View>
            </Card>

            {notesQuery.isLoading ? (
              <SkeletonCard lines={3} />
            ) : priorities.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                {priorities.map((item) => (
                  <Card key={item.memory_id}>
                    <View style={{ gap: 8 }}>
                      <View style={styles.rowBetween}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleTogglePriority(item)}
                          style={styles.checkWrap}>
                          <SymbolIcon
                            name={item.done ? 'checkmark.circle.fill' : 'circle'}
                            size={19}
                            color={item.done ? colors.accent : colors.textDim}
                          />
                          <Text
                            style={[
                              typography.headline,
                              {
                                color: item.done ? colors.textDim : colors.text,
                                textDecorationLine: item.done ? 'line-through' : 'none',
                                flex: 1,
                              },
                            ]}>
                            {item.topic}
                          </Text>
                        </Pressable>
                        <IconButton
                          icon="trash"
                          accessibilityLabel="删除教学重点"
                          variant="ghost"
                          size={26}
                          onPress={() => handleDeleteItem(item.memory_id, item.topic)}
                        />
                      </View>
                      <View style={styles.chipRow}>
                        {item.subject ? <Pill label={item.subject} tone="neutral" /> : null}
                        {item.class_name ? <Pill label={item.class_name} tone="neutral" /> : null}
                        {item.done ? <Pill label="已完成" tone="neutral" /> : <Pill label="进行中" tone="accent" />}
                      </View>
                      {item.note ? (
                        <Text style={[typography.footnote, { color: colors.textMuted }]}>
                          {item.note}
                        </Text>
                      ) : null}
                      {!item.done ? (
                        <Button
                          title="按此重点一键 AI 备课"
                          icon="sparkles"
                          size="sm"
                          variant="secondary"
                          onPress={() => openPrepForPriority(item)}
                        />
                      ) : null}
                    </View>
                  </Card>
                ))}
              </View>
            ) : (
              <EmptyState
                icon="flag"
                title="暂未设定本周教学重点"
                message="记下本周单元目标后，AI 对话与 WorkClaw 定时备课巡检都会自动结合它生成教案。"
              />
            )}
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="下课后 30 秒快速复盘" />
                <View style={styles.row2}>
                  <TextInput
                    value={subject}
                    onChangeText={setSubject}
                    placeholder="学科（如 数学）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                  <TextInput
                    value={className}
                    onChangeText={setClassName}
                    placeholder="授课班级"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.input,
                      {
                        flex: 1,
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}
                  />
                </View>

                <TextInput
                  value={topic}
                  onChangeText={setTopic}
                  placeholder="本节课主题（例：第 3 课时 · 顶点式转化）"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />

                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>课堂节奏</Text>
                  <View style={styles.chipRow}>
                    {PACE_OPTIONS.map((opt) => {
                      const active = pace === opt;
                      return (
                        <Pressable
                          key={opt}
                          accessibilityRole="button"
                          onPress={() => {
                            triggerSelectionHaptic();
                            setPace(opt);
                          }}
                          style={[
                            styles.chip,
                            {
                              borderRadius: radii.sm,
                              backgroundColor: active ? colors.text : colors.surfaceSoft,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              {
                                color: active ? colors.canvas : colors.textMuted,
                                fontWeight: '600',
                              },
                            ]}>
                            {opt}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>学生掌握度</Text>
                  <View style={styles.chipRow}>
                    {MASTERY_OPTIONS.map((opt) => {
                      const active = mastery === opt;
                      return (
                        <Pressable
                          key={opt}
                          accessibilityRole="button"
                          onPress={() => {
                            triggerSelectionHaptic();
                            setMastery(opt);
                          }}
                          style={[
                            styles.chip,
                            {
                              borderRadius: radii.sm,
                              backgroundColor: active ? colors.accent : colors.surfaceSoft,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              {
                                color: active ? colors.accentContrast : colors.textMuted,
                                fontWeight: '600',
                              },
                            ]}>
                            {opt}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <TextInput
                  value={note}
                  onChangeText={setNote}
                  multiline
                  textAlignVertical="top"
                  placeholder="一句话记下卡点或下节课前 5 分钟要补讲什么…"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.textArea,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />

                <TactilePushButton
                  title={saving ? '正在写入记忆…' : '保存课后反思（自动同步下节备课）'}
                  icon="checkmark.bubble"
                  loading={saving}
                  disabled={saving || (!topic.trim() && !note.trim())}
                  onPress={() => void handleSaveReflection()}
                />
              </View>
            </Card>

            {notesQuery.isLoading ? (
              <SkeletonCard lines={3} />
            ) : reflections.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                {reflections.map((ref: LessonReflectionItem) => (
                  <Card key={ref.memory_id}>
                    <View style={{ gap: 6 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                          {[ref.class_name, ref.subject, ref.topic].filter(Boolean).join(' · ') ||
                            '课后反思'}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.textDim }]}>
                          {ref.reflected_on}
                        </Text>
                        <IconButton
                          icon="trash"
                          accessibilityLabel="删除反思"
                          variant="ghost"
                          size={24}
                          onPress={() => handleDeleteItem(ref.memory_id, ref.topic || ref.note)}
                        />
                      </View>
                      <View style={styles.chipRow}>
                        <Pill label={ref.pace} tone="neutral" />
                        <Pill
                          label={ref.mastery}
                          tone={ref.mastery === '掌握扎实' ? 'neutral' : 'accent'}
                        />
                      </View>
                      {ref.note ? (
                        <Text style={[typography.footnote, { color: colors.textMuted }]}>
                          {ref.note}
                        </Text>
                      ) : null}
                    </View>
                  </Card>
                ))}
              </View>
            ) : (
              <EmptyState
                icon="bubble.left.and.text.bubble.right"
                title="暂无课后反思记录"
                message="下课花 30 秒点选节奏与掌握度，下一次备课 AI 会自动安排复习导入。"
              />
            )}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row2: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  checkWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  input: {
    minHeight: 40,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 80,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
