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
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SessionProvider, useSession } from '@/state/session';
import { WslhSessionProvider } from '@/state/wslhSession';
import { ThemeSkinProvider, useTheme } from '@/theme';
import { BrandMark, DissolveOrb, DotMatrixLoader, ToastProvider } from '@/ui';
import { ensureNotificationSetup } from '@/utils/notifications';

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

  // Register notification permissions / APNs token & route tapped reminders straight to task chat
  useEffect(() => {
    if (phase !== 'ready' || !workspaceId) return;
    void ensureNotificationSetup(workspaceId);
  }, [phase, workspaceId]);

  useEffect(() => {
    if (phase !== 'ready') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | { taskId?: string; taskTitle?: string; sessionId?: string; route?: string }
        | undefined;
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
    });
    return () => sub.remove();
  }, [phase, router]);

  useEffect(() => {
    if (phase === 'restoring') return;
    if (phase === 'unauthenticated' && !inLogin) {
      router.replace('/login');
    } else if (phase === 'ready' && inLogin) {
      router.replace('/(tabs)');
    }
  }, [inLogin, phase, router]);

  useEffect(() => {
    if (phase === 'restoring') return;
    if ((phase === 'unauthenticated' && inLogin) || (phase === 'ready' && !inLogin)) {
      void SplashScreen.hideAsync();
    }
  }, [inLogin, phase]);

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

  const showRestoringCover =
    phase === 'restoring' ||
    (phase === 'unauthenticated' && !inLogin) ||
    (phase === 'ready' && inLogin);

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
      </Stack>

      {showRestoringCover ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.restoringOverlay,
            { backgroundColor: colors.canvasPlain },
          ]}>
          <DissolveOrb state="thinking" size={148} dots={96} />
          <BrandMark size={38} withWordmark style={{ marginTop: 14 }} />
          <DotMatrixLoader size={28} grid={5} style={{ marginTop: 18 }} />
        </View>
      ) : null}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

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
  restoringOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 300,
  },
  boundaryRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    backgroundColor: '#F3EEE3',
    gap: 12,
  },
  boundaryTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111111',
  },
  boundaryMessage: {
    fontSize: 14,
    color: '#635F56',
    textAlign: 'center',
  },
  boundaryBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#D9541E',
  },
  boundaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
