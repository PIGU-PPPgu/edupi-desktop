import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { AgentExecutionPrefs, GovernedMemoryItem } from '@/api';
import {
  useAgentMemoryGovernanceQuery,
  useAgentMemoryMutation,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SearchField,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface AgentMemoryPrefSheetProps {
  visible: boolean;
  onClose: () => void;
}

const DEFAULT_PREFS: AgentExecutionPrefs = {
  default_doc_format: 'latex_pdf',
  include_answer_key_by_default: true,
  auto_verify_math: true,
  direct_execute_without_asking: true,
  custom_execution_note: '',
  updated_at: null,
};

const CATEGORY_OPTIONS: readonly {
  id: 'teaching' | 'class' | 'preferences';
  label: string;
}[] = [
  { id: 'teaching', label: '教学习惯' },
  { id: 'class', label: '班级规矩' },
  { id: 'preferences', label: '个人偏好' },
];

function categoryLabel(cat: string): string {
  if (cat === 'class' || cat === 'class_rule') return '班级规矩';
  if (cat === 'preferences' || cat === 'preference') return '个人偏好';
  return '教学习惯';
}

export function AgentMemoryPrefSheet({ visible, onClose }: AgentMemoryPrefSheetProps) {
  const { colors, spacing, typography, radii } = useTheme();
  const { showToast } = useToast();
  const govQuery = useAgentMemoryGovernanceQuery(visible);
  const mutateMem = useAgentMemoryMutation();

  const [tab, setTab] = useState<'prefs' | 'memories'>('prefs');
  const [draftPrefs, setDraftPrefs] = useState<AgentExecutionPrefs | null>(null);
  const [newMemText, setNewMemText] = useState('');
  const [newMemCategory, setNewMemCategory] = useState<'teaching' | 'class' | 'preferences'>('teaching');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const serverPrefs = govQuery.data?.execution_prefs ?? DEFAULT_PREFS;
  const prefs = draftPrefs ?? serverPrefs;
  const memories = useMemo(() => govQuery.data?.memories ?? [], [govQuery.data?.memories]);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return memories;
    return memories.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        categoryLabel(m.category).toLowerCase().includes(q),
    );
  }, [memories, searchQuery]);

  const patchPrefs = (patch: Partial<AgentExecutionPrefs>) => {
    setDraftPrefs((prev) => ({ ...(prev ?? serverPrefs), ...patch }));
  };

  const handleSavePrefs = async () => {
    try {
      await mutateMem.mutateAsync({
        op: 'update_prefs',
        prefs: {
          default_doc_format: prefs.default_doc_format,
          include_answer_key_by_default: prefs.include_answer_key_by_default,
          auto_verify_math: prefs.auto_verify_math,
          direct_execute_without_asking: prefs.direct_execute_without_asking,
          custom_execution_note: prefs.custom_execution_note.trim(),
        },
      });
      setDraftPrefs(null);
      triggerSuccessHaptic();
      showToast('已保存小派直出执行偏好，下轮对话立即生效', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存偏好失败', 'error');
    }
  };

  const handleAddMemory = async () => {
    const clean = newMemText.trim();
    if (clean.length < 2) {
      showToast('请至少输入 2 个字的习惯或规矩', 'info');
      return;
    }
    try {
      await mutateMem.mutateAsync({
        op: 'add',
        content: clean,
        category: newMemCategory,
        pinned: true,
      });
      setNewMemText('');
      triggerSuccessHaptic();
      showToast('小派已牢记这条规矩', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '新增记忆失败', 'error');
    }
  };

  const handleSaveEditMemory = async (item: GovernedMemoryItem) => {
    const clean = editingText.trim();
    if (clean.length < 2) {
      showToast('记忆内容不能少于 2 个字', 'info');
      return;
    }
    try {
      await mutateMem.mutateAsync({
        op: 'update',
        memory_id: item.memory_id,
        content: clean,
      });
      setEditingId(null);
      setEditingText('');
      triggerSuccessHaptic();
      showToast('已纠偏该条记忆', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '修改失败', 'error');
    }
  };

  const handleDeleteMemory = (item: GovernedMemoryItem) => {
    Alert.alert('删掉这条记忆？', `删除后小派将不再参考：\n「${item.content.slice(0, 60)}」`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void mutateMem
            .mutateAsync({ op: 'delete', memory_id: item.memory_id })
            .then(() => {
              triggerSuccessHaptic();
              showToast('已删除该条记忆', 'success');
            })
            .catch((err) => {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            });
        },
      },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="小派记忆与直出执行自检台">
      <View style={{ gap: spacing.sm }}>
        <SegmentedControl
          value={tab}
          onChange={(next) => {
            triggerSelectionHaptic();
            setTab(next);
          }}
          options={[
            { value: 'prefs', label: '直出执行偏好' },
            { value: 'memories', label: `小派记忆 (${memories.length})` },
          ]}
        />

        {govQuery.isLoading && !govQuery.data ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>正在读取小派记忆与偏好…</Text>
          </View>
        ) : tab === 'prefs' ? (
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 16 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
              这里设定的规矩会直接写入每次对话的最高执行要求：减少犹豫反问，直接按你的习惯出成品。
            </Text>

            <Card padding="md">
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600', marginBottom: 8 }]}>
                默认文档交付格式
              </Text>
              <View style={styles.formatRow}>
                {(
                  [
                    {
                      id: 'latex_pdf',
                      title: '印刷版 PDF (LaTeX)',
                      desc: '黑白学校印风 · 数学公式标准',
                    },
                    {
                      id: 'word_docx',
                      title: '可编辑 Word (.docx)',
                      desc: '方便发前继续增删改题',
                    },
                  ] as const
                ).map((opt) => {
                  const active = prefs.default_doc_format === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        triggerSelectionHaptic();
                        patchPrefs({ default_doc_format: opt.id });
                      }}
                      style={[
                        styles.formatOption,
                        {
                          borderRadius: radii.md,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          { color: active ? colors.accent : colors.text, fontWeight: '700' },
                        ]}>
                        {opt.title}
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                        {opt.desc}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>

            <Card padding="md">
              <View style={{ gap: 12 }}>
                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      直出免反复反问模式
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                      命中技能或明确指令时直接交付第一版成品，不先问「要不要排版 / 选 A 还是 B」
                    </Text>
                  </View>
                  <Switch
                    value={prefs.direct_execute_without_asking}
                    onValueChange={(v) => {
                      triggerLightHaptic();
                      patchPrefs({ direct_execute_without_asking: v });
                    }}
                    trackColor={{ false: colors.border, true: colors.accent }}
                  />
                </View>

                <View style={[styles.divider, { backgroundColor: colors.separator }]} />

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      默认附带参考答案与解析
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                      出练习卷、随堂测或巩固题时默认附上答案与核心步骤
                    </Text>
                  </View>
                  <Switch
                    value={prefs.include_answer_key_by_default}
                    onValueChange={(v) => {
                      triggerLightHaptic();
                      patchPrefs({ include_answer_key_by_default: v });
                    }}
                    trackColor={{ false: colors.border, true: colors.accent }}
                  />
                </View>

                <View style={[styles.divider, { backgroundColor: colors.separator }]} />

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      数学/理科默认自动验算
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                      出题或讲评涉及计算时先跑脚本逐题验算，避免算错数
                    </Text>
                  </View>
                  <Switch
                    value={prefs.auto_verify_math}
                    onValueChange={(v) => {
                      triggerLightHaptic();
                      patchPrefs({ auto_verify_math: v });
                    }}
                    trackColor={{ false: colors.border, true: colors.accent }}
                  />
                </View>
              </View>
            </Card>

            <Card padding="md">
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600', marginBottom: 6 }]}>
                一句话补充规矩（可选）
              </Text>
              <TextInput
                value={prefs.custom_execution_note}
                onChangeText={(txt) => patchPrefs({ custom_execution_note: txt })}
                placeholder="例：初二数学随堂测控制在 15 分钟内，解答题不画横线"
                placeholderTextColor={colors.textMuted}
                maxLength={160}
                multiline
                style={[
                  styles.noteInput,
                  typography.footnote,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSoft,
                    borderRadius: radii.sm,
                  },
                ]}
              />
            </Card>

            <Button
              title={mutateMem.isPending ? '正在保存…' : '保存直出执行偏好'}
              disabled={mutateMem.isPending}
              fullWidth
              onPress={() => void handleSavePrefs()}
            />
          </ScrollView>
        ) : (
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 16 }}>
            <Card padding="md">
              <Text style={[typography.caption1, { color: colors.textMuted, marginBottom: 6 }]}>
                手动教小派记住一条长期习惯或班级规矩：
              </Text>
              <TextInput
                value={newMemText}
                onChangeText={setNewMemText}
                placeholder="例如：周五下午第 2 节固定是班会课，作业卷统一标注班级和姓名栏"
                placeholderTextColor={colors.textMuted}
                maxLength={240}
                multiline
                style={[
                  styles.noteInput,
                  typography.footnote,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSoft,
                    borderRadius: radii.sm,
                  },
                ]}
              />
              <View style={styles.addRow}>
                <View style={styles.catPills}>
                  {CATEGORY_OPTIONS.map((c) => {
                    const on = newMemCategory === c.id;
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() => {
                          triggerSelectionHaptic();
                          setNewMemCategory(c.id);
                        }}
                        style={[
                          styles.catPill,
                          {
                            borderColor: on ? colors.accent : colors.border,
                            backgroundColor: on ? colors.accentSoft : colors.surface,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption2,
                            { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '600' : '400' },
                          ]}>
                          {c.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable
                  disabled={mutateMem.isPending || newMemText.trim().length < 2}
                  onPress={() => void handleAddMemory()}
                  style={[
                    styles.saveSmallBtn,
                    {
                      backgroundColor: colors.accent,
                      opacity: mutateMem.isPending || newMemText.trim().length < 2 ? 0.5 : 1,
                    },
                  ]}>
                  <Text style={[typography.caption2, { color: '#FFFFFF', fontWeight: '700' }]}>记住</Text>
                </Pressable>
              </View>
            </Card>

            <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder="搜索小派已记住的内容" />

            {filteredMemories.length === 0 ? (
              <EmptyState
                icon="brain.head.profile"
                title={memories.length === 0 ? '小派还没有存下长期记忆' : '没有匹配的记忆条目'}
                message="在上方录入一条教学或班级规矩，以后小派对话和出材料都会自动照做。"
              />
            ) : (
              <View style={{ gap: 8 }}>
                {filteredMemories.map((item) => {
                  const isEditing = editingId === item.memory_id;
                  return (
                    <Card key={item.memory_id} padding="md">
                      <View style={styles.memHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Pill label={categoryLabel(item.category)} tone="accent" />
                          {item.pinned ? <Pill label="置顶" tone="neutral" /> : null}
                        </View>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {(item.updated_at || '').slice(0, 10)}
                        </Text>
                      </View>

                      {isEditing ? (
                        <View style={{ gap: 8, marginTop: 8 }}>
                          <TextInput
                            value={editingText}
                            onChangeText={setEditingText}
                            maxLength={280}
                            multiline
                            style={[
                              styles.noteInput,
                              typography.footnote,
                              {
                                color: colors.text,
                                borderColor: colors.accent,
                                backgroundColor: colors.surfaceSoft,
                                borderRadius: radii.sm,
                              },
                            ]}
                          />
                          <View style={styles.editActionRow}>
                            <Pressable
                              onPress={() => {
                                setEditingId(null);
                                setEditingText('');
                              }}
                              style={[styles.textBtn, { borderColor: colors.border }]}>
                              <Text style={[typography.caption2, { color: colors.textMuted }]}>取消</Text>
                            </Pressable>
                            <Pressable
                              disabled={mutateMem.isPending}
                              onPress={() => void handleSaveEditMemory(item)}
                              style={[styles.textBtn, { borderColor: colors.accent, backgroundColor: colors.accentSoft }]}>
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                                保存纠偏
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : (
                        <>
                          <Text style={[typography.footnote, { color: colors.text, marginTop: 6, lineHeight: 19 }]}>
                            {item.content}
                          </Text>
                          <View style={styles.editActionRow}>
                            <Pressable
                              onPress={() => {
                                triggerLightHaptic();
                                setEditingId(item.memory_id);
                                setEditingText(item.content);
                              }}
                              style={[styles.textBtn, { borderColor: colors.border }]}>
                              <SymbolIcon name="pencil" size={11} color={colors.textMuted} />
                              <Text style={[typography.caption2, { color: colors.textMuted }]}>纠偏</Text>
                            </Pressable>
                            <Pressable
                              onPress={() => handleDeleteMemory(item)}
                              style={[styles.textBtn, { borderColor: colors.danger }]}>
                              <SymbolIcon name="trash" size={11} color={colors.danger} />
                              <Text style={[typography.caption2, { color: colors.danger }]}>删除</Text>
                            </Pressable>
                          </View>
                        </>
                      )}
                    </Card>
                  );
                })}
              </View>
            )}
          </ScrollView>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  formatRow: {
    flexDirection: 'row',
    gap: 8,
  },
  formatOption: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  noteInput: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 56,
    textAlignVertical: 'top',
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 8,
  },
  catPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  catPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  saveSmallBtn: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  memHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  textBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
});
