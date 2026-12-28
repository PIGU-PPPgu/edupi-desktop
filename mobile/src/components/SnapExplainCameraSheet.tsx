// M147: "1-Second Hallway/Classroom Snap-to-Spoken-Explain" Sheet
// Point iPhone at a student's messy solution or tricky exercise ->
//   1. Calls `gradePhotoToGraphApi` to pinpoint exact error patterns & auto-log to graph
//   2. Transforms diagnosis into a 3-step student-friendly plain-Chinese spoken script
//   3. 1-tap generates a twin variant practice sheet (PDF/Word, offline-queue safe)
//   4. 1-tap copy or open in full QuickSnap uploader if needed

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
  gradePhotoToGraphApi,
  type GradePhotoToGraphResponse,
  type MobileStudent,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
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
import { buildSnapSpokenExplainGuide } from '@/utils/snapExplainLogic';

export interface SnapExplainCameraSheetProps {
  visible: boolean;
  workspaceId: string | null;
  className?: string | null;
  students?: readonly MobileStudent[];
  onClose: () => void;
  onOpenFullUpload?: () => void;
}

export function SnapExplainCameraSheet({
  visible,
  workspaceId,
  className,
  students = [],
  onClose,
  onOpenFullUpload,
}: SnapExplainCameraSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [note, setNote] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<GradePhotoToGraphResponse | null>(null);
  const [variantFormat, setVariantFormat] = useState<'latex_pdf' | 'word_docx'>('latex_pdf');
  const [generatingVariant, setGeneratingVariant] = useState(false);

  const selectedStudent = useMemo(
    () => students.find((s) => s.student_id === selectedStudentId) ?? null,
    [selectedStudentId, students],
  );

  const guide = useMemo(() => {
    if (!result?.diagnosis) return null;
    return buildSnapSpokenExplainGuide(result.diagnosis, {
      studentName: result.matched_student?.name || selectedStudent?.name || null,
      className: result.matched_student?.class_name || className || null,
    });
  }, [className, result, selectedStudent?.name]);

  const handleCapture = async (fromCamera: boolean) => {
    if (!workspaceId || analyzing) return;
    triggerLightHaptic();
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showToast('请先允许 EduPi 使用相机', 'warning');
          return;
        }
      }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.72 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            base64: true,
            quality: 0.72,
          });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      setAnalyzing(true);
      const res = await gradePhotoToGraphApi(workspaceId, {
        imageBase64: asset.base64 ?? undefined,
        mimeType: mime,
        studentId: selectedStudent?.student_id || null,
        studentName: selectedStudent?.name || null,
        className: className || selectedStudent?.class_name || null,
        note: note.trim() || '请用初中生听得懂的大白话定位错因并给出讲评要点',
      });
      setResult(res);
      triggerSuccessHaptic();
      showToast('已定位错因并生成 3 步口语讲法', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '拍题诊断失败，请重试', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerateTwinVariant = async () => {
    if (!workspaceId || !guide || generatingVariant) return;
    setGeneratingVariant(true);
    triggerLightHaptic();
    try {
      const job = await triggerHeadlessJob({
        workspaceId,
        jobKind: 'variant_practice',
        title: guide.variantJobTitle,
        prompt: guide.variantJobPrompt,
        className: className || undefined,
        subject: result?.diagnosis?.subject || undefined,
        format: variantFormat,
      });
      triggerSuccessHaptic();
      showToast(
        job.offlineQueued
          ? '当前弱网，同型变式题已入待发队列，联网后自动生成'
          : '已在后台生成 3 题同型变式热身卷，顶部横幅可直接预览打印',
        job.offlineQueued ? 'info' : 'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '发起同型变式生成失败', 'error');
    } finally {
      setGeneratingVariant(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="1 秒拍题大白话讲评">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 20 }}>
        <Text style={[typography.footnote, { color: colors.textMuted }]}>
          走廊答疑或课上看到典型错解，拍一张立刻出「3 步学生听得懂的大白话讲法」，还能一键塞进下节课热身变式题。
        </Text>

        {/* Hero Camera + Album Row */}
        <View style={styles.rowGap}>
          <Pressable
            accessibilityRole="button"
            disabled={analyzing}
            onPress={() => void handleCapture(true)}
            style={({ pressed }) => [
              styles.heroCameraBtn,
              {
                backgroundColor: colors.accent,
                borderRadius: radii.lg,
                opacity: analyzing ? 0.6 : pressed ? 0.88 : 1,
              },
            ]}>
            {analyzing ? (
              <ActivityIndicator size="small" color={colors.accentContrast} />
            ) : (
              <SymbolIcon name="camera.fill" size={18} color={colors.accentContrast} />
            )}
            <Text style={[typography.subheadline, { color: colors.accentContrast, fontWeight: '700' }]}>
              {analyzing ? '正在圈错因出讲法…' : '立即拍题讲评'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={analyzing}
            onPress={() => void handleCapture(false)}
            style={[
              styles.albumBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.lg,
              },
            ]}>
            <SymbolIcon name="photo" size={16} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>相册</Text>
          </Pressable>
        </View>

        {/* Optional student chip selector + brief hint */}
        {students.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setSelectedStudentId(null);
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: !selectedStudentId ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: !selectedStudentId ? colors.accent : colors.border,
                  borderRadius: radii.pill,
                },
              ]}>
              <Text
                style={[
                  typography.caption2,
                  { color: !selectedStudentId ? colors.accent : colors.textMuted, fontWeight: '600' },
                ]}>
                通用讲评
              </Text>
            </Pressable>
            {students.slice(0, 12).map((s) => {
              const active = selectedStudentId === s.student_id;
              return (
                <Pressable
                  key={s.student_id}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelectedStudentId(active ? null : s.student_id);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accent : colors.surfaceSoft,
                      borderColor: active ? colors.accent : colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: active ? colors.accentContrast : colors.text, fontWeight: '500' },
                    ]}>
                    {s.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="可选补充：如「重点讲清第(2)问辅助线怎么想到的」"
          placeholderTextColor={colors.textDim}
          style={[
            styles.noteInput,
            {
              color: colors.text,
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}
        />

        {/* Result: 3-Step Plain-Chinese Spoken Guide + Pinpoint Errors + Twin Variant */}
        {guide && result ? (
          <Card variant="elevated" padding="md">
            <View style={{ gap: 12 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                    {guide.headline}
                  </Text>
                  {result.matched_student ? (
                    <Text style={[typography.caption2, { color: colors.success }]}>
                      已自动记入 {result.matched_student.name} 错题图谱（+{result.inserted_events} 条记录）
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    void copyTextToClipboard(guide.copyPlainText).then(() => {
                      triggerSuccessHaptic();
                      showToast('已复制 3 步口语讲评要点', 'success');
                    });
                  }}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                    复制讲法
                  </Text>
                </Pressable>
              </View>

              {/* Pinpointed Error Tags */}
              <View style={styles.tagWrap}>
                {guide.errorTags.map((errTag) => (
                  <Pill key={errTag} label={`错因：${errTag}`} tone="danger" size="sm" />
                ))}
              </View>

              {/* 3-Step Spoken Script */}
              <View style={{ gap: 8 }}>
                {guide.spokenSteps.map((s) => (
                  <View
                    key={s.step}
                    style={[
                      styles.stepBox,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                      {s.badge}
                    </Text>
                    <Text style={[typography.footnote, { color: colors.text, lineHeight: 20 }]}>
                      {s.spokenLine}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Twin Variant Format Toggle + 1-Tap Headless Generation */}
              <View style={{ gap: 8, paddingTop: 2 }}>
                <View style={styles.rowGap}>
                  {(
                    [
                      { id: 'latex_pdf', label: '印刷版 PDF' },
                      { id: 'word_docx', label: '可编辑 Word' },
                    ] as const
                  ).map((fmt) => {
                    const active = variantFormat === fmt.id;
                    return (
                      <Pressable
                        key={fmt.id}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerSelectionHaptic();
                          setVariantFormat(fmt.id);
                        }}
                        style={[
                          styles.fmtPill,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                            borderColor: active ? colors.accent : colors.border,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: active ? colors.accent : colors.text, fontWeight: '600' },
                          ]}>
                          {fmt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Button
                  title={generatingVariant ? '正在后台生成变式卷…' : '一键出 3 题同型变式（塞明天热身）'}
                  icon="sparkles"
                  variant="primary"
                  fullWidth
                  loading={generatingVariant}
                  disabled={generatingVariant}
                  onPress={() => void handleGenerateTwinVariant()}
                />
              </View>
            </View>
          </Card>
        ) : null}

        {onOpenFullUpload ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onOpenFullUpload();
            }}
            style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              需要上传板书 / 课件 / 成绩表文件？打开全能上传 →
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  rowGap: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroCameraBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    paddingHorizontal: 14,
  },
  albumBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 15,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noteInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  fmtPill: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
