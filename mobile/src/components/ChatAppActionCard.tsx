// Renders tamper-proof ```edupi-app-action ... ``` fenced blocks emitted by `edupi_app_control`
// or `edupi_manage_app_settings` as a sleek status receipt card with 1-tap Undo & Re-run.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  canUndoAppControlAction,
  executeAppControlCommands,
  undoAppControlAction,
  type AppControlActionEnvelope,
  type AppControlCommand,
} from '@/state/appControl';
import { useTheme } from '@/theme';
import { SymbolIcon, triggerLightHaptic, triggerSuccessHaptic, useToast } from '@/ui';

const APP_ACTION_BLOCK_RE = /```edupi-app-action\s*\n([\s\S]*?)```/gu;

export interface ParsedAppActionsResult {
  cleanMarkdown: string;
  actions: AppControlActionEnvelope[];
}

export function extractAppActionBlocks(markdown: string): ParsedAppActionsResult {
  if (!markdown || !markdown.includes('edupi-app-action')) {
    return { cleanMarkdown: markdown, actions: [] };
  }
  const actions: AppControlActionEnvelope[] = [];
  const cleanMarkdown = markdown
    .replace(APP_ACTION_BLOCK_RE, (_full, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as Partial<AppControlActionEnvelope>;
        if (parsed && Array.isArray(parsed.commands) && parsed.commands.length > 0) {
          const actionId =
            typeof parsed.action_id === 'string' && parsed.action_id.trim()
              ? parsed.action_id.trim()
              : `act_${actions.length}_${rawJson.length}`;
          actions.push({
            action_id: actionId,
            summary:
              typeof parsed.summary === 'string' && parsed.summary.trim()
                ? parsed.summary.trim()
                : '已执行应用控制指令',
            commands: parsed.commands as AppControlCommand[],
          });
        }
      } catch {
        // Ignore malformed blocks cleanly
      }
      return '';
    })
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

  return { cleanMarkdown, actions };
}

function summarizeCommandTag(cmd: AppControlCommand): string {
  switch (cmd.op) {
    case 'set_appearance':
      return cmd.mode === 'dark' ? '深色模式' : cmd.mode === 'light' ? '浅色模式' : '跟随系统';
    case 'set_accent_color':
      return `主题色·${cmd.preset}`;
    case 'set_proactive_pref':
      return '主动协助开关';
    case 'set_thinking_display':
      return cmd.mode === 'show' ? '显示思考过程' : '隐藏思考过程';
    case 'set_bot_appearance':
      return '小派形象';
    case 'set_voice_prefs':
      return '语音引擎/音色';
    case 'set_call_controls':
      return '通话控件';
    case 'set_class_role':
      return '教师身份';
    case 'switch_workspace':
      return '切换工作区';
    case 'switch_wslh_class':
      return '切换班级';
    case 'navigate':
      return `前往界面·${cmd.target}`;
    case 'go_back':
      return '返回上一页';
    case 'open_sheet':
      return `打开面板·${cmd.sheet}`;
    case 'close_sheet':
      return '关闭弹窗/界面';
    case 'classroom_live_control':
      return `课堂实录·${cmd.action}`;
    case 'chat_control':
      return `对话控制·${cmd.action}`;
    case 'trigger_demo':
      return cmd.demo === 'live_activity' ? '灵动岛演示' : '模拟来电';
    case 'invalidate_queries':
      return '刷新云端状态';
  }
}

export function ChatAppActionCard({
  action,
  undoToken,
}: {
  action: AppControlActionEnvelope;
  undoToken?: string | null;
}) {
  const { colors, radii, typography } = useTheme();
  const { showToast } = useToast();
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);

  const visibleCmds = action.commands.filter((c) => c.op !== 'invalidate_queries');
  if (visibleCmds.length === 0) return null;

  const canUndo = !undone && canUndoAppControlAction(undoToken);

  const handleUndo = async () => {
    if (!undoToken || busy) return;
    triggerLightHaptic();
    setBusy(true);
    try {
      const ok = await undoAppControlAction(undoToken);
      if (ok) {
        setUndone(true);
        triggerSuccessHaptic();
      } else {
        showToast('该项改动已无法撤销', 'info');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReplay = async () => {
    if (busy) return;
    triggerLightHaptic();
    setBusy(true);
    try {
      await executeAppControlCommands(action.commands, {
        summary: action.summary,
        silentToast: false,
        recordUndo: false,
      });
      setUndone(false);
      triggerSuccessHaptic();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: colors.accentBorder,
          borderRadius: radii.md,
        },
      ]}>
      <View style={styles.header}>
        <View style={[styles.iconWrap, { backgroundColor: colors.accentSoft }]}>
          <SymbolIcon name="slider.horizontal.3" size={14} color={colors.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
            {undone ? '已撤销应用控制' : action.summary}
          </Text>
          <Text
            style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]}
            numberOfLines={2}>
            {visibleCmds.map(summarizeCommandTag).join(' · ')}
          </Text>
        </View>
        {canUndo ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleUndo()}
            style={[styles.btn, { backgroundColor: colors.surface, borderColor: colors.separator }]}>
            <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>撤销</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleReplay()}
            style={[styles.btn, { backgroundColor: colors.surface, borderColor: colors.separator }]}>
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
              再次执行
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
