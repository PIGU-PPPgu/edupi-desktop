import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { SymbolIcon, triggerSelectionHaptic } from '@/ui';

interface NotionTabBarProps {
  state: {
    index: number;
    routes: readonly { key: string; name: string }[];
  };
  navigation: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault: boolean;
    }) => { defaultPrevented?: boolean };
    navigate: (name: string) => void;
  };
}

interface TabSpec {
  name: string;
  label: string;
  icon: SFSymbol;
  activeIcon: SFSymbol;
}

const TAB_SPECS: readonly TabSpec[] = [
  { name: 'index', label: '今天', icon: 'sun.max', activeIcon: 'sun.max.fill' },
  { name: 'tasks', label: '任务', icon: 'checkmark.square', activeIcon: 'checkmark.square.fill' },
  { name: 'schedule', label: '日程', icon: 'calendar', activeIcon: 'calendar' },
  { name: 'classes', label: '班级', icon: 'person.2', activeIcon: 'person.2.fill' },
  { name: 'workbench', label: '空间', icon: 'square.stack', activeIcon: 'square.stack.fill' },
];

function NotionTabBar({ state, navigation }: NotionTabBarProps) {
  const { colors, isDark, motion } = useTheme();
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);

  const visibleRoutes = state.routes.filter((r) => TAB_SPECS.some((spec) => spec.name === r.name));
  const activeRouteName = state.routes[state.index]?.name;
  const activeIdx = Math.max(
    0,
    visibleRoutes.findIndex((r) => r.name === activeRouteName),
  );

  const slotWidth = visibleRoutes.length > 0 ? barWidth / visibleRoutes.length : 0;
  const indicatorX = useSharedValue(0);

  useEffect(() => {
    if (slotWidth <= 0) return;
    indicatorX.set(withSpring(activeIdx * slotWidth, motion.springSnappy));
  }, [activeIdx, indicatorX, motion.springSnappy, slotWidth]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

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
            backgroundColor: isDark ? 'rgba(25, 25, 25, 0.88)' : 'rgba(255, 255, 255, 0.90)',
          },
        ]}
      />

      {/* Razor-thin animated top active indicator */}
      {slotWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.indicatorTrack,
            { width: slotWidth },
            indicatorStyle,
          ]}>
          <View
            style={[
              styles.indicatorBar,
              { backgroundColor: colors.text },
            ]}
          />
        </Animated.View>
      ) : null}

      <View style={styles.row}>
        {visibleRoutes.map((route) => {
          const spec = TAB_SPECS.find((item) => item.name === route.name)!;
          const isFocused = route.name === activeRouteName;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              triggerSelectionHaptic();
              navigation.navigate(route.name);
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
    <Tabs
      tabBar={(props) => <NotionTabBar {...(props as unknown as NotionTabBarProps)} />}
      screenOptions={{
        headerShown: false,
      }}>
      <Tabs.Screen name="index" options={{ title: '今天' }} />
      <Tabs.Screen name="tasks" options={{ title: '任务' }} />
      <Tabs.Screen name="schedule" options={{ title: '日程' }} />
      <Tabs.Screen name="classes" options={{ title: '班级' }} />
      <Tabs.Screen name="workbench" options={{ title: '空间' }} />
    </Tabs>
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
