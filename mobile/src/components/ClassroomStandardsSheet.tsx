// M58: School / Group Classroom Evaluation Standards Management Sheet
// Teachers can:
//  - View all school standards (e.g. 心动课堂3.0), toggle whether each applies to Chat/Lesson-Plans & Classroom Live
//  - Upload a Word (.docx), PDF (.pdf), or TXT rubric file OR paste text to auto-extract into a Workspace Skill
//  - Delete standards cleanly

import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import React, { useState } from 'react';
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

import {
  deleteClassroomStandard,
  extractClassroomStandard,
  saveClassroomStandardSkill,
  toggleClassroomStandard,
  type ClassroomStandardProposal,
  type ClassroomStandardSkill,
} from '@/api';
import { queryKeys, useClassroomStandardsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface ClassroomStandardsSheetProps {
  visible: boolean;
  onClose: () => void;
  workspaceId: string | null;
}

export function ClassroomStandardsSheet({
  visible,
  onClose,
  workspaceId,
}: ClassroomStandardsSheetProps) {
  const { colors, radii, spacing, typography, isDark } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const standardsQuery = useClassroomStandardsQuery(visible && Boolean(workspaceId));

  const [mode, setMode] = useState<'list' | 'add'>('list');
  const [hintName, setHintName] = useState('');
  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [proposal, setProposal] = useState<ClassroomStandardProposal | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const standards = standardsQuery.data ?? [];

  const invalidateAll = async () => {
    if (!workspaceId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
    ]);
  };

  const handleToggle = async (
    std: ClassroomStandardSkill,
    patch: { enabled?: boolean; applyToClassroom?: boolean },
  ) => {
    if (!workspaceId || busyId) return;
    triggerLightHaptic();
    setBusyId(std.skill_id);
    try {
      await toggleClassroomStandard(workspaceId, {
        skillId: std.skill_id,
        ...patch,
      });
      await invalidateAll();
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新开关失败', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (std: ClassroomStandardSkill) => {
    if (!workspaceId) return;
    Alert.alert(
      '删除校本评价标准',
      `确定删除「${std.name}」吗？删除后将不再用于教案评审、备课生成与课堂实录分析。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyId(std.skill_id);
              try {
                await deleteClassroomStandard(workspaceId, std.skill_id);
                await invalidateAll();
                triggerSuccessHaptic();
                showToast(`已删除「${std.name}」`, 'success');
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '删除失败', 'error');
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const handlePickDocument = async () => {
    if (!workspaceId || extracting) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/pdf',
          'text/plain',
          'text/markdown',
          'application/msword',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const asset = picked.assets[0];
      setExtracting(true);
      setProposal(null);
      const b64 = await new ExpoFile(asset.uri).base64();
      const extracted = await extractClassroomStandard(workspaceId, {
        fileBase64: b64,
        fileName: asset.name || '课堂评价标准.docx',
        hintName: hintName.trim() || undefined,
      });
      setProposal(extracted);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '解析文件失败，请确认文档包含可读取文字', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractText = async () => {
    if (!workspaceId || extracting) return;
    const trimmed = rawText.trim();
    if (trimmed.length < 15) {
      showToast('请粘贴完整的学校/集团课堂评价标准（至少 15 字）', 'warning');
      return;
    }
    setExtracting(true);
    setProposal(null);
    try {
      const extracted = await extractClassroomStandard(workspaceId, {
        rawText: trimmed,
        hintName: hintName.trim() || undefined,
      });
      setProposal(extracted);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提炼维度失败，请稍后重试', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirmSave = async () => {
    if (!workspaceId || !proposal || saving) return;
    setSaving(true);
    try {
      await saveClassroomStandardSkill(workspaceId, {
        skillId: proposal.suggested_skill_id,
        standardName: proposal.standard_name,
        schoolOrGroup: proposal.school_or_group,
        summary: proposal.summary,
        dimensions: proposal.dimensions,
        skillMarkdown: proposal.skill_markdown,
        enabled: true,
        applyToClassroom: true,
      });
      await invalidateAll();
      triggerSuccessHaptic();
      showToast(`已保存并启用「${proposal.standard_name}」（教案 + 课堂实录同步生效）`, 'success');
      setProposal(null);
      setHintName('');
      setRawText('');
      setMode('list');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        setMode('list');
        setProposal(null);
        onClose();
      }}
      title={mode === 'list' ? '校本课堂评价标准' : '导入新的课堂评价标准'}>
      <Text style={[typography.caption1, { color: colors.textMuted, marginBottom: 8 }]}>
        {mode === 'list'
          ? '一份标准同时驱动「审教案 / 生成教案 / 课堂实录自动分析」'
          : '上传 Word/PDF/TXT 或粘贴标准细则，自动转为可复用 Skill'}
      </Text>
      <ScrollView
        style={{ maxHeight: 520 }}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled">
        {mode === 'list' ? (
          <>
            {standardsQuery.isLoading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  正在读取本校评价标准…
                </Text>
              </View>
            ) : standards.length === 0 ? (
              <Card variant="tinted" padding="md">
                <View style={{ gap: 8 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    尚未配置校本课堂评价标准
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    导入学校或集团的评价量表（如「心动课堂3.0」），也可直接在对话里发给小派一键沉淀为专属 Skill。
                  </Text>
                </View>
              </Card>
            ) : (
              standards.map((std) => {
                const dims = Array.isArray(std.rubric_json?.dimensions)
                  ? std.rubric_json.dimensions
                  : [];
                const isBusy = busyId === std.skill_id;
                return (
                  <Card key={std.skill_id} variant="surface" padding="md">
                    <View style={{ gap: 10 }}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.titleRow}>
                            <Text
                              numberOfLines={1}
                              style={[
                                typography.subheadline,
                                { color: colors.text, fontWeight: '700', flexShrink: 1 },
                              ]}>
                              {std.name}
                            </Text>
                            <Pill label={`${dims.length} 维度`} tone="accent" size="sm" />
                          </View>
                          {std.description ? (
                            <Text
                              numberOfLines={2}
                              style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                              {std.description}
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={8}
                          disabled={isBusy}
                          onPress={() => handleDelete(std)}
                          style={{ padding: 4 }}>
                          <SymbolIcon name="trash" size={14} color={colors.textDim} />
                        </Pressable>
                      </View>

                      {dims.length > 0 ? (
                        <View style={styles.chipWrap}>
                          {dims.slice(0, 6).map((d, idx) => (
                            <View
                              key={`${d.name}-${idx}`}
                              style={[
                                styles.dimChip,
                                { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                              ]}>
                              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                                {d.name}
                                {d.weight ? ` ${d.weight}%` : ''}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : null}

                      <View
                        style={[
                          styles.toggleBox,
                          {
                            backgroundColor: isDark ? '#1A1C21' : colors.surfaceSoft,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <View style={styles.toggleRow}>
                          <Text style={[typography.caption1, { color: colors.text, flex: 1 }]}>
                            作为 Skill 用于审教案与备课生成
                          </Text>
                          <Switch
                            value={Boolean(std.enabled)}
                            disabled={isBusy}
                            onValueChange={(v) => void handleToggle(std, { enabled: v })}
                            trackColor={{ false: colors.border, true: colors.accent }}
                          />
                        </View>
                        <View
                          style={[
                            styles.toggleRow,
                            {
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: colors.separator,
                              paddingTop: 8,
                            },
                          ]}>
                          <Text style={[typography.caption1, { color: colors.text, flex: 1 }]}>
                            启用为课堂实录自动分析维度
                          </Text>
                          <Switch
                            value={Boolean(std.enabled && std.apply_to_classroom)}
                            disabled={isBusy || !std.enabled}
                            onValueChange={(v) => void handleToggle(std, { applyToClassroom: v })}
                            trackColor={{ false: colors.border, true: colors.success }}
                          />
                        </View>
                      </View>
                    </View>
                  </Card>
                );
              })
            )}

            <Button
              title="导入新的校本评价标准（Word / PDF / 文本）"
              icon="plus.circle.fill"
              variant="accent"
              fullWidth
              onPress={() => {
                triggerLightHaptic();
                setProposal(null);
                setMode('add');
              }}
            />
          </>
        ) : (
          <>
            {!proposal ? (
              <>
                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    标准名称（可选，留空自动识别）
                  </Text>
                  <TextInput
                    value={hintName}
                    onChangeText={setHintName}
                    placeholder="例如：心动课堂3.0 / 生本课堂评价量表"
                    placeholderTextColor={colors.textDim}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>

                <Button
                  title={extracting ? '正在读取文档并提炼维度…' : '从手机选取 Word / PDF / TXT 文件'}
                  icon="doc.badge.plus"
                  variant="secondary"
                  fullWidth
                  loading={extracting}
                  disabled={extracting}
                  onPress={() => void handlePickDocument()}
                />

                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                    或直接粘贴课堂评价标准细则
                  </Text>
                  <TextInput
                    value={rawText}
                    onChangeText={setRawText}
                    placeholder="粘贴学校/集团的课堂评价维度、权重与评分要求…"
                    placeholderTextColor={colors.textDim}
                    multiline
                    textAlignVertical="top"
                    style={[
                      styles.textArea,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>

                <View style={styles.btnRow}>
                  <Button
                    title="返回"
                    variant="plain"
                    onPress={() => {
                      setMode('list');
                      setProposal(null);
                    }}
                  />
                  <View style={{ flex: 1 }}>
                    <Button
                      title={extracting ? 'AI 提炼中…' : 'AI 提炼评价维度'}
                      icon="sparkles"
                      variant="accent"
                      fullWidth
                      loading={extracting}
                      disabled={extracting}
                      onPress={() => void handleExtractText()}
                    />
                  </View>
                </View>
              </>
            ) : (
              <>
                <Card variant="tinted" padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                        {proposal.standard_name}
                      </Text>
                      <Pill label={`${proposal.dimensions.length} 维度`} tone="accent" size="sm" />
                    </View>
                    <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                      {proposal.summary}
                    </Text>
                    {proposal.dimensions.map((d, idx) => (
                      <View
                        key={`${d.name}-${idx}`}
                        style={[
                          styles.previewDim,
                          {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.separator,
                          },
                        ]}>
                        <View style={styles.rowBetween}>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                            {idx + 1}. {d.name}
                          </Text>
                          {d.weight ? (
                            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                              {d.weight}%
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                          {d.criteria}
                        </Text>
                      </View>
                    ))}
                  </View>
                </Card>

                <View style={styles.btnRow}>
                  <Button
                    title="重新导入"
                    variant="plain"
                    disabled={saving}
                    onPress={() => setProposal(null)}
                  />
                  <View style={{ flex: 1 }}>
                    <Button
                      title="保存为 Skill 并启用课堂分析"
                      icon="checkmark.circle.fill"
                      variant="accent"
                      fullWidth
                      loading={saving}
                      disabled={saving}
                      onPress={() => void handleConfirmSave()}
                    />
                  </View>
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 8,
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
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dimChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  toggleBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  textArea: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 140,
    fontSize: 14,
    lineHeight: 20,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewDim: {
    paddingTop: 8,
    gap: 3,
  },
});
