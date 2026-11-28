// Owner-Only Beta Seat & BYOK Quota Manager (10+ Beta Testers)
// - Visible ONLY when server confirms `is_owner === true`
// - 1-tap create isolated beta account + workspace (strictly BYOK + capped voice trials)
// - Adjust per-tester BYOK flag, voice trial limit, reset usage, and audit AES-256-GCM encryption
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  createBetaUserApi,
  fetchBetaAdminSeats,
  migrateEncryptKeysApi,
  updateBetaQuotaApi,
  type BetaSeatSummary,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SectionHeader,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

export function BetaAdminSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(false);
  const [seats, setSeats] = useState<BetaSeatSummary[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('edupi2026');
  const [inviteLabel, setInviteLabel] = useState('');
  const [trialLimit, setTrialLimit] = useState('3');
  const [creating, setCreating] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [busyWsId, setBusyWsId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const res = await fetchBetaAdminSeats(workspaceId);
      setSeats(Array.isArray(res.seats) ? res.seats : []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载内测名单失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, visible]);

  const handleCreate = async () => {
    if (!workspaceId || creating) return;
    if (!email.trim().includes('@') || password.trim().length < 6) {
      showToast('请填写有效邮箱和至少 6 位密码', 'warning');
      return;
    }
    setCreating(true);
    try {
      const res = await createBetaUserApi(workspaceId, {
        email: email.trim(),
        password: password.trim(),
        inviteLabel: inviteLabel.trim() || undefined,
        voiceTrialLimit: Math.max(0, Number.parseInt(trialLimit, 10) || 0),
        requireByok: true,
      });
      triggerSuccessHaptic();
      const shareText = `EduPi 内测账号已开通：\n登录邮箱：${res.email}\n初始密码：${password.trim()}\n说明：进入「积累 → AI 模型与密钥」填入您自己的模型 API Key 即可开始使用（服务端 AES-256 加密存储）；实时语音含 ${res.voice_trial_limit} 次免费体验，填入自己的通义/OpenAI Key 后不限次。`;
      await copyTextToClipboard(shareText);
      showToast('内测账号已创建，登录信息已复制到剪贴板', 'success');
      setEmail('');
      setInviteLabel('');
      await load();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleByok = async (seat: BetaSeatSummary) => {
    if (!workspaceId || seat.is_owner) return;
    setBusyWsId(seat.workspace_id);
    try {
      await updateBetaQuotaApi(workspaceId, {
        targetWorkspaceId: seat.workspace_id,
        requireByok: !seat.require_byok,
      });
      triggerLightHaptic();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失败', 'error');
    } finally {
      setBusyWsId(null);
    }
  };

  const handleAdjustVoice = async (seat: BetaSeatSummary, nextLimit: number, reset?: boolean) => {
    if (!workspaceId || seat.is_owner) return;
    setBusyWsId(seat.workspace_id);
    try {
      await updateBetaQuotaApi(workspaceId, {
        targetWorkspaceId: seat.workspace_id,
        voiceTrialLimit: Math.max(0, nextLimit),
        resetVoiceUsage: reset,
      });
      triggerLightHaptic();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '配额调整失败', 'error');
    } finally {
      setBusyWsId(null);
    }
  };

  const handleMigrateEncrypt = async () => {
    if (!workspaceId || migrating) return;
    setMigrating(true);
    try {
      const res = await migrateEncryptKeysApi(workspaceId);
      triggerSuccessHaptic();
      showToast(`已扫描 ${res.scanned} 个空间，新加密 ${res.encrypted_rows} 条密钥记录`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '迁移失败', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const betaCount = seats.filter((s) => !s.is_owner).length;

  return (
    <Sheet visible={visible} onClose={onClose} title="内测名额与密钥安全台" scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <Card variant="soft" padding="md">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pill label="仅主账号可见 · 老板永久豁免" tone="accent" size="sm" />
            <Pill label={`内测席位 ${betaCount} / 10`} tone="neutral" size="sm" />
          </View>
          <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 8, lineHeight: 18 }]}>
            你的主账号不设任何限制；新建内测账号默认强制自带模型 Key，实时语音按配额限次（填自己语音 Key 后不限次），全部 Key 均以 AES-256-GCM 加密落库。
          </Text>
          <View style={{ marginTop: spacing.sm }}>
            <Button
              title={migrating ? '正在核查加密…' : '一键核查并加密历史明文密钥'}
              variant="secondary"
              size="sm"
              loading={migrating}
              onPress={handleMigrateEncrypt}
            />
          </View>
        </Card>

        <SectionHeader title="一键开通内测账号" />
        <Card variant="soft" padding="md">
          <View style={{ gap: spacing.sm }}>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="内测邮箱，如 teacher01@edupi.local"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              keyboardType="email-address"
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="初始密码（≥6位）"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                style={[
                  styles.input,
                  { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text },
                ]}
              />
              <TextInput
                value={trialLimit}
                onChangeText={setTrialLimit}
                placeholder="语音体验次"
                placeholderTextColor={colors.textDim}
                keyboardType="number-pad"
                style={[
                  styles.input,
                  { width: 96, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text },
                ]}
              />
            </View>
            <TextInput
              value={inviteLabel}
              onChangeText={setInviteLabel}
              placeholder="备注姓名/学校（如：王老师 · 数学）"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text },
              ]}
            />
            <Button
              title={creating ? '正在开通…' : '创建账号并复制给测试老师'}
              loading={creating}
              onPress={handleCreate}
              fullWidth
            />
          </View>
        </Card>

        <SectionHeader title={`已有工作区（${seats.length}）`} />
        {loading ? (
          <SkeletonCard lines={3} />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {seats.map((s) => (
              <Card key={s.workspace_id} variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                      {s.invite_label || s.emails[0] || s.workspace_id.slice(0, 8)}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                      {s.emails.join(', ') || s.workspace_id}
                    </Text>
                  </View>
                  <Pill
                    label={s.is_owner ? 'Owner 豁免' : s.require_byok ? '强制自带 Key' : '服务端兜底'}
                    tone={s.is_owner ? 'accent' : s.require_byok ? 'neutral' : 'warning'}
                    size="sm"
                  />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.xs }}>
                  <Pill label={s.has_llm_key ? '已填对话 Key' : '未填对话 Key'} tone={s.has_llm_key ? 'success' : 'neutral'} size="sm" />
                  <Pill label={s.has_voice_key ? '已填语音 Key' : `语音 ${s.voice_calls_used}/${s.is_owner ? '∞' : s.voice_trial_limit}`} tone={s.has_voice_key ? 'success' : 'neutral'} size="sm" />
                  <Pill label={s.encrypted_at_rest ? 'AES-256' : '待加密'} tone={s.encrypted_at_rest ? 'success' : 'warning'} size="sm" />
                </View>

                {!s.is_owner ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.sm }}>
                    <Pressable
                      disabled={busyWsId === s.workspace_id}
                      onPress={() => void handleToggleByok(s)}
                      style={[styles.chipBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                      <Text style={[typography.caption1, { color: colors.text }]}>
                        {s.require_byok ? '临时放开兜底' : '恢复强制自带 Key'}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={busyWsId === s.workspace_id}
                      onPress={() => void handleAdjustVoice(s, 0)}
                      style={[styles.chipBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                      <Text style={[typography.caption1, { color: colors.text }]}>语音设 0 次</Text>
                    </Pressable>
                    <Pressable
                      disabled={busyWsId === s.workspace_id}
                      onPress={() => void handleAdjustVoice(s, 3, true)}
                      style={[styles.chipBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                      <Text style={[typography.caption1, { color: colors.text }]}>重置 3 次体验</Text>
                    </Pressable>
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
