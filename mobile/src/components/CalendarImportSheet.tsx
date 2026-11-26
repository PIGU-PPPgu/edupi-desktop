import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  commitCalendarImport,
  parseCalendarImport,
  type CalendarImportDiffItem,
  type CalendarImportParseResponse,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  Pill,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface CalendarImportSheetProps {
  visible: boolean;
  workspaceId: string | null;
  teacherRoleHint?: string;
  initialSharedFile?: { uri: string; name: string } | null;
  onClose: () => void;
  onCommitted: () => void;
}

type InputMode = 'text' | 'image' | 'file';

const SOURCE_PRESETS = ['校级总行事历', '教务处修订', '年级组补充', '班务通知'];

async function uriToBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取文件内容失败'));
    reader.onloadend = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}

export function CalendarImportSheet({
  visible,
  workspaceId,
  teacherRoleHint,
  initialSharedFile,
  onClose,
  onCommitted,
}: CalendarImportSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [inputMode, setInputMode] = useState<InputMode>('text');
  const [rawText, setRawText] = useState('');
  const [sourceTag, setSourceTag] = useState('校级总行事历');
  const [semesterStartDate, setSemesterStartDate] = useState('');

  const [pickedImageDataUrl, setPickedImageDataUrl] = useState<string | null>(null);
  const [pickedImageName, setPickedImageName] = useState<string | null>(null);
  const [pickedFile, setPickedFile] = useState<{ name: string; base64: string } | null>(null);
  const loadedSharedUriRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible || !initialSharedFile?.uri) return;
    if (loadedSharedUriRef.current === initialSharedFile.uri) return;
    loadedSharedUriRef.current = initialSharedFile.uri;
    const fname = initialSharedFile.name || 'shared-calendar.ics';
    const isImg = /\.(jpg|jpeg|png|heic|webp)$/i.test(fname);
    void uriToBase64(initialSharedFile.uri)
      .then((b64) => {
        if (isImg) {
          setInputMode('image');
          setPickedImageDataUrl(`data:image/jpeg;base64,${b64}`);
          setPickedImageName(fname);
        } else {
          setInputMode('file');
          setPickedFile({ name: fname, base64: b64 });
        }
        setSourceTag(fname.replace(/\.[^.]+$/, '').slice(0, 24) || '微信分享导入');
        showToast(`已自动载入分享文件「${fname}」，点击解析即可导入`, 'info');
      })
      .catch(() => {
        showToast('读取分享文件失败，请手动选取文件', 'warning');
      });
  }, [initialSharedFile, showToast, visible]);

  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [parsed, setParsed] = useState<CalendarImportParseResponse | null>(null);
  const [items, setItems] = useState<CalendarImportDiffItem[]>([]);
  const [autoCreateTasks, setAutoCreateTasks] = useState(true);
  const [triggerPreDelivery, setTriggerPreDelivery] = useState(true);

  const resetAll = () => {
    setParsed(null);
    setItems([]);
    setParsing(false);
    setCommitting(false);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handlePickImage = async (fromCamera: boolean) => {
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(fromCamera ? '请允许使用相机拍摄行事历' : '请允许访问相册选择行事历图片', 'warning');
        return;
      }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.72 })
        : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.72, mediaTypes: ['images'] });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const b64 = asset.base64 || (await uriToBase64(asset.uri));
      const mime = asset.mimeType || 'image/jpeg';
      setPickedImageDataUrl(`data:${mime};base64,${b64}`);
      setPickedImageName(asset.fileName || '行事历截图.jpg');
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '读取图片失败', 'error');
    }
  };

  const handlePickFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: [
          'text/*',
          'text/calendar',
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/json',
        ],
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const base64 = await uriToBase64(asset.uri);
      setPickedFile({ name: asset.name, base64 });
      if (!sourceTag || SOURCE_PRESETS.includes(sourceTag)) {
        setSourceTag(asset.name.replace(/\.[^.]+$/, '').slice(0, 24));
      }
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '选择文件失败', 'error');
    }
  };

  const handleParse = async () => {
    if (!workspaceId || parsing) return;
    if (inputMode === 'text' && !rawText.trim()) {
      showToast('请先粘贴学校行事历或通知文本', 'warning');
      return;
    }
    if (inputMode === 'image' && !pickedImageDataUrl) {
      showToast('请先拍照或从相册选择行事历图片', 'warning');
      return;
    }
    if (inputMode === 'file' && !pickedFile) {
      showToast('请先选择 Word / Excel / ICS / 文本文件', 'warning');
      return;
    }

    setParsing(true);
    try {
      const res = await parseCalendarImport(workspaceId, {
        rawText: inputMode === 'text' ? rawText.trim() : rawText.trim() || undefined,
        imageDataUrl: inputMode === 'image' ? pickedImageDataUrl || undefined : undefined,
        fileBase64: inputMode === 'file' ? pickedFile?.base64 : undefined,
        fileName: inputMode === 'file' ? pickedFile?.name : undefined,
        sourceTag: sourceTag.trim() || '行事历导入',
        semesterStartDate: /^\d{4}-\d{2}-\d{2}$/.test(semesterStartDate.trim())
          ? semesterStartDate.trim()
          : undefined,
        teacherRoleHint,
      });
      setParsed(res);
      setItems(res.diff.items || []);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '行事历解读失败', 'error');
    } finally {
      setParsing(false);
    }
  };

  const toggleItem = (tempId: string) => {
    triggerSelectionHaptic();
    setItems((prev) =>
      prev.map((it) =>
        it.temp_id === tempId && it.action !== 'skip_duplicate'
          ? { ...it, selected: !it.selected }
          : it,
      ),
    );
  };

  const selectedWritableCount = useMemo(
    () => items.filter((it) => it.selected && it.action !== 'skip_duplicate').length,
    [items],
  );

  const handleCommit = async () => {
    if (!workspaceId || committing) return;
    if (selectedWritableCount === 0) {
      showToast('当前全部为已存在重复项，无需重复写入', 'info');
      handleClose();
      return;
    }
    setCommitting(true);
    try {
      const res = await commitCalendarImport(workspaceId, {
        items,
        autoCreateTasks: autoCreateTasks,
        triggerPreDelivery: triggerPreDelivery,
      });
      triggerSuccessHaptic();
      const parts = [
        res.created > 0 ? `新增 ${res.created} 条` : '',
        res.updated > 0 ? `更新 ${res.updated} 条` : '',
        res.skipped > 0 ? `跳过重复 ${res.skipped} 条` : '',
        res.created_tasks > 0 ? `建交付任务 ${res.created_tasks} 项` : '',
      ].filter(Boolean);
      showToast(parts.join(' · ') || '行事历已合并入日程', 'success');
      onCommitted();
      handleClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '写入日程失败', 'error');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title={parsed ? '行事历去重与合并预览' : '智能导入行事历'}
      onClose={handleClose}>
      {!parsed ? (
        <View style={{ gap: spacing.md }}>
          <SegmentedControl<InputMode>
            value={inputMode}
            onChange={(v) => {
              triggerSelectionHaptic();
              setInputMode(v);
            }}
            options={[
              { value: 'text', label: '粘贴文本' },
              { value: 'image', label: '拍照 / 选图' },
              { value: 'file', label: '文件导入' },
            ]}
          />

          {inputMode === 'text' ? (
            <TextInput
              value={rawText}
              onChangeText={setRawText}
              placeholder="粘贴学校总行事历、教务处修订通知或微信群安排（支持“第8周周三”自动换算公历，自动识别改期与重复）"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
              style={[
                styles.textarea,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                  color: colors.text,
                  fontSize: typography.subheadline.fontSize,
                },
              ]}
            />
          ) : inputMode === 'image' ? (
            <View style={{ gap: spacing.sm }}>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="拍照识图"
                    variant="secondary"
                    onPress={() => void handlePickImage(true)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="相册选图"
                    variant="secondary"
                    onPress={() => void handlePickImage(false)}
                  />
                </View>
              </View>
              {pickedImageName ? (
                <View
                  style={[
                    styles.pickedBox,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <SymbolIcon name="photo" size={16} color={colors.accent} />
                  <Text
                    style={{ color: colors.text, fontSize: typography.footnote.fontSize, flex: 1 }}
                    numberOfLines={1}>
                    已选图片：{pickedImageName}（将用 Qwen 识图提取表格日期）
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: spacing.sm }}>
              <Button
                title={pickedFile ? `重新选择（当前：${pickedFile.name}）` : '选择 Word / Excel / ICS / CSV / TXT'}
                variant="secondary"
                onPress={() => void handlePickFile()}
              />
              <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize }}>
                支持 `.docx`、`.xlsx`、`.ics`、`.csv`、`.txt`；扫描版 PDF 建议截图后用「拍照 / 选图」导入。
              </Text>
            </View>
          )}

          {/* Source Tag */}
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize, fontWeight: '600' }}>
              版本来源标签（用于多次导入时追踪校级/教务处/年级修订）
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {SOURCE_PRESETS.map((preset) => {
                const active = sourceTag === preset;
                return (
                  <Pressable
                    key={preset}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSourceTag(preset);
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : colors.text,
                        fontSize: typography.caption1.fontSize,
                        fontWeight: '600',
                      }}>
                      {preset}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <TextInput
              value={sourceTag}
              onChangeText={setSourceTag}
              placeholder="或自定义来源，如：2026秋教务处第2版"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                  color: colors.text,
                  fontSize: typography.subheadline.fontSize,
                },
              ]}
            />
          </View>

          {/* Optional Semester Start Date */}
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize, fontWeight: '600' }}>
              开学第 1 周周一（可选，用于精确换算“第X周”）
            </Text>
            <TextInput
              value={semesterStartDate}
              onChangeText={setSemesterStartDate}
              placeholder="例如 2026-09-01（留空则由 AI 自动推算）"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                  color: colors.text,
                  fontSize: typography.subheadline.fontSize,
                },
              ]}
            />
          </View>

          <Button
            title={parsing ? 'AI 正在解读与智能查重…' : 'AI 解读并比对现有日程'}
            loading={parsing}
            disabled={parsing}
            onPress={() => void handleParse()}
          />
        </View>
      ) : (
        <View style={{ gap: spacing.md }}>
          {/* Summary Pills */}
          <View style={styles.pillRow}>
            <Pill label={`新增 ${parsed.diff.create_count}`} tone="accent" />
            <Pill label={`更新/改期 ${parsed.diff.update_count}`} tone="warning" />
            <Pill label={`自动去重跳过 ${parsed.diff.skip_count}`} tone="neutral" />
            {parsed.diff.deliverable_count > 0 ? (
              <Pill label={`提前交付 ${parsed.diff.deliverable_count}`} tone="success" />
            ) : null}
          </View>

          <Text style={{ color: colors.textMuted, fontSize: typography.footnote.fontSize, lineHeight: 19 }}>
            {parsed.ai_summary}
          </Text>

          <ScrollView style={{ maxHeight: 330 }} contentContainerStyle={{ gap: 8 }}>
            {items.map((item) => {
              const isSkip = item.action === 'skip_duplicate';
              const isUpdate = item.action === 'update_existing';
              const badgeTone = isSkip ? 'neutral' : isUpdate ? 'warning' : 'accent';
              const badgeLabel = isSkip
                ? '重复跳过'
                : item.change_kind === 'rescheduled'
                  ? `改期 ${item.previous_date?.slice(5) || ''}→${item.candidate.date.slice(5)}`
                  : isUpdate
                    ? '补充更新'
                    : '新增';

              return (
                <Pressable
                  key={item.temp_id}
                  disabled={isSkip}
                  onPress={() => toggleItem(item.temp_id)}
                  style={[
                    styles.diffCard,
                    {
                      backgroundColor: isSkip
                        ? colors.surfaceSoft
                        : item.selected
                          ? colors.surface
                          : colors.surfaceSoft,
                      borderColor: item.selected && !isSkip ? colors.accent : colors.separator,
                      borderRadius: radii.md,
                      opacity: isSkip ? 0.65 : 1,
                    },
                  ]}>
                  <View style={styles.diffHeader}>
                    <SymbolIcon
                      name={
                        isSkip
                          ? 'minus.circle'
                          : item.selected
                            ? 'checkmark.circle.fill'
                            : 'circle'
                      }
                      size={18}
                      color={isSkip ? colors.textDim : item.selected ? colors.accent : colors.textDim}
                    />
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.subheadline.fontSize,
                        fontWeight: '600',
                        flex: 1,
                      }}
                      numberOfLines={2}>
                      {item.candidate.name}
                    </Text>
                    <Pill label={badgeLabel} tone={badgeTone} />
                  </View>

                  <View style={styles.metaRow}>
                    <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize }}>
                      {item.candidate.date}
                      {item.candidate.end_date ? ` 至 ${item.candidate.end_date}` : ''}
                      {item.candidate.location ? ` · ${item.candidate.location}` : ''}
                    </Text>
                    {item.candidate.is_deliverable && !isSkip ? (
                      <Pill
                        label={`提前 ${item.candidate.lead_time_days} 天交付`}
                        tone="success"
                      />
                    ) : null}
                  </View>

                  <Text style={{ color: colors.textMuted, fontSize: typography.caption1.fontSize, lineHeight: 17 }}>
                    {item.reason}
                  </Text>
                  {item.candidate.deliverable_artifact_hint && !isSkip ? (
                    <Text style={{ color: colors.accent, fontSize: typography.caption1.fontSize }} numberOfLines={2}>
                      L4 预产初稿：{item.candidate.deliverable_artifact_hint}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>

          <View
            style={[
              styles.switchBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.md,
              },
            ]}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: typography.footnote.fontSize, fontWeight: '600' }}>
                  交付事项自动建提前任务
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: typography.caption2.fontSize }}>
                  按截止日期自动挂到任务栏，便于倒排推进
                </Text>
              </View>
              <Switch value={autoCreateTasks} onValueChange={setAutoCreateTasks} />
            </View>
            <View style={[styles.switchRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, paddingTop: 8 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: typography.footnote.fontSize, fontWeight: '600' }}>
                  立即触发 L4 后台提前起草 80% 初稿
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: typography.caption2.fontSize }}>
                  已进入提前窗口的事项立刻生成初稿放进产物箱
                </Text>
              </View>
              <Switch value={triggerPreDelivery} onValueChange={setTriggerPreDelivery} />
            </View>
          </View>

          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Button title="返回重选" variant="secondary" onPress={() => setParsed(null)} />
            </View>
            <View style={{ flex: 2 }}>
              <Button
                title={
                  committing
                    ? '正在合并写入…'
                    : selectedWritableCount > 0
                      ? `确认合并入日程（${selectedWritableCount} 项）`
                      : '完成（全部已去重）'
                }
                loading={committing}
                disabled={committing}
                onPress={() => void handleCommit()}
              />
            </View>
          </View>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  textarea: {
    minHeight: 132,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  pickedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  diffCard: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 6,
  },
  diffHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  switchBox: {
    padding: 10,
    gap: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
