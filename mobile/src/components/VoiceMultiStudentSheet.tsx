// M95 (#6): 30-Second Spoken Multi-Student Dispatcher Sheet
// Reuses EduPi Cloud ASR (useAudioRecorder + transcribeVoiceAsr) and splits one spoken note
// into teacher-confirmable cards across Student Graph, Points, Mentor Check-in, and Parent Notes.

import { useQueryClient } from '@tanstack/react-query';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { File as ExpoFile } from 'expo-file-system';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  commitMultiStudentVoiceApi,
  parseMultiStudentVoiceApi,
  transcribeVoiceAsr,
  type VoiceActionCard,
} from '@/api';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import { prepareCallAudioSession, releaseCallAudioSession } from '@/utils/audioPlayback';
import { isLikelyNetworkErrorMessage } from '@/utils/offlineOutboxLogic';
import {
  deleteOfflineVoiceDraftById,
  loadOfflineVoiceDrafts,
  saveOfflineAudioVoiceDraft,
  saveOfflineTextVoiceDraft,
  type OfflineVoiceDraftItem,
} from '@/utils/offlineVoiceDrafts';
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

const VOICE_RECORDER_OPTIONS: RecordingOptions = {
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

export interface VoiceMultiStudentSheetProps {
  visible: boolean;
  onClose: () => void;
  defaultClassName?: string;
}

export function VoiceMultiStudentSheet({
  visible,
  onClose,
  defaultClassName,
}: VoiceMultiStudentSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  const recorder = useAudioRecorder(VOICE_RECORDER_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 250);

  const [transcript, setTranscript] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [cards, setCards] = useState<VoiceActionCard[]>([]);
  const [unmatchedClauses, setUnmatchedClauses] = useState<string[]>([]);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineVoiceDraftItem[]>([]);
  const [retryingDraftId, setRetryingDraftId] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !workspaceId) return;
    let active = true;
    void loadOfflineVoiceDrafts(workspaceId).then((list) => {
      if (active) setOfflineDrafts(list);
    });
    return () => {
      active = false;
    };
  }, [visible, workspaceId]);

  const isRecording = recorder.isRecording || recorderState.isRecording;
  const elapsedSec = Math.floor((recorderState.durationMillis || 0) / 1000);

  const handleClose = () => {
    if (isRecording) {
      void recorder.stop().catch(() => {});
    }
    void releaseCallAudioSession().catch(() => {});
    onClose();
  };

  const handleToggleRecord = async () => {
    if (transcribing || parsing || committing) return;
    try {
      if (isRecording) {
        await recorder.stop();
        await releaseCallAudioSession().catch(() => {});
        const uri = recorder.uri;
        if (!uri || !workspaceId) return;
        setTranscribing(true);
        try {
          const b64 = await new ExpoFile(uri).base64();
          const asr = await transcribeVoiceAsr(workspaceId, b64);
          const spoken = (asr.transcript || '').trim();
          if (!spoken) {
            showToast('未识别到清晰语音，可贴近麦克风重试或直接输入文字', 'info');
            return;
          }
          const combined = transcript.trim() ? `${transcript.trim()}；${spoken}` : spoken;
          setTranscript(combined);
          triggerSuccessHaptic();
          await runParse(combined);
        } catch (asrErr) {
          const msg = asrErr instanceof Error ? asrErr.message : String(asrErr || '网络异常');
          if (isLikelyNetworkErrorMessage(msg)) {
            const nextDrafts = await saveOfflineAudioVoiceDraft({
              workspaceId,
              sourceUri: uri,
              existingText: transcript,
              className: defaultClassName,
              lastError: msg,
            });
            setOfflineDrafts(nextDrafts);
            triggerLightHaptic();
            showToast('当前无网，这段语音已安全存入离线草稿箱，恢复信号后可一键转写拆解', 'info');
            return;
          }
          throw asrErr;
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
      showToast(err instanceof Error ? err.message : '录音或转写失败，请重试', 'error');
    }
  };

  const runParse = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || !workspaceId) {
      showToast('请先语音连说或输入观察内容', 'warning');
      return;
    }
    setParsing(true);
    try {
      const res = await parseMultiStudentVoiceApi(workspaceId, {
        text: clean,
        className: defaultClassName,
      });
      setCards(res.cards);
      setUnmatchedClauses(res.unmatched_clauses);
      triggerSuccessHaptic();
      if (res.cards.length === 0) {
        showToast('暂未匹配到班级名册里的学生姓名，请核对姓名后重试', 'info');
      } else {
        showToast(`已拆出 ${res.cards.length} 张待确认卡片，核对后一键保存`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '拆解口述内容失败';
      if (isLikelyNetworkErrorMessage(msg)) {
        const nextDrafts = await saveOfflineTextVoiceDraft({
          workspaceId,
          text: clean,
          className: defaultClassName,
          lastError: msg,
        });
        setOfflineDrafts(nextDrafts);
        triggerLightHaptic();
        showToast('网络暂不可用，口述内容已存入离线草稿箱，恢复信号后一键继续拆解', 'info');
      } else {
        triggerErrorHaptic();
        showToast(msg, 'error');
      }
    } finally {
      setParsing(false);
    }
  };

  const handleSaveManualOfflineDraft = async () => {
    const clean = transcript.trim();
    if (!workspaceId || !clean) return;
    const nextDrafts = await saveOfflineTextVoiceDraft({
      workspaceId,
      text: clean,
      className: defaultClassName,
    });
    setOfflineDrafts(nextDrafts);
    setTranscript('');
    triggerSuccessHaptic();
    showToast('已暂存至离线语音草稿箱', 'success');
  };

  const handleRestoreDraft = async (draft: OfflineVoiceDraftItem) => {
    if (!workspaceId || retryingDraftId || transcribing || parsing) return;
    setRetryingDraftId(draft.draft_id);
    try {
      let textToParse = draft.text.trim();
      if (draft.kind === 'audio' && draft.audio_uri) {
        const b64 = await new ExpoFile(draft.audio_uri).base64();
        const asr = await transcribeVoiceAsr(workspaceId, b64);
        const spoken = (asr.transcript || '').trim();
        if (!spoken && !textToParse) {
          showToast('离线录音未识别出文字，可删去重录', 'info');
          return;
        }
        textToParse = textToParse && spoken ? `${textToParse}；${spoken}` : spoken || textToParse;
      }
      if (!textToParse) return;
      setTranscript(textToParse);
      const res = await parseMultiStudentVoiceApi(workspaceId, {
        text: textToParse,
        className: draft.class_name || defaultClassName,
      });
      setCards(res.cards);
      setUnmatchedClauses(res.unmatched_clauses);
      // Keep the offline draft until commit ACTUALLY succeeds so 0-card parses or commit failures NEVER lose recordings!
      setActiveDraftId(draft.draft_id);
      triggerSuccessHaptic();
      showToast(
        res.cards.length > 0
          ? `已从离线草稿恢复并拆出 ${res.cards.length} 张卡片，确认写入后自动清理草稿`
          : '已转写文本但暂未匹配学生姓名，原草稿已保留供核对',
        res.cards.length > 0 ? 'success' : 'info',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '当前仍未恢复网络，草稿已保留', 'warning');
    } finally {
      setRetryingDraftId(null);
    }
  };

  const handleDeleteDraft = async (draftId: string) => {
    if (!workspaceId) return;
    const remaining = await deleteOfflineVoiceDraftById(workspaceId, draftId);
    setOfflineDrafts(remaining);
    triggerSelectionHaptic();
  };

  const toggleCard = (cardId: string) => {
    triggerSelectionHaptic();
    setCards((prev) =>
      prev.map((c) => (c.card_id === cardId ? { ...c, checked: !c.checked } : c)),
    );
  };

  const adjustCardDelta = (cardId: string, step: number) => {
    triggerSelectionHaptic();
    setCards((prev) =>
      prev.map((c) => {
        if (c.card_id !== cardId || c.kind !== 'points_delta') return c;
        const nextDelta = Math.max(-5, Math.min(5, (c.delta ?? 1) + step));
        const finalDelta = nextDelta === 0 ? (step > 0 ? 1 : -1) : nextDelta;
        return {
          ...c,
          delta: finalDelta,
          kind_label: finalDelta > 0 ? `积分 +${finalDelta}` : `积分 ${finalDelta}`,
        };
      }),
    );
  };

  const selectedCount = cards.filter((c) => c.checked).length;

  const handleCommitAll = async () => {
    if (!workspaceId || selectedCount === 0 || committing) return;
    setCommitting(true);
    try {
      const res = await commitMultiStudentVoiceApi(workspaceId, cards);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['class-trends-preclass', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: ['student-events', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['classroom-studios', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
      const parts: string[] = [];
      if (res.committed.graph_events > 0) parts.push(`图谱 ${res.committed.graph_events} 条`);
      if (res.committed.points_updates > 0) parts.push(`积分 ${res.committed.points_updates} 条`);
      if (res.committed.mentor_checkins > 0) parts.push(`师徒 ${res.committed.mentor_checkins} 条`);
      if (res.committed.parent_notes > 0) parts.push(`家校 ${res.committed.parent_notes} 条`);
      const skippedNum = Number(res.skipped || 0);
      const failedReasons = Array.isArray((res as { failed_reasons?: string[] }).failed_reasons)
        ? (res as { failed_reasons?: string[] }).failed_reasons!
        : [];
      if (parts.length === 0 && skippedNum > 0) {
        triggerErrorHaptic();
        showToast(
          failedReasons[0] || `写入失败（跳过 ${skippedNum} 条），卡片已保留请检查班级名册或工作台`,
          'error',
        );
        return;
      }
      if (activeDraftId) {
        const remaining = await deleteOfflineVoiceDraftById(workspaceId, activeDraftId);
        setOfflineDrafts(remaining);
        setActiveDraftId(null);
      }
      triggerSuccessHaptic();
      showToast(
        parts.length > 0
          ? `已并行写入：${parts.join(' · ')}${skippedNum > 0 ? `（另有 ${skippedNum} 条未写入）` : ''}`
          : '所选记录已同步，无新增重复项',
        skippedNum > 0 ? 'warning' : 'success',
      );
      setTranscript('');
      setCards([]);
      setUnmatchedClauses([]);
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '批量保存失败，请重试', 'error');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title="30 秒语音连说多生快记"
      onClose={handleClose}>
      <View style={{ gap: spacing.md }}>
        <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
          一口气说完多名同学表现，自动拆出图谱观察、课堂积分、师徒互助与家校沟通卡片，勾选确认后并行写入对应工作台。
        </Text>

        {/* Big Tactile Voice Record Trigger */}
        <Pressable
          accessibilityRole="button"
          disabled={transcribing || parsing || committing}
          onPress={() => void handleToggleRecord()}
          style={({ pressed }) => [
            styles.recordBar,
            {
              backgroundColor: isRecording ? colors.danger : colors.accentSoft,
              borderColor: isRecording ? colors.danger : colors.accent,
              borderRadius: radii.lg,
              opacity: pressed ? 0.8 : 1,
            },
          ]}>
          <SymbolIcon
            name={isRecording ? 'stop.circle.fill' : 'mic.fill'}
            size={22}
            color={isRecording ? '#FFFFFF' : colors.accent}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[
                typography.callout,
                { color: isRecording ? '#FFFFFF' : colors.accent, fontWeight: '700' },
              ]}>
              {isRecording
                ? `正在录音 ${elapsedSec}s · 点击停止并自动拆解`
                : transcribing
                  ? '正在识别语音并拆解…'
                  : '点击开始 30 秒语音连说'}
            </Text>
            <Text
              style={[
                typography.caption2,
                { color: isRecording ? 'rgba(255,255,255,0.88)' : colors.textMuted },
              ]}>
              例：「甲妈妈电话说作业拖拉；另外乙帮丙讲通全等三角形，各加 2 分」
            </Text>
          </View>
        </Pressable>

        {/* Editable transcript box */}
        <View style={{ gap: 6 }}>
          <TextInput
            multiline
            value={transcript}
            onChangeText={setTranscript}
            placeholder="录音结果会显示在这里，也可直接粘贴或手动输入一段多生观察…"
            placeholderTextColor={colors.textDim}
            style={[
              typography.footnote,
              styles.transcriptInput,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
          <View style={styles.parseActionRow}>
            <View style={{ flex: 1 }}>
              <Button
                title={parsing ? '正在智能拆解…' : '智能拆解成待确认卡片'}
                icon="sparkles"
                variant="secondary"
                size="sm"
                loading={parsing}
                disabled={!transcript.trim() || parsing || transcribing || isRecording}
                onPress={() => void runParse(transcript)}
                fullWidth
              />
            </View>
            <Button
              title="存草稿"
              icon="tray.and.arrow.down"
              variant="plain"
              size="sm"
              disabled={!transcript.trim() || parsing || transcribing || isRecording}
              onPress={() => void handleSaveManualOfflineDraft()}
            />
          </View>
        </View>

        {/* M101 (#10): Offline Voice Draft Box */}
        {offlineDrafts.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
              离线语音草稿箱（{offlineDrafts.length} 条待恢复）
            </Text>
            {offlineDrafts.map((draft) => (
              <Card key={draft.draft_id} variant="soft" padding="sm">
                <View style={styles.draftRow}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.cardHeader}>
                      <Pill
                        label={draft.kind === 'audio' ? '离线录音' : '离线口述'}
                        tone={draft.kind === 'audio' ? 'accent' : 'neutral'}
                      />
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {draft.created_at.slice(5, 16).replace('T', ' ')}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={2}
                      style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                      {draft.text || '已保存离线语音片段，恢复网络后一键转写拆解'}
                    </Text>
                  </View>
                  <View style={{ gap: 4 }}>
                    <Button
                      title={retryingDraftId === draft.draft_id ? '恢复中…' : '恢复拆解'}
                      size="sm"
                      variant="secondary"
                      loading={retryingDraftId === draft.draft_id}
                      disabled={Boolean(retryingDraftId) || transcribing || parsing}
                      onPress={() => void handleRestoreDraft(draft)}
                    />
                    <Pressable
                      hitSlop={6}
                      onPress={() => void handleDeleteDraft(draft.draft_id)}
                      style={{ alignItems: 'center', paddingVertical: 2 }}>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>删除</Text>
                    </Pressable>
                  </View>
                </View>
              </Card>
            ))}
          </View>
        ) : null}

        {/* Parsed Action Cards Preview */}
        {cards.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
              待确认记录卡片（已选 {selectedCount} / {cards.length}）
            </Text>
            {cards.map((card) => (
              <Pressable
                key={card.card_id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: card.checked }}
                onPress={() => toggleCard(card.card_id)}
                style={[
                  styles.actionCard,
                  {
                    backgroundColor: card.checked ? colors.surfaceElevated : colors.surfaceSoft,
                    borderColor: card.checked ? colors.accent : colors.separator,
                    borderRadius: radii.md,
                    opacity: card.checked ? 1 : 0.62,
                  },
                ]}>
                <View style={styles.cardHeader}>
                  <SymbolIcon
                    name={card.checked ? 'checkmark.circle.fill' : 'circle'}
                    size={17}
                    color={card.checked ? colors.accent : colors.textDim}
                  />
                  <Pill
                    label={card.kind_label}
                    tone={card.kind === 'points_delta' || card.kind === 'mentor_checkin' ? 'accent' : 'neutral'}
                  />
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                    {card.student_names.join('、')}
                  </Text>
                  {card.kind === 'points_delta' ? (
                    <View style={styles.deltaStepper}>
                      <Pressable
                        hitSlop={6}
                        onPress={() => adjustCardDelta(card.card_id, -1)}
                        style={[styles.stepBtn, { borderColor: colors.border }]}>
                        <Text style={[typography.caption2, { color: colors.text, fontWeight: '700' }]}>-</Text>
                      </Pressable>
                      <Pressable
                        hitSlop={6}
                        onPress={() => adjustCardDelta(card.card_id, 1)}
                        style={[styles.stepBtn, { borderColor: colors.border }]}>
                        <Text style={[typography.caption2, { color: colors.text, fontWeight: '700' }]}>+</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                  {card.summary}
                </Text>
              </Pressable>
            ))}

            {unmatchedClauses.length > 0 ? (
              <Card variant="soft" padding="sm">
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  未匹配到花名册姓名的片段（已忽略）：{unmatchedClauses.join('；')}
                </Text>
              </Card>
            ) : null}

            <Button
              title={
                committing
                  ? '正在并行写入各工作台…'
                  : `一键确认写入 ${selectedCount} 条记录`
              }
              icon="checkmark.circle.fill"
              loading={committing}
              disabled={selectedCount === 0 || committing}
              onPress={() => void handleCommitAll()}
              fullWidth
              size="lg"
            />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  recordBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1,
  },
  transcriptInput: {
    minHeight: 82,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: 'top',
  },
  actionCard: {
    padding: 11,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 5,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deltaStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  parseActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 24,
    height: 22,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
