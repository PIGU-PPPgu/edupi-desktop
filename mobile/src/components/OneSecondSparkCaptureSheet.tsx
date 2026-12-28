// M145: "1-Second Universal Spark Capture + Assistant Receipt" Sheet
// One zero-friction entry for voice, camera photo, or clipboard paste:
//   - Speak 1 casual sentence (or snap a note/board/slip) -> auto-splits into
//     student observation, points, duty swap, mentor check-in, or task
//   - Commits cleanly with idempotency + offline weak-network outbox fallback
//   - Renders a satisfying "小派已办妥" receipt card with instant copy/next actions

import * as Clipboard from 'expo-clipboard';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import React, { useRef, useState } from 'react';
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
  commitBatchHomeroomIntakeApi,
  parseBatchHomeroomIntakeApi,
  parseBatchIntakePhotoApi,
  transcribeVoiceAsr,
  type BatchIntakeCommitItemResult,
  type BatchIntakeDraftItem,
  type BatchIntakeItemKind,
  type IngestReflexResult,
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

const SPARK_VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    sampleRate: 16000,
  },
  ios: {
    extension: '.m4a',
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 32000,
  },
};

const SPARK_KIND_META: Record<BatchIntakeItemKind, { label: string; icon: string }> = {
  student_event: { label: '观察/评语素材', icon: 'note.text' },
  points: { label: '课堂积分', icon: 'star.circle' },
  duty_substitute: { label: '值日代班', icon: 'sparkles' },
  mentor_checkin: { label: '师徒互助', icon: 'person.2' },
  task: { label: '教学待办', icon: 'checkmark.square' },
};

const QUICK_SPARK_EXAMPLES = [
  '林晨今天主动帮同桌讲懂应用题加2分',
  '明早7点45提醒我收数学单元卷',
  '周婷今天听课有点走神记个观察',
] as const;

export interface OneSecondSparkCaptureSheetProps {
  visible: boolean;
  workspaceId: string | null;
  defaultClassName?: string | null;
  initialPromptText?: string;
  onClose: () => void;
  onCommitted?: () => Promise<void> | void;
  onOpenParentReply?: (prefillText: string) => void;
}

