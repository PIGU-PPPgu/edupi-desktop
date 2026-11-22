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
import Svg, { Circle, Path } from 'react-native-svg';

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
    opacity: interpolate(scrollY.value, [0, 180], [1, 0.15], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(scrollY.value, [-100, 0, 220], [22, 0, -54], Extrapolation.CLAMP),
      },
      {
        scale: interpolate(scrollY.value, [-100, 0], [1.08, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.backdropHost, parallaxStyle]}>
      <LinearGradient
        colors={
          isDark
            ? ['rgba(75, 108, 224, 0.24)', 'rgba(140, 92, 255, 0.12)', 'rgba(21, 20, 40, 0)']
            : ['rgba(181, 214, 255, 0.36)', 'rgba(255, 224, 184, 0.20)', 'rgba(255, 251, 244, 0)']
        }
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={styles.backdropGradient}
      />
      <Svg
        width="100%"
        height={240}
        viewBox="0 0 390 240"
        preserveAspectRatio="xMidYMin slice"
        style={styles.backdropSvg}>
        {isDark ? (
          <>
            <Circle cx="52" cy="64" r="3" fill="#FFE699" opacity={0.55} />
            <Circle cx="332" cy="78" r="2.5" fill="#A7C4FF" opacity={0.6} />
            <Circle cx="282" cy="46" r="2" fill="#FFA8C8" opacity={0.5} />
            <Path
              d="M342 122 L344.2 127.8 L350 130 L344.2 132.2 L342 138 L339.8 132.2 L334 130 L339.8 127.8 Z"
              fill="#FFE48F"
              opacity={0.45}
            />
            <Path
              d="M78 134 L79.6 138.4 L84 140 L79.6 141.6 L78 146 L76.4 141.6 L72 140 L76.4 138.4 Z"
              fill="#A7C4FF"
              opacity={0.35}
            />
          </>
        ) : (
          <>
            {/* Soft floating cartoon clouds */}
            <Path
              d="M276 82 C279 70, 294 67, 304 72 C313 64, 331 67, 335 79 C346 80, 353 89, 352 99 C351 108, 343 114, 333 114 L278 114 C267 114, 260 107, 260 97 C260 89, 267 83, 276 82 Z"
              fill="#FFFFFF"
              opacity={0.58}
            />
            <Path
              d="M24 128 C27 120, 37 118, 44 122 C50 117, 62 119, 65 127 C72 128, 77 134, 76 141 C75 147, 70 151, 63 151 L26 151 C18 151, 13 146, 13 139 C13 133, 18 129, 24 128 Z"
              fill="#FFFFFF"
              opacity={0.48}
            />
            <Path
              d="M330 48 L332 53 L337 55 L332 57 L330 62 L328 57 L323 55 L328 53 Z"
              fill="#FFC745"
              opacity={0.65}
            />
          </>
        )}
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
        scale: interpolate(scrollY.value, [30, 56], [0.92, 1], Extrapolation.CLAMP),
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
  const { colors, typography } = useTheme();

  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [12, 46], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(scrollY.value, [-90, 0], [1.06, 1], Extrapolation.CLAMP),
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
            typography.footnote,
            {
              color: colors.textMuted,
              fontWeight: '700',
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
    height: 280,
    overflow: 'hidden',
  },
  backdropGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 280,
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
