import { BlurView } from 'expo-blur';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { subscribeTabScrollToTop } from '@/utils/tabScrollToTop';

export const COMPACT_NAV_HEIGHT = 44;

export function useLargeTitleScroll() {
  const [scrollY] = useState(() => new RNAnimated.Value(0));
  const onScroll = RNAnimated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: true },
  );
  return { scrollY, onScroll };
}

interface LargeTitleNavBarProps {
  title?: string;
  scrollY: RNAnimated.Value;
  left?: React.ReactNode;
  right?: React.ReactNode;
}

export function LargeTitleNavBar({ title, scrollY, left, right }: LargeTitleNavBarProps) {
  const { colors, isDark, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();

  const barBackdropOpacity = scrollY.interpolate({
    inputRange: [20, 44],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const compactTitleOpacity = scrollY.interpolate({
    inputRange: [28, 52],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const compactTitleY = scrollY.interpolate({
    inputRange: [28, 52],
    outputRange: [6, 0],
    extrapolate: 'clamp',
  });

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
      <RNAnimated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.separator,
            opacity: barBackdropOpacity,
          },
        ]}>
        <BlurView
          intensity={75}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.glassTint },
          ]}
        />
      </RNAnimated.View>

      <View style={styles.navLeft}>{left}</View>

      {title ? (
        <RNAnimated.Text
          numberOfLines={1}
          style={[
            typography.headline,
            styles.compactTitle,
            {
              color: colors.text,
              opacity: compactTitleOpacity,
              transform: [{ translateY: compactTitleY }],
            },
          ]}>
          {title}
        </RNAnimated.Text>
      ) : (
        <View style={styles.compactTitle} />
      )}

      <View style={styles.navRight}>{right}</View>
    </View>
  );
}

interface LargeTitleHeaderProps {
  title: string;
  eyebrow?: string;
  scrollY: RNAnimated.Value;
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

  const largeTitleOpacity = scrollY.interpolate({
    inputRange: [12, 44],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const largeTitleY = scrollY.interpolate({
    inputRange: [0, 44],
    outputRange: [0, -6],
    extrapolate: 'clamp',
  });

  return (
    <RNAnimated.View
      style={[
        styles.largeTitleBlock,
        { opacity: largeTitleOpacity, transform: [{ translateY: largeTitleY }] },
        style,
      ]}>
      {eyebrow ? (
        <Text
          numberOfLines={1}
          style={[
            typography.footnote,
            {
              color: colors.textMuted,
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
    </RNAnimated.View>
  );
}

interface ScreenProps {
  title?: string;
  /** Hide redundant large/compact page title (ideal for bottom-tab root screens). */
  hideTitle?: boolean;
  eyebrow?: string;
  /**
   * Pigou UI design contract omits decorative eyebrow subtitles on bottom-tab screens by default.
   * Set true only when an explicit contextual strip is required above the first card.
   */
  showEyebrowWhenTitleHidden?: boolean;
  headerLeft?: React.ReactNode;
  headerRight?: React.ReactNode;
  largeTitleTrailing?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
  footerSpace?: number;
  background?: 'grouped' | 'plain';
  contentStyle?: ViewStyle;
  /** M108: Active bottom-tab route name; enables iOS-native tap-again scroll-to-top. */
  scrollToTopKey?: string;
  onScrollEvent?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

export function Screen({
  title = '',
  hideTitle = false,
  eyebrow,
  showEyebrowWhenTitleHidden = false,
  headerLeft,
  headerRight,
  largeTitleTrailing,
  refreshing = false,
  onRefresh,
  children,
  footerSpace,
  background = 'grouped',
  contentStyle,
  scrollToTopKey,
}: ScreenProps) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { scrollY, onScroll } = useLargeTitleScroll();
  const scrollViewRef = useRef<React.ComponentRef<typeof RNAnimated.ScrollView> | null>(null);

  useEffect(() => {
    if (!scrollToTopKey) return;
    return subscribeTabScrollToTop(scrollToTopKey, () => {
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    });
  }, [scrollToTopKey]);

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
      <RNAnimated.ScrollView
        ref={scrollViewRef}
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
              tintColor={colors.textMuted}
              progressViewOffset={insets.top + COMPACT_NAV_HEIGHT}
            />
          ) : undefined
        }
        contentContainerStyle={[
          {
            paddingTop: insets.top + COMPACT_NAV_HEIGHT + (hideTitle ? 4 : 8),
            paddingHorizontal: spacing.md,
            paddingBottom: bottomPadding,
            gap: spacing.lg,
          },
          contentStyle,
        ]}>
        {hideTitle ? (
          (showEyebrowWhenTitleHidden && eyebrow) || largeTitleTrailing ? (
            <View style={styles.compactContextRow}>
              {showEyebrowWhenTitleHidden && eyebrow ? (
                <Text
                  numberOfLines={1}
                  style={[typography.footnote, { color: colors.textMuted, flexShrink: 1 }]}>
                  {eyebrow}
                </Text>
              ) : null}
              {largeTitleTrailing}
            </View>
          ) : null
        ) : (
          <LargeTitleHeader
            title={title}
            eyebrow={eyebrow}
            scrollY={scrollY}
            trailing={largeTitleTrailing}
          />
        )}
        {children}
      </RNAnimated.ScrollView>

      <LargeTitleNavBar
        title={hideTitle ? undefined : title}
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
  compactContextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 2,
    gap: 12,
  },
});
