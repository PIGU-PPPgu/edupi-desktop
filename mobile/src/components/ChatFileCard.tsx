// Native File & Image Preview / Download / WeChat Share Card for EduPi Cloud Document & Multimodal Studio
import { File as ExpoFile, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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

async function downloadToCacheWithRefresh(
  file: GeneratedFileCardItem,
  workspaceId: string | null,
): Promise<{ localUri: string; refreshedUrl?: string }> {
  const targetName = sanitizeCacheName(file.id, file.file_name);
  const dest = new ExpoFile(Paths.cache, targetName);

  const tryDownload = async (url: string): Promise<string> => {
    if (dest.exists) {
      try {
        dest.delete();
      } catch {
        // ignore stale file delete failure
      }
    }
    const downloaded = await ExpoFile.downloadFileAsync(url, dest);
    if (!downloaded.exists || downloaded.size <= 0) {
      throw new Error('下载内容为空');
    }
    return downloaded.uri;
  };

  if (file.signed_url) {
    try {
      const localUri = await tryDownload(file.signed_url);
      return { localUri };
    } catch {
      // Signed URL may have expired; refresh cleanly below
    }
  }

  if (workspaceId && file.storage_path) {
    const signed = await signMaterialFile(workspaceId, file.storage_path);
    if (signed?.signed_url) {
      const localUri = await tryDownload(signed.signed_url);
      return { localUri, refreshedUrl: signed.signed_url };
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
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(file.signed_url);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const visual = getFileKindVisual(file.file_kind);
  const sizeLabel = formatFileBytes(file.size_bytes);
  const isImage = file.file_kind === 'image';

  const handleShareOrOpen = async () => {
    if (busy) return;
    triggerLightHaptic();
    setBusy(true);
    try {
      const { localUri, refreshedUrl } = await downloadToCacheWithRefresh(file, workspaceId);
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
      showToast(err instanceof Error ? err.message : '打开文件失败', 'error');
    } finally {
      setBusy(false);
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
              <Image
                source={{ uri: previewUrl }}
                style={styles.inlineImage}
                contentFit="contain"
                transition={180}
                onError={() => void handleImageLoadError()}
              />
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="保存或转发图片"
                disabled={busy}
                onPress={() => void handleShareOrOpen()}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: colors.accentSoft,
                    borderRadius: radii.pill,
                  },
                ]}>
                {busy ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <SymbolIcon name="square.and.arrow.up" size={13} color={colors.accent} />
                )}
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                  {busy ? '准备中' : '保存 / 发微信'}
                </Text>
              </Pressable>
            </View>
          </View>
        </Card>

        <Modal
          visible={lightboxOpen}
          animationType="fade"
          transparent
          onRequestClose={() => setLightboxOpen(false)}>
          <View style={[styles.lightboxBackdrop, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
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
                onPress={() => void handleShareOrOpen()}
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
              <Image
                source={{ uri: previewUrl }}
                style={styles.lightboxImage}
                contentFit="contain"
              />
            </Pressable>
          </View>
        </Modal>
      </>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`打开或转发 ${file.file_name}`}
      disabled={busy}
      onPress={() => void handleShareOrOpen()}
      style={[
        styles.docCard,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.border,
          borderRadius: radii.md,
        },
      ]}>
      <View
        style={[
          styles.docBadgeBox,
          {
            backgroundColor: isDark ? visual.bgDark : visual.bgLight,
            borderRadius: radii.sm,
          },
        ]}>
        <SymbolIcon name={visual.icon as never} size={18} color={visual.color} />
        <Text style={[styles.docBadgeText, { color: visual.color }]}>{visual.badge}</Text>
      </View>

      <View style={{ flex: 1, gap: 2 }}>
        <Text
          numberOfLines={1}
          style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
          {file.file_name}
        </Text>
        <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
          {[file.summary || visual.label, sizeLabel, '已同步至材料库'].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <View
        style={[
          styles.docActionPill,
          {
            backgroundColor: colors.surface,
            borderColor: colors.separator,
            borderRadius: radii.pill,
          },
        ]}>
        {busy ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <>
            <SymbolIcon name="square.and.arrow.up" size={13} color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
              打开 / 转发
            </Text>
          </>
        )}
      </View>
    </Pressable>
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
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  docBadgeBox: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  docBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  docActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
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
