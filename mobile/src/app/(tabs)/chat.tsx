import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';
import {
  Card,
  Pill,
  PiMascot,
  Screen,
  SymbolIcon,
  useToast,
} from '@/ui';

const STARTER_PROMPTS = [
  { label: '总结本周班级学情亮点', tone: 'sky' as const, icon: 'sparkles' as const },
  { label: '准备一次函数随堂小测', tone: 'peach' as const, icon: 'doc.text.fill' as const },
  { label: '整理明天家长会重点', tone: 'mint' as const, icon: 'list.bullet.clipboard.fill' as const },
];

export default function ChatScreen() {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const ringScale = useSharedValue(1);
  const ringOpacity = useSharedValue(0.45);

  useEffect(() => {
    ringScale.set(
      withRepeat(
        withSequence(
          withTiming(1.16, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.98, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    ringOpacity.set(
      withRepeat(
        withSequence(
          withTiming(0.18, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.5, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [ringOpacity, ringScale]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  return (
    <Screen
      title="对话"
      eyebrow="小派 AI 协作"
      largeTitleTrailing={<Pill label="桌面优先 · 云端待命" tone="mint" dot pulse />}>
      <Animated.View
        entering={FadeInDown.delay(40).springify().damping(16)}
        style={[
          styles.stageCard,
          {
            backgroundColor: colors.surface,
            borderRadius: radii.xl,
            borderColor: colors.candy.berry.border,
            borderBottomColor: colors.candy.berry.lip,
            shadowColor: colors.shadowColor,
          },
        ]}>
        <LinearGradient
          colors={
            isDark
              ? ['#292659', '#1F1D3A']
              : ['#ECE8FF', '#FFF5E8']
          }
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.mascotStage}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.auraRing,
              {
                borderColor: colors.candy.berry.bg,
                backgroundColor: colors.candy.berry.soft,
              },
              pulseStyle,
            ]}
          />
          <PiMascot size={126} mood="thinking" interactive sparkles />
        </View>

        <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
          小派正在准备上线
        </Text>
        <Text
          style={[
            typography.footnote,
            { color: colors.textMuted, textAlign: 'center', maxWidth: 280 },
          ]}>
          桌面在线时优先本地实时执行，离线时由云端无缝接力。
        </Text>
      </Animated.View>

      <View style={{ gap: spacing.xs }}>
        <Text style={[typography.caption1, { color: colors.textMuted, paddingHorizontal: 4 }]}>
          常用协作灵感
        </Text>
        <View style={{ gap: 10 }}>
          {STARTER_PROMPTS.map((item, idx) => (
            <Card
              key={item.label}
              tone={item.tone}
              padding="md"
              enteringDelay={120 + idx * 55}
              onPress={() => showToast('实时 AI 对话将在下一步接入', 'info')}>
              <View style={styles.promptRow}>
                <View
                  style={[
                    styles.promptIcon,
                    { backgroundColor: colors.candy[item.tone].bg },
                  ]}>
                  <SymbolIcon name={item.icon} size={15} color="#FFFFFF" weight="bold" />
                </View>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                  {item.label}
                </Text>
                <SymbolIcon name="arrow.up.right" size={14} color={colors.candy[item.tone].fg} weight="bold" />
              </View>
            </Card>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stageCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 8,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  mascotStage: {
    width: 152,
    height: 152,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  auraRing: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 2,
  },
  promptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  promptIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
