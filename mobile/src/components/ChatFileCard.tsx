// Native File, Image & Audio Preview (iOS QLPreviewController) + Download / WeChat Share Card
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File as ExpoFile, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { previewLocalFile, saveBase64ImageToPhotos } from 'edupi-duplex-audio';
import { signMaterialFile } from '@/api';
import { useTheme } from '@/theme';
import {
  Card,
  IconButton,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  formatFileBytes,
  getFileKindVisual,
  type GeneratedFileCardItem,
} from '@/utils/chatFileBlocks';

function sanitizeCacheName(id: string, fileName: string): string {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'doc';
  const extMatch = fileName.match(/(\.[a-zA-Z0-9]{2,6})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const stem = fileName
    .replace(/(\.[a-zA-Z0-9]{2,6})$/, '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 42);
  return `${stem || cleanId}_${cleanId}${ext}`;
}

export async function downloadFileToCacheWithRefresh(
  file: GeneratedFileCardItem,
  workspaceId: string | null,
): Promise<{ localFile: ExpoFile; localUri: string; refreshedUrl?: string }> {
  const targetName = sanitizeCacheName(file.id, file.file_name);
  const dest = new ExpoFile(Paths.cache, targetName);

  const tryDownload = async (url: string): Promise<ExpoFile> => {
    const downloaded = await ExpoFile.downloadFileAsync(url, dest, { idempotent: true });
    if (!downloaded.exists || downloaded.size <= 0) {
      throw new Error('下载内容为空');
    }
    return downloaded;
  };

  if (file.signed_url) {
    try {
      const localFile = await tryDownload(file.signed_url);
      return { localFile, localUri: localFile.uri };
    } catch {
      // Signed URL may have expired; refresh cleanly below
    }
  }

  if (workspaceId && file.storage_path) {
    const signed = await signMaterialFile(workspaceId, file.storage_path);
    if (signed?.signed_url) {
      const localFile = await tryDownload(signed.signed_url);
      return { localFile, localUri: localFile.uri, refreshedUrl: signed.signed_url };
    }
  }
  throw new Error('文件下载链接不可用，请稍后重试');
}

function ChatFileCardItemView({
  file,
  workspaceId,
}: {
  file: GeneratedFileCardItem;
  workspaceId: string | null;
}) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [busyMode, setBusyMode] = useState<'preview' | 'share' | 'audio' | 'photos' | 'print' | null>(null);
  const [previewUrl, setPreviewUrl] = useState(file.signed_url);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const audioPlayerRef = useRef<AudioPlayer | null>(null);

  const visual = getFileKindVisual(file.file_kind);
  const sizeLabel = formatFileBytes(file.size_bytes);
  const isImage = file.file_kind === 'image';
  const isAudio = file.file_kind === 'audio';

  // Auto-resolve signed URL when opened from Materials/Artifacts where signed_url wasn't pre-populated
  useEffect(() => {
    if (!isImage || previewUrl || !workspaceId || !file.storage_path) return;
    let active = true;
    void signMaterialFile(workspaceId, file.storage_path)
      .then((res) => {
        if (active && res?.signed_url) setPreviewUrl(res.signed_url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [file.storage_path, isImage, previewUrl, workspaceId]);

  useEffect(() => {
    return () => {
      try {
        audioPlayerRef.current?.pause();
        audioPlayerRef.current?.remove();
      } catch {
        // ignore cleanup errors
      }
      audioPlayerRef.current = null;
    };
  }, []);

  const isPdf = file.mime_type === 'application/pdf' || /\.pdf$/iu.test(file.file_name);
  const isWord =
    file.file_kind === 'word' ||
    file.mime_type.includes('wordprocessingml') ||
    /\.docx?$/iu.test(file.file_name);
  const isPrintableDoc = isPdf || isWord;

  const handlePrintFile = async () => {
    if (busyMode) return;
    triggerLightHaptic();
    setBusyMode('print');
    try {
      const { localUri, refreshedUrl } = await downloadFileToCacheWithRefresh(file, workspaceId);
      if (refreshedUrl) setPreviewUrl(refreshedUrl);
      if (isPdf) {
        await Print.printAsync({ uri: localUri });
      } else {
        // M129 (P6): Word documents open in iOS QuickLook where native AirPrint & Share Sheet render DOCX cleanly
        const opened = await previewLocalFile(localUri, file.file_name);
        if (!opened) {
          await Sharing.shareAsync(localUri, {
            mimeType: file.mime_type,
            UTI: visual.uti,
            dialogTitle: `打印或转发：${file.file_name}`,
          });
        }
      }
      triggerSuccessHaptic();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/cancel|dismiss|取消/i.test(msg)) {
        showToast(msg || '调起打印失败，请先用预览或分享打印', 'warning');
      }
    } finally {
      setBusyMode(null);
    }
  };

  const handleShareFile = async () => {
    if (busyMode) return;
    triggerLightHaptic();
    setBusyMode('share');
    try {
      const { localUri, refreshedUrl } = await downloadFileToCacheWithRefresh(file, workspaceId);
      if (refreshedUrl) setPreviewUrl(refreshedUrl);
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        showToast('当前设备暂不支持系统文件分享', 'warning');
        return;
      }
      triggerSuccessHaptic();
      await Sharing.shareAsync(localUri, {
        mimeType: file.mime_type,
        UTI: visual.uti,
        dialogTitle: file.file_name,
      });
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '转发文件失败', 'error');
    } finally {
      setBusyMode(null);
    }
  };

  const handleNativeQuickLookPreview = async () => {
    if (busyMode) return;
    triggerLightHaptic();
    setBusyMode('preview');
    try {
      const { localUri, refreshedUrl } = await downloadFileToCacheWithRefresh(
        file,
        workspaceId,
      );
      if (refreshedUrl) setPreviewUrl(refreshedUrl);

      // Native iOS QLPreviewController wrapped in a locked navigation bar so the back button stays visible
      let previewed = false;
      try {
        triggerSuccessHaptic();
        previewed = await previewLocalFile(localUri, file.file_name);
      } catch {
        previewed = false;
      }
      if (previewed) {
        return;
      }
      // Graceful fallback to system Share sheet on non-iOS, older native binaries, or unsupported file types
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(localUri, {
          mimeType: file.mime_type,
          UTI: visual.uti,
          dialogTitle: file.file_name,
        });
        return;
      }
      showToast('已下载到本地缓存', 'info');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '预览文件失败', 'error');
    } finally {
      setBusyMode(null);
    }
  };

  const handleToggleAudioPlay = async () => {
    if (busyMode) return;
    triggerLightHaptic();
    if (playingAudio && audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
      } catch {
        // ignore
      }
      setPlayingAudio(false);
      return;
    }
    setBusyMode('audio');
    try {
      const { localUri, refreshedUrl } = await downloadFileToCacheWithRefresh(file, workspaceId);
      if (refreshedUrl) setPreviewUrl(refreshedUrl);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
        interruptionMode: 'doNotMix',
      });
      if (audioPlayerRef.current) {
        try {
          audioPlayerRef.current.pause();
          audioPlayerRef.current.remove();
        } catch {
          // ignore
        }
      }
      const player = createAudioPlayer({ uri: localUri });
      audioPlayerRef.current = player;
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) {
          setPlayingAudio(false);
        }
      });
      player.play();
      setPlayingAudio(true);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      setPlayingAudio(false);
      showToast(err instanceof Error ? err.message : '音频播放失败', 'error');
    } finally {
      setBusyMode(null);
    }
  };

  const handleImageLoadError = async () => {
    if (!workspaceId || !file.storage_path) return;
    try {
      const signed = await signMaterialFile(workspaceId, file.storage_path);
      if (signed?.signed_url && signed.signed_url !== previewUrl) {
        setPreviewUrl(signed.signed_url);
      }
    } catch {
      // keep existing url
    }
  };

  const handleSaveImageToPhotos = async () => {
    if (busyMode) return;
    setBusyMode('photos');
    triggerLightHaptic();
    try {
      const { localFile, refreshedUrl } = await downloadFileToCacheWithRefresh(file, workspaceId);
      if (refreshedUrl) setPreviewUrl(refreshedUrl);
      const b64 = await localFile.base64();
      const res = await saveBase64ImageToPhotos(b64);
      if (!res.ok) {
        triggerErrorHaptic();
        showToast(res.error || '保存相册失败，可点右侧转发保存', 'warning');
        return;
      }
      triggerSuccessHaptic();
      showToast('已保存到手机相册', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存相册失败', 'error');
    } finally {
      setBusyMode(null);
    }
  };

  if (isImage) {
    return (
      <>
        <Card variant="elevated" padding="sm">
          <View style={{ gap: spacing.xs }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`全屏预览 ${file.title}`}
              onPress={() => {
                triggerLightHaptic();
                setLightboxOpen(true);
              }}
              style={[
                styles.imageFrame,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                },
              ]}>
              {previewUrl ? (
                <Image
                  source={{ uri: previewUrl }}
                  style={styles.inlineImage}
                  contentFit="contain"
                  transition={180}
                  onError={() => void handleImageLoadError()}
                />
              ) : (
                <View style={styles.imageLoading}>
                  <ActivityIndicator size="small" color={colors.accent} />
                </View>
              )}
            </Pressable>

            <View style={styles.metaRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                  {file.title}
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {[file.summary || visual.label, sizeLabel].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="保存图片到相册"
                  disabled={Boolean(busyMode)}
                  onPress={() => void handleSaveImageToPhotos()}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  {busyMode === 'photos' ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <>
                      <SymbolIcon name="photo.badge.arrow.down" size={12} color={colors.text} weight="semibold" />
                      <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>存相册</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="保存或转发图片"
                  disabled={Boolean(busyMode)}
                  onPress={() => void handleShareFile()}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: colors.accentSoft,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  {busyMode === 'share' ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <SymbolIcon name="square.and.arrow.up" size={13} color={colors.accent} />
                  )}
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                    {busyMode === 'share' ? '准备中' : '发微信'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Card>

        <Modal
          visible={lightboxOpen}
          animationType="fade"
          transparent
          onRequestClose={() => setLightboxOpen(false)}>
          <View
            style={[
              styles.lightboxBackdrop,
              { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 },
            ]}>
            <View style={styles.lightboxHeader}>
              <Text
                numberOfLines={1}
                style={[typography.subheadline, { color: '#FFFFFF', fontWeight: '700', flex: 1 }]}>
                {file.title}
              </Text>
              <IconButton
                icon="square.and.arrow.up"
                accessibilityLabel="保存或转发"
                variant="surface"
                size={34}
                onPress={() => void handleShareFile()}
              />
              <IconButton
                icon="xmark"
                accessibilityLabel="关闭预览"
                variant="surface"
                size={34}
                onPress={() => setLightboxOpen(false)}
              />
            </View>
            <Pressable style={styles.lightboxBody} onPress={() => setLightboxOpen(false)}>
              {previewUrl ? (
                <Image
                  source={{ uri: previewUrl }}
                  style={styles.lightboxImage}
                  contentFit="contain"
                />
              ) : null}
            </Pressable>
          </View>
        </Modal>
      </>
    );
  }

  return (
    <View
      style={[
        styles.docCardWrap,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.border,
          borderRadius: radii.md,
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isAudio ? `试听 ${file.file_name}` : `直接预览 ${file.file_name}`}
        disabled={Boolean(busyMode)}
        onPress={() =>
          void (isAudio ? handleToggleAudioPlay() : handleNativeQuickLookPreview())
        }
        style={styles.docMainRow}>
        <View
          style={[
            styles.docBadgeBox,
            {
              backgroundColor: isDark ? visual.bgDark : visual.bgLight,
              borderRadius: radii.sm,
            },
          ]}>
          <SymbolIcon
            name={(isAudio && playingAudio ? 'stop.fill' : visual.icon) as never}
            size={18}
            color={visual.color}
          />
          <Text style={[styles.docBadgeText, { color: visual.color }]}>{visual.badge}</Text>
        </View>

        <View style={{ flex: 1, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
            {file.file_name}
          </Text>
          <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
            {[file.summary || visual.label, sizeLabel].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Pressable>

      <View style={[styles.docFooterBar, { borderTopColor: colors.separator }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isAudio ? '试听音频' : '原生预览文件'}
          disabled={Boolean(busyMode)}
          onPress={() =>
            void (isAudio ? handleToggleAudioPlay() : handleNativeQuickLookPreview())
          }
          style={[
            styles.docFooterBtn,
            { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.sm },
          ]}>
          {busyMode === 'preview' || busyMode === 'audio' ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SymbolIcon
              name={(isAudio ? (playingAudio ? 'pause.fill' : 'play.fill') : 'eye.fill') as never}
              size={13}
              color={colors.text}
            />
          )}
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            {busyMode === 'preview'
              ? '加载预览…'
              : busyMode === 'audio'
                ? '缓冲中…'
                : isAudio
                  ? playingAudio
                    ? '暂停试听'
                    : '直接试听'
                  : '原生预览'}
          </Text>
        </Pressable>

        {isPrintableDoc ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPdf ? '原生 AirPrint 直接打印' : '预览并隔空打印 Word'}
            disabled={Boolean(busyMode)}
            onPress={() => void handlePrintFile()}
            style={[
              styles.docPrintBtn,
              { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.sm },
            ]}>
            {busyMode === 'print' ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <SymbolIcon name="printer" size={13} color={colors.text} />
            )}
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              打印
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="发微信或存文件"
          disabled={Boolean(busyMode)}
          onPress={() => void handleShareFile()}
          style={[
            styles.docFooterBtn,
            { backgroundColor: colors.accentSoft, borderColor: 'transparent', borderRadius: radii.sm },
          ]}>
          {busyMode === 'share' ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SymbolIcon name="square.and.arrow.up" size={13} color={colors.accent} />
          )}
          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
            {busyMode === 'share' ? '准备中…' : '发微信 / 存文件'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function ChatFileCardGroup({
  files,
  workspaceId,
}: {
  files: GeneratedFileCardItem[];
  workspaceId: string | null;
}) {
  if (!files.length) return null;
  return (
    <View style={styles.group}>
      {files.map((file) => (
        <ChatFileCardItemView key={file.id} file={file} workspaceId={workspaceId} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 8,
    marginTop: 4,
  },
  imageFrame: {
    width: '100%',
    height: 210,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  imageLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineImage: {
    width: '100%',
    height: '100%',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  docCardWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  docMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
  },
  docBadgeBox: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  docBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  docFooterBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  docFooterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  docPrintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 14, 18, 0.94)',
    paddingHorizontal: 16,
  },
  lightboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lightboxBody: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  lightboxImage: {
    width: '100%',
    height: '100%',
  },
});
