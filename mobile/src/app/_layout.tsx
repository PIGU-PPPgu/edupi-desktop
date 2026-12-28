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
  startClassroomBackgroundJob,
  uploadClassroomAudioSliceDirect,
  upsertClassroomRecording,
} from '@/api';
import { ClassBellPromptHost } from '@/components/ClassBellPromptHost';
import {
  requestUrgentCallDeepLinkAnswer,
  UrgentIncomingCallHost,
} from '@/components/UrgentIncomingCallHost';
import { GlobalAppControlHost } from '@/components/GlobalAppControlHost';
import { WhatsNewAutoHost } from '@/components/WhatsNewModal';
import {
  markBellSlotDismissed,
  triggerManualClassBellPrompt,
} from '@/state/classBellStore';
import { queryKeys } from '@/state/queries';
import { SessionProvider, useSession } from '@/state/session';
import { WslhSessionProvider } from '@/state/wslhSession';
import { ThemeSkinProvider, useTheme } from '@/theme';
import { AnimatedParticleLaunch, ToastProvider } from '@/ui';
import {
  CLASS_BELL_ACTION_DISMISS,
  CLASS_BELL_ACTION_PODIUM,
  CLASS_BELL_ACTION_RECORD,
  ensureNotificationSetup,
} from '@/utils/notifications';
import {
  installGlobalJsErrorHandler,
  reportClientError,
  setClientErrorContext,
} from '@/utils/clientErrorReporter';
import { registerClassroomReviewUploader } from '@/utils/offlineOutbox';
import {
  attachQueryCachePersistence,
  hydrateQueryCacheSync,
} from '@/utils/queryCachePersist';

let activeRootQueryClient: QueryClient | null = null;

registerClassroomReviewUploader(async (workspaceId, payload) => {
  const liveTranscript = payload.liveTranscript.trim();
  const durationSec = Math.max(1, payload.acoustics.durationSec || 1);
  const localSessionId = payload.localSessionId || `cls-outbox-${Date.now().toString(36)}`;
  const targetSlices = payload.audioUris.slice(0, 90);
  const total = targetSlices.length;
  let recordingId: string | undefined;

  // Step 1: Persist metadata first so the recording appears in cloud history immediately
  try {
    const up = await upsertClassroomRecording(workspaceId, {
      localSessionId,
      lessonTitle: payload.sessionTitle,
      subject: payload.subject,
      className: payload.className,
      durationSec,
      sliceCount: total,
      transcript: liveTranscript,
      acoustics: payload.acoustics as unknown as Record<string, unknown>,
      boardSnaps: payload.boardSnaps.map((b) => ({ timestampSec: b.timestampSec, note: b.note })),
    });
    recordingId = up.recording?.recording_id;
  } catch {
    // non-fatal; direct slice upload can still initialize/append the recording row
  }

  // Step 2: Stream each audio slice directly via signed binary URL (zero base64 JSON blowup)
  let uploadedCount = 0;
  let skippedEmptyCount = 0;
  for (let idx = 0; idx < total; idx += 1) {
    const uri = targetSlices[idx];
    if (!uri) continue;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const upSlice = await uploadClassroomAudioSliceDirect(workspaceId, {
          localSessionId,
          sliceIndex: idx + 1,
          totalSlices: total,
          uri,
          lessonTitle: payload.sessionTitle,
          subject: payload.subject,
          className: payload.className,
          durationSec,
        });
        if (upSlice.recording_id && !recordingId) recordingId = upSlice.recording_id;
        if (upSlice.skipped_empty) {
          skippedEmptyCount += 1;
        } else {
          uploadedCount += 1;
        }
        break;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 900));
        }
      }
    }
  }

  const effectiveSlices = Math.max(0, total - skippedEmptyCount);
  if (effectiveSlices > 0 && uploadedCount === 0 && !liveTranscript) {
    throw new Error('课堂录音切片暂未成功上传，保留在离线队列稍后自动重试');
  }

  // Step 3: Trigger resilient cloud background ASR + 4-way analytics + school-standard review
  await startClassroomBackgroundJob(workspaceId, {
    recordingId,
    localSessionId,
    forceAsr: uploadedCount > 0,
  });

  if (activeRootQueryClient) {
    void activeRootQueryClient.invalidateQueries({
      queryKey: queryKeys.classroomRecordings(workspaceId),
    });
  }
});

void SplashScreen.preventAutoHideAsync();
installGlobalJsErrorHandler();

export const unstable_settings = {
  anchor: '(tabs)',
};

