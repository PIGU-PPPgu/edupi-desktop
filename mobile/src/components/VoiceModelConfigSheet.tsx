import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { getSupabaseClient } from '@/api';
import { updateBotPrefsGlobal, useBotPrefs } from '@/state/botPrefs';
import { useSaveVoiceModelConfigMutation, useVoiceModelConfigQuery } from '@/state/queries';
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
import {
  CUSTOM_REALTIME_TEMPLATES_ZH,
  formatRealtimeProviderBadge,
  getVoiceProtocolSpec,
  REALTIME_PROVIDERS_ZH,
  REALTIME_VOICES_BY_PROVIDER,
  resolveVoiceForProvider,
  VOICE_REALTIME_PROTOCOLS_ZH,
  type CustomRealtimeTemplate,
  type RealtimeProviderId,
  type VoiceRealtimeProtocol,
} from '@/utils/botCallState';
import { testRealtimeVoiceConnection, type RealtimeProbeResponse } from '@/utils/voiceCommandApi';

export interface VoiceModelConfigSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: (saved: {
    provider: RealtimeProviderId;
    voice: string;
    customLabel?: string | null;
    customModelId?: string | null;
    customProtocol?: VoiceRealtimeProtocol | null;
  }) => void;
}

export function VoiceModelConfigSheet({ visible, onClose, onSaved }: VoiceModelConfigSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const botPrefs = useBotPrefs();
  const configQuery = useVoiceModelConfigQuery(visible);
  const saveMutation = useSaveVoiceModelConfigMutation();

  const [draftProvider, setDraftProvider] = useState<RealtimeProviderId | null>(null);
  const [draftVoice, setDraftVoice] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState<string | null>(null);
  const [draftProtocol, setDraftProtocol] = useState<VoiceRealtimeProtocol | null>(null);
  const [draftWsUrl, setDraftWsUrl] = useState<string | null>(null);
  const [draftModelId, setDraftModelId] = useState<string | null>(null);
  const [draftCustomVoice, setDraftCustomVoice] = useState<string | null>(null);
  const [draftUseBetaHeader, setDraftUseBetaHeader] = useState<boolean | null>(null);
  const [customApiKey, setCustomApiKey] = useState('');
  const [clearCustomKey, setClearCustomKey] = useState(false);
  const [voiceOpenAiKey, setVoiceOpenAiKey] = useState('');
  const [voiceQwenKey, setVoiceQwenKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState<RealtimeProbeResponse | null>(null);

  const cfg = configQuery.data;
  const savedVoiceCfg = cfg?.voice_realtime;
  const savedCustom = savedVoiceCfg?.custom ?? null;

  const provider: RealtimeProviderId =
    draftProvider ?? savedVoiceCfg?.active_provider ?? botPrefs.provider ?? 'qwen';

  const protocol: VoiceRealtimeProtocol =
    draftProtocol ?? savedCustom?.protocol ?? botPrefs.customProtocol ?? 'qwen-omni-native';
  const protocolSpec = useMemo(() => getVoiceProtocolSpec(protocol), [protocol]);

  const customLabel = draftLabel ?? savedCustom?.label ?? botPrefs.customLabel ?? '';
  const customWsUrl = draftWsUrl ?? savedCustom?.ws_url ?? '';
  const customModelId = draftModelId ?? savedCustom?.model_id ?? botPrefs.customModelId ?? '';
  const customVoice =
    draftCustomVoice ?? savedCustom?.voice ?? protocolSpec.defaultVoice;
  const useBetaHeader =
    draftUseBetaHeader ?? savedCustom?.use_beta_header ?? protocol === 'openai-beta';

  const builtinVoice = resolveVoiceForProvider(
    provider === 'custom' ? 'qwen' : provider,
    draftVoice ?? savedVoiceCfg?.active_voice ?? botPrefs.voice,
  );
  const effectiveVoice = provider === 'custom' ? customVoice.trim() || protocolSpec.defaultVoice : builtinVoice;

  const activeBadge = formatRealtimeProviderBadge(provider, {
    label: customLabel || savedCustom?.label,
    modelId: customModelId || savedCustom?.model_id,
  });

  const activeModeLabel =
    provider === 'qwen'
      ? '热池流式 TTS'
      : provider === 'custom'
        ? protocolSpec.badge
        : '原生硬件全双工';

  const activeModelSummary =
    provider === 'custom'
      ? customModelId.trim() || '未填写模型 ID'
      : provider === 'openai-mini'
        ? 'gpt-realtime-mini'
        : provider === 'openai-pro'
          ? 'gpt-realtime-2.1'
          : 'qwen-audio-3.0-realtime-plus';

  const resetDrafts = () => {
    setDraftProvider(null);
    setDraftVoice(null);
    setDraftLabel(null);
    setDraftProtocol(null);
    setDraftWsUrl(null);
    setDraftModelId(null);
    setDraftCustomVoice(null);
    setDraftUseBetaHeader(null);
    setCustomApiKey('');
    setClearCustomKey(false);
    setVoiceOpenAiKey('');
    setVoiceQwenKey('');
    setProbeResult(null);
  };

  const handleClose = () => {
    resetDrafts();
    onClose();
  };

  const handleApplyTemplate = (tpl: CustomRealtimeTemplate) => {
    triggerSelectionHaptic();
    setDraftProvider('custom');
    setDraftLabel(tpl.shortLabel);
    setDraftProtocol(tpl.protocol);
    setDraftWsUrl(tpl.wsUrl);
    setDraftModelId(tpl.modelId);
    setDraftCustomVoice(tpl.voice);
    setDraftUseBetaHeader(tpl.useBetaHeader);
    setProbeResult(null);
  };

  const handleSelectProtocol = (nextProto: VoiceRealtimeProtocol) => {
    triggerSelectionHaptic();
    const spec = getVoiceProtocolSpec(nextProto);
    setDraftProtocol(nextProto);
    if (nextProto === 'openai-beta') {
      setDraftUseBetaHeader(true);
    } else if (draftUseBetaHeader === null && !savedCustom?.use_beta_header) {
      setDraftUseBetaHeader(false);
    }
    if (!draftCustomVoice && !savedCustom?.voice) {
      setDraftCustomVoice(spec.defaultVoice);
    }
    setProbeResult(null);
  };

  const handleTest = async () => {
    if (!workspaceId || testing) return;
    if (provider === 'custom') {
      if (!customWsUrl.trim().toLowerCase().startsWith('wss://')) {
        triggerErrorHaptic();
        setProbeResult({ ok: false, error: '自定义 WebSocket 地址必须以 wss:// 开头' });
        return;
      }
      if (!customModelId.trim()) {
        triggerErrorHaptic();
        setProbeResult({ ok: false, error: '请先填写自定义模型 ID' });
        return;
      }
    }
    setTesting(true);
    setProbeResult(null);
    try {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        triggerErrorHaptic();
        setProbeResult({ ok: false, error: '登录凭证已失效，请重新登录后再测试' });
        return;
      }
      const res = await testRealtimeVoiceConnection({
        token,
        workspaceId,
        provider,
        voice: effectiveVoice,
        ...(provider === 'custom'
          ? {
              wsUrl: customWsUrl.trim(),
              modelId: customModelId.trim(),
              protocol,
              useBetaHeader,
              ...(customApiKey.trim() ? { apiKey: customApiKey.trim() } : {}),
            }
          : {}),
      });
      setProbeResult(res);
      if (res.ok) {
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      setProbeResult({
        ok: false,
        error: err instanceof Error ? err.message : '连通测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!workspaceId) return;
    const cleanWsUrl = customWsUrl.trim();
    const cleanModelId = customModelId.trim();
    const cleanLabel = customLabel.trim();

    if (provider === 'custom') {
      if (!cleanWsUrl.toLowerCase().startsWith('wss://')) {
        triggerErrorHaptic();
        showToast('自定义语音地址必须使用 wss:// 安全协议', 'error');
        return;
      }
      if (!cleanModelId) {
        triggerErrorHaptic();
        showToast('请填写自定义实时语音模型 ID', 'error');
        return;
      }
      const hasAnyKey =
        Boolean(customApiKey.trim()) ||
        (Boolean(savedCustom?.has_api_key) && !clearCustomKey);
      if (!hasAnyKey) {
        // Allow saving only if matching official OpenAI/DashScope key already exists
        let officialKeyReusable = false;
        try {
          const host = new URL(cleanWsUrl).hostname.toLowerCase();
          if (host === 'api.openai.com' && (cfg?.has_voice_openai_key || voiceOpenAiKey.trim())) {
            officialKeyReusable = true;
          } else if (
            (host === 'dashscope.aliyuncs.com' || host === 'dashscope-intl.aliyuncs.com') &&
            (cfg?.has_voice_qwen_key || voiceQwenKey.trim())
          ) {
            officialKeyReusable = true;
          }
        } catch {
          // handled by server validation
        }
        if (!officialKeyReusable) {
          triggerErrorHaptic();
          showToast('请填入该自定义双工模型的 API Key', 'error');
          return;
        }
      }
    }

    try {
      const hasCustomDraft = Boolean(cleanWsUrl || cleanModelId || savedCustom);
      const res = await saveMutation.mutateAsync({
        activeProvider: provider,
        activeVoice: effectiveVoice,
        ...(hasCustomDraft && (cleanWsUrl || cleanModelId)
          ? {
              custom: {
                label: cleanLabel,
                protocol,
                wsUrl: cleanWsUrl,
                modelId: cleanModelId,
                voice: customVoice.trim() || protocolSpec.defaultVoice,
                useBetaHeader,
                ...(customApiKey.trim() ? { apiKey: customApiKey.trim() } : {}),
                ...(clearCustomKey ? { clearApiKey: true } : {}),
              },
            }
          : {}),
        ...(voiceOpenAiKey.trim() ? { voiceOpenAiApiKey: voiceOpenAiKey.trim() } : {}),
        ...(voiceQwenKey.trim() ? { voiceQwenApiKey: voiceQwenKey.trim() } : {}),
      });

      const savedRt = res.voice_realtime;
      const savedProv = savedRt.active_provider;
      const savedVoiceVal = resolveVoiceForProvider(
        savedProv,
        savedProv === 'custom'
          ? savedRt.custom?.voice || effectiveVoice
          : savedRt.active_voice || effectiveVoice,
      );
      await updateBotPrefsGlobal({
        provider: savedProv,
        voice: savedVoiceVal,
        customLabel: savedRt.custom?.label ?? null,
        customModelId: savedRt.custom?.model_id ?? null,
        customProtocol: savedRt.custom?.protocol ?? null,
      });

      triggerSuccessHaptic();
      showToast(
        savedProv === 'custom'
          ? `已切换自定义双工模型：${savedRt.custom?.label || savedRt.custom?.model_id}`
          : `已切换实时语音引擎：${formatRealtimeProviderBadge(savedProv)}`,
        'success',
      );
      onSaved?.({
        provider: savedProv,
        voice: savedVoiceVal,
        customLabel: savedRt.custom?.label ?? null,
        customModelId: savedRt.custom?.model_id ?? null,
        customProtocol: savedRt.custom?.protocol ?? null,
      });
      handleClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '实时语音配置保存失败', 'error');
    }
  };

  const builtinVoices =
    provider === 'custom'
      ? REALTIME_VOICES_BY_PROVIDER.custom
      : REALTIME_VOICES_BY_PROVIDER[provider] || REALTIME_VOICES_BY_PROVIDER.qwen;

  return (
    <Sheet
      visible={visible}
      title="实时语音双工模型"
      subtitle="自由切换内置引擎或自定义 WSS 双工模型，支持一键测速与通话热切换"
      onClose={handleClose}
      footer={
        <View style={{ gap: spacing.xs }}>
          <View style={styles.footerRow}>
            <View style={{ flex: 1 }}>
              <Button
                title={testing ? '测速中…' : '一键测速连通'}
                variant="secondary"
                icon="bolt"
                loading={testing}
                onPress={() => void handleTest()}
              />
            </View>
            <View style={{ flex: 1.25 }}>
              <Button
                title="保存并生效"
                variant="primary"
                loading={saveMutation.isPending}
                onPress={() => void handleSave()}
              />
            </View>
          </View>
        </View>
      }>
      {configQuery.isLoading && !cfg ? (
        <SkeletonCard lines={4} />
      ) : (
        <View style={{ gap: spacing.md }}>
          {/* Hero Summary Card */}
          <Card
            padding="md"
            style={{
              backgroundColor: colors.accentSoft,
              borderColor: colors.accent,
            }}>
            <View style={styles.heroHeader}>
              <View style={[styles.heroIconWrap, { backgroundColor: colors.surface }]}>
                <SymbolIcon name="waveform" size={18} color={colors.accent} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  当前生效：{activeBadge}
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {activeModelSummary} · 音色 {effectiveVoice}
                </Text>
              </View>
              <Pill label={activeModeLabel} tone="accent" />
            </View>
            <View style={styles.heroMetaRow}>
              <SymbolIcon name="checkmark.shield" size={13} color={colors.success} />
              <Text style={[typography.caption2, { color: colors.textMuted, flex: 1 }]}>
                API Key 采用云端 AES-256-GCM 加密存储，支持随时打断插话与公网 WSS 安全防护
              </Text>
            </View>
          </Card>

          {/* Engine Selector (3 Built-in + Custom Duplex) */}
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              选择实时语音引擎
            </Text>
            <View style={{ gap: spacing.xs }}>
              {REALTIME_PROVIDERS_ZH.map((item) => {
                const active = provider === item.id;
                const isCustomCard = item.id === 'custom';
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setDraftProvider(item.id);
                      setProbeResult(null);
                      if (item.id !== 'custom') {
                        setDraftVoice(resolveVoiceForProvider(item.id, draftVoice ?? botPrefs.voice));
                      }
                    }}
                    style={[
                      styles.providerCard,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.providerTitleRow}>
                        <Text
                          style={[
                            typography.subheadline,
                            { color: active ? colors.accent : colors.text, fontWeight: '700' },
                          ]}>
                          {item.label}
                        </Text>
                        {isCustomCard ? (
                          <Pill label="可自填" tone={active ? 'accent' : 'neutral'} />
                        ) : null}
                      </View>
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>
                        {isCustomCard && savedCustom?.model_id
                          ? `已存：${savedCustom.label || savedCustom.model_id} · ${getVoiceProtocolSpec(savedCustom.protocol).badge}`
                          : item.desc}
                      </Text>
                    </View>
                    {active ? (
                      <SymbolIcon name="checkmark.circle.fill" size={20} color={colors.accent} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          {provider === 'custom' ? (
            <View style={{ gap: spacing.md }}>
              {/* 4 Quick-Fill Templates */}
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  一键填入常用双工模板
                </Text>
                <View style={styles.chipWrap}>
                  {CUSTOM_REALTIME_TEMPLATES_ZH.map((tpl) => {
                    const matched =
                      protocol === tpl.protocol &&
                      customWsUrl.trim() === tpl.wsUrl &&
                      customModelId.trim() === tpl.modelId;
                    return (
                      <Pressable
                        key={tpl.id}
                        accessibilityRole="button"
                        onPress={() => handleApplyTemplate(tpl)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: matched ? colors.accentSoft : colors.surface,
                            borderColor: matched ? colors.accent : colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <SymbolIcon
                          name="bolt.fill"
                          size={12}
                          color={matched ? colors.accent : colors.textMuted}
                        />
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: matched ? colors.accent : colors.text,
                              fontWeight: matched ? '700' : '600',
                            },
                          ]}>
                          {tpl.shortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Protocol Mode */}
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  双工协议模式
                </Text>
                <View style={{ gap: 6 }}>
                  {VOICE_REALTIME_PROTOCOLS_ZH.map((proto) => {
                    const active = protocol === proto.id;
                    return (
                      <Pressable
                        key={proto.id}
                        accessibilityRole="button"
                        onPress={() => handleSelectProtocol(proto.id)}
                        style={[
                          styles.protoCard,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.surface,
                            borderColor: active ? colors.accent : colors.border,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.providerTitleRow}>
                            <Text
                              style={[
                                typography.footnote,
                                { color: active ? colors.accent : colors.text, fontWeight: '700' },
                              ]}>
                              {proto.label}
                            </Text>
                            <Pill
                              label={proto.badge}
                              tone={proto.id === 'qwen-text-tts' ? 'neutral' : 'success'}
                            />
                          </View>
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>
                            {proto.desc}
                          </Text>
                        </View>
                        {active ? (
                          <SymbolIcon name="checkmark.circle.fill" size={18} color={colors.accent} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Custom Form Inputs */}
              <View style={{ gap: spacing.sm }}>
                <View style={{ gap: 5 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    显示名称（可选，便于通话顶栏辨识）
                  </Text>
                  <TextInput
                    value={customLabel}
                    onChangeText={setDraftLabel}
                    placeholder="例如：百炼 Qwen3 Omni / OpenAI 代理"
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

                <View style={{ gap: 5 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    Realtime WebSocket 地址（仅支持 wss:// 公网地址）
                  </Text>
                  <TextInput
                    value={customWsUrl}
                    onChangeText={(txt) => {
                      setDraftWsUrl(txt);
                      setProbeResult(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    placeholder="wss://dashscope.aliyuncs.com/api-ws/v1/realtime"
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

                <View style={{ gap: 5 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    模型 ID（自动拼接到 ?model=...）
                  </Text>
                  <TextInput
                    value={customModelId}
                    onChangeText={(txt) => {
                      setDraftModelId(txt);
                      setProbeResult(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="例如：qwen-omni-turbo-realtime 或 gpt-realtime-mini"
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
                    音色 ID（可手填任意上游支持的音色，或点下方快捷填入）
                  </Text>
                  <TextInput
                    value={customVoice}
                    onChangeText={setDraftCustomVoice}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={protocolSpec.defaultVoice}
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
                  <View style={styles.chipWrap}>
                    {protocolSpec.suggestedVoices.map((v) => {
                      const active = customVoice.trim() === v.id;
                      return (
                        <Pressable
                          key={v.id}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setDraftCustomVoice(v.id);
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                              borderColor: active ? colors.accent : colors.separator,
                              borderRadius: radii.pill,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              {
                                color: active ? colors.accent : colors.text,
                                fontWeight: active ? '700' : '500',
                              },
                            ]}>
                            {v.label} · {v.desc}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 5 }}>
                  <View style={styles.keyLabelRow}>
                    <Text style={[typography.caption1, { color: colors.textDim, flex: 1 }]}>
                      自定义语音 API Key
                      {savedCustom?.api_key_masked && !clearCustomKey
                        ? `（已加密存：${savedCustom.api_key_masked}，留空沿用）`
                        : '（AES-256-GCM 加密存储）'}
                    </Text>
                    {savedCustom?.has_api_key && !clearCustomKey ? (
                      <Pressable
                        onPress={() => {
                          triggerSelectionHaptic();
                          setClearCustomKey(true);
                          setCustomApiKey('');
                        }}>
                        <Text style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                          清除密钥
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <TextInput
                    value={customApiKey}
                    onChangeText={(txt) => {
                      setCustomApiKey(txt);
                      if (txt.trim()) setClearCustomKey(false);
                      setProbeResult(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    placeholder={
                      savedCustom?.has_api_key && !clearCustomKey
                        ? '留空沿用已保存的加密密钥（换域名需重新输入）'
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

                {/* OpenAI-Beta header toggle */}
                <View
                  style={[
                    styles.switchRow,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      附带 OpenAI-Beta: realtime=v1 请求头
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      第三方中转站或 Beta 实时网关通常需要开启此项
                    </Text>
                  </View>
                  <Switch
                    value={useBetaHeader}
                    onValueChange={(next) => {
                      triggerSelectionHaptic();
                      setDraftUseBetaHeader(next);
                      setProbeResult(null);
                    }}
                    trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
                  />
                </View>
              </View>
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              {/* Built-in voice selector */}
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  通话音色（{formatRealtimeProviderBadge(provider)}）
                </Text>
                <View style={styles.chipWrap}>
                  {builtinVoices.map((v) => {
                    const active = builtinVoice === v.id;
                    return (
                      <Pressable
                        key={v.id}
                        onPress={() => {
                          triggerSelectionHaptic();
                          setDraftVoice(v.id);
                        }}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.surface,
                            borderColor: active ? colors.accent : colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.footnote,
                            {
                              color: active ? colors.accent : colors.text,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}>
                          {v.label} · {v.desc}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Optional BYOK key for the selected built-in provider */}
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  {provider === 'qwen'
                    ? '阿里云百炼自带语音 Key（可选 · 填入后不限次使用）'
                    : 'OpenAI Realtime 自带 Key（可选 · 填入后直连不限次）'}
                </Text>
                {provider === 'qwen' ? (
                  <TextInput
                    value={voiceQwenKey}
                    onChangeText={setVoiceQwenKey}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    placeholder={
                      cfg?.voice_qwen_key_masked
                        ? `已加密保存：${cfg.voice_qwen_key_masked}（留空沿用）`
                        : 'sk-...（留空使用云端默认密钥）'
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
                ) : (
                  <TextInput
                    value={voiceOpenAiKey}
                    onChangeText={setVoiceOpenAiKey}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    placeholder={
                      cfg?.voice_openai_key_masked
                        ? `已加密保存：${cfg.voice_openai_key_masked}（留空沿用）`
                        : 'sk-...（留空使用云端默认密钥）'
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
                )}
              </View>
            </View>
          )}

          {/* Live Probe Result Banner */}
          {probeResult ? (
            <Card
              padding="sm"
              style={{
                backgroundColor: probeResult.ok ? colors.surface : colors.surfaceSoft,
                borderColor: probeResult.ok ? colors.success : colors.danger,
              }}>
              <View style={styles.probeRow}>
                <SymbolIcon
                  name={probeResult.ok ? 'checkmark.circle.fill' : 'exclamationmark.circle'}
                  size={16}
                  color={probeResult.ok ? colors.success : colors.danger}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={[
                      typography.footnote,
                      {
                        color: probeResult.ok ? colors.success : colors.danger,
                        fontWeight: '700',
                      },
                    ]}>
                    {probeResult.ok
                      ? `连通成功 · 总耗时 ${probeResult.total_ms ?? 0}ms（连接 ${probeResult.connect_ms ?? 0}ms / 握手 ${probeResult.handshake_ms ?? 0}ms）`
                      : probeResult.error || '连通测试失败'}
                  </Text>
                  {probeResult.ok ? (
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      {probeResult.model || activeModelSummary} ·{' '}
                      {probeResult.audio_mode === 'qwen-tts' ? '热池流式 TTS' : '原生音频直出'}
                      {probeResult.note ? ` · ${probeResult.note}` : ''}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  providerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  protoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 42,
  },
  keyLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  probeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
