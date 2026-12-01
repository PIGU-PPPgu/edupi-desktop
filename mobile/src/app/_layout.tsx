import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  DarkTheme,
  DefaultTheme,
  type Href,
  Stack,
  ThemeProvider,
  useRouter,
  useSegments,
} from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { consumeEduPiSharedInbox } from 'edupi-duplex-audio';
import {
  generateClassroomPostReview,
  transcribeClassroomSlice,
  uploadClassroomAudioSlice,
  upsertClassroomRecording,
} from '@/api';
import {
  requestUrgentCallDeepLinkAnswer,
  UrgentIncomingCallHost,
} from '@/components/UrgentIncomingCallHost';
import { WhatsNewAutoHost } from '@/components/WhatsNewModal';
import { SessionProvider, useSession } from '@/state/session';
import { WslhSessionProvider } from '@/state/wslhSession';
import { ThemeSkinProvider, useTheme } from '@/theme';
import { AnimatedParticleLaunch, ToastProvider } from '@/ui';
import { readRecordingUriAsBase64 } from '@/utils/audioPlayback';
import { ensureNotificationSetup } from '@/utils/notifications';
import { registerClassroomReviewUploader } from '@/utils/offlineOutbox';
import {
  attachQueryCachePersistence,
  hydrateQueryCacheSync,
} from '@/utils/queryCachePersist';

registerClassroomReviewUploader(async (workspaceId, payload) => {
  let finalTranscript = payload.liveTranscript.trim();
  const durationSec = Math.max(1, payload.acoustics.durationSec || 1);
  const localSessionId = payload.localSessionId || `cls-outbox-${Date.now().toString(36)}`;
  const targetSlices = payload.audioUris.slice(0, 45);
  const total = targetSlices.length;
  let recordingId: string | undefined;

  // Step 1: Always persist metadata & audio slices to cloud storage FIRST so nothing is ever lost
  try {
    const up = await upsertClassroomRecording(workspaceId, {
      localSessionId,
      lessonTitle: payload.sessionTitle,
      subject: payload.subject,
      className: payload.className,
      durationSec,
      sliceCount: total,
      transcript: finalTranscript,
      acoustics: payload.acoustics as unknown as Record<string, unknown>,
      boardSnaps: payload.boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
    });
    recordingId = up.recording?.recording_id;
  } catch {
    // non-fatal, continue slice upload
  }

  const uploadedPaths: (string | null)[] = new Array(total).fill(null);
  for (let idx = 0; idx < total; idx += 1) {
    try {
      const b64 = await readRecordingUriAsBase64(targetSlices[idx]);
      if (!b64 || b64.length < 200) continue;
      const upSlice = await uploadClassroomAudioSlice(workspaceId, {
        localSessionId,
        sliceIndex: idx + 1,
        totalSlices: total,
        audioBase64: b64,
        lessonTitle: payload.sessionTitle,
        subject: payload.subject,
        className: payload.className,
        durationSec,
      });
      uploadedPaths[idx] = upSlice.storage_path;
      if (!recordingId && upSlice.recording_id) recordingId = upSlice.recording_id;
    } catch {
      // keep going for remaining slices
    }
  }

  // Step 2: Cloud ASR catchup for slices (uses already-uploaded storagePath when available)
  const charsPerMin = finalTranscript.length / Math.max(1, durationSec / 60);
  const needsCatchup =
    total > 0 && (finalTranscript.length < 40 || (durationSec >= 180 && charsPerMin < 18));

  if (needsCatchup) {
    const parts: string[] = [];
    for (let idx = 0; idx < total; idx += 1) {
      try {
        const storagePath = uploadedPaths[idx];
        const b64 = storagePath ? undefined : await readRecordingUriAsBase64(targetSlices[idx]);
        if (!storagePath && (!b64 || b64.length < 200)) continue;
        const tr = await transcribeClassroomSlice(workspaceId, {
          ...(storagePath ? { storagePath } : { audioBase64: b64 }),
          sliceIndex: idx + 1,
          totalSlices: total,
        });
        if (tr.transcript?.trim()) {
          const startMin = idx * 2;
          parts.push(`[${String(startMin).padStart(2, '0')}:00] ${tr.transcript.trim()}`);
        }
      } catch {
        // best effort per slice
      }
    }
    const merged = parts.join('\n').trim();
    if (merged.length > finalTranscript.length) {
      finalTranscript = merged;
      try {
        await upsertClassroomRecording(workspaceId, {
          localSessionId,
          lessonTitle: payload.sessionTitle,
          subject: payload.subject,
          className: payload.className,
          durationSec,
          sliceCount: total,
          transcript: finalTranscript,
          asrSource: 'cloud_slice_asr',
        });
      } catch {
        // non-fatal
      }
    }
  }

  // Step 3: Generate review and persist onto edupi.classroom_recordings
  await generateClassroomPostReview(workspaceId, {
    recordingId,
    localSessionId,
    lessonTitle: payload.sessionTitle,
    subject: payload.subject,
    className: payload.className,
    durationSec,
    liveTranscript: finalTranscript,
    audioSlicesBase64: [],
    stages: payload.stages,
    checklist: payload.checklistItems,
    acoustics: payload.acoustics as unknown as Record<string, unknown>,
    boardSnaps: payload.boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
    autoDeleteAudioDays: payload.autoDeleteAudioDays,
  });
});

void SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: '(tabs)',
};

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.boundaryRoot}>
          <Text style={styles.boundaryTitle}>页面遇到了一点小问题</Text>
          <Text style={styles.boundaryMessage} numberOfLines={4}>
            {this.state.error.message || '请点击下方按钮重新加载。'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => this.setState({ error: null })}
            style={styles.boundaryBtn}>
            <Text style={styles.boundaryBtnText}>重新加载</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

function RootNavigator() {
  const { phase, workspaceId } = useSession();
  const { colors, isDark } = useTheme();
  const segments = useSegments();
  const router = useRouter();

  const inLogin = segments[0] === 'login';
  const [launchDismissed, setLaunchDismissed] = useState(false);

  const handledNotifIdRef = useRef<string | null>(null);

  const routeFromNotification = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response) return;
      const reqId = response.notification.request.identifier;
      if (reqId && handledNotifIdRef.current === reqId) return;
      handledNotifIdRef.current = reqId;

      const data = response.notification.request.content.data as
        | {
            type?: string;
            kind?: string;
            taskId?: string;
            taskTitle?: string;
            sessionId?: string;
            recordingId?: string;
            localSessionId?: string;
            route?: string;
          }
        | undefined;
      // Urgent incoming calls are handled directly by UrgentIncomingCallHost (full-screen ring / auto-answer)
      if (data?.type === 'urgent_call') return;
      if (data?.kind === 'classroom_recording' || data?.recordingId || data?.route === '/classroom-live') {
        router.push({
          pathname: '/classroom-live',
          params: {
            ...(data?.recordingId ? { recordingId: String(data.recordingId) } : {}),
            ...(data?.localSessionId ? { localSessionId: String(data.localSessionId) } : {}),
          },
        } as unknown as Href);
        return;
      }
      if (data?.taskId || data?.sessionId) {
        router.push({
          pathname: '/chat',
          params: {
            ...(data.taskId ? { taskId: String(data.taskId) } : {}),
            ...(data.taskTitle ? { taskTitle: String(data.taskTitle) } : {}),
            ...(data.sessionId ? { sessionId: String(data.sessionId) } : {}),
          },
        } as unknown as Href);
      } else if (data?.route) {
        router.push(data.route as Href);
      }
    },
    [router],
  );

  // Register iOS notification authorization on first login (so EduPi appears in iOS Settings -> Notifications)
  // and refresh APNs token whenever returning from iOS Settings.
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    void ensureNotificationSetup(workspaceId, { autoPromptOnce: true });
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void ensureNotificationSetup(workspaceId);
      }
    });
    return () => appStateSub.remove();
  }, [phase, workspaceId]);

  useEffect(() => {
    if (phase !== 'ready') return;
    // Handle cold-start launch triggered by tapping an iOS notification
    void Notifications.getLastNotificationResponseAsync()
      .then((last) => routeFromNotification(last))
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      routeFromNotification(response);
    });
    return () => sub.remove();
  }, [phase, routeFromNotification]);

  // Check iOS Share Extension App Group inbox on launch & foreground so WeChat/Files shares land right inside EduPi
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    const processSharedInbox = () => {
      const items = consumeEduPiSharedInbox();
      if (!items.length) return;
      const first = items[0];
      const textPayload = (first.text || first.url || '').trim();
      const lowerName = (first.fileName || '').toLowerCase();
      if (lowerName.endsWith('.ics') || lowerName.endsWith('.xlsx') || lowerName.endsWith('.csv')) {
        router.push({
          pathname: '/schedule',
          params: { sharedFileUri: first.localUri || '', sharedFileName: first.fileName || '' },
        } as unknown as Href);
        return;
      }
      const prompt = textPayload
        ? `这是我刚从外部应用分享进来的教学/班务内容，请帮我提取重点、待办或日程：\n\n${textPayload}`
        : `这是我刚分享进来的文件「${first.fileName || '附件'}」，请帮我整理成教学待办或日程。`;
      router.push({
        pathname: '/chat',
        params: {
          prompt,
          ...(first.localUri ? { sharedUri: first.localUri, sharedName: first.fileName || 'shared', sharedMime: first.mimeType || '' } : {}),
        },
      } as unknown as Href);
    };

    processSharedInbox();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        processSharedInbox();
      }
    });
    return () => sub.remove();
  }, [phase, router, workspaceId]);

  // Handle edupi:// deep links from Home/Lock Screen Widgets & Dynamic Island Live Activities
  useEffect(() => {
    if (phase !== 'ready') return;
    const handleDeepLink = (rawUrl: string | null | undefined) => {
      if (!rawUrl || !rawUrl.startsWith('edupi://')) return;
      try {
        const parsed = new URL(rawUrl);
        const host = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
        if (host === 'urgent-call') {
          const callId = parsed.searchParams.get('callId');
          requestUrgentCallDeepLinkAnswer(callId);
          return;
        }
        if (host === 'zhixue') {
          router.push('/zhixue' as Href);
          return;
        }
        if (host === 'classroom' || host === 'classroom-live') {
          router.push('/classroom-live' as Href);
          return;
        }
        if (host === 'schedule') {
          router.push('/schedule' as Href);
          return;
        }
        if (host === 'tasks') {
          router.push('/(tabs)/tasks' as Href);
          return;
        }
        if (host === 'homeroom') {
          const openParam = parsed.searchParams.get('open');
          router.push({
            pathname: '/(tabs)/homeroom',
            ...(openParam ? { params: { open: openParam } } : {}),
          } as unknown as Href);
          return;
        }
        if (host === 'chat' || host === 'call') {
          const sessionId = parsed.searchParams.get('sessionId') || undefined;
          const call = host === 'call' ? 'realtime' : parsed.searchParams.get('call') || undefined;
          const preset = parsed.searchParams.get('preset');
          const prompt =
            parsed.searchParams.get('prompt') ||
            (preset === 'word'
              ? '请帮我用 Word (.docx) 生成一份本周单元随堂测验卷（含独立分页参考答案与解析）'
              : preset === 'ppt'
                ? '请帮我制作一份 16:9 精美教学课件 PPT (.pptx)，先按我下一节课主题梳理目录与核心要点'
                : undefined);
          router.push({
            pathname: '/chat',
            params: {
              ...(sessionId ? { sessionId } : {}),
              ...(call ? { call } : {}),
              ...(prompt ? { prompt } : {}),
            },
          } as unknown as Href);
        }
      } catch {
        // ignore malformed deep links
      }
    };

    void Linking.getInitialURL().then(handleDeepLink).catch(() => {});
    const linkSub = Linking.addEventListener('url', ({ url }) => handleDeepLink(url));
    return () => linkSub.remove();
  }, [phase, router]);

  useEffect(() => {
    if (phase === 'restoring') return;
    if (phase === 'unauthenticated' && !inLogin) {
      router.replace('/login');
    } else if (phase === 'ready' && inLogin) {
      router.replace('/(tabs)');
    }
  }, [inLogin, phase, router]);

  // Safety fallback: ensure native SplashScreen always hides even if onLayout is delayed
  useEffect(() => {
    const fallback = setTimeout(() => {
      void SplashScreen.hideAsync().catch(() => {});
    }, 600);
    return () => clearTimeout(fallback);
  }, []);

  const handleLaunchFirstFrame = useCallback(() => {
    void SplashScreen.hideAsync().catch(() => {});
  }, []);

  const handleLaunchComplete = useCallback(() => {
    setLaunchDismissed(true);
  }, []);

  const navTheme = isDark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          primary: colors.accent,
          background: colors.canvas,
          card: colors.surface,
          text: colors.text,
          border: colors.separator,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          primary: colors.accent,
          background: colors.canvas,
          card: colors.surface,
          text: colors.text,
          border: colors.separator,
        },
      };

  const launchReady =
    (phase === 'unauthenticated' && inLogin) || (phase === 'ready' && !inLogin);
  const launchDestination: 'home' | 'login' =
    phase === 'unauthenticated' ? 'login' : 'home';
  const showLaunchVeil = !launchDismissed || !launchReady;

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen
          name="chat"
          options={{
            headerShown: false,
            presentation: 'modal',
          }}
        />
        <Stack.Screen
          name="student/[id]"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="schedule"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="zhixue"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="question-bank"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="classroom-live"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            headerShown: false,
          }}
        />
      </Stack>

      {phase === 'ready' ? <UrgentIncomingCallHost /> : null}
      {phase === 'ready' ? <WhatsNewAutoHost /> : null}

      {showLaunchVeil ? (
        <AnimatedParticleLaunch
          ready={launchReady}
          destination={launchDestination}
          onFirstFrame={handleLaunchFirstFrame}
          onComplete={handleLaunchComplete}
        />
      ) : null}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: 1,
          refetchOnWindowFocus: false,
          refetchOnMount: false,
          refetchOnReconnect: true,
          staleTime: 3 * 60_000,
          gcTime: 24 * 60 * 60 * 1000,
        },
      },
    });
    // Synchronous 0ms cold-start hydration from persisted workspace cache
    hydrateQueryCacheSync(client);
    return client;
  });

  useEffect(() => attachQueryCachePersistence(queryClient), [queryClient]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeSkinProvider>
          <QueryClientProvider client={queryClient}>
            <SessionProvider>
              <WslhSessionProvider>
                <ToastProvider>
                  <AppErrorBoundary>
                    <RootNavigator />
                  </AppErrorBoundary>
                </ToastProvider>
              </WslhSessionProvider>
            </SessionProvider>
          </QueryClientProvider>
        </ThemeSkinProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  boundaryRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#F3EEE3',
    gap: 12,
  },
  boundaryTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111111',
  },
  boundaryMessage: {
    fontSize: 14,
    color: '#5A564E',
    textAlign: 'center',
  },
  boundaryBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#111111',
  },
  boundaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FAF7F0',
  },
});
