import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { BrandMark, Card, GroupedList, Pill, Row, Screen, SectionHeader, useToast } from '@/ui';

const STARTER_PROMPTS = [
  '总结本周班级学情亮点',
  '生成一次函数随堂小测',
  '整理明天家长会要点',
];

export default function ChatScreen() {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();

  return (
    <Screen
      title="对话"
      eyebrow="AI 协作"
      largeTitleTrailing={<Pill label="即将接入" tone="neutral" dot />}>
      <Card padding="lg">
        <View style={styles.hero}>
          <BrandMark size={44} />
          <Text style={[typography.title3, { color: colors.text, marginTop: 8 }]}>
            AI 对话即将接入
          </Text>
          <Text
            style={[
              typography.footnote,
              { color: colors.textMuted, textAlign: 'center', maxWidth: 270 },
            ]}>
            桌面在线时优先本地执行，离线时自动切换至云端接管。
          </Text>
        </View>
      </Card>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="常用指令" />
        <GroupedList>
          {STARTER_PROMPTS.map((prompt) => (
            <Row
              key={prompt}
              title={prompt}
              icon="sparkles"
              iconTone="neutral"
              chevron
              onPress={() => showToast('实时 AI 对话将在下一步接入', 'info')}
            />
          ))}
        </GroupedList>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
  },
});
