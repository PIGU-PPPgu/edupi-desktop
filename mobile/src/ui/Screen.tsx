import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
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
import Svg, { Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

export const COMPACT_NAV_HEIGHT = 48;

export function useLargeTitleScroll() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });
  return { scrollY, onScroll };
}

export function AmbientSkyBackdrop({ scrollY }: { scrollY: SharedValue<number> }) {
  const { isDark } = useTheme();

  const parallaxStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 180], [1, 0.12], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(scrollY.value, [-100, 0, 220], [18, 0, -48], Extrapolation.CLAMP),
      },
      {
        scale: interpolate(scrollY.value, [-100, 0], [1.06, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.backdropHost, parallaxStyle]}>
      <LinearGradient
        colors={
          isDark
            ? ['rgba(242, 193, 78, 0.11)', 'rgba(45, 212, 191, 0.06)', 'rgba(13, 15, 24, 0)']
            : ['rgba(184, 129, 30, 0.12)', 'rgba(15, 140, 122, 0.05)', 'rgba(245, 239, 226, 0)']
        }
        start={{ x: 0.78, y: 0 }}
        end={{ x: 0.22, y: 1 }}
        style={styles.backdropGradient}
      />
      <Svg
        width="100%"
        height={220}
        viewBox="0 0 390 220"
        preserveAspectRatio="xMidYMin slice"
        style={styles.backdropSvg}>
        {/* Crisp Hermes pixel starlight accents */}
        <Rect x="342" y="54" width="3" height="9" fill={isDark ? '#F2C14E' : '#B8811E'} opacity={isDark ? 0.55 : 0.35} />
        <Rect x="339" y="57" width="9" height="3" fill={isDark ? '#F2C14E' : '#B8811E'} opacity={isDark ? 0.55 : 0.35} />
        <Rect x="296" y="92" width="3" height="3" fill={isDark ? '#2DD4BF' : '#0F8C7A'} opacity={isDark ? 0.55 : 0.35} />
        <Rect x="48" y="80" width="2.5" height="2.5" fill={isDark ? '#F2C14E' : '#B8811E'} opacity={0.4} />
        <Rect x="364" y="114" width="2.5" height="2.5" fill={isDark ? '#F59E42' : '#C86A22'} opacity={0.45} />
      </Svg>
    </Animated.View>
  );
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
    opacity: interpolate(scrollY.value, [20, 48], [0, 1], Extrapolation.CLAMP),
  }));

  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [30, 56], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(scrollY.value, [30, 56], [8, 0], Extrapolation.CLAMP),
      },
      {
        scale: interpolate(scrollY.value, [30, 56], [0.94, 1], Extrapolation.CLAMP),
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
          StyleSheet.absoluteFill,
          {
            borderBottomWidth: 1,
            borderBottomColor: colors.separator,
          },
          barBackdropStyle,
        ]}>
        <BlurView
          intensity={80}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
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
  const { colors, fonts, typography } = useTheme();

  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [12, 46], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(scrollY.value, [-90, 0], [1.05, 1], Extrapolation.CLAMP),
      },
      {
        translateY: interpolate(scrollY.value, [0, 46], [0, -8], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <Animated.View style={[styles.largeTitleBlock, largeTitleStyle, style]}>
      {eyebrow ? (
        <Text
          numberOfLines={1}
          style={[
            typography.caption1,
            {
              color: colors.accent,
              fontFamily: fonts.mono,
              letterSpacing: 0.8,
              marginBottom: 4,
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
    footerSpace ?? insets.bottom + (Platform.OS === 'ios' ? 98 : 80);

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: background === 'plain' ? colors.canvasPlain : colors.canvas,
        },
      ]}>
      <AmbientSkyBackdrop scrollY={scrollY} />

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
            paddingTop: insets.top + COMPACT_NAV_HEIGHT + 8,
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
  backdropHost: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 260,
    overflow: 'hidden',
  },
  backdropGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 260,
  },
  backdropSvg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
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
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  largeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
});
