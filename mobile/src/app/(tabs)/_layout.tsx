import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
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
import { SymbolIcon, triggerSelectionHaptic } from '@/ui';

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

function NotionTabBar({ state, emitter, navigateToTab }: ExpoTabBarProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);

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
    RNAnimated.spring(indicatorX, {
      toValue: activeIdx * slotWidth,
      useNativeDriver: true,
      tension: 180,
      friction: 22,
    }).start();
  }, [activeIdx, indicatorX, slotWidth]);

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
              styles.indicatorBar,
              { backgroundColor: colors.accent },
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
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={spec.label}
              onPress={onPress}
              style={styles.tabItem}>
              <SymbolIcon
                name={isFocused ? spec.activeIcon : spec.icon}
                size={20}
                color={isFocused ? colors.text : colors.textDim}
                weight={isFocused ? 'semibold' : 'regular'}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: isFocused ? colors.text : colors.textDim,
                    fontWeight: isFocused ? '600' : '400',
                  },
                ]}>
                {spec.label}
              </Text>
            </Pressable>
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
    top: 0,
    left: 0,
    alignItems: 'center',
    zIndex: 2,
  },
  indicatorBar: {
    width: 24,
    height: 2,
    borderRadius: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 9,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 44,
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