export function OneSecondSparkCaptureSheet({
  visible,
  workspaceId,
  defaultClassName,
  initialPromptText,
  onClose,
  onCommitted,
  onOpenParentReply,
}: OneSecondSparkCaptureSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const recorder = useAudioRecorder(SPARK_VOICE_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 200);
  const voiceBusyRef = useRef(false);

  const [draftText, setDraftText] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [draftItems, setDraftItems] = useState<BatchIntakeDraftItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [unparsed, setUnparsed] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<{
    results: BatchIntakeCommitItemResult[];
    reflexes: IngestReflexResult[];
    offlineQueued?: boolean;
  } | null>(null);

  const text = draftText ?? (initialPromptText?.trim() || '');
  const setText = (next: string) => setDraftText(next);

  const isRecording = recorder.isRecording || recorderState.isRecording;
  const elapsedSec = Math.floor((recorderState.durationMillis || 0) / 1000);

  const resetForm = () => {
    setDraftText('');
    setDraftItems([]);
    setSelectedIds({});
    setUnparsed([]);
    setReceipt(null);
  };

  const handleClose = () => {
    if (isRecording) {
      void recorder.stop().catch(() => {});
    }
    void releaseCallAudioSession().catch(() => {});
    setDraftText(null);
    onClose();
  };

  const runSmartParse = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || !workspaceId) return;
    setParsing(true);
    setReceipt(null);
    try {
      const res = await parseBatchHomeroomIntakeApi(workspaceId, {
        text: clean,
        defaultClassName: defaultClassName || undefined,
        useLlmFallback: true,
      });
      const list = Array.isArray(res.items) ? res.items : [];
      setDraftItems(list);
      const sel: Record<string, boolean> = {};
      for (const it of list) {
        sel[it.id] = true;
      }
      setSelectedIds(sel);
      setUnparsed(Array.isArray(res.unparsed_clauses) ? res.unparsed_clauses : []);
      if (list.length > 0) {
        triggerSuccessHaptic();
      } else {
        showToast('暂时没拆出明确事项，可换句大白话或直接发给对话', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '拆解闪记失败，请重试', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleToggleVoice = async () => {
    if (voiceBusyRef.current || transcribing || parsing || committing) return;
    voiceBusyRef.current = true;
    try {
      if (isRecording) {
        await recorder.stop();
        await releaseCallAudioSession().catch(() => {});
        const uri = recorder.uri;
        if (!uri || !workspaceId) return;
        setTranscribing(true);
        try {
          const b64 = await readRecordingUriAsBase64(uri);
          const asr = await transcribeVoiceAsr(workspaceId, b64);
          const spoken = (asr.transcript || '').trim();
          if (!spoken) {
            showToast('没听清刚才的话，贴近手机再说一遍吧', 'info');
            return;
          }
          const combined = text.trim() ? `${text.trim()}；${spoken}` : spoken;
          setText(combined);
          triggerSuccessHaptic();
          await runSmartParse(combined);
        } finally {
          setTranscribing(false);
        }
        return;
      }

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showToast('请在系统设置中允许 EduPi 使用麦克风', 'warning');
        return;
      }
      await prepareCallAudioSession();
      await recorder.prepareToRecordAsync();
      recorder.record();
      triggerLightHaptic();
    } catch (err) {
      await releaseCallAudioSession().catch(() => {});
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '语音闪记失败，请重试', 'error');
    } finally {
      voiceBusyRef.current = false;
    }
  };

  const handleSnapPhoto = async (fromCamera: boolean) => {
    if (!workspaceId || scanningPhoto || parsing || committing) return;
    triggerLightHaptic();
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showToast('请先允许访问相机', 'warning');
          return;
        }
      }
      const picked = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            base64: true,
            quality: 0.7,
          });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      setScanningPhoto(true);
      setReceipt(null);
      const res = await parseBatchIntakePhotoApi(workspaceId, {
        imageDataUrl: `data:${mime};base64,${asset.base64}`,
        defaultClassName: defaultClassName || undefined,
      });
      const ocr = (res.normalized_text || res.ocr_text || '').trim();
      if (ocr) setText(ocr);
      const list = Array.isArray(res.items) ? res.items : [];
      setDraftItems(list);
      const sel: Record<string, boolean> = {};
      for (const it of list) sel[it.id] = true;
      setSelectedIds(sel);
      setUnparsed(Array.isArray(res.unparsed_clauses) ? res.unparsed_clauses : []);
      triggerSuccessHaptic();
      if (list.length === 0 && ocr) {
        showToast('已提取图中文字，可补充说明后点「智能拆解」', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '图片识别失败', 'error');
    } finally {
      setScanningPhoto(false);
    }
  };

  const handlePasteClipboard = async () => {
    triggerLightHaptic();
    const clip = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!clip) {
      showToast('剪贴板里还没有文字', 'info');
      return;
    }
    setText(clip);
    await runSmartParse(clip);
  };

  const activeItems = draftItems.filter((it) => selectedIds[it.id] !== false);

  const handleCommitAll = async () => {
    if (!workspaceId || activeItems.length === 0 || committing) return;
    setCommitting(true);
    triggerLightHaptic();
    const idemKey = makeOutboxId('spark');
    try {
      const res = await commitBatchHomeroomIntakeApi(workspaceId, {
        items: activeItems,
        idempotencyKey: idemKey,
      });
      setReceipt({
        results: Array.isArray(res.results) ? res.results : [],
        reflexes: Array.isArray(res.reflexes) ? res.reflexes : [],
      });
      setDraftItems([]);
      triggerSuccessHaptic();
      showToast(`小派已办妥 ${activeItems.length} 件事！`, 'success');
      await onCommitted?.();
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `batch_intake:${idemKey}`,
          workspaceId,
          kind: 'batch_intake_commit',
          label: `1秒闪记 · ${activeItems.length} 项待同步`,
          payload: {
            items: activeItems,
            idempotencyKey: idemKey,
          },
        });
        setReceipt({
          results: activeItems.map((it) => ({
            id: it.id,
            kind: it.kind,
            ok: true,
            summary: `已暂存本地：${it.summary}`,
          })),
          reflexes: [],
          offlineQueued: true,
        });
        setDraftItems([]);
        triggerSuccessHaptic();
        showToast('当前弱网，已存进离线队列，恢复信号后自动办妥', 'info');
      } else {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '执行失败，请重试', 'error');
      }
    } finally {
      setCommitting(false);
    }
  };

  const busy = transcribing || scanningPhoto || parsing || committing;

  return (
    <Sheet visible={visible} onClose={handleClose} title="1 秒万能闪记">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 18 }}>
        <Text style={[typography.footnote, { color: colors.textMuted }]}>
          不用找菜单！随口说一句或拍一张，小派自动拆成积分、观察、评语素材、值日和提醒。
        </Text>

        {/* Hero One-Tap Voice + Photo + Paste Controls */}
        <View style={styles.captureHeroRow}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleToggleVoice()}
            style={({ pressed }) => [
              styles.voiceBigBtn,
              {
                backgroundColor: isRecording ? colors.danger : colors.accent,
                borderRadius: radii.lg,
                opacity: busy ? 0.6 : pressed ? 0.88 : 1,
              },
            ]}>
            {transcribing ? (
              <ActivityIndicator size="small" color={colors.accentContrast} />
            ) : (
              <SymbolIcon
                name={isRecording ? 'stop.fill' : 'mic.fill'}
                size={20}
                color={colors.accentContrast}
              />
            )}
            <Text
              style={[
                typography.subheadline,
                { color: colors.accentContrast, fontWeight: '700' },
              ]}>
              {transcribing
                ? '正在识别语音…'
                : isRecording
                  ? `说完点这里停（${elapsedSec}s）`
                  : '点一下直接说'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.quickActionRow}>
          <Pressable
            accessibilityRole="button"
            disabled={busy || isRecording}
            onPress={() => void handleSnapPhoto(true)}
            style={[
              styles.toolPill,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="camera" size={14} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              {scanningPhoto ? '识图中…' : '拍纸条/黑板'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || isRecording}
            onPress={() => void handleSnapPhoto(false)}
            style={[
              styles.toolPill,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="photo" size={14} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              相册选图
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy || isRecording}
            onPress={() => void handlePasteClipboard()}
            style={[
              styles.toolPill,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.md },
            ]}>
            <SymbolIcon name="doc.on.clipboard" size={14} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              粘贴文字
            </Text>
          </Pressable>
        </View>

        {/* Text Box + Quick Examples */}
        <View style={{ gap: 8 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            placeholder="例如：林晨主动帮同桌讲懂应用题加2分，顺便提醒我明早7:45收数学卷子"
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
          {!text.trim() && draftItems.length === 0 && !receipt ? (
            <View style={styles.exampleWrap}>
              {QUICK_SPARK_EXAMPLES.map((ex) => (
                <Pressable
                  key={ex}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setText(ex);
                    void runSmartParse(ex);
                  }}
                  style={[
                    styles.exampleChip,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>试试：{ex}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {text.trim().length > 0 && draftItems.length === 0 && !receipt ? (
            <Button
              title={parsing ? '小派正在拆解…' : '交给小派智能拆解'}
              icon="sparkles"
              variant="primary"
              fullWidth
              loading={parsing}
              disabled={busy}
              onPress={() => void runSmartParse(text)}
            />
          ) : null}
        </View>

        {/* Parsed Action Preview Cards */}
        {draftItems.length > 0 ? (
          <Card variant="elevated" padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  已拆出 {draftItems.length} 件事（点选可开关）
                </Text>
                <Pressable onPress={() => void runSmartParse(text)} disabled={busy}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    重新拆解
                  </Text>
                </Pressable>
              </View>

              {draftItems.map((it) => {
                const checked = selectedIds[it.id] !== false;
                const meta = SPARK_KIND_META[it.kind] || { label: '事项', icon: 'sparkles' };
                return (
                  <Pressable
                    key={it.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedIds((prev) => ({ ...prev, [it.id]: !checked }));
                    }}
                    style={[
                      styles.draftRow,
                      {
                        backgroundColor: checked ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: checked ? colors.accentBorder : colors.border,
                        borderRadius: radii.md,
                        opacity: checked ? 1 : 0.55,
                      },
                    ]}>
                    <SymbolIcon
                      name={checked ? 'checkmark.circle.fill' : 'circle'}
                      size={18}
                      color={checked ? colors.accent : colors.textDim}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Pill label={meta.label} tone={checked ? 'accent' : 'neutral'} size="sm" />
                        {it.class_name ? (
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>
                            {it.class_name}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        {it.summary}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}

              {unparsed.length > 0 ? (
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  未自动归类：{unparsed.join('；')}
                </Text>
              ) : null}

              <Button
                title={committing ? '正在办妥…' : `一键全部办妥（${activeItems.length} 项）`}
                icon="checkmark.circle.fill"
                variant="primary"
                fullWidth
                loading={committing}
                disabled={activeItems.length === 0 || committing}
                onPress={() => void handleCommitAll()}
              />
            </View>
          </Card>
        ) : null}

        {/* Satisfying "小派已办妥" Assistant Receipt Card */}
        {receipt ? (
          <Card variant="elevated" padding="md">
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <SymbolIcon
                    name={receipt.offlineQueued ? 'clock.arrow.circlepath' : 'checkmark.seal.fill'}
                    size={18}
                    color={receipt.offlineQueued ? colors.warning : colors.success}
                  />
                  <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                    {receipt.offlineQueued ? '已安全暂存，联网自动办妥' : '好嘞！小派已帮你办妥'}
                  </Text>
                </View>
                <Pill
                  label={`${receipt.results.filter((r) => r.ok).length}/${receipt.results.length}`}
                  tone={receipt.offlineQueued ? 'warning' : 'success'}
                  size="sm"
                />
              </View>

              <View style={{ gap: 6 }}>
                {receipt.results.map((r) => (
                  <View
                    key={r.id}
                    style={[
                      styles.receiptLine,
                      { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                    ]}>
                    <SymbolIcon
                      name={r.ok ? 'checkmark.circle.fill' : 'exclamationmark.circle'}
                      size={14}
                      color={r.ok ? colors.success : colors.danger}
                    />
                    <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                      {r.summary || r.error || '已完成'}
                    </Text>
                  </View>
                ))}
              </View>

              {receipt.reflexes.length > 0 ? (
                <View style={{ gap: 6 }}>
                  {receipt.reflexes.slice(0, 2).map((rf, idx) => {
                    const draftText = rf.parent_drafts?.[0]?.body || rf.talking_points?.[0] || '';
                    return (
                      <View
                        key={`${rf.dedupe_key || rf.source}-${idx}`}
                        style={[
                          styles.reflexBox,
                          {
                            backgroundColor: colors.accentSoft,
                            borderColor: colors.accentBorder,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          顺手提醒：{rf.headline}
                        </Text>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {rf.summary}
                        </Text>
                        {draftText ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              void copyTextToClipboard(draftText).then(() => {
                                triggerSuccessHaptic();
                                showToast('已复制顺手起好的沟通草稿', 'success');
                              });
                            }}
                            style={{ alignSelf: 'flex-start', paddingTop: 2 }}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: colors.accent, fontWeight: '700' },
                              ]}>
                              一键复制顺手草稿
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}

              <View style={styles.quickActionRow}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="再记一条"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    onPress={resetForm}
                  />
                </View>
                {onOpenParentReply && text.trim() ? (
                  <View style={{ flex: 1 }}>
                    <Button
                      title="顺手回家长"
                      variant="secondary"
                      size="sm"
                      fullWidth
                      onPress={() => {
                        const pre = text.trim();
                        handleClose();
                        onOpenParentReply(pre);
                      }}
                    />
                  </View>
                ) : null}
              </View>
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  captureHeroRow: {
    flexDirection: 'row',
    gap: 10,
  },
  voiceBigBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    paddingHorizontal: 16,
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inputBox: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 15,
    lineHeight: 21,
  },
  exampleWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  exampleChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  receiptLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  reflexBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
});
