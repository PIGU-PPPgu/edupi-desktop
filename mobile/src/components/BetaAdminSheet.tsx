// Owner-Only Apple TestFlight Invite Code & Beta Member Manager (M47)
// - Visible ONLY when server confirms `is_owner === true` (beta testers can NEVER invite anyone)
// - Generate readable invite codes, copy TestFlight + invite message in 1 tap, and inspect who each code invited
// - Manage joined members' BYOK / voice trial quotas & AES-256-GCM encryption audit
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  createBetaInviteCodeApi,
  fetchBetaAdminSeats,
  fetchBetaInviteCodes,
  largeSecureStore,
  migrateEncryptKeysApi,
  toggleBetaInviteCodeApi,
  updateBetaQuotaApi,
  type BetaInviteCodeRecord,
  type BetaSeatSummary,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

const TF_LINK_STORAGE_KEY = 'edupi_owner_testflight_link_v1';
type AdminTab = 'invites' | 'members';

const MAX_USE_OPTIONS = [1, 5, 10, 20] as const;
const EXPIRY_OPTIONS: { label: string; days: number | null }[] = [
  { label: '7天', days: 7 },
  { label: '30天', days: 30 },
  { label: '长期', days: null },
];
const VOICE_TRIAL_OPTIONS = [0, 3, 5] as const;

function formatShortAccount(email: string): string {
  return email.endsWith('@edupi.local') ? email.slice(0, -'@edupi.local'.length) : email;
}

function formatRedeemedDate(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 16).replace('T', ' ');
}

