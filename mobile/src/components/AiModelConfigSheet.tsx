import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { testAiModelConfig } from '@/api';
import { VoiceModelConfigSheet } from '@/components/VoiceModelConfigSheet';
import { useBotPrefs } from '@/state/botPrefs';
import { useAiModelConfigQuery, useSaveAiModelConfigMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatRealtimeProviderBadge } from '@/utils/botCallState';

interface AiModelConfigSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
  onOpenVoiceConfig?: () => void;
}

const PRESETS = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4.1-mini',
    hint: 'gpt-4.1-mini / gpt-4o-mini',
  },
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
    id: 'magpie',
    label: 'Magpie 云端默认',
    baseUrl: 'https://api-magpie.intelliedu.cc/v1',
    modelId: 'group/coding-l1',
    hint: 'group/coding-l1（推荐快）/ group/coding-free',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4.1-mini',
    hint: '任意 OpenAI 兼容接口',
  },
] as const;

export function AiModelConfigSheet({
  visible,
  onClose,
  onSaved,
  onOpenVoiceConfig,
}: AiModelConfigSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const botPrefs = useBotPrefs();
  const configQuery = useAiModelConfigQuery(visible);
  const saveMutation = useSaveAiModelConfigMutation();

  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);

  const [draftProvider, setDraftProvider] = useState<string | null>(null);
  const [draftBaseUrl, setDraftBaseUrl] = useState<string | null>(null);
  const [draftModelId, setDraftModelId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [voiceOpenAiKey, setVoiceOpenAiKey] = useState('');
  const [voiceQwenKey, setVoiceQwenKey] = useState('');
  const [imageKey, setImageKey] = useState('');
  const [draftExtraPrompt, setDraftExtraPrompt] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const cfg = configQuery.data;
  const quota = cfg?.quota;
  const savedProfiles = cfg?.saved_profiles || {};
  const provider = draftProvider ?? cfg?.provider ?? 'deepseek';
  const savedForSelected = savedProfiles[provider];
  const selectedHasKey = Boolean(
    savedForSelected?.has_key || (cfg?.provider === provider && cfg?.has_custom_key),
  );
  const selectedKeyMasked =
    savedForSelected?.key_masked || (cfg?.provider === provider ? cfg?.key_masked : null) || null;
  const selectedIsServerDefault = Boolean(cfg?.server_default_available && provider === 'magpie');
  const baseUrl =
    draftBaseUrl ?? savedForSelected?.base_url ?? (cfg?.provider === provider ? cfg?.base_url : undefined) ?? 'https://api.deepseek.com';
  const modelId =
    draftModelId ?? savedForSelected?.model_id ?? (cfg?.provider === provider ? cfg?.model_id : undefined) ?? 'deepseek-flash';
  const extraPrompt = draftExtraPrompt ?? cfg?.system_prompt_extra ?? '';
  const voiceRt = cfg?.voice_realtime;
  const voiceJumpBadge = formatRealtimeProviderBadge(
    voiceRt?.active_provider ?? botPrefs.provider,
    {
      label: voiceRt?.custom?.label ?? botPrefs.customLabel,
      modelId: voiceRt?.custom?.model_id ?? botPrefs.customModelId,
    },
  );

  const handleClose = () => {
    setDraftProvider(null);
    setDraftBaseUrl(null);
    setDraftModelId(null);
    setDraftExtraPrompt(null);
    setApiKey('');
    setVoiceOpenAiKey('');
    setVoiceQwenKey('');
    setImageKey('');
    setTestResult(null);
    onClose();
  };

  const handleSelectPreset = (preset: (typeof PRESETS)[number]) => {
    triggerSelectionHaptic();
    const saved = savedProfiles[preset.id];
    setDraftProvider(preset.id);
    setDraftBaseUrl(saved?.base_url || preset.baseUrl);
    setDraftModelId(saved?.model_id || preset.modelId);
    setApiKey('');
    setTestResult(null);
  };

  const handleTest = async () => {
    if (!workspaceId || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAiModelConfig(workspaceId, {
        provider,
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
    const savingOnlyExtraKeys = Boolean(
      voiceOpenAiKey.trim() || voiceQwenKey.trim() || imageKey.trim(),
    );
    if (!apiKey.trim() && !selectedHasKey && !selectedIsServerDefault && !savingOnlyExtraKeys) {
      triggerErrorHaptic();
      showToast('请先填写当前供应商的 API Key', 'warning');
      return;
    }
    try {
      await saveMutation.mutateAsync({
        provider,
        baseUrl: baseUrl.trim(),
        modelId: modelId.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(voiceOpenAiKey.trim() ? { voiceOpenAiApiKey: voiceOpenAiKey.trim() } : {}),
        ...(voiceQwenKey.trim() ? { voiceQwenApiKey: voiceQwenKey.trim() } : {}),
        ...(imageKey.trim() ? { imageApiKey: imageKey.trim() } : {}),
        systemPromptExtra: extraPrompt.trim(),
      });
      triggerSuccessHaptic();
      showToast(`已 AES-256 加密保存：${modelId.trim()}`, 'success');
      onSaved?.();
      handleClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  return (
    <>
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
              <View style={[styles.statusHeader, { flexWrap: 'wrap', gap: 6 }]}>
                <Pill
                  label={
                    cfg?.active_source === 'workspace'
                      ? `当前生效：${cfg.provider} · ${cfg.model_id}`
                      : cfg?.active_source === 'server_default'
                        ? `当前默认：${cfg.model_id || cfg.server_default_label || 'Magpie'}`
                        : '需先填写自己的 API Key'
                  }
                  tone={cfg?.active_source ? 'accent' : 'warning'}
                  dot
                />
                <Pill label="AES-256-GCM 加密存储" tone="success" size="sm" />
                {quota ? (
                  <Pill
                    label={
                      quota.is_owner
                        ? 'Owner 不限次'
                        : cfg?.has_voice_openai_key || cfg?.has_voice_qwen_key
                          ? '语音自带 Key · 不限次'
                          : `语音免费体验余 ${quota.voice_trial_remaining}/${quota.voice_trial_limit} 次`
                    }
                    tone={quota.is_owner ? 'accent' : 'neutral'}
                    size="sm"
                  />
                ) : null}
              </View>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                所有 API Key 均在服务端以 AES-256-GCM 信封加密落库，永不回传明文。
                {quota && !quota.is_owner && quota.require_byok
                  ? ' 内测账号需使用您自己的对话与生图 Key；实时语音填入自己的 OpenAI 或通义 Key 后即可不限次通话。'
                  : ' 每个供应商独立保存密钥，切换不会互相覆盖。'}
              </Text>
            </View>
          </Card>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              模型供应商（绿点表示已存密钥，可直接切换）
            </Text>
            <View style={styles.presetRow}>
              {PRESETS.map((preset) => {
                const active = provider === preset.id;
                const hasSaved = Boolean(
                  savedProfiles[preset.id]?.has_key ||
                    (cfg?.provider === preset.id && cfg?.has_custom_key) ||
                    (preset.id === 'magpie' && cfg?.server_default_available),
                );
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
                    {hasSaved ? (
                      <View style={[styles.savedDot, { backgroundColor: colors.success }]} />
                    ) : null}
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
                API Key
                {selectedKeyMasked
                  ? `（该供应商已保存：${selectedKeyMasked}，留空沿用）`
                  : selectedIsServerDefault
                    ? '（已内置云端默认密钥，留空即可直接用）'
                    : '（未保存，请输入该供应商密钥）'}
              </Text>
              <TextInput
                value={apiKey}
                onChangeText={setApiKey}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder={
                  selectedHasKey || selectedIsServerDefault
                    ? '留空沿用该供应商已保存的密钥'
                    : 'sk-...'
                }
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

            <View style={{ gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="配置实时语音双工模型"
                onPress={() => {
                  triggerSelectionHaptic();
                  if (onOpenVoiceConfig) {
                    onOpenVoiceConfig();
                  } else {
                    setVoiceSheetOpen(true);
                  }
                }}
                style={[
                  styles.voiceJumpCard,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: colors.accent,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={[styles.voiceJumpIcon, { backgroundColor: colors.surface }]}>
                  <SymbolIcon name="waveform" size={16} color={colors.accent} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.statusHeader}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                      实时语音双工模型
                    </Text>
                    <Pill label={voiceJumpBadge} tone="accent" />
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>
                    切换内置引擎或自定义 WSS 双工模型、音色与一键测速
                  </Text>
                </View>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                  去配置 →
                </Text>
              </Pressable>

              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                内置语音与生图自带 Key（可选 · 填入后不限次使用）
              </Text>
              <TextInput
                value={voiceQwenKey}
                onChangeText={setVoiceQwenKey}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder={
                  cfg?.voice_qwen_key_masked
                    ? `阿里云通义实时语音 Key（已存：${cfg.voice_qwen_key_masked}）`
                    : '阿里云百炼 DashScope 语音 Key（sk-...）'
                }
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md },
                ]}
              />
              <TextInput
                value={voiceOpenAiKey}
                onChangeText={setVoiceOpenAiKey}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder={
                  cfg?.voice_openai_key_masked
                    ? `OpenAI Realtime 语音 Key（已存：${cfg.voice_openai_key_masked}）`
                    : 'OpenAI Realtime 语音 Key（sk-...）'
                }
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md },
                ]}
              />
              <TextInput
                value={imageKey}
                onChangeText={setImageKey}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                placeholder={
                  cfg?.image_key_masked
                    ? `AI 绘图/联网 OpenAI Key（已存：${cfg.image_key_masked}）`
                    : 'AI 生图 / 联网检索 Key（sk-...）'
                }
                placeholderTextColor={colors.textDim}
                style={[
                  typography.body,
                  styles.input,
                  { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md },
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
    {!onOpenVoiceConfig ? (
      <VoiceModelConfigSheet visible={voiceSheetOpen} onClose={() => setVoiceSheetOpen(false)} />
    ) : null}
    </>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  savedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  voiceJumpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  voiceJumpIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
