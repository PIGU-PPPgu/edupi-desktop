import { BlurView } from 'expo-blur';
import React from 'react';
import {
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

export const COMPACT_NAV_HEIGHT = 44;

export function useLargeTitleScroll() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });
  return { scrollY, onScroll };
}

interface LargeTitleNavBarProps {
  title: string;
  scrollY: SharedValue<number>;
  left?: React.ReactNode;
  right?: React.ReactNode;
}

export function LargeTitleNavBar({ title, scrollY, left, right }: LargeTitleNavBarProps) {
  const { colors, isDark, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  const barBackdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [20, 44], [0, 1], Extrapolation.CLAMP),
  }));

  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [28, 52], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(scrollY.value, [28, 52], [6, 0], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.navBar,
        {
          height: insets.top + COMPACT_NAV_HEIGHT,
          paddingTop: insets.top,
          paddingHorizontal: spacing.md,
        },
      ]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.separator,
          },
          barBackdropStyle,
        ]}>
        <BlurView
          intensity={75}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFillObject}
        />
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: colors.glassTint },
          ]}
        />
      </Animated.View>

      <View style={styles.navLeft}>{left}</View>

      <Animated.Text
        numberOfLines={1}
        style={[
          typography.headline,
          styles.compactTitle,
          { color: colors.text },
          compactTitleStyle,
        ]}>
        {title}
      </Animated.Text>

      <View style={styles.navRight}>{right}</View>
    </View>
  );
}

interface LargeTitleHeaderProps {
  title: string;
  eyebrow?: string;
  scrollY: SharedValue<number>;
  trailing?: React.ReactNode;
  style?: ViewStyle;
}

export function LargeTitleHeader({
  title,
  eyebrow,
  scrollY,
  trailing,
  style,
}: LargeTitleHeaderProps) {
  const { colors, typography } = useTheme();

  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [12, 44], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(scrollY.value, [-80, 0], [1.04, 1], Extrapolation.CLAMP),
      },
      {
        translateY: interpolate(scrollY.value, [0, 44], [0, -6], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <Animated.View style={[styles.largeTitleBlock, largeTitleStyle, style]}>
      {eyebrow ? (
        <Text
          numberOfLines={1}
          style={[
            typography.footnote,
            {
              color: colors.textMuted,
              fontWeight: '600',
              letterSpacing: 0.2,
              marginBottom: 2,
            },
          ]}>
          {eyebrow}
        </Text>
      ) : null}
      <View style={styles.largeTitleRow}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[typography.largeTitle, { color: colors.text, flexShrink: 1 }]}>
          {title}
        </Text>
        {trailing}
      </View>
    </Animated.View>
  );
}

interface ScreenProps {
  title: string;
  eyebrow?: string;
  headerLeft?: React.ReactNode;
  headerRight?: React.ReactNode;
  largeTitleTrailing?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
  footerSpace?: number;
  background?: 'grouped' | 'plain';
  contentStyle?: ViewStyle;
  onScrollEvent?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

export function Screen({
  title,
  eyebrow,
  headerLeft,
  headerRight,
  largeTitleTrailing,
  refreshing = false,
  onRefresh,
  children,
  footerSpace,
  background = 'grouped',
  contentStyle,
}: ScreenProps) {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const { scrollY, onScroll } = useLargeTitleScroll();

  const bottomPadding =
    footerSpace ?? insets.bottom + (Platform.OS === 'ios' ? 92 : 76);

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: background === 'plain' ? colors.canvasPlain : colors.canvas,
        },
      ]}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              progressViewOffset={insets.top + COMPACT_NAV_HEIGHT}
            />
          ) : undefined
        }
        contentContainerStyle={[
          {
            paddingTop: insets.top + COMPACT_NAV_HEIGHT + 6,
            paddingHorizontal: spacing.md,
            paddingBottom: bottomPadding,
            gap: spacing.lg,
          },
          contentStyle,
        ]}>
        <LargeTitleHeader
          title={title}
          eyebrow={eyebrow}
          scrollY={scrollY}
          trailing={largeTitleTrailing}
        />
        {children}
      </Animated.ScrollView>

      <LargeTitleNavBar
        title={title}
        scrollY={scrollY}
        left={headerLeft}
        right={headerRight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  navBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 50,
  },
  navLeft: {
    minWidth: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
  },
  compactTitle: {
    flex: 1,
    textAlign: 'center',
  },
  navRight: {
    minWidth: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  largeTitleBlock: {
    paddingHorizontal: 4,
    paddingBottom: 2,
  },
  largeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
});
