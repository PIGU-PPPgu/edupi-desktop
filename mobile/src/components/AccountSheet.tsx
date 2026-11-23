import React, { useState } from 'react';
import { Text, View } from 'react-native';

import { SUPABASE_URL } from '@/api';
import { useSession } from '@/state/session';
import { type EduPiSkinPreference, useTheme } from '@/theme';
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
  useToast,
} from '@/ui';

interface AccountSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function AccountSheet({ visible, onClose }: AccountSheetProps) {
  const { colors, skinPreference, setSkinPreference, spacing, typography } = useTheme();
  const { showToast } = useToast();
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
  const [signingOut, setSigningOut] = useState(false);

  const handleSelectWorkspace = async (id: string) => {
    if (id === workspaceId) return;
    try {
      await selectWorkspace(id);
      showToast('已切换工作区', 'success');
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

  const handleSkinChange = (next: EduPiSkinPreference) => {
    setSkinPreference(next);
    const label = next === 'obsidian' ? '曜石黑金' : next === 'parchment' ? '羊皮古纸' : '跟随系统';
    showToast(`已切换皮肤：${label}`, 'info');
  };

  const hostLabel = SUPABASE_URL.replace(/^https?:\/\//, '');

  return (
    <Sheet visible={visible} title="账户与皮肤" onClose={onClose}>
      <Card brackets>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Avatar name={accountLabel || '老师'} seed={session?.user.id} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[typography.headline, { color: colors.text }]}>
              {accountLabel || '已登录'}
            </Text>
            <Text numberOfLines={1} style={[typography.footnote, { color: colors.textMuted }]}>
              {hostLabel}
            </Text>
          </View>
          <Pill label="已连接" tone="success" dot pulse />
        </View>
      </Card>

      {/* Hermes Skin Engine Switcher */}
      <View style={{ gap: spacing.sm }}>
        <SectionHeader title="界面皮肤" />
        <Card padding="md">
          <View style={{ gap: spacing.sm }}>
            <SegmentedControl<EduPiSkinPreference>
              value={skinPreference}
              onChange={handleSkinChange}
              options={[
                { value: 'obsidian', label: '曜石黑金' },
                { value: 'parchment', label: '羊皮古纸' },
                { value: 'system', label: '跟随系统' },
              ]}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              默认曜石黑金配色，随时一键切换羊皮纸浅色。
            </Text>
          </View>
        </Card>
      </View>

      <View style={{ gap: spacing.sm }}>
        <SectionHeader
          title="工作区"
          actionLabel={workspaceLoading ? '刷新中' : '刷新'}
          onAction={() => {
            void reloadWorkspaces();
          }}
        />
        {workspaces.length > 0 ? (
          <GroupedList footer="工作区切换后会自动刷新当前数据。">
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
                      <SymbolIcon name="checkmark.circle.fill" size={20} color={colors.accent} />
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
    </Sheet>
  );
}
