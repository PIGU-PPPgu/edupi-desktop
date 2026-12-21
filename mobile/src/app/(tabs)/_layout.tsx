import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlobalWalkieTalkieHost } from '@/components/GlobalWalkieTalkieHost';
import { useTheme } from '@/theme';
import {
  SPRING_CONFIGS,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useReducedMotion,
} from '@/ui';
import {
  emitTabScrollToTop,
  getTabBadgeSnapshot,
  subscribeTabBadgeCounts,
} from '@/utils/tabScrollToTop';

type ExpoTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

interface TabSpec {
  name: string;
  label: string;
  icon: SFSymbol;
  activeIcon: SFSymbol;
}

const TAB_SPECS: readonly TabSpec[] = [
  { name: 'index', label: '首页', icon: 'house', activeIcon: 'house.fill' },
  {
    name: 'tasks',
    label: '工作区',
    icon: 'rectangle.split.3x1',
    activeIcon: 'rectangle.split.3x1.fill',
  },
  {
    name: 'homeroom',
    label: '班务',
    icon: 'square.grid.2x2',
    activeIcon: 'square.grid.2x2.fill',
  },
  { name: 'classes', label: '班级', icon: 'person.2', activeIcon: 'person.2.fill' },
  {
    name: 'workbench',
    label: '积累',
    icon: 'books.vertical',
    activeIcon: 'books.vertical.fill',
  },
];

function TabBarItem({
  spec,
  isFocused,
  badgeCount = 0,
  onPress,
}: {
  spec: TabSpec;
  isFocused: boolean;
  badgeCount?: number;
  onPress: () => void;
}) {
  const { colors, isPiPlanet } = useTheme();
  const reduced = useReducedMotion();
  const [iconScale] = useState(() => new RNAnimated.Value(1));
  const wasFocusedRef = useRef(isFocused);

  useEffect(() => {
    const prev = wasFocusedRef.current;
    wasFocusedRef.current = isFocused;
    if (reduced) {
      iconScale.setValue(1);
      return;
    }
    if (!prev && isFocused) {
      iconScale.setValue(0.93);
      RNAnimated.spring(iconScale, {
        toValue: 1,
        ...SPRING_CONFIGS.pressOut,
      }).start();
    }
  }, [iconScale, isFocused, reduced]);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={spec.label}
      onPress={onPress}
      onPressIn={() => {
        if (reduced) return;
        RNAnimated.spring(iconScale, {
          toValue: 0.9,
          ...SPRING_CONFIGS.pressIn,
        }).start();
      }}
      onPressOut={() => {
        if (reduced) return;
        RNAnimated.spring(iconScale, {
          toValue: 1,
          ...SPRING_CONFIGS.pressOut,
        }).start();
      }}
      style={styles.tabItem}>
      <RNAnimated.View style={[styles.tabIconWrap, { transform: [{ scale: iconScale }] }]}>
        <SymbolIcon
          name={isFocused ? spec.activeIcon : spec.icon}
          size={20}
          color={isFocused ? colors.accent : colors.textDim}
          weight={isFocused ? 'semibold' : 'regular'}
        />
        {badgeCount > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.tabBadgePill,
              {
                backgroundColor: colors.accent,
                borderColor: colors.canvasPlain,
              },
            ]}>
            <Text style={styles.tabBadgeText}>{badgeCount > 9 ? '9+' : String(badgeCount)}</Text>
          </View>
        ) : null}
      </RNAnimated.View>
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: isFocused ? (isPiPlanet ? colors.accent : colors.text) : colors.textDim,
            fontWeight: isFocused ? '700' : '500',
          },
        ]}>
        {spec.label}
      </Text>
    </Pressable>
  );
}

function NotionTabBar({ state, emitter, navigateToTab }: ExpoTabBarProps) {
  const { colors, isDark, shadows } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [barWidth, setBarWidth] = useState(0);
  const [badgeCounts, setBadgeCounts] = useState<Record<string, number>>(() => getTabBadgeSnapshot());
  const hasMeasuredRef = useRef(false);

  useEffect(() => subscribeTabBadgeCounts(setBadgeCounts), []);

  const visibleRoutes = state.routes.filter((r) => TAB_SPECS.some((spec) => spec.name === r.name));
  const activeRouteName = state.routes[state.index]?.name;
  const activeIdx = Math.max(
    0,
    visibleRoutes.findIndex((r) => r.name === activeRouteName),
  );

  const slotWidth = visibleRoutes.length > 0 ? barWidth / visibleRoutes.length : 0;
  const [indicatorX] = useState(() => new RNAnimated.Value(0));

  useEffect(() => {
    if (slotWidth <= 0) return;
    const target = activeIdx * slotWidth;
    if (!hasMeasuredRef.current || reduced) {
      hasMeasuredRef.current = true;
      indicatorX.setValue(target);
      return;
    }
    RNAnimated.spring(indicatorX, {
      toValue: target,
      ...SPRING_CONFIGS.snappy,
    }).start();
  }, [activeIdx, indicatorX, reduced, slotWidth]);

  const handleLayout = (event: LayoutChangeEvent) => {
    setBarWidth(event.nativeEvent.layout.width);
  };

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.bar,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          borderTopColor: colors.separator,
        },
      ]}>
      <BlurView
        intensity={82}
        tint={isDark ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: colors.glassTint,
          },
        ]}
      />

      {slotWidth > 0 ? (
        <RNAnimated.View
          pointerEvents="none"
          style={[
            styles.indicatorTrack,
            { width: slotWidth, transform: [{ translateX: indicatorX }] },
          ]}>
          <View
            style={[
              styles.indicatorPillow,
              !isDark && shadows.sm,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.accentBorder,
              },
            ]}
          />
        </RNAnimated.View>
      ) : null}

      <View style={styles.row}>
        {visibleRoutes.map((route) => {
          const spec = TAB_SPECS.find((item) => item.name === route.name)!;
          const isFocused = route.name === activeRouteName;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              triggerSelectionHaptic();
              navigateToTab(route.key);
            } else if (isFocused && !event.defaultPrevented) {
              triggerLightHaptic();
              emitTabScrollToTop(route.name);
            }
          };

          return (
            <TabBarItem
              key={route.key}
              spec={spec}
              isFocused={isFocused}
              badgeCount={badgeCounts[route.name] ?? 0}
              onPress={onPress}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        tabBar={(props) => <NotionTabBar {...props} />}
        screenOptions={{
          headerShown: false,
        }}>
        <Tabs.Screen name="index" options={{ title: '首页' }} />
        <Tabs.Screen name="tasks" options={{ title: '工作区' }} />
        <Tabs.Screen name="homeroom" options={{ title: '班务' }} />
        <Tabs.Screen name="classes" options={{ title: '班级' }} />
        <Tabs.Screen name="workbench" options={{ title: '积累' }} />
      </Tabs>
      <GlobalWalkieTalkieHost />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  indicatorTrack: {
    position: 'absolute',
    top: 6,
    left: 0,
    alignItems: 'center',
    zIndex: 0,
  },
  indicatorPillow: {
    width: 58,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 6,
    zIndex: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 44,
  },
  tabIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgePill: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 15,
    height: 15,
    borderRadius: 7.5,
    paddingHorizontal: 3,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
});
