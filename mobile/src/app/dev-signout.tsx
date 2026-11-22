import { Redirect, useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useSession } from '@/state/session';
import { useTheme } from '@/theme';

export default function DevSignOutRoute() {
  const { signOut } = useSession();
  const { colors } = useTheme();
  const router = useRouter();
  const ranRef = useRef(false);

  useEffect(() => {
    if (!__DEV__ || ranRef.current) return;
    ranRef.current = true;
    void signOut().finally(() => {
      router.replace('/login');
    });
  }, [router, signOut]);

  if (!__DEV__) {
    return <Redirect href="/(tabs)" />;
  }

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.canvasPlain,
      }}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}