function inviteStatusMeta(status: BetaInviteCodeRecord['status']) {
  switch (status) {
    case 'active':
      return { label: '有效', tone: 'success' as const };
    case 'exhausted':
      return { label: '已用完', tone: 'neutral' as const };
    case 'expired':
      return { label: '已过期', tone: 'warning' as const };
    case 'disabled':
      return { label: '已停用', tone: 'danger' as const };
  }
}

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

  const [tab, setTab] = useState<AdminTab>('invites');
  const [loading, setLoading] = useState(false);
  const [codes, setCodes] = useState<BetaInviteCodeRecord[]>([]);
  const [seats, setSeats] = useState<BetaSeatSummary[]>([]);

  // Invite generator controls (NO email/password creation form — invitees create their own!)
  const [label, setLabel] = useState('');
  const [prefix, setPrefix] = useState('');
  const [maxUses, setMaxUses] = useState<number>(5);
  const [expiresDays, setExpiresDays] = useState<number | null>(30);
  const [voiceTrialLimit, setVoiceTrialLimit] = useState<number>(3);
  const [tfLink, setTfLink] = useState('');

  const [creating, setCreating] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [busyWsId, setBusyWsId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    void Promise.resolve(largeSecureStore.getItem(TF_LINK_STORAGE_KEY))
      .then((saved) => {
        if (typeof saved === 'string' && saved.trim()) setTfLink(saved.trim());
      })
      .catch(() => {});
  }, [visible]);

  const loadAll = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [inviteRes, seatsRes] = await Promise.all([
        fetchBetaInviteCodes(workspaceId),
        fetchBetaAdminSeats(workspaceId),
      ]);
      setCodes(Array.isArray(inviteRes.codes) ? inviteRes.codes : []);
      setSeats(Array.isArray(seatsRes.seats) ? seatsRes.seats : []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载内测管理数据失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll, visible]);

  const buildWechatInviteText = useCallback(
    (code: string, voiceLimit: number) => {
      const cleanTf = tfLink.trim();
      return [
        '邀请你体验 EduPi（小派教学助手 · TestFlight 内测版）',
        ...(cleanTf ? [`TestFlight 下载：${cleanTf}`] : ['下载方式：在 Apple TestFlight 安装 EduPi']),
        `专属邀请码：${code}`,
        '激活步骤：打开 App → 点「邀请码激活」→ 输入邀请码并自设账号密码即可进入。',
        `说明：进入后在「积累 → AI 模型与密钥」填入自己的模型 Key 即可畅聊（AES-256 加密存储）${voiceLimit > 0 ? `；含 ${voiceLimit} 次实时语音免费体验` : ''}。`,
      ].join('\n');
    },
    [tfLink],
  );

  const handleSaveTfLink = (next: string) => {
    setTfLink(next);
    void Promise.resolve(largeSecureStore.setItem(TF_LINK_STORAGE_KEY, next.trim())).catch(() => {});
  };

  const handleCreateInviteCode = async () => {
    if (!workspaceId || creating) return;
    setCreating(true);
    try {
      const res = await createBetaInviteCodeApi(workspaceId, {
        prefix: prefix.trim() || undefined,
        label: label.trim() || undefined,
        maxUses,
        expiresDays,
        voiceTrialLimit,
      });
      triggerSuccessHaptic();
      const shareText = buildWechatInviteText(res.invite.code, res.invite.voice_trial_limit);
      await copyTextToClipboard(shareText);
      showToast(`已生成邀请码 ${res.invite.code} 并复制邀请文案`, 'success');
      setLabel('');
      setPrefix('');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成邀请码失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyInvite = async (item: BetaInviteCodeRecord) => {
    const shareText = buildWechatInviteText(item.code, item.voice_trial_limit);
    await copyTextToClipboard(shareText);
    triggerLightHaptic();
    showToast(`已复制 ${item.code} 的微信邀请文案`, 'success');
  };

  const handleToggleCode = async (item: BetaInviteCodeRecord) => {
    if (!workspaceId || busyCode) return;
    setBusyCode(item.code);
    try {
      await toggleBetaInviteCodeApi(workspaceId, item.code, !item.is_active);
      triggerLightHaptic();
      showToast(item.is_active ? `已停用 ${item.code}` : `已重新启用 ${item.code}`, 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新邀请码状态失败', 'error');
    } finally {
      setBusyCode(null);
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
      showToast(seat.require_byok ? '已临时放开兜底' : '已恢复强制自带 Key', 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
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
      showToast(reset ? `已重置为 ${nextLimit} 次语音体验` : `已设为 ${nextLimit} 次语音体验`, 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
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
      showToast(`已扫描 ${res.scanned} 个空间，新加密 ${res.encrypted_rows} 条密钥`, 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '迁移失败', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const totalInvited = codes.reduce((acc, c) => acc + c.redemptions.length, 0);
  const betaCount = seats.filter((s) => !s.is_owner).length;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="内测邀请码管理"
      trailingLabel="刷新"
      onTrailingPress={() => void loadAll()}
      scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <SegmentedControl<AdminTab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'invites', label: '邀请码', badge: codes.length },
            { value: 'members', label: '已加入成员', badge: betaCount },
          ]}
        />

        {tab === 'invites' ? (
          <>
            <Card variant="soft" padding="md">
              <View style={styles.rowBetween}>
                <Pill label="仅管理员可发码" tone="accent" size="sm" />
                <Pill label={`已激活 ${totalInvited} 人`} tone="neutral" size="sm" />
              </View>
              <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 8, lineHeight: 18 }]}>
                发码后对方在登录页点「邀请码激活」自行建号，受邀人无法再邀请他人，且默认自带模型 Key。
              </Text>
            </Card>

            <SectionHeader title="生成新邀请码" />
            <Card variant="soft" padding="md">
              <View style={{ gap: spacing.sm }}>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <TextInput
                    value={label}
                    onChangeText={setLabel}
                    placeholder="备注（如：数学教研组）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        color: colors.text,
                      },
                    ]}
                  />
                  <TextInput
                    value={prefix}
                    onChangeText={setPrefix}
                    placeholder="前缀（选填）"
                    placeholderTextColor={colors.textDim}
                    autoCapitalize="characters"
                    maxLength={10}
                    style={[
                      styles.input,
                      {
                        width: 112,
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                    可用人数
                  </Text>
                  <View style={styles.chipRow}>
                    {MAX_USE_OPTIONS.map((num) => {
                      const active = maxUses === num;
                      return (
                        <Pressable
                          key={num}
                          onPress={() => {
                            triggerLightHaptic();
                            setMaxUses(num);
                          }}
                          style={[
                            styles.chipBtn,
                            {
                              borderRadius: radii.pill,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accentSoft : colors.surface,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                            ]}>
                            {num} 人
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                    有效期 · 免费语音体验
                  </Text>
                  <View style={styles.chipRow}>
                    {EXPIRY_OPTIONS.map((opt) => {
                      const active = expiresDays === opt.days;
                      return (
                        <Pressable
                          key={opt.label}
                          onPress={() => {
                            triggerLightHaptic();
                            setExpiresDays(opt.days);
                          }}
                          style={[
                            styles.chipBtn,
                            {
                              borderRadius: radii.pill,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accentSoft : colors.surface,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                            ]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                    {VOICE_TRIAL_OPTIONS.map((cnt) => {
                      const active = voiceTrialLimit === cnt;
                      return (
                        <Pressable
                          key={cnt}
                          onPress={() => {
                            triggerLightHaptic();
                            setVoiceTrialLimit(cnt);
                          }}
                          style={[
                            styles.chipBtn,
                            {
                              borderRadius: radii.pill,
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accentSoft : colors.surface,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                            ]}>
                            语音{cnt}次
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <TextInput
                  value={tfLink}
                  onChangeText={handleSaveTfLink}
                  placeholder="TestFlight 公开链接（选填，粘贴一次自动记住）"
                  placeholderTextColor={colors.textDim}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                      color: colors.text,
                    },
                  ]}
                />

                <Button
                  title={creating ? '正在生成…' : '生成邀请码并复制给微信'}
                  icon="ticket"
                  loading={creating}
                  onPress={() => void handleCreateInviteCode()}
                  fullWidth
                />
              </View>
            </Card>

            <SectionHeader title={`已生成邀请码（${codes.length}）`} />
            {loading && codes.length === 0 ? (
              <SkeletonCard lines={3} />
            ) : codes.length === 0 ? (
              <EmptyState
                icon="ticket"
                title="还没有生成邀请码"
                message="点上方按钮生成一个，直接发微信给内测老师。"
              />
            ) : (
              <View style={{ gap: spacing.sm }}>
                {codes.map((item) => {
                  const meta = inviteStatusMeta(item.status);
                  const isBusy = busyCode === item.code;
                  return (
                    <Card key={item.code} variant="soft" padding="md">
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          <Text
                            selectable
                            style={[
                              typography.headline,
                              { color: colors.text, fontVariant: ['tabular-nums'], letterSpacing: 0.6 },
                            ]}>
                            {item.code}
                          </Text>
                          <Pill label={meta.label} tone={meta.tone} size="sm" />
                        </View>
                        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                          已用 {item.used_count}/{item.max_uses}
                        </Text>
                      </View>

                      <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                        {item.label ? `${item.label} · ` : ''}
                        语音体验 {item.voice_trial_limit} 次
                        {item.expires_at ? ` · 截止 ${item.expires_at.slice(0, 10)}` : ' · 长期有效'}
                      </Text>

                      {/* Who this invite code invited */}
                      <View
                        style={[
                          styles.redeemBox,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.separator,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                          本码已邀请（{item.redemptions.length}）
                        </Text>
                        {item.redemptions.length === 0 ? (
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            暂无人激活使用
                          </Text>
                        ) : (
                          item.redemptions.map((r) => (
                            <View key={r.id} style={styles.redeemRow}>
                              <SymbolIcon name="person.fill.checkmark" size={12} color={colors.success} />
                              <Text
                                numberOfLines={1}
                                style={[typography.caption1, { color: colors.text, flex: 1, fontWeight: '500' }]}>
                                {r.display_name ? `${r.display_name}（${r.account_name}）` : r.account_name}
                              </Text>
                              <Text style={[typography.caption2, { color: colors.textDim }]}>
                                {formatRedeemedDate(r.redeemed_at)}
                              </Text>
                            </View>
                          ))
                        )}
                      </View>

                      <View style={[styles.chipRow, { marginTop: spacing.sm }]}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleCopyInvite(item)}
                          style={[
                            styles.chipBtn,
                            {
                              borderRadius: radii.sm,
                              borderColor: colors.accent,
                              backgroundColor: colors.accentSoft,
                            },
                          ]}>
                          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                            复制邀请文案
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isBusy}
                          onPress={() => void handleToggleCode(item)}
                          style={[
                            styles.chipBtn,
                            {
                              borderRadius: radii.sm,
                              borderColor: colors.border,
                              opacity: isBusy ? 0.55 : 1,
                            },
                          ]}>
                          <Text style={[typography.caption1, { color: colors.text }]}>
                            {isBusy ? '更新中…' : item.is_active ? '停用此码' : '重新启用'}
                          </Text>
                        </Pressable>
                      </View>
                    </Card>
                  );
                })}
              </View>
            )}
          </>
        ) : (
          <>
            <Card variant="soft" padding="md">
              <View style={styles.rowBetween}>
                <Pill label="Owner 永久豁免" tone="accent" size="sm" />
                <Pill label={`内测成员 ${betaCount} 人`} tone="neutral" size="sm" />
              </View>
              <View style={{ marginTop: spacing.sm }}>
                <Button
                  title={migrating ? '正在核查加密…' : '核查并加密历史明文密钥'}
                  variant="secondary"
                  size="sm"
                  loading={migrating}
                  onPress={() => void handleMigrateEncrypt()}
                />
              </View>
            </Card>

            <SectionHeader title={`全部工作区（${seats.length}）`} />
            {loading && seats.length === 0 ? (
              <SkeletonCard lines={3} />
            ) : (
              <View style={{ gap: spacing.sm }}>
                {seats.map((s) => (
                  <Card key={s.workspace_id} variant="soft" padding="md">
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                          {s.invite_label || formatShortAccount(s.emails[0] || s.workspace_id.slice(0, 8))}
                        </Text>
                        <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}>
                          {s.emails.map(formatShortAccount).join(', ') || s.workspace_id}
                        </Text>
                      </View>
                      <Pill
                        label={s.is_owner ? 'Owner' : s.require_byok ? '自带 Key' : '服务端兜底'}
                        tone={s.is_owner ? 'accent' : s.require_byok ? 'neutral' : 'warning'}
                        size="sm"
                      />
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.xs }}>
                      <Pill
                        label={s.has_llm_key ? '已填对话 Key' : '未填对话 Key'}
                        tone={s.has_llm_key ? 'success' : 'neutral'}
                        size="sm"
                      />
                      <Pill
                        label={
                          s.has_voice_key
                            ? '已填语音 Key'
                            : `语音 ${s.voice_calls_used}/${s.is_owner ? '∞' : s.voice_trial_limit}`
                        }
                        tone={s.has_voice_key ? 'success' : 'neutral'}
                        size="sm"
                      />
                      <Pill
                        label={s.encrypted_at_rest ? 'AES-256' : '待加密'}
                        tone={s.encrypted_at_rest ? 'success' : 'warning'}
                        size="sm"
                      />
                    </View>

                    {!s.is_owner ? (
                      <View style={[styles.chipRow, { marginTop: spacing.sm }]}>
                        <Pressable
                          disabled={busyWsId === s.workspace_id}
                          onPress={() => void handleToggleByok(s)}
                          style={[styles.chipBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                          <Text style={[typography.caption1, { color: colors.text }]}>
                            {s.require_byok ? '临时放开兜底' : '恢复自带 Key'}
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
                          <Text style={[typography.caption1, { color: colors.text }]}>重置 3 次</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </Card>
                ))}
              </View>
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  redeemBox: {
    marginTop: 10,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  redeemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
