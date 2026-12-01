// M58-M59: School / Group Classroom Evaluation Standards Management Sheet
// Teachers can:
//  - View all school/group standards, toggle whether each applies to Chat/Lesson-Plans & Classroom Live
//  - Upload Word (.docx), Excel (.xlsx), CSV, PDF, PPT, TXT/MD, or photo/screenshot to auto-extract into a Workspace Skill
//  - Inspect multi-level sub-indicators & grade descriptors before saving, or delete standards cleanly

import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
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
  const [optimisticSwitches, setOptimisticSwitches] = useState<
    Record<string, { enabled?: boolean; applyToClassroom?: boolean }>
  >({});
  const busyIdRef = useRef<string | null>(null);
  const extractGenRef = useRef(0);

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
    if (!workspaceId || busyIdRef.current) return;
    triggerLightHaptic();
    busyIdRef.current = std.skill_id;
    setBusyId(std.skill_id);
    setOptimisticSwitches((prev) => ({
      ...prev,
      [std.skill_id]: {
        ...(prev[std.skill_id] ?? {}),
        ...patch,
        ...(patch.enabled === false ? { applyToClassroom: false } : {}),
      },
    }));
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
      setOptimisticSwitches((prev) => {
        const next = { ...prev };
        delete next[std.skill_id];
        return next;
      });
      busyIdRef.current = null;
      setBusyId(null);
    }
  };

  const handleDelete = (std: ClassroomStandardSkill) => {
    if (!workspaceId || busyIdRef.current) return;
    Alert.alert(
      '删除校本评价标准',
      `确定删除「${std.name}」吗？删除后将不再用于教案评审、备课生成与课堂实录分析。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            if (busyIdRef.current) return;
            void (async () => {
              busyIdRef.current = std.skill_id;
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
                busyIdRef.current = null;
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
    const gen = ++extractGenRef.current;
    try {
      // Use '*/*' so iOS Files picker NEVER greys out .docx / .xlsx / .csv / .md / .txt!
      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const asset = picked.assets[0];
      const fname = asset.name || '课堂评价标准.docx';
      const lower = fname.toLowerCase();
      if (lower.endsWith('.doc') || lower.endsWith('.xls')) {
        showToast('暂不支持旧版 .doc / .xls 格式，请另存为 .docx / .xlsx / PDF 或截图导入', 'warning');
        return;
      }
      if (lower.endsWith('.heic') || lower.endsWith('.heif') || (asset.mimeType && /heic|heif/iu.test(asset.mimeType))) {
        showToast('苹果 HEIC 原图请点下方「拍照 / 相册导入」自动转码识别', 'warning');
        return;
      }
      const isImg =
        (asset.mimeType && asset.mimeType.startsWith('image/')) ||
        /\.(jpg|jpeg|png|webp)$/iu.test(lower);
      const isAllowedDoc = /\.(docx|xlsx|pptx|pdf|csv|tsv|txt|md)$/iu.test(lower);
      if (!isImg && !isAllowedDoc) {
        showToast('支持 Word (.docx)、Excel (.xlsx)、CSV、PDF、PPT、TXT/MD 或图片格式', 'warning');
        return;
      }
      if (typeof asset.size === 'number' && asset.size > (isImg ? 3.5 : 10) * 1024 * 1024) {
        showToast(
          isImg
            ? '图片文件超过 3.5MB，请点「拍照 / 相册导入」自动压缩识别'
            : '文档超过 10MB，请压缩后上传或直接拍照/粘贴细则',
          'warning',
        );
        return;
      }
      setExtracting(true);
      setProposal(null);
      const b64 = await new ExpoFile(asset.uri).base64();
      const imgDataUrl = isImg
        ? `data:${asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : 'image/jpeg'};base64,${b64}`
        : '';
      if (isImg && imgDataUrl.length > 4_800_000) {
        showToast('图片过大，请改用「拍照 / 相册导入」自动压缩后再识别', 'warning');
        return;
      }
      const extracted = isImg
        ? await extractClassroomStandard(workspaceId, {
            imageDataUrl: imgDataUrl,
            fileName: fname,
            hintName: hintName.trim() || undefined,
          })
        : await extractClassroomStandard(workspaceId, {
            fileBase64: b64,
            fileName: fname,
            hintName: hintName.trim() || undefined,
          });
      if (gen !== extractGenRef.current) return;
      setProposal(extracted);
      triggerSuccessHaptic();
    } catch (err) {
      if (gen !== extractGenRef.current) return;
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '解析文件失败，请确认文档包含可读取文字或改用拍照识别', 'error');
    } finally {
      if (gen === extractGenRef.current) setExtracting(false);
    }
  };

  const runImageStandardOcr = async (source: 'camera' | 'library') => {
    if (!workspaceId || extracting) return;
    const gen = ++extractGenRef.current;
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(source === 'camera' ? '请先在系统设置中开启相机权限' : '请先在系统设置中开启相册权限', 'warning');
        return;
      }
      const res =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              quality: 0.72,
              base64: true,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.72,
              base64: true,
            });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const b64 = asset.base64;
      if (!b64) {
        showToast('未能读取图片内容，请重试', 'warning');
        return;
      }
      const mime = asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : 'image/jpeg';
      const dataUrl = `data:${mime};base64,${b64}`;
      if (dataUrl.length > 4_800_000) {
        showToast('图片过大，请裁切到评价表区域或降低清晰度后重试', 'warning');
        return;
      }
      setExtracting(true);
      setProposal(null);
      const extracted = await extractClassroomStandard(workspaceId, {
        imageDataUrl: dataUrl,
        fileName: asset.fileName || '纸质评价表.jpg',
        hintName: hintName.trim() || undefined,
      });
      if (gen !== extractGenRef.current) return;
      setProposal(extracted);
      triggerSuccessHaptic();
    } catch (err) {
      if (gen !== extractGenRef.current) return;
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '识别评价表图片失败，请确认字迹清晰后重试', 'error');
    } finally {
      if (gen === extractGenRef.current) setExtracting(false);
    }
  };

  const handlePickImageStandard = () => {
    if (!workspaceId || extracting) return;
    Alert.alert('拍照 / 相册导入评价表', '支持直接拍摄纸质课堂评价表或选取微信截图', [
      { text: '拍照识别', onPress: () => void runImageStandardOcr('camera') },
      { text: '从相册选取', onPress: () => void runImageStandardOcr('library') },
      { text: '取消', style: 'cancel' },
    ]);
  };

  const handleExtractText = async () => {
    if (!workspaceId || extracting) return;
    const trimmed = rawText.trim();
    if (trimmed.length < 15) {
      showToast('请粘贴完整的学校/集团课堂评价标准（至少 15 字）', 'warning');
      return;
    }
    const gen = ++extractGenRef.current;
    setExtracting(true);
    setProposal(null);
    try {
      const extracted = await extractClassroomStandard(workspaceId, {
        rawText: trimmed,
        hintName: hintName.trim() || undefined,
      });
      if (gen !== extractGenRef.current) return;
      setProposal(extracted);
      triggerSuccessHaptic();
    } catch (err) {
      if (gen !== extractGenRef.current) return;
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提炼维度失败，请稍后重试', 'error');
    } finally {
      if (gen === extractGenRef.current) setExtracting(false);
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

  const handleCloseSheet = () => {
    extractGenRef.current += 1;
    setExtracting(false);
    setMode('list');
    setProposal(null);
    setHintName('');
    setRawText('');
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={handleCloseSheet}
      title={mode === 'list' ? '校本课堂评价标准' : '导入新的课堂评价标准'}>
      <Text style={[typography.caption1, { color: colors.textMuted }]}>
        {mode === 'list'
          ? '一份标准同时驱动「审教案 / 生成教案 / 课堂实录逐细项分析」'
          : '支持 Word / Excel / CSV / PDF / TXT、拍照识别纸质评价表，或粘贴细则一键生成 Skill'}
      </Text>
      <View style={{ gap: spacing.md }}>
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
                    导入学校或教育集团的课堂观察量表与评分细则（支持单层维度或多级细项表），也可直接在对话里发给小派一键沉淀为专属 Skill。
                  </Text>
                </View>
              </Card>
            ) : (
              standards.map((std) => {
                const dims = Array.isArray(std.rubric_json?.dimensions)
                  ? std.rubric_json.dimensions
                  : [];
                const subTotal = dims.reduce(
                  (acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0),
                  0,
                );
                const isBusy = busyId === std.skill_id;
                const opt = optimisticSwitches[std.skill_id];
                const effectiveEnabled = opt?.enabled ?? Boolean(std.enabled);
                const effectiveApplyClassroom =
                  effectiveEnabled && (opt?.applyToClassroom ?? Boolean(std.apply_to_classroom));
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
                            <Pill
                              label={subTotal > 0 ? `${dims.length} 维度 · ${subTotal} 细项` : `${dims.length} 维度`}
                              tone="accent"
                              size="sm"
                            />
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
                                {d.weight ? ` · 权重 ${d.weight}` : ''}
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
                            value={effectiveEnabled}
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
                            value={effectiveApplyClassroom}
                            disabled={isBusy || !effectiveEnabled}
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
              title="导入新的校本评价标准（文档 / 拍照 / 文本）"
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
                    placeholder="例如：本校课堂观察量表 / 学科评价标准"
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

                <View style={{ gap: 8 }}>
                  <Button
                    title={extracting ? '正在读取文档并提炼多级维度…' : '选取 Word / Excel / CSV / PDF / TXT 文件'}
                    icon="doc.badge.plus"
                    variant="secondary"
                    fullWidth
                    loading={extracting}
                    disabled={extracting}
                    onPress={() => void handlePickDocument()}
                  />
                  <Button
                    title={extracting ? '正在识别图片中的评价表…' : '拍照 / 相册导入纸质评价表（OCR 识别）'}
                    icon="camera.viewfinder"
                    variant="secondary"
                    fullWidth
                    disabled={extracting}
                    onPress={handlePickImageStandard}
                  />
                </View>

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
                      {(() => {
                        const subCnt = proposal.dimensions.reduce(
                          (acc, item) => acc + (Array.isArray(item.sub_indicators) ? item.sub_indicators.length : 0),
                          0,
                        );
                        return (
                          <Pill
                            label={subCnt > 0 ? `${proposal.dimensions.length} 维度 · ${subCnt} 细项` : `${proposal.dimensions.length} 维度`}
                            tone="accent"
                            size="sm"
                          />
                        );
                      })()}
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
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                            {idx + 1}. {d.name}
                          </Text>
                          {d.weight ? (
                            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                              权重 {d.weight}
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                          {d.criteria}
                        </Text>
                        {Array.isArray(d.sub_indicators) && d.sub_indicators.length > 0 ? (
                          <View style={{ gap: 4, paddingLeft: 8, paddingTop: 4 }}>
                            {d.sub_indicators.map((sub, sIdx) => (
                              <View key={`${sub.code || sub.name}-${sIdx}`} style={{ gap: 2 }}>
                                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                  · {sub.code ? `${sub.code} ` : ''}{sub.name}
                                  {sub.weight ? `（权重 ${sub.weight}）` : ''}
                                </Text>
                                {Array.isArray(sub.levels) && sub.levels.length > 0 ? (
                                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                                    等级：{sub.levels.map((lv) => lv.label).join(' / ')}
                                  </Text>
                                ) : null}
                              </View>
                            ))}
                          </View>
                        ) : null}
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
      </View>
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
