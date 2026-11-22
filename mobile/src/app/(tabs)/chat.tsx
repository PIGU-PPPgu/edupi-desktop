import React from 'react';
import { View } from 'react-native';

import { EmptyState, Pill, Screen } from '@/ui';

export default function ChatScreen() {
  return (
    <Screen
      title="对话"
      eyebrow="AI 协作"
      largeTitleTrailing={<Pill label="即将开放" tone="neutral" dot />}>
      <View style={{ marginTop: 24 }}>
        <EmptyState
          icon="bubble.left.and.text.bubble.right"
          title="AI 对话即将接入"
          message="优先转发至在线桌面端执行，桌面离线时由云端 Agent 接管。"
        />
      </View>
    </Screen>
  );
}
