import { Image } from 'expo-image';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useWslhFileUrlsQuery } from '@/api/wslh/queries';
import { useTheme } from '@/theme';
import { SymbolIcon, triggerLightHaptic } from '@/ui';

interface WslhCloudPhotoStripProps {
  /** CloudBase `cloud://...` fileIDs or direct `https://...` URLs */
  fileIds: string[];
  thumbSize?: number;
}

export function WslhCloudPhotoStrip({
  fileIds,
  thumbSize = 68,
}: WslhCloudPhotoStripProps) {
  const { colors, radii, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const cleanIds = useMemo(
    () => fileIds.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 9),
    [fileIds],
  );
  const directUrls = useMemo(
    () => cleanIds.filter((id) => /^https?:\/\//i.test(id)),
    [cleanIds],
  );
  const cloudIds = useMemo(
    () => cleanIds.filter((id) => !/^https?:\/\//i.test(id)),
    [cleanIds],
  );

  const urlsQuery = useWslhFileUrlsQuery(cloudIds, cloudIds.length > 0);

  const resolvedUrls = useMemo(() => {
    const map = urlsQuery.data ?? {};
    const out: string[] = [];
    for (const id of cleanIds) {
      if (/^https?:\/\//i.test(id)) out.push(id);
      else if (map[id]) out.push(map[id]);
    }
    return out;
  }, [cleanIds, urlsQuery.data]);

  if (cleanIds.length === 0) return null;

  return (
    <>
      <View style={styles.wrap}>
        {urlsQuery.isLoading && directUrls.length === 0 ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.textDim} />
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              加载 {cleanIds.length} 张云端配图…
            </Text>
          </View>
        ) : resolvedUrls.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strip}>
            {resolvedUrls.map((url, idx) => (
              <Pressable
                key={`${url}-${idx}`}
                accessibilityRole="button"
                accessibilityLabel={`查看第 ${idx + 1} 张配图`}
                onPress={() => {
                  triggerLightHaptic();
                  setPreviewUrl(url);
                }}
                style={({ pressed }) => [
                  styles.thumbWrap,
                  {
                    width: thumbSize,
                    height: thumbSize,
                    borderRadius: radii.sm,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSoft,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}>
                <Image
                  source={{ uri: url }}
                  style={{ width: thumbSize, height: thumbSize, borderRadius: radii.sm }}
                  contentFit="cover"
                  transition={180}
                />
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <Text style={[typography.caption1, { color: colors.textDim }]}>
            含 {cleanIds.length} 张云端配图（暂无法获取预览链接）
          </Text>
        )}
      </View>

      <Modal
        visible={Boolean(previewUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewUrl(null)}>
        <View style={styles.lightboxBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭图片预览"
            onPress={() => setPreviewUrl(null)}
            style={[styles.closeBtn, { top: Math.max(insets.top + 10, 44) }]}>
            <SymbolIcon name="xmark" size={16} color="#FFFFFF" weight="bold" />
          </Pressable>

          {previewUrl ? (
            <Image
              source={{ uri: previewUrl }}
              style={styles.fullImage}
              contentFit="contain"
              transition={150}
            />
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 4,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  strip: {
    gap: 8,
    paddingVertical: 2,
  },
  thumbWrap: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 10, 10, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  closeBtn: {
    position: 'absolute',
    right: 18,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullImage: {
    width: '100%',
    height: '78%',
  },
});
