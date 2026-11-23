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
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SessionProvider, useSession } from '@/state/session';
import { ThemeSkinProvider, useTheme } from '@/theme';
import { BrandMark, ToastProvider } from '@/ui';
import { ensureNotificationSetup } from '@/utils/notifications';

void SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: '(tabs)',
};

function RootNavigator() {
  const { phase, workspaceId } = useSession();
  const { colors, isDark } = useTheme();
  const segments = useSegments();
  const router = useRouter();
  const didDevRouteRef = useRef(false);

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
        | { taskId?: string; taskTitle?: string; sessionId?: string }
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
    if (!__DEV__ || didDevRouteRef.current) return;
    const devRoute = process.env.EXPO_PUBLIC_DEV_INITIAL_ROUTE?.trim();
    if (!devRoute || phase !== 'ready' || inLogin) return;
    didDevRouteRef.current = true;
    const timer = setTimeout(() => {
      if (devRoute.startsWith('/student/') || devRoute === '/chat') {
        router.push(devRoute as Href);
      } else {
        router.replace(devRoute as Href);
      }
    }, 120);
    return () => clearTimeout(timer);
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
            headerShown: true,
            headerTransparent: true,
            headerBackButtonDisplayMode: 'minimal',
            headerTintColor: colors.text,
            headerTitle: 'AI 对话',
            presentation: 'modal',
          }}
        />
        <Stack.Screen
          name="student/[id]"
          options={{
            headerShown: true,
            headerTransparent: true,
            headerBackButtonDisplayMode: 'minimal',
            headerTintColor: colors.text,
            headerTitle: '',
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
          <BrandMark size={56} />
          <ActivityIndicator size="small" color={colors.textMuted} style={{ marginTop: 18 }} />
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
              <ToastProvider>
                <RootNavigator />
              </ToastProvider>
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
});
