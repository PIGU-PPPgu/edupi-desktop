import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { wslhApi } from '@/api/wslh';
import {
  useWslhAddMomentMutation,
  useWslhMomentsQuery,
  useWslhRecordingsQuery,
  useWslhStudentsQuery,
} from '@/api/wslh/queries';
import type { WslhRecordingItem } from '@/api/wslh/types';
import { WslhCloudPhotoStrip } from '@/components/WslhCloudPhotoStrip';
import {
  enqueueOfflineHomeroomAction,
  isLikelyNetworkError,
} from '@/state/offlineQueue';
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
  VoiceGlowBar,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

const NOTE_TAGS = ['工作记录', '表扬亮点', '纪律提醒', '家校沟通', '卫生检查'] as const;

interface PickedPhoto {
  uri: string;
  name: string;
  type: string;
  dataBase64: string;
}

async function readLocalFileAsBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取录音文件失败'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface WslhQuickNoteSheetProps {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'compose' | 'moments' | 'recordings';
  initialStudentId?: string | null;
}

export function WslhQuickNoteSheet({
  visible,
  onClose,
  initialTab = 'compose',
  initialStudentId = null,
}: WslhQuickNoteSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'compose' | 'moments' | 'recordings'>(initialTab);
  const [tag, setTag] = useState<string>('工作记录');
  const [content, setContent] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(initialStudentId);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [saving, setSaving] = useState(false);

  // Native expo-audio recorder + playback
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedDurationMs, setRecordedDurationMs] = useState(0);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioTitle, setAudioTitle] = useState('');
  const [playingRecId, setPlayingRecId] = useState<string | null>(null);
  const [parsingRecId, setParsingRecId] = useState<string | null>(null);
  const [checkingRecId, setCheckingRecId] = useState<string | null>(null);
  const player = useAudioPlayer(null);

  const studentsQuery = useWslhStudentsQuery(visible);
  const momentsQuery = useWslhMomentsQuery(visible && tab === 'moments');
  const recordingsQuery = useWslhRecordingsQuery(visible && tab === 'recordings');
  const addMomentMutation = useWslhAddMomentMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );
  const selectedStudent = useMemo(
    () => students.find((s) => (s._id || s.id) === selectedStudentId) ?? null,
    [selectedStudentId, students],
  );

  const handlePickPhoto = async (fromCamera: boolean) => {
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(fromCamera ? '请允许访问相机' : '请允许访问相册', 'warning');
        return;
      }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.65,
            base64: true,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.65,
            base64: true,
            allowsMultipleSelection: true,
            selectionLimit: Math.max(1, 6 - photos.length),
          });
      if (res.canceled || !res.assets?.length) return;
      const added: PickedPhoto[] = res.assets
        .filter((a) => Boolean(a.base64))
        .map((a, idx) => ({
          uri: a.uri,
          name: a.fileName || `moment_${Date.now()}_${idx}.jpg`,
          type: a.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
          dataBase64: a.base64!,
        }));
      setPhotos((prev) => [...prev, ...added].slice(0, 6));
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '选取照片失败', 'error');
    }
  };

  const handleToggleRecording = async () => {
    try {
      if (recorderState.isRecording) {
        const elapsed = recorderState.durationMillis || 1000;
        await recorder.stop();
        const uri = recorder.uri;
        setRecordedDurationMs(elapsed);
        setRecordedUri(uri || null);
        triggerSuccessHaptic();
        return;
      }
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showToast('请在系统设置中允许 EduPi 使用麦克风录音', 'warning');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecordedUri(null);
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '录音操作失败', 'error');
    }
  };

  const handleUploadRecordingOnly = async () => {
    if (!recordedUri || uploadingAudio) return;
    setUploadingAudio(true);
    try {
      const base64 = await readLocalFileAsBase64(recordedUri);
      const title =
        audioTitle.trim() ||
        content.trim().slice(0, 28) ||
        `${selectedStudent ? `${selectedStudent.name} · ` : ''}课堂随手录音`;
      await wslhApi.recordings.upload({
        title,
        category: tag,
        tags: [tag],
        recordedAt: new Date().toISOString(),
        participants: selectedStudent ? [selectedStudent.name] : [],
        studentIds: selectedStudent ? [selectedStudent._id || selectedStudent.id || ''] : [],
        file: {
          name: `recording_${Date.now()}.m4a`,
          type: 'audio/mp4',
          dataBase64: base64,
        },
      });
      setRecordedUri(null);
      setRecordedDurationMs(0);
      setAudioTitle('');
      void recordingsQuery.refetch();
      triggerSuccessHaptic();
      showToast('录音已上传至万事留痕录音库', 'success');
      setTab('recordings');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '上传录音失败', 'error');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleSaveMoment = async () => {
    if (!content.trim() && photos.length === 0) {
      triggerErrorHaptic();
      showToast('请输入留痕正文或添加照片', 'warning');
      return;
    }
    setSaving(true);
    try {
      let imageFileIds: string[] = [];
      if (photos.length > 0) {
        const up = await wslhApi.uploads.uploadMomentsPhotos(
          photos.map((p) => ({ name: p.name, type: p.type, dataBase64: p.dataBase64 })),
        );
        imageFileIds = up.fileIDs || [];
      }
      await addMomentMutation.mutateAsync({
        content: content.trim() || '课堂随手留痕照片',
        tag,
        images: imageFileIds,
        studentId: selectedStudent ? selectedStudent._id || selectedStudent.id : undefined,
        studentName: selectedStudent?.name,
      });
      setContent('');
      setPhotos([]);
      triggerSuccessHaptic();
      showToast('随手留痕已同步至万事留痕', 'success');
      setTab('moments');
    } catch (err) {
      if (isLikelyNetworkError(err) && photos.length === 0 && activeClassId) {
        const tok = `mom-off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        await enqueueOfflineHomeroomAction({
          id: tok,
          kind: 'moment_add',
          label: `随手留痕 · ${selectedStudent?.name || tag}`,
          createdAt: Date.now(),
          payload: {
            classId: activeClassId,
            content: content.trim(),
            tag,
            studentId: selectedStudent ? selectedStudent._id || selectedStudent.id : undefined,
            studentName: selectedStudent?.name,
            requestToken: tok,
          },
        });
        setContent('');
        triggerSuccessHaptic();
        showToast('当前弱网，留痕已存入离线待传队列，联网后自动补传', 'info');
        onClose();
        return;
      }
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存留痕失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePlayRecording = async (item: WslhRecordingItem) => {
    try {
      if (playingRecId === item.id) {
        player.pause();
        setPlayingRecId(null);
        return;
      }
      const res = await wslhApi.recordings.audioUrl(item.id);
      if (!res.url) {
        showToast('暂无法获取录音播放地址', 'warning');
        return;
      }
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      player.replace({ uri: res.url });
      player.play();
      setPlayingRecId(item.id);
      triggerLightHaptic();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '播放失败', 'error');
    }
  };

  const handleParseRecording = async (item: WslhRecordingItem) => {
    const providerId = recordingsQuery.data?.capability?.parseProvider?.id;
    if (!providerId) {
      showToast('当前账号或服务端未开启语音转写能力', 'warning');
      return;
    }
    setParsingRecId(item.id);
    try {
      await wslhApi.recordings.parse(item.id, item.version, providerId);
      await recordingsQuery.refetch();
      triggerSuccessHaptic();
      showToast('已提交语音转写', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '转写失败', 'error');
    } finally {
      setParsingRecId(null);
    }
  };

  const handleRefreshRecordingStatus = async (item: WslhRecordingItem) => {
    if (checkingRecId === item.id) return;
    setCheckingRecId(item.id);
    try {
      const res = await wslhApi.recordings.status(item.id);
      await recordingsQuery.refetch();
      const nextStatus = res.item?.parse?.status;
      if (nextStatus === 'succeeded') {
        triggerSuccessHaptic();
        showToast('语音转写已完成', 'success');
      } else if (nextStatus === 'failed') {
        triggerErrorHaptic();
        showToast(res.item?.parse?.error || '转写失败，请重试', 'error');
      } else {
        triggerLightHaptic();
        showToast('云端仍在转写中，请稍后刷新', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '查询转写进度失败', 'error');
    } finally {
      setCheckingRecId(null);
    }
  };

  const handleDeleteRecording = (item: WslhRecordingItem) => {
    Alert.alert('删除录音', `确认删除录音「${item.title}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await wslhApi.recordings.delete(item.id, item.version);
              await recordingsQuery.refetch();
              triggerSuccessHaptic();
              showToast('已删除录音', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  return (
    <Sheet
      visible={visible}
      title={`随手留痕与录音${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'compose' | 'moments' | 'recordings'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'compose', label: '快速留痕' },
            { value: 'moments', label: '班级动态' },
            { value: 'recordings', label: '录音库' },
          ]}
        />

        {tab === 'compose' ? (
          <View style={{ gap: spacing.md }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {NOTE_TAGS.map((t) => {
                const active = tag === t;
                return (
                  <Pressable
                    key={t}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setTag(t);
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
                        { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {t}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Optional student link */}
            {students.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSelectedStudentId(null)}
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.sm,
                      backgroundColor: !selectedStudentId ? colors.accentSoft : colors.surfaceSoft,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: !selectedStudentId ? colors.accent : colors.textMuted },
                    ]}>
                    全班 / 不指定学生
                  </Text>
                </Pressable>
                {students.slice(0, 30).map((st) => {
                  const sid = st._id || st.id || '';
                  const active = selectedStudentId === sid;
                  return (
                    <Pressable
                      key={sid}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setSelectedStudentId(active ? null : sid);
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
                          { color: active ? '#FFFFFF' : colors.textMuted },
                        ]}>
                        {st.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <TextInput
              value={content}
              onChangeText={setContent}
              multiline
              textAlignVertical="top"
              placeholder="随手记下课堂表现、家校要点或班级事件…"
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

            {/* Photo Attachment Bar */}
            <View style={styles.mediaRow}>
              <Button
                title="拍照"
                icon="camera"
                variant="secondary"
                size="sm"
                onPress={() => void handlePickPhoto(true)}
              />
              <Button
                title="相册选图"
                icon="photo.on.rectangle"
                variant="secondary"
                size="sm"
                onPress={() => void handlePickPhoto(false)}
              />
              <Text style={[typography.caption1, { color: colors.textDim }]}>
                {photos.length > 0 ? `已选 ${photos.length}/6 张` : '可选配图'}
              </Text>
            </View>

            {photos.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {photos.map((p) => (
                  <View key={p.uri} style={styles.photoBox}>
                    <Image source={{ uri: p.uri }} style={styles.photoThumb} contentFit="cover" />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setPhotos((prev) => prev.filter((x) => x.uri !== p.uri))}
                      style={[styles.photoRemove, { backgroundColor: colors.text }]}>
                      <SymbolIcon name="xmark" size={9} color={colors.canvas} weight="bold" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            <TactilePushButton
              title={saving ? '正在保存留痕…' : '保存图文留痕'}
              icon="checkmark"
              loading={saving}
              disabled={saving || (!content.trim() && photos.length === 0)}
              onPress={() => void handleSaveMoment()}
            />

            {/* Native Voice Recording Box */}
            <Card style={{ position: 'relative' }}>
              <VoiceGlowBar active={recorderState.isRecording} />
              <View style={{ gap: spacing.sm }}>
                <SectionHeader title="原生语音留痕（m4a 上传录音库）" />
                <View style={styles.recRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleToggleRecording()}
                    style={[
                      styles.recBtn,
                      {
                        backgroundColor: recorderState.isRecording ? colors.danger : colors.accent,
                      },
                    ]}>
                    <SymbolIcon
                      name={recorderState.isRecording ? 'stop.fill' : 'mic.fill'}
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text style={[typography.footnote, { color: '#FFFFFF', fontWeight: '600' }]}>
                      {recorderState.isRecording
                        ? `停止录音 ${formatDurationMs(recorderState.durationMillis)}`
                        : '开始录音'}
                    </Text>
                  </Pressable>
                  {recordedUri && !recorderState.isRecording ? (
                    <Pill label={`已录 ${formatDurationMs(recordedDurationMs)}`} tone="accent" />
                  ) : null}
                </View>

                {recordedUri && !recorderState.isRecording ? (
                  <View style={{ gap: spacing.xs }}>
                    <TextInput
                      value={audioTitle}
                      onChangeText={setAudioTitle}
                      placeholder="录音标题（可选）"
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
                    <Button
                      title={uploadingAudio ? '正在上传录音…' : '上传至万事留痕录音库'}
                      icon="arrow.up.circle"
                      variant="secondary"
                      loading={uploadingAudio}
                      onPress={() => void handleUploadRecordingOnly()}
                      fullWidth
                    />
                  </View>
                ) : null}
              </View>
            </Card>
          </View>
        ) : tab === 'moments' ? (
          momentsQuery.isLoading ? (
            <SkeletonCard lines={3} />
          ) : (momentsQuery.data ?? []).length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {(momentsQuery.data ?? []).map((m) => (
                <Card key={m._id || String(m.id)}>
                  <View style={{ gap: 6 }}>
                    <View style={styles.momentHeader}>
                      <Pill label={m.tag || '工作记录'} tone="neutral" />
                      {m.studentName ? <Pill label={m.studentName} tone="accent" /> : null}
                      <View style={{ flex: 1 }} />
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        {m.time || m.createdAt?.slice(0, 10) || ''}
                      </Text>
                    </View>
                    <Text style={[typography.body, { color: colors.text }]}>{m.content}</Text>
                    {m.images?.length > 0 ? <WslhCloudPhotoStrip fileIds={m.images} /> : null}
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <EmptyState icon="note.text" title="暂无班级留痕动态" />
          )
        ) : recordingsQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : (recordingsQuery.data?.items ?? []).length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            {(recordingsQuery.data?.items ?? []).map((rec) => (
              <Card key={rec.id}>
                <View style={{ gap: 8 }}>
                  <View style={styles.momentHeader}>
                    <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                      {rec.title}
                    </Text>
                    <Pill label={formatDurationMs(rec.durationMs)} tone="neutral" />
                  </View>
                  {rec.parse?.transcript ? (
                    <Text style={[typography.footnote, { color: colors.textMuted }]}>
                      {rec.parse.transcript}
                    </Text>
                  ) : rec.parse?.status === 'failed' && rec.parse?.error ? (
                    <Text style={[typography.caption1, { color: colors.danger }]}>
                      转写失败：{rec.parse.error}
                    </Text>
                  ) : null}
                  <View style={styles.recActions}>
                    <Button
                      title={playingRecId === rec.id ? '暂停' : '播放'}
                      icon={playingRecId === rec.id ? 'pause.fill' : 'play.fill'}
                      size="sm"
                      variant="secondary"
                      onPress={() => void handlePlayRecording(rec)}
                    />
                    {rec.parse?.status === 'processing' || rec.parse?.status === 'pending' ? (
                      <Button
                        title={checkingRecId === rec.id ? '查询中…' : '刷新转写进度'}
                        icon="arrow.clockwise"
                        size="sm"
                        variant="secondary"
                        loading={checkingRecId === rec.id}
                        onPress={() => void handleRefreshRecordingStatus(rec)}
                      />
                    ) : recordingsQuery.data?.capability?.canParse && !rec.parse?.transcript ? (
                      <Button
                        title={parsingRecId === rec.id ? '转写中…' : '语音转写'}
                        icon="text.bubble"
                        size="sm"
                        variant="secondary"
                        loading={parsingRecId === rec.id}
                        onPress={() => void handleParseRecording(rec)}
                      />
                    ) : null}
                    <View style={{ flex: 1 }} />
                    <IconButton
                      icon="trash"
                      accessibilityLabel="删除录音"
                      variant="ghost"
                      size={28}
                      onPress={() => handleDeleteRecording(rec)}
                    />
                  </View>
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState
            icon="mic"
            title="录音库为空"
            message="在「快速留痕」录制一段语音即可加密同步到万事留痕录音库。"
            actionLabel="去录音"
            onAction={() => setTab('compose')}
          />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  textArea: {
    minHeight: 104,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  mediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  photoBox: {
    position: 'relative',
  },
  photoThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
  },
  photoRemove: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  recBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  momentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  recActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
