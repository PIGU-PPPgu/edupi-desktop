import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useExecuteConnectorActionMutation } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

export interface ConnectorActionProposal {
  id: string;
  connector_id: string;
  connector_name: string;
  configured?: boolean;
  title?: string;
  content: string;
  repo?: string;
}

export function extractConnectorActionsFromMarkdown(markdown: string): {
  cleanMarkdown: string;
  actions: ConnectorActionProposal[];
} {
  if (!markdown || !markdown.includes('edupi-connector-action')) {
    return { cleanMarkdown: markdown, actions: [] };
  }
  const actions: ConnectorActionProposal[] = [];
  const cleanMarkdown = markdown
    .replace(/```edupi-connector-action\s*\n([\s\S]*?)\n```/gu, (_match, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as Partial<ConnectorActionProposal>;
        if (
          typeof parsed.connector_id === 'string' &&
          typeof parsed.content === 'string' &&
          parsed.content.trim().length > 0
        ) {
          actions.push({
            id: typeof parsed.id === 'string' ? parsed.id : `conn-${actions.length + 1}`,
            connector_id: parsed.connector_id,
            connector_name:
              typeof parsed.connector_name === 'string'
                ? parsed.connector_name
                : parsed.connector_id,
            configured: parsed.configured !== false,
            title: typeof parsed.title === 'string' ? parsed.title : undefined,
            content: parsed.content.trim(),
            repo: typeof parsed.repo === 'string' ? parsed.repo : undefined,
          });
        }
      } catch {
        // Ignore partial streaming block until closing fence arrives
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanMarkdown, actions };
}

function ConnectorActionItem({
  proposal,
  onOpenConnectors,
}: {
  proposal: ConnectorActionProposal;
  onOpenConnectors?: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const executeMutation = useExecuteConnectorActionMutation();

  const [title, setTitle] = useState(proposal.title || '');
  const [content, setContent] = useState(proposal.content);
  const [editing, setEditing] = useState(false);
  const [sentSummary, setSentSummary] = useState<string | null>(null);

  const handleConfirmSend = async () => {
    if (!content.trim()) {
      showToast('发送内容不能为空', 'warning');
      return;
    }
    try {
      const res = await executeMutation.mutateAsync({
        connectorId: proposal.connector_id,
        title: title.trim() || undefined,
        content: content.trim(),
        repo: proposal.repo,
      });
      setSentSummary(res.summary || `已发送到 ${proposal.connector_name}`);
      setEditing(false);
      triggerSuccessHaptic();
      showToast(res.summary || '发送成功', 'success');
    } catch (err) {
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '发送失败';
      showToast(msg, 'error');
    }
  };

  return (
    <Card variant="elevated" padding="sm">
      <View style={{ gap: spacing.xs }}>
        <View style={styles.headerRow}>
          <SymbolIcon name="paperplane.fill" size={13} color={colors.accent} />
          <Text style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
            {proposal.connector_name} · 人工确认发送
          </Text>
          <Pill
            label={sentSummary ? '已发送' : proposal.configured ? '待确认' : '需先配置'}
            tone={sentSummary ? 'success' : 'accent'}
          />
        </View>

        {editing ? (
          <View style={{ gap: 8 }}>
            {proposal.connector_id !== 'flomo' ? (
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="标题（可选）"
                placeholderTextColor={colors.textDim}
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.sm,
                  },
                ]}
              />
            ) : null}
            <TextInput
              value={content}
              onChangeText={setContent}
              multiline
              placeholder="发送内容"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                styles.multiline,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.sm,
                },
              ]}
            />
          </View>
        ) : (
          <View
            style={[
              styles.previewBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.sm,
              },
            ]}>
            {title ? (
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                {title}
              </Text>
            ) : null}
            <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
              {content}
            </Text>
          </View>
        )}

        {sentSummary ? (
          <View style={styles.receiptRow}>
            <SymbolIcon name="checkmark.circle.fill" size={14} color={colors.success} />
            <Text style={[typography.caption1, { color: colors.success, fontWeight: '600', flex: 1 }]}>
              {sentSummary}
            </Text>
          </View>
        ) : (
          <View style={styles.actionsRow}>
            <Button
              title={editing ? '完成修改' : '修改内容'}
              variant="secondary"
              size="sm"
              onPress={() => setEditing((v) => !v)}
            />
            {!proposal.configured && onOpenConnectors ? (
              <Button
                title={`先配置 ${proposal.connector_name}`}
                variant="primary"
                size="sm"
                onPress={onOpenConnectors}
                style={{ flex: 1 }}
              />
            ) : (
              <Button
                title={executeMutation.isPending ? '发送中…' : `确认发送到${proposal.connector_name}`}
                variant="primary"
                size="sm"
                loading={executeMutation.isPending}
                onPress={() => void handleConfirmSend()}
                style={{ flex: 1 }}
              />
            )}
          </View>
        )}
      </View>
    </Card>
  );
}

export function ConnectorActionBatchGroup({
  actions,
  onOpenConnectors,
}: {
  actions: ConnectorActionProposal[];
  onOpenConnectors?: () => void;
}) {
  if (actions.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      {actions.map((proposal) => (
        <ConnectorActionItem
          key={proposal.id}
          proposal={proposal}
          onOpenConnectors={onOpenConnectors}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13.5,
  },
  multiline: {
    minHeight: 82,
    textAlignVertical: 'top',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
});
