// Dedicated Native Full-Screen In-App Persistent Browser Route (/in-app-browser) (M64)
// Presented as a native Stack `fullScreenModal` so it stacks cleanly ON TOP OF `/chat`
// (which is itself a native modal) without ever being silently dropped by iOS UIKit!

import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  InAppBrowserView,
  type InAppDownloadedFile,
} from '@/components/InAppBrowserSheet';
import {
  emitChatAttachFile,
  subscribeAppControlEvents,
} from '@/state/appControl';
import { useTheme } from '@/theme';

export default function InAppBrowserScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, radii, typography } = useTheme();
  const params = useLocalSearchParams<{
    url?: string;
    title?: string;
    fromChat?: string;
  }>();

  const rawUrl = typeof params.url === 'string' ? params.url.trim() : '';
  const initialTitle = typeof params.title === 'string' ? params.title.trim() : '';
  const fromChat = params.fromChat === '1';

  const handleClose = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)' as Href);
    }
  }, [router]);

  useEffect(() => {
    return subscribeAppControlEvents((ev) => {
      if (ev.type === 'close_sheet' && (ev.sheet === 'all' || ev.sheet === 'current')) {
        handleClose();
      }
    });
  }, [handleClose]);

  const handleSendFileToChat = useCallback(
    (file: InAppDownloadedFile) => {
      emitChatAttachFile(file);
      if (fromChat && router.canGoBack()) {
        router.back();
        return;
      }
      if (router.canGoBack()) {
        router.back();
        setTimeout(() => {
          router.push('/chat' as Href);
        }, 280);
      } else {
        router.replace('/chat' as Href);
      }
    },
    [fromChat, router],
  );

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return (
      <View
        style={[
          styles.emptyRoot,
          { backgroundColor: colors.canvas, paddingTop: insets.top + 24 },
        ]}>
        <Text style={[typography.headline, { color: colors.text }]}>未收到有效网页链接</Text>
        <Pressable
          accessibilityRole="button"
          onPress={handleClose}
          style={[
            styles.closeBtn,
            { backgroundColor: colors.accent, borderRadius: radii.md },
          ]}>
          <Text style={styles.closeBtnText}>返回</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <InAppBrowserView
      url={rawUrl}
      initialTitle={initialTitle || undefined}
      onClose={handleClose}
      onSendFileToChat={handleSendFileToChat}
    />
  );
}

const styles = StyleSheet.create({
  emptyRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 24,
  },
  closeBtn: {
    paddingHorizontal: 24,
    paddingVertical: 11,
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
