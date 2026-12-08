import {
  AudioQuality,
  IOSOutputFormat,
  type RecordingOptions,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useRef, useState } from 'react';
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
  type BatchIntakeCommitItemResult,
  type BatchIntakeDraftItem,
  type BatchIntakeItemKind,
  commitBatchHomeroomIntakeApi,
  type IngestReflexResult,
  parseBatchHomeroomIntakeApi,
  parseBatchIntakePhotoApi,
  transcribeVoiceAsr,
} from '@/api';
import { ReflexSuggestionCard } from '@/components/ReflexSuggestionCard';
import { useTheme } from '@/theme';
import {
  Button,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  prepareCallAudioSession,
  readRecordingUriAsBase64,
  releaseCallAudioSession,
} from '@/utils/audioPlayback';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
  makeOutboxId,
} from '@/utils/offlineOutbox';

const PCM16_INTAKE_OPTIONS: RecordingOptions = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 256000,
  isMeteringEnabled: false,
  android: {
    outputFormat: 'default',
    audioEncoder: 'default',
  },
  ios: {
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/wav',
  },
};

const KIND_META: Record<BatchIntakeItemKind, { label: string; icon: string }> = {
  student_event: { label: '观察', icon: 'note.text' },
  points: { label: '积分', icon: 'star.circle' },
  duty_substitute: { label: '值日', icon: 'sparkles' },
  mentor_checkin: { label: '师徒', icon: 'person.2' },
  task: { label: '待办', icon: 'checkmark.square' },
};

interface QuickBatchIntakeSheetProps {
  visible: boolean;
  workspaceId: string | null;
  defaultClassName?: string | null;
  onClose: () => void;
  onCommitted?: () => Promise<void> | void;
}

