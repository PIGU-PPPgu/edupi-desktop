import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import {
  BrandMark,
  GroupedList,
  IconButton,
  Pill,
  Row,
  SectionHeader,
  useToast,
} from '@/ui';

const STARTER_PROMPTS = [
  '总结本周班级学情亮点',
  '生成一次函数随堂小测',
  '整理明天家长会发言要点',
];

export default function ChatModalScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState('');

  const handleSend = () => {
    if (!draft.trim()) return;
    showToast('实时 AI 对话将在下一步接入桌面与云端执行', 'info');
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: colors.canvasPlain }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 64,
          paddingHorizontal: spacing.md,
          paddingBottom: spacing.xl,
          gap: spacing.xl,
        }}>
        <View style={styles.hero}>
          <BrandMark size={44} />
          <View style={styles.heroText}>
            <Text style={[typography.title2, { color: colors.text }]}>EduPi AI 协作</Text>
            <Pill label="桌面在线优先 · 离线云端接管" tone="neutral" dot />
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="常用指令" />
          <GroupedList variant="flat">
            {STARTER_PROMPTS.map((prompt) => (
              <Row
                key={prompt}
                title={prompt}
                icon="sparkles"
                chevron
                onPress={() => {
                  setDraft(prompt);
                  showToast('已填入输入框，实时执行将在下一步接入', 'info');
                }}
              />
            ))}
          </GroupedList>
        </View>
      </ScrollView>

      <View
        style={[
          styles.composerWrap,
          {
            borderTopColor: colors.separator,
            backgroundColor: colors.canvasPlain,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}>
        <View
          style={[
            styles.composerBox,
            {
              backgroundColor: colors.surfaceSoft,
              borderRadius: radii.md,
            },
          ]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="问 EduPi 任何教学或班级问题…"
            placeholderTextColor={colors.textDim}
            multiline
            style={[typography.body, styles.input, { color: colors.text }]}
          />
          <IconButton
            icon="arrow.up"
            accessibilityLabel="发送"
            variant={draft.trim() ? 'accent' : 'ghost'}
            size={32}
            disabled={!draft.trim()}
            onPress={handleSend}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 8,
  },
  heroText: {
    gap: 6,
  },
  composerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
    gap: 8,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    paddingVertical: 4,
  },
});