interface ErrorBoundaryState {
  error: Error | null;
  reportId: string | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null, reportId: null };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    void reportClientError({
      error,
      source: 'error_boundary',
      componentStack: info?.componentStack ?? '',
      isFatal: true,
    }).then((reportId) => {
      if (reportId && this.state.error === error) {
        this.setState({ reportId });
      }
    });
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.boundaryRoot}>
          <Text style={styles.boundaryTitle}>页面遇到了一点小问题</Text>
          <Text style={styles.boundaryMessage} numberOfLines={4}>
            {this.state.error.message || '请点击下方按钮重新加载。'}
          </Text>
          {this.state.reportId ? (
            <Text style={styles.boundaryCode} selectable>
              错误编号：{this.state.reportId}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => this.setState({ error: null, reportId: null })}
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

  const routePath = segments.length > 0 ? `/${segments.join('/')}` : '/';
  useEffect(() => {
    setClientErrorContext({ workspaceId, routePath });
  }, [workspaceId, routePath]);

  const inLogin = segments[0] === 'login';
  const [launchDismissed, setLaunchDismissed] = useState(false);

  const handledNotifIdRef = useRef<string | null>(null);

  const routeFromNotification = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response) return;
      const reqId = response.notification.request.identifier;
      if (reqId && handledNotifIdRef.current === reqId) return;
      handledNotifIdRef.current = reqId;

      const actionId = response.actionIdentifier;
      const data = response.notification.request.content.data as
        | {
            type?: string;
            kind?: string;
            slotKey?: string;
            className?: string;
            subject?: string;
            lessonTitle?: string;
            period?: string;
            startLabel?: string;
            endLabel?: string;
            autoPrompt?: string;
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

      // M152–M153: Class Bell Lock-Screen Notification & Interactive Action Buttons
      if (
        actionId === CLASS_BELL_ACTION_RECORD ||
        actionId === CLASS_BELL_ACTION_PODIUM ||
        actionId === CLASS_BELL_ACTION_DISMISS ||
        data?.kind === 'class_bell_start' ||
        data?.kind === 'class_bell_pre'
      ) {
        if (data?.slotKey) {
          void markBellSlotDismissed(String(data.slotKey));
        }
        if (actionId === CLASS_BELL_ACTION_DISMISS) {
          return;
        }
        if (actionId === CLASS_BELL_ACTION_RECORD) {
          router.push({
            pathname: '/classroom-live',
            params: {
              autoStart: '1',
              nonce: String(Date.now()),
              ...(data?.className ? { className: String(data.className) } : {}),
              ...(data?.subject ? { subject: String(data.subject) } : {}),
              ...(data?.lessonTitle ? { lessonTitle: String(data.lessonTitle) } : {}),
            },
          } as unknown as Href);
          return;
        }
        if (actionId === CLASS_BELL_ACTION_PODIUM) {
          router.push({
            pathname: '/podium-remote',
            params: {
              ...(data?.className ? { className: String(data.className) } : {}),
              ...(data?.subject ? { subject: String(data.subject) } : {}),
            },
          } as unknown as Href);
          return;
        }
        if (data?.kind === 'class_bell_start') {
          triggerManualClassBellPrompt({
            slotKey: data.slotKey ? String(data.slotKey) : undefined,
            className: data.className ? String(data.className) : undefined,
            subject: data.subject ? String(data.subject) : undefined,
            lessonTitle: data.lessonTitle ? String(data.lessonTitle) : undefined,
            period: data.period ? Number.parseInt(String(data.period), 10) || 4 : 4,
            startLabel: data.startLabel ? String(data.startLabel) : undefined,
            endLabel: data.endLabel ? String(data.endLabel) : undefined,
          });
          return;
        }
        router.push({
          pathname: '/podium-remote',
          params: {
            ...(data?.className ? { className: String(data.className) } : {}),
            ...(data?.subject ? { subject: String(data.subject) } : {}),
          },
        } as unknown as Href);
        return;
      }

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
          const autoStart = parsed.searchParams.get('autoStart') || undefined;
          const className = parsed.searchParams.get('className') || undefined;
          const subject = parsed.searchParams.get('subject') || undefined;
          const lessonTitle = parsed.searchParams.get('lessonTitle') || undefined;
          const action = parsed.searchParams.get('action') || undefined;
          const recordingId = parsed.searchParams.get('recordingId') || undefined;
          const localSessionId = parsed.searchParams.get('localSessionId') || undefined;
          router.push({
            pathname: '/classroom-live',
            params: {
              ...(autoStart || action ? { nonce: String(Date.now()) } : {}),
              ...(autoStart ? { autoStart } : {}),
              ...(className ? { className } : {}),
              ...(subject ? { subject } : {}),
              ...(lessonTitle ? { lessonTitle } : {}),
              ...(action ? { action } : {}),
              ...(recordingId ? { recordingId } : {}),
              ...(localSessionId ? { localSessionId } : {}),
            },
          } as unknown as Href);
          return;
        }
        if (host === 'podium-remote' || host === 'podium') {
          const cls = parsed.searchParams.get('className');
          const subj = parsed.searchParams.get('subject');
          router.push({
            pathname: '/podium-remote',
            params: {
              ...(cls ? { className: cls } : {}),
              ...(subj ? { subject: subj } : {}),
            },
          } as unknown as Href);
          return;
        }
        if (host === 'spark-capture' || host === 'parent-reply' || host === 'praise-card') {
          const openMap: Record<string, string> = {
            'spark-capture': 'spark',
            'parent-reply': 'parent_reply',
            'praise-card': 'praise',
          };
          router.push({
            pathname: '/(tabs)',
            params: { open: openMap[host] },
          } as unknown as Href);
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
          name="in-app-browser"
          options={{
            headerShown: false,
            presentation: 'fullScreenModal',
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
        <Stack.Screen
          name="templates"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="classroom-studio"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="homework-action"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="cloud-space"
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="podium-remote"
          options={{
            headerShown: false,
          }}
        />
      </Stack>

      {phase === 'ready' ? <UrgentIncomingCallHost /> : null}
      {phase === 'ready' ? <ClassBellPromptHost /> : null}
      {phase === 'ready' ? <GlobalAppControlHost /> : null}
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
    activeRootQueryClient = client;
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
  boundaryCode: {
    fontSize: 12,
    color: '#8A8479',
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