export function QuickBatchIntakeSheet({
  visible,
  workspaceId,
  defaultClassName,
  onClose,
  onCommitted,
}: QuickBatchIntakeSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const recorder = useAudioRecorder(PCM16_INTAKE_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 200);
  const busyVoiceRef = useRef(false);

  const [inputText, setInputText] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [items, setItems] = useState<BatchIntakeDraftItem[]>([]);
  const [unparsed, setUnparsed] = useState<string[]>([]);
  const [availableClasses, setAvailableClasses] = useState<string[]>([]);
  const [batchIdemKey, setBatchIdemKey] = useState<string>('');
  const [commitResults, setCommitResults] = useState<BatchIntakeCommitItemResult[] | null>(null);
  const [reflexes, setReflexes] = useState<IngestReflexResult[]>([]);
  const [dismissedReflexKeys, setDismissedReflexKeys] = useState<string[]>([]);

  const isRecording = recorder.isRecording || recorderState.isRecording;

  const resetAll = useCallback(() => {
    setInputText('');
    setItems([]);
    setUnparsed([]);
    setBatchIdemKey('');
    setCommitResults(null);
    setReflexes([]);
    setDismissedReflexKeys([]);
  }, []);

  const handleClose = useCallback(() => {
    if (isRecording) {
      void recorder.stop().catch(() => {});
      void releaseCallAudioSession().catch(() => {});
    }
    onClose();
  }, [isRecording, onClose, recorder]);

  const handleToggleVoice = async () => {
    if (!workspaceId || busyVoiceRef.current || transcribing) return;
    busyVoiceRef.current = true;
    try {
      if (isRecording) {
        triggerLightHaptic();
        await recorder.stop();
        const uri = recorder.uri;
        void releaseCallAudioSession().catch(() => {});
        if (!uri) {
          showToast('未获取到录音文件，请重试', 'warning');
          return;
        }
        setTranscribing(true);
        try {
          const b64 = await readRecordingUriAsBase64(uri);
          const asr = await transcribeVoiceAsr(workspaceId, b64);
          const spoken = (asr.transcript || '').trim();
          if (!spoken) {
            showToast('没听清刚才的话，请贴近麦克风重试或直接打字', 'info');
            return;
          }
          setInputText((prev) => (prev.trim() ? `${prev.trim()}，${spoken}` : spoken));
          setCommitResults(null);
          triggerSuccessHaptic();
        } catch (err) {
          triggerErrorHaptic();
          showToast(
            err instanceof Error ? err.message : '语音识别失败，可直接打字输入',
            'error',
          );
        } finally {
          setTranscribing(false);
        }
        return;
      }

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showToast('需要麦克风权限才能语音录入，可直接打字输入', 'warning');
        return;
      }
      await prepareCallAudioSession();
      await recorder.prepareToRecordAsync();
      recorder.record();
      triggerLightHaptic();
    } catch {
      void releaseCallAudioSession().catch(() => {});
      triggerErrorHaptic();
      showToast('启动录音失败，请直接打字输入', 'error');
    } finally {
      busyVoiceRef.current = false;
    }
  };

  const handleParse = async (useLlmFallback = false) => {
    const clean = inputText.trim();
    if (!workspaceId || !clean || parsing) return;
    triggerLightHaptic();
    setParsing(true);
    setCommitResults(null);
    setReflexes([]);
    setDismissedReflexKeys([]);
    try {
      const res = await parseBatchHomeroomIntakeApi(workspaceId, {
        text: clean,
        defaultClassName,
        useLlmFallback,
      });
      setItems(res.items ?? []);
      setUnparsed(res.unparsed_clauses ?? []);
      setAvailableClasses(res.available_classes ?? []);
      setBatchIdemKey(`m82_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`);
      if ((res.items ?? []).length === 0) {
        showToast(
          useLlmFallback ? '未拆出可写入的班务事项' : '未自动识别到事项，可点「智能补全」或补充姓名/截止时间',
          'info',
        );
      } else {
        triggerSuccessHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '拆解失败，请稍后重试', 'error');
    } finally {
      setParsing(false);
    }
  };

  const toggleSelectItem = (id: string) => {
    triggerSelectionHaptic();
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it)),
    );
  };

  const adjustPointsDelta = (id: string, step: number) => {
    triggerSelectionHaptic();
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id || it.kind !== 'points') return it;
        let next = (it.points_delta ?? 0) + step;
        if (next === 0) next = step > 0 ? 1 : -1;
        next = Math.max(-50, Math.min(50, next));
        const sign = next > 0 ? `+${next}` : String(next);
        const labelTarget =
          it.points_scope === 'group'
            ? it.points_target || '小组'
            : (it.student_names || []).join('、') || it.points_target || '';
        return {
          ...it,
          points_delta: next,
          title: `${it.points_scope === 'group' ? '小组积分' : '积分'} ${sign} · ${labelTarget}`,
          summary: `${sign} 分 · ${it.points_reason || ''}`,
        };
      }),
    );
  };

  const pickAmbiguousStudent = (
    itemId: string,
    studentName: string,
    candidate: { student_id: string; name: string; class_name: string },
  ) => {
    triggerSelectionHaptic();
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const remainingAmb = (it.ambiguous_students ?? []).filter((a) => a.name !== studentName);
        const nextIds = Array.from(new Set([...(it.student_ids ?? []), candidate.student_id]));
        const nextWarnings = (it.warnings ?? []).filter((w) => !w.includes(studentName));
        return {
          ...it,
          class_name: candidate.class_name,
          student_ids: nextIds,
          ambiguous_students: remainingAmb.length > 0 ? remainingAmb : undefined,
          needs_disambiguation: remainingAmb.length > 0,
          warnings: nextWarnings.length > 0 ? nextWarnings : undefined,
        };
      }),
    );
  };

  const pickItemClass = (itemId: string, cls: string) => {
    triggerSelectionHaptic();
    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId
          ? {
              ...it,
              class_name: cls,
              warnings: (it.warnings ?? []).filter((w) => !w.includes('未识别到班级')),
            }
          : it,
      ),
    );
  };

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    if (!workspaceId || scanningPhoto || transcribing || parsing) return;
    triggerLightHaptic();
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(source === 'camera' ? '请先开启相机权限' : '请先开启相册权限', 'warning');
        return;
      }
      const picked =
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
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType && /^image\/(?:jpeg|jpg|png|webp)$/i.test(asset.mimeType)
        ? asset.mimeType
        : 'image/jpeg';
      const dataUrl = `data:${mime};base64,${asset.base64}`;
      setScanningPhoto(true);
      setCommitResults(null);
      setReflexes([]);
      const res = await parseBatchIntakePhotoApi(workspaceId, {
        imageDataUrl: dataUrl,
        defaultClassName,
      });
      const textOut = (res.normalized_text || res.ocr_text || '').trim();
      if (textOut) setInputText(textOut);
      setItems(res.items ?? []);
      setUnparsed(res.unparsed_clauses ?? []);
      setAvailableClasses(res.available_classes ?? []);
      setBatchIdemKey(`bi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
      if ((res.items ?? []).length > 0) {
        triggerSuccessHaptic();
        showToast(`已从图片识别并拆出 ${res.items.length} 条记录，请核对后写入`, 'success');
      } else {
        showToast('已提取图片文字，可微调后点拆解预览', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '图片识别失败，请重试', 'error');
    } finally {
      setScanningPhoto(false);
    }
  };

  const selectedItems = items.filter((it) => it.selected);
  const unresolvedCount = selectedItems.filter((it) => it.needs_disambiguation).length;

  const handleCommit = async () => {
    if (!workspaceId || committing || selectedItems.length === 0) return;
    if (unresolvedCount > 0) {
      triggerErrorHaptic();
      showToast(`还有 ${unresolvedCount} 项存在跨班同名，请先选择班级`, 'warning');
      return;
    }
    triggerLightHaptic();
    setCommitting(true);
    const idemKey = batchIdemKey || makeOutboxId('bi');
    try {
      const res = await commitBatchHomeroomIntakeApi(workspaceId, {
        items,
        idempotencyKey: idemKey,
      });
      setCommitResults(res.results ?? []);
      setReflexes(res.reflexes ?? []);
      setDismissedReflexKeys([]);
      if (res.failed_count > 0) {
        showToast(`已写入 ${res.committed_count} 项，${res.failed_count} 项未写入`, 'warning');
      } else {
        triggerSuccessHaptic();
        showToast(`已写入 ${res.committed_count} 项班务记录`, 'success');
      }
      await onCommitted?.();
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `batch:${idemKey}`,
          workspaceId,
          kind: 'batch_intake_commit',
          label: `批量班务（${selectedItems.length} 项）`,
          payload: {
            items,
            idempotencyKey: idemKey,
          },
        });
        triggerSuccessHaptic();
        showToast('网络不稳定，已暂存本地，联网后自动补传', 'info');
        resetAll();
      } else {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '写入失败，请重试', 'error');
      }
    } finally {
      setCommitting(false);
    }
  };

  const visibleReflexes = reflexes.filter(
    (r) => r.level !== 'quiet' && !dismissedReflexKeys.includes(r.dedupe_key || r.headline),
  );
  const hasLongUnparsed = unparsed.some((c) => c.length >= 6);
  const recordSec = Math.max(0, Math.floor((recorderState.durationMillis ?? 0) / 1000));

  return (
    <Sheet visible={visible} onClose={handleClose} title="一句话记多件事">
      <ScrollView
        style={{ maxHeight: 540 }}
        contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.sm }}
        keyboardShouldPersistTaps="handled">
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: isRecording ? colors.accent : colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <TextInput
            multiline
            value={inputText}
            onChangeText={(val) => {
              setInputText(val);
              if (commitResults) setCommitResults(null);
            }}
            placeholder="例：703 张三李四上课讲话各扣 1 分，王五请假明天值日换赵六顶上，教务处让周五前交安全承诺书"
            placeholderTextColor={colors.textDim}
            style={[typography.footnote, styles.textInput, { color: colors.text }]}
          />
          <View style={styles.inputFooter}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRecording ? '停止录音' : '语音录入'}
                disabled={transcribing || scanningPhoto}
                onPress={() => void handleToggleVoice()}
                style={[
                  styles.voiceBtn,
                  {
                    backgroundColor: isRecording ? colors.accent : colors.surface,
                    borderColor: isRecording ? colors.accent : colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                {transcribing ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <SymbolIcon
                    name={isRecording ? 'stop.fill' : 'mic.fill'}
                    size={12}
                    color={isRecording ? colors.accentContrast : colors.accent}
                  />
                )}
                <Text
                  style={[
                    typography.caption2,
                    {
                      color: isRecording ? colors.accentContrast : colors.text,
                      fontWeight: '600',
                    },
                  ]}>
                  {transcribing ? '转写中…' : isRecording ? `停止 ${recordSec}s` : '语音说'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="拍照识别"
                disabled={scanningPhoto || transcribing || isRecording}
                onPress={() => void handlePickPhoto('camera')}
                style={[
                  styles.voiceBtn,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                {scanningPhoto ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <SymbolIcon name="camera.fill" size={12} color={colors.accent} />
                )}
                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                  {scanningPhoto ? '识图中…' : '拍照'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="选图识别"
                disabled={scanningPhoto || transcribing || isRecording}
                onPress={() => void handlePickPhoto('library')}
                style={[
                  styles.voiceBtn,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <SymbolIcon name="photo.on.rectangle" size={12} color={colors.accent} />
                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                  相册
                </Text>
              </Pressable>
            </View>
            {inputText.trim().length > 0 ? (
              <Pressable accessibilityRole="button" hitSlop={8} onPress={resetAll}>
                <Text style={[typography.caption2, { color: colors.textDim }]}>清空</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.actionBar}>
          <View style={{ flex: 1 }}>
            <Button
              title={parsing ? '拆解中…' : items.length > 0 ? '重新拆解' : '拆解预览'}
              variant={items.length > 0 && !commitResults ? 'secondary' : 'primary'}
              size="md"
              fullWidth
              disabled={!inputText.trim() || parsing || isRecording || transcribing}
              onPress={() => void handleParse(false)}
            />
          </View>
          {hasLongUnparsed && !commitResults ? (
            <Button
              title="智能补全"
              variant="secondary"
              size="md"
              disabled={parsing}
              onPress={() => void handleParse(true)}
            />
          ) : null}
        </View>

        {/* Commit receipt + M80 Reflex cards */}
        {commitResults ? (
          <View style={{ gap: spacing.sm }}>
            <View
              style={[
                styles.receiptBox,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              {commitResults
                .filter((r) => !r.skipped)
                .map((r) => (
                  <View key={r.id} style={styles.receiptRow}>
                    <SymbolIcon
                      name={r.ok ? 'checkmark.circle.fill' : 'exclamationmark.circle'}
                      size={14}
                      color={r.ok ? colors.success : colors.danger}
                    />
                    <Text
                      style={[
                        typography.caption1,
                        { color: r.ok ? colors.text : colors.danger, flex: 1 },
                      ]}>
                      {r.ok ? r.summary : `${r.summary}：${r.error || '未写入'}`}
                    </Text>
                  </View>
                ))}
            </View>

            {workspaceId && visibleReflexes.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                {visibleReflexes.map((rfx) => {
                  const key = rfx.dedupe_key || rfx.headline;
                  return (
                    <ReflexSuggestionCard
                      key={key}
                      workspaceId={workspaceId}
                      reflex={rfx}
                      onDismiss={() => setDismissedReflexKeys((prev) => [...prev, key])}
                      onActionExecuted={() => {
                        void onCommitted?.();
                      }}
                    />
                  );
                })}
              </View>
            ) : null}

            <Button
              title="继续记一条"
              variant="secondary"
              size="sm"
              fullWidth
              onPress={resetAll}
            />
          </View>
        ) : null}

        {/* Parsed preview cards */}
        {!commitResults && items.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              已拆出 {items.length} 项（取消勾选即可跳过）
            </Text>
            {items.map((it) => {
              const meta = KIND_META[it.kind] ?? KIND_META.task;
              return (
                <View
                  key={it.id}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: it.needs_disambiguation ? colors.accent : colors.border,
                      borderRadius: radii.md,
                      opacity: it.selected ? 1 : 0.5,
                    },
                  ]}>
                  <View style={styles.itemHead}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: it.selected }}
                      onPress={() => toggleSelectItem(it.id)}
                      style={styles.itemCheckRow}>
                      <SymbolIcon
                        name={it.selected ? 'checkmark.circle.fill' : 'circle'}
                        size={17}
                        color={it.selected ? colors.accent : colors.textDim}
                      />
                      <Pill label={meta.label} tone={it.selected ? 'accent' : 'neutral'} />
                      {it.class_name ? <Pill label={it.class_name} tone="neutral" /> : null}
                    </Pressable>

                    {it.kind === 'points' && typeof it.points_delta === 'number' ? (
                      <View style={styles.deltaStepper}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="减 1 分"
                          hitSlop={6}
                          onPress={() => adjustPointsDelta(it.id, -1)}
                          style={[styles.stepBtn, { borderColor: colors.border, borderRadius: 6 }]}>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                            −
                          </Text>
                        </Pressable>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: it.points_delta > 0 ? colors.success : colors.danger,
                              fontWeight: '700',
                              minWidth: 28,
                              textAlign: 'center',
                              fontVariant: ['tabular-nums'],
                            },
                          ]}>
                          {it.points_delta > 0 ? `+${it.points_delta}` : it.points_delta}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="加 1 分"
                          hitSlop={6}
                          onPress={() => adjustPointsDelta(it.id, 1)}
                          style={[styles.stepBtn, { borderColor: colors.border, borderRadius: 6 }]}>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                            +
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>

                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                    {it.title}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>
                    {it.summary}
                  </Text>

                  {/* Cross-class same-name disambiguation */}
                  {(it.ambiguous_students ?? []).map((amb) => (
                    <View key={amb.name} style={styles.ambBox}>
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                        请选择「{amb.name}」所在班级：
                      </Text>
                      <View style={styles.chipRow}>
                        {amb.candidates.map((cand) => (
                          <Pressable
                            key={cand.student_id}
                            accessibilityRole="button"
                            onPress={() => pickAmbiguousStudent(it.id, amb.name, cand)}
                            style={[
                              styles.pickChip,
                              {
                                backgroundColor: colors.surface,
                                borderColor: colors.accentBorder,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                              {cand.class_name}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ))}

                  {/* Missing class picker for points */}
                  {it.kind === 'points' && !it.class_name && availableClasses.length > 0 ? (
                    <View style={styles.chipRow}>
                      {availableClasses.slice(0, 6).map((cls) => (
                        <Pressable
                          key={cls}
                          accessibilityRole="button"
                          onPress={() => pickItemClass(it.id, cls)}
                          style={[
                            styles.pickChip,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              borderRadius: radii.pill,
                            },
                          ]}>
                          <Text style={[typography.caption2, { color: colors.text }]}>{cls}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {(it.warnings ?? []).map((w) => (
                    <Text key={w} style={[typography.caption2, { color: colors.accent }]}>
                      {w}
                    </Text>
                  ))}

                  {it.group_notice_draft ? (
                    <View
                      style={[
                        styles.draftBox,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        {it.group_notice_draft}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          void copyTextToClipboard(it.group_notice_draft!).then((ok) => {
                            if (ok) {
                              triggerSuccessHaptic();
                              showToast('已复制群通知草稿（仅复制，不会自动发送）', 'success');
                            }
                          });
                        }}
                        style={{ alignSelf: 'flex-end', marginTop: 4 }}>
                        <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                          复制草稿（不自动发送）
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}

            <Button
              title={
                committing
                  ? '写入中…'
                  : unresolvedCount > 0
                    ? `请先确认 ${unresolvedCount} 处同名班级`
                    : `确认写入（${selectedItems.length} 项）`
              }
              variant="primary"
              size="md"
              fullWidth
              disabled={committing || selectedItems.length === 0}
              onPress={() => void handleCommit()}
            />
          </View>
        ) : null}

        {!commitResults && unparsed.length > 0 ? (
          <View style={{ gap: 2, paddingTop: 2 }}>
            <Text style={[typography.caption2, { color: colors.textDim }]}>
              未识别片段：{unparsed.join('；')}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inputWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  textInput: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  inputFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemCard: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 5,
  },
  itemHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  deltaStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepBtn: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  ambBox: {
    gap: 4,
    paddingTop: 2,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pickChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  draftBox: {
    padding: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  receiptBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
