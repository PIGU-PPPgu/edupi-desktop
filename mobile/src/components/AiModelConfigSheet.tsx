import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { testAiModelConfig } from '@/api';
import { useAiModelConfigQuery, useSaveAiModelConfigMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface AiModelConfigSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

const PRESETS = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    modelId: 'deepseek-flash',
    hint: 'deepseek-flash / deepseek-v4-pro',
  },
  {
    id: 'zai-coding-cn',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4',
    modelId: 'glm-5-turbo',
    hint: 'glm-5-turbo / glm-5.3',
  },
  {
    id: 'intellicode',
    label: 'Intellicode',
    baseUrl: 'https://api.intellicode.top/v1',
    modelId: 'gpt-5.6-terra',
    hint: 'gpt-5.6-terra / gpt-5.6-sol',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4o-mini',
    hint: '任意 OpenAI 兼容接口',
  },
] as const;

export function AiModelConfigSheet({ visible, onClose, onSaved }: AiModelConfigSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const configQuery = useAiModelConfigQuery(visible);
  const saveMutation = useSaveAiModelConfigMutation();

  const [draftProvider, setDraftProvider] = useState<string | null>(null);
  const [draftBaseUrl, setDraftBaseUrl] = useState<string | null>(null);
  const [draftModelId, setDraftModelId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [draftExtraPrompt, setDraftExtraPrompt] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const cfg = configQuery.data;
  const provider = draftProvider ?? cfg?.provider ?? 'deepseek';
  const baseUrl = draftBaseUrl ?? cfg?.base_url ?? 'https://api.deepseek.com';
  const modelId = draftModelId ?? cfg?.model_id ?? 'deepseek-flash';
  const extraPrompt = draftExtraPrompt ?? cfg?.system_prompt_extra ?? '';

  const handleClose = () => {
    setDraftProvider(null);
    setDraftBaseUrl(null);
    setDraftModelId(null);
    setDraftExtraPrompt(null);
    setApiKey('');
    setTestResult(null);
    onClose();
  };

  const handleSelectPreset = (preset: (typeof PRESETS)[number]) => {
    triggerSelectionHaptic();
    setDraftProvider(preset.id);
    setDraftBaseUrl(preset.baseUrl);
    setDraftModelId(preset.modelId);
    setTestResult(null);
  };

  const handleTest = async () => {
    if (!workspaceId || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAiModelConfig(workspaceId, {
        baseUrl,
        modelId,
        apiKey: apiKey.trim() || undefined,
      });
      triggerSuccessHaptic();
      setTestResult(`连通成功 · ${res.model} · ${res.latency_ms}ms`);
      showToast('模型连通测试通过', 'success');
    } catch (err) {
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '连通测试失败';
      setTestResult(msg);
      showToast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!baseUrl.trim() || !modelId.trim()) {
      triggerErrorHaptic();
      showToast('请填写 Base URL 和模型 ID', 'warning');
      return;
    }
    try {
      await saveMutation.mutateAsync({
        provider,
        baseUrl: baseUrl.trim(),
        modelId: modelId.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        systemPromptExtra: extraPrompt.trim(),
      });
      triggerSuccessHaptic();
      showToast('云端 AI 模型配置已保存', 'success');
      onSaved?.();
      handleClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  return (
    <Sheet
      visible={visible}
      title="云端 AI 模型配置"
      onClose={handleClose}
      trailingLabel={saveMutation.isPending ? '保存中…' : '保存'}
      trailingDisabled={saveMutation.isPending}
      onTrailingPress={() => void handleSave()}>
      {configQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : (
        <View style={{ gap: spacing.lg }}>
          <Card>
            <View style={{ gap: 6 }}>
              <View style={styles.statusHeader}>
                <Pill
                  label={
                    cfg?.active_source === 'workspace'
                      ? '已启用工作区自定义 Key'
                      : cfg?.active_source === 'server_default'
                        ? `默认通道：${cfg.server_default_label || 'DeepSeek'}`
                        : '待配置 API Key'
                  }
                  tone={cfg?.active_source ? 'accent' : 'neutral'}
                  dot
                />
              </View>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                桌面端在线时优先本机执行；桌面端离线时自动走此云端通道，支持实时读取课表、学生档案与写入任务。
              </Text>
            </View>
          </Card>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              快速预设
            </Text>
            <View style={styles.presetRow}>
              {PRESETS.map((preset) => {
                const active = provider === preset.id;
                return (
                  <Pressable
                    key={preset.id}
                    accessibilityRole="button"
                    onPress={() => handleSelectPreset(preset)}
                    style={[
                      styles.presetChip,
                      {
                        borderRadius: radii.sm,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.footnote,
                        {
                          color: active ? colors.accent : colors.text,
                          fontWeight: active ? '600' : '400',
                        },
                      ]}>
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>API Base URL</Text>
              <TextInput
                value={baseUrl}
                onChangeText={setDraftBaseUrl}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://api.deepseek.com"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>模型 ID</Text>
              <TextInput
                value={modelId}
                onChangeText={setDraftModelId}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="deepseek-flash"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>
                API Key{cfg?.key_masked ? `（已保存：${cfg.key_masked}，留空保持不变）` : ''}
              </Text>
              <TextInput
                value={apiKey}
                onChangeText={setApiKey}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder={cfg?.has_custom_key ? '留空沿用已保存的密钥' : 'sk-...'}
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>
                教学风格偏好（可选）
              </Text>
              <TextInput
                value={extraPrompt}
                onChangeText={setDraftExtraPrompt}
                multiline
                placeholder="例如：我是初中数学老师，出题偏好基础+变式两层，解析简洁。"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.multilineInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>
          </View>

          {testResult ? (
            <Text style={[typography.footnote, { color: colors.textMuted }]}>{testResult}</Text>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <Button
              title={testing ? '正在测试连通…' : '测试模型连通'}
              variant="secondary"
              icon="bolt"
              loading={testing}
              onPress={() => void handleTest()}
              fullWidth
            />
            <Button
              title={saveMutation.isPending ? '正在保存…' : '保存并启用'}
              loading={saveMutation.isPending}
              onPress={() => void handleSave()}
              fullWidth
              size="lg"
            />
          </View>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
});
