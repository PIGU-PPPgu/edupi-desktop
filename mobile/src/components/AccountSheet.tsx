import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { SUPABASE_URL, type ExecutionTarget } from '@/api';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { useHarnessQuery, useSetExecutionTargetMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import {
  ACCENT_PRESET_OPTIONS,
  FONT_SCALE_OPTIONS,
  type EduPiAccentPreset,
  type EduPiAppearancePreference,
  type EduPiFontScalePreset,
  useTheme,
} from '@/theme';
import {
  Avatar,
  Card,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface AccountSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function AccountSheet({ visible, onClose }: AccountSheetProps) {
  const {
    colors,
    isDark,
    appearancePreference,
    setAppearancePreference,
    accentPreset,
    setAccentPreset,
    fontScalePreset,
    setFontScalePreset,
    radii,
    spacing,
    typography,
  } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const {
    accountLabel,
    session,
    workspaces,
    workspaceId,
    selectWorkspace,
    reloadWorkspaces,
    workspaceLoading,
    signOut,
  } = useSession();
  const harnessQuery = useHarnessQuery(visible);
  const setTargetMutation = useSetExecutionTargetMutation();
  const wslh = useWslhSession();
  const [signingOut, setSigningOut] = useState(false);
  const [wslhSheetOpen, setWslhSheetOpen] = useState(false);
  const [appearanceExpanded, setAppearanceExpanded] = useState(false);

  const executionTarget: ExecutionTarget = harnessQuery.data?.execution_target || 'auto';
  const runtime = harnessQuery.data?.runtime;

  const handleSelectTarget = async (next: ExecutionTarget) => {
    if (next === executionTarget || setTargetMutation.isPending) return;
    try {
      await setTargetMutation.mutateAsync(next);
      triggerSuccessHaptic();
      const label =
        next === 'cloud' ? '云端空间' : next === 'desktop' ? '电脑桌面端' : '智能自动切换';
      showToast(`已切换运行空间：${label}`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '切换运行空间失败', 'error');
    }
  };

  const handleSelectWorkspace = async (id: string) => {
    if (id === workspaceId) return;
    try {
      await selectWorkspace(id);
      showToast('已切换数据工作区', 'success');
      onClose();
    } catch {
      showToast('切换工作区失败', 'error');
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      onClose();
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const hostLabel = SUPABASE_URL.replace(/^https?:\/\//, '');

  return (
    <Sheet visible={visible} title="空间与账户" onClose={onClose}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Avatar name={accountLabel || '老师'} seed={session?.user.id} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[typography.headline, { color: colors.text }]}>
              {accountLabel || '已登录'}
            </Text>
            <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
              {hostLabel}
            </Text>
          </View>
          <Pill label="已连接" tone="accent" dot />
        </View>
      </Card>

      {/* M128 (P5): Global 1-tap Settings entry reachable from every tab */}
      <GroupedList variant="flat">
        <Row
          title="应用设置与完整偏好"
          subtitle="通知提醒 · AI 模型密钥 · 外部副手 · 外观与字号"
          icon="gearshape.fill"
          iconTone="accent"
          chevron
          onPress={() => {
            triggerLightHaptic();
            onClose();
            router.push('/settings' as Href);
          }}
        />
      </GroupedList>

      {/* Cloud Space vs Connected Computer Selector */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="AI 运行空间" />
        <GroupedList footer="选择「云端空间」可脱离电脑随时使用；选择「电脑端」可将对话与本地工具（终端、PPT/文档、stdio MCP）路由到在线电脑执行。">
          <Row
            title="云端空间"
            subtitle={
              runtime?.cloud_online
                ? '直连云端 Harness（14 教学工具 + Skills + HTTP MCP）'
                : '需先配置云端模型 API Key'
            }
            icon="icloud"
            iconTone={executionTarget === 'cloud' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectTarget('cloud')}
            trailing={
              executionTarget === 'cloud' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : (
                <Pill label={runtime?.cloud_online ? '就绪' : '未配置'} tone="neutral" />
              )
            }
          />
          <Row
            title="电脑桌面端"
            subtitle={
              runtime?.desktop_online
                ? `${runtime.desktop_label || 'EduPi Mac'} 在线 · 支持全部本机工具`
                : '当前电脑离线，打开桌面端云模式后自动连入'
            }
            icon="desktopcomputer"
            iconTone={executionTarget === 'desktop' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectTarget('desktop')}
            trailing={
              executionTarget === 'desktop' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : (
                <Pill
                  label={runtime?.desktop_online ? '在线' : '离线'}
                  tone={runtime?.desktop_online ? 'accent' : 'neutral'}
                />
              )
            }
          />
          <Row
            title="自动选择（电脑优先）"
            subtitle="电脑在线走本机，休眠或外出时无缝切云端"
            icon="arrow.triangle.2.circlepath"
            iconTone={executionTarget === 'auto' ? 'accent' : 'neutral'}
            onPress={() => void handleSelectTarget('auto')}
            trailing={
              executionTarget === 'auto' ? (
                <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
              ) : null
            }
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader title="可选外部数据副手" />
        <GroupedList footer="EduPi 原生班务独立可用；仅在需要双向同步微信小程序班务数据时可选绑定万事留痕。">
          <Row
            title="万事留痕（可选副手）"
            subtitle={
              wslh.linked
                ? `${wslh.profile?.teacherName || '已连接'} · ${wslh.activeClassName || '当前班级'}`
                : '未绑定 · 可选同步微信小程序考勤与积分'
            }
            icon="person.3.sequence"
            iconTone={wslh.linked ? 'accent' : 'neutral'}
            trailing={
              <Pill label={wslh.linked ? '已连接' : '未绑定'} tone={wslh.linked ? 'accent' : 'neutral'} />
            }
            chevron
            onPress={() => setWslhSheetOpen(true)}
          />
        </GroupedList>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader
          title="外观与系统配色"
          actionLabel={appearanceExpanded ? '收起' : '展开色板与字号'}
          onAction={() => {
            triggerLightHaptic();
            setAppearanceExpanded((v) => !v);
          }}
        />
        <Card padding="sm" style={{ gap: spacing.sm }}>
          <SegmentedControl<EduPiAppearancePreference>
            value={appearancePreference}
            onChange={(next) => {
              triggerLightHaptic();
              setAppearancePreference(next);
            }}
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
            ]}
          />
          {appearanceExpanded ? (
            <>
              <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              系统主题强调色
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {ACCENT_PRESET_OPTIONS.map((opt) => {
                const selected = accentPreset === opt.id;
                const swatch = isDark ? opt.swatchDark : opt.swatchLight;
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerLightHaptic();
                      setAccentPreset(opt.id as EduPiAccentPreset);
                      showToast(`已切换系统主题色：${opt.label}`, 'success');
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: selected ? swatch : colors.separator,
                      backgroundColor: selected ? colors.accentSoft : colors.surfaceSoft,
                    }}>
                    <View
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor: swatch,
                      }}
                    />
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: selected ? colors.text : colors.textMuted,
                          fontWeight: selected ? '700' : '500',
                        },
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* M111: Global Reading Font Size Scale */}
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                全局阅读字号
              </Text>
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                {FONT_SCALE_OPTIONS.find((o) => o.id === fontScalePreset)?.desc}
              </Text>
            </View>
            <SegmentedControl<EduPiFontScalePreset>
              value={fontScalePreset}
              onChange={(next) => {
                triggerLightHaptic();
                setFontScalePreset(next);
                const opt = FONT_SCALE_OPTIONS.find((o) => o.id === next);
                showToast(`已切换为「${opt?.label || '标准'}」阅读字号`, 'success');
              }}
              options={FONT_SCALE_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
            />
          </View>

          {/* M111: Live Editorial Theme & Typography Preview Card */}
          <View
            style={{
              backgroundColor: colors.canvas,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radii.md,
              padding: spacing.sm,
              gap: 6,
            }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                实时外观预览
              </Text>
              <Pill label="重点关注" tone="accent" size="sm" />
            </View>
            <Text style={[typography.headline, { color: colors.text }]}>
              七年级(3)班 · 一元一次方程应用题
            </Text>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              本次小测均分率 86%，重点复习行程问题设元与去分母符号处理，长文批阅清晰不累眼。
            </Text>
          </View>
            </>
          ) : null}
        </Card>
      </View>

      <View style={{ gap: spacing.xs }}>
        <SectionHeader
          title="数据工作区"
          actionLabel={workspaceLoading ? '刷新中' : '刷新'}
          onAction={() => {
            void reloadWorkspaces();
          }}
        />
        {workspaces.length > 0 ? (
          <GroupedList footer="切换数据工作区后会自动同步对应班级、任务与日程。">
            {workspaces.map((ws) => {
              const selected = ws.id === workspaceId;
              const shortId = ws.id.slice(0, 8).toUpperCase();
              const modeLabel = ws.mode === 'cloud' ? '云端工作区' : '同步工作区';
              return (
                <Row
                  key={ws.id}
                  title={`${modeLabel} · ${shortId}`}
                  subtitle={ws.id}
                  subtitleLines={1}
                  icon={ws.mode === 'cloud' ? 'icloud' : 'desktopcomputer'}
                  iconTone={selected ? 'accent' : 'neutral'}
                  onPress={() => void handleSelectWorkspace(ws.id)}
                  trailing={
                    selected ? (
                      <SymbolIcon name="checkmark" size={16} color={colors.accent} weight="semibold" />
                    ) : null
                  }
                />
              );
            })}
          </GroupedList>
        ) : (
          <GroupedList>
            <Row title="暂无工作区" icon="exclamationmark.triangle" iconTone="warning" />
          </GroupedList>
        )}
      </View>

      <GroupedList>
        <Row
          title={signingOut ? '正在退出…' : '退出登录'}
          icon="rectangle.portrait.and.arrow.right"
          iconTone="danger"
          destructive
          disabled={signingOut}
          onPress={() => void handleSignOut()}
        />
      </GroupedList>

      <WslhConnectSheet visible={wslhSheetOpen} onClose={() => setWslhSheetOpen(false)} />
    </Sheet>
  );
}
