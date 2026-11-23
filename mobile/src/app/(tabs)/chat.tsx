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
  GildedShimmer,
  Pill,
  PiMascot,
  Screen,
  SymbolIcon,
  useToast,
} from '@/ui';

const STARTER_PROMPTS = [
  { label: '总结本周班级学情亮点', tone: 'honey' as const, icon: 'sparkles' as const },
  { label: '生成一次函数随堂小测', tone: 'mint' as const, icon: 'doc.text.fill' as const },
  { label: '整理明天家长会要点', tone: 'peach' as const, icon: 'list.bullet.clipboard.fill' as const },
];

export default function ChatScreen() {
  const { colors, fonts, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const ringScale = useSharedValue(1);
  const ringOpacity = useSharedValue(0.45);

  useEffect(() => {
    ringScale.set(
      withRepeat(
        withSequence(
          withTiming(1.16, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.96, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    ringOpacity.set(
      withRepeat(
        withSequence(
          withTiming(0.14, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.48, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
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
      eyebrow="AGENT · RUNTIME RELAY"
      largeTitleTrailing={<Pill label="桌面优先 · 云端待命" tone="mint" dot pulse />}>
      <Animated.View
        entering={FadeInDown.delay(40).springify().damping(18)}
        style={[
          styles.stageCard,
          {
            backgroundColor: colors.surface,
            borderRadius: radii.lg,
            borderColor: colors.borderStrong,
          },
        ]}>
        <LinearGradient
          colors={
            isDark
              ? ['#182034', '#161926', '#241D15']
              : ['#FDFBF5', '#F7EFDD', '#EEE1C4']
          }
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[styles.corner, styles.cornerTL, { borderColor: colors.borderStrong }]} />
          <View style={[styles.corner, styles.cornerTR, { borderColor: colors.borderStrong }]} />
          <View style={[styles.corner, styles.cornerBL, { borderColor: colors.borderStrong }]} />
          <View style={[styles.corner, styles.cornerBR, { borderColor: colors.borderStrong }]} />
        </View>
        <GildedShimmer intervalMs={4400} />

        <View style={styles.mascotStage}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.auraRing,
              {
                borderColor: colors.accent,
                backgroundColor: colors.accentSoft,
              },
              pulseStyle,
            ]}
          />
          <PiMascot size={126} mood="thinking" interactive sparkles />
        </View>

        <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
          小派 AI 协作者待命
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
        <Text
          style={[
            typography.caption2,
            { color: colors.textMuted, fontFamily: fonts.mono, paddingHorizontal: 4 },
          ]}>
          QUICK COMMANDS
        </Text>
        <View style={{ gap: 10 }}>
          {STARTER_PROMPTS.map((item, idx) => (
            <Card
              key={item.label}
              tone={item.tone}
              padding="md"
              enteringDelay={110 + idx * 50}
              onPress={() => showToast('实时 AI 对话将在下一步接入', 'info')}>
              <View style={styles.promptRow}>
                <View
                  style={[
                    styles.promptIcon,
                    {
                      backgroundColor: colors.candy[item.tone].soft,
                      borderColor: colors.candy[item.tone].border,
                    },
                  ]}>
                  <SymbolIcon
                    name={item.icon}
                    size={15}
                    color={colors.candy[item.tone].fg}
                    weight="semibold"
                  />
                </View>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                  {item.label}
                </Text>
                <SymbolIcon name="arrow.up.right" size={13} color={colors.candy[item.tone].fg} weight="bold" />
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
    paddingVertical: 26,
    paddingHorizontal: 20,
    gap: 8,
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  corner: {
    position: 'absolute',
    width: 11,
    height: 11,
  },
  cornerTL: {
    top: 8,
    left: 8,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderTopLeftRadius: 3,
  },
  cornerTR: {
    top: 8,
    right: 8,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderTopRightRadius: 3,
  },
  cornerBL: {
    bottom: 8,
    left: 8,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    borderBottomLeftRadius: 3,
  },
  cornerBR: {
    bottom: 8,
    right: 8,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    borderBottomRightRadius: 3,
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
    width: 130,
    height: 130,
    borderRadius: 65,
    borderWidth: 1.5,
  },
  promptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  promptIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
