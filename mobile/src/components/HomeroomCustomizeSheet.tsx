import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import {
  HOMEROOM_TILE_META,
  type HomeroomQuickTileId,
  type SandboxModuleKey,
  type WorkspaceUiConfig,
  type WorkspaceUiConfigPatch,
} from '@/api/workspaceUiConfig';
import { useTheme } from '@/theme';
import {
  Button,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface HomeroomCustomizeSheetProps {
  visible: boolean;
  config: WorkspaceUiConfig;
  saving?: boolean;
  onSave: (patch: WorkspaceUiConfigPatch) => Promise<unknown>;
  onReset: () => Promise<unknown>;
  onClose: () => void;
}

const LIMIT_OPTIONS = [2, 3, 4, 6, 8];

const SANDBOX_MODULE_OPTIONS: {
  key: SandboxModuleKey;
  title: string;
  desc: string;
}[] = [
  {
    key: 'mentor_pair',
    title: '师徒提问记录',
    desc: '按座位小组记录师傅帮扶、徒弟提问与查作业',
  },
  {
    key: 'homework_action',
    title: '作业联动',
    desc: '智学网作业异常提醒与后续跟进',
  },
  {
    key: 'parent_meeting',
    title: '家长会提词',
    desc: '脱敏班级学情汇总与分段提词稿',
  },
];

export function HomeroomCustomizeSheet({
  visible,
  config,
  saving = false,
  onSave,
  onReset,
  onClose,
}: HomeroomCustomizeSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [tiles, setTiles] = useState<HomeroomQuickTileId[]>(config.homeroom_quick_tiles);
  const [limit, setLimit] = useState<number>(config.homeroom_quick_limit);
  const [modules, setModules] = useState<Record<SandboxModuleKey, boolean>>(config.enabled_modules);
  const [wasVisible, setWasVisible] = useState(visible);

  if (visible && !wasVisible) {
    setWasVisible(true);
    setTiles(config.homeroom_quick_tiles);
    setLimit(config.homeroom_quick_limit);
    setModules({ ...config.enabled_modules });
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const metaMap = new Map(HOMEROOM_TILE_META.map((m) => [m.id, m]));

  const toggleTile = (id: HomeroomQuickTileId) => {
    triggerSelectionHaptic();
    setTiles((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) {
          showToast('至少保留 2 个高频入口', 'info');
          return prev;
        }
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const moveTile = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= tiles.length) return;
    triggerLightHaptic();
    setTiles((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const toggleModule = (key: SandboxModuleKey, nextVal: boolean) => {
    triggerSelectionHaptic();
    setModules((prev) => ({ ...prev, [key]: nextVal }));
    if (key === 'mentor_pair' && nextVal) {
      setTiles((prev) => (prev.includes('mentor_pair') ? prev : [...prev, 'mentor_pair']));
    }
  };

  const handleSave = async () => {
    try {
      await onSave({
        homeroom_quick_tiles: tiles,
        homeroom_quick_limit: limit,
        enabled_modules: modules,
      });
      triggerSuccessHaptic();
      showToast('已保存当前工作区定制', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleReset = async () => {
    try {
      await onReset();
      triggerLightHaptic();
      showToast('已恢复默认布局', 'info');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '恢复失败', 'error');
    }
  };

  const inactiveTiles = HOMEROOM_TILE_META.filter((m) => !tiles.includes(m.id));

  return (
    <Sheet
      visible={visible}
      title="自定义班务布局"
      onClose={onClose}
      trailingLabel="恢复默认"
      onTrailingPress={() => void handleReset()}>
      <View style={{ gap: spacing.lg }}>
        <Text style={[typography.caption1, { color: colors.textDim }]}>
          仅影响当前工作区；也可以直接让小派按顺序调整。
        </Text>

        {/* Limit selector */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="高频显示数量" />
          <View style={styles.chipRow}>
            {LIMIT_OPTIONS.map((n) => {
              const active = limit === n;
              return (
                <Pressable
                  key={n}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setLimit(n);
                  }}
                  style={[
                    styles.limitChip,
                    {
                      borderRadius: radii.pill,
                      borderColor: active ? colors.accent : colors.border,
                      backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.subheadline,
                      {
                        color: active ? colors.accent : colors.textMuted,
                        fontWeight: active ? '600' : '400',
                      },
                    ]}>
                    {n} 个
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Active ordered tiles */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title={`已选高频（前 ${Math.min(limit, tiles.length)} 个直接展示）`} />
          <View
            style={[
              styles.listBox,
              {
                borderRadius: radii.lg,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              },
            ]}>
            {tiles.map((id, idx) => {
              const meta = metaMap.get(id);
              if (!meta) return null;
              const disabledByModule = Boolean(meta.requiresModule && !modules[meta.requiresModule]);
              const isOverflow = idx >= limit;
              return (
                <View
                  key={id}
                  style={[
                    styles.tileRow,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
                  ]}>
                  <View style={styles.tileInfo}>
                    <Text
                      style={[
                        typography.subheadline,
                        {
                          color: disabledByModule || isOverflow ? colors.textDim : colors.text,
                          fontWeight: '500',
                        },
                      ]}>
                      {idx + 1}. {meta.label}
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textDim }]}>
                      {disabledByModule ? '对应模块已关闭' : isOverflow ? '超出当前显示数量' : meta.subtitle}
                    </Text>
                  </View>
                  <View style={styles.rowActions}>
                    <Pressable
                      disabled={idx === 0}
                      onPress={() => moveTile(idx, -1)}
                      hitSlop={8}
                      style={[styles.iconBtn, { opacity: idx === 0 ? 0.3 : 1 }]}>
                      <SymbolIcon name="chevron.up" size={14} color={colors.textMuted} />
                    </Pressable>
                    <Pressable
                      disabled={idx === tiles.length - 1}
                      onPress={() => moveTile(idx, 1)}
                      hitSlop={8}
                      style={[styles.iconBtn, { opacity: idx === tiles.length - 1 ? 0.3 : 1 }]}>
                      <SymbolIcon name="chevron.down" size={14} color={colors.textMuted} />
                    </Pressable>
                    <Pressable onPress={() => toggleTile(id)} hitSlop={8} style={styles.iconBtn}>
                      <SymbolIcon name="minus.circle" size={17} color={colors.danger} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Inactive tiles to add */}
        {inactiveTiles.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title="可添加入口" />
            <View style={styles.chipRow}>
              {inactiveTiles.map((m) => (
                <Pressable
                  key={m.id}
                  onPress={() => toggleTile(m.id)}
                  style={[
                    styles.addChip,
                    {
                      borderRadius: radii.pill,
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSoft,
                    },
                  ]}>
                  <SymbolIcon name="plus" size={12} color={colors.textMuted} />
                  <Text style={[typography.caption1, { color: colors.text }]}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* Optional sandbox modules */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="可选功能模块" />
          <View
            style={[
              styles.listBox,
              {
                borderRadius: radii.lg,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              },
            ]}>
            {SANDBOX_MODULE_OPTIONS.map((mod, idx) => (
              <View
                key={mod.key}
                style={[
                  styles.tileRow,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
                ]}>
                <View style={styles.tileInfo}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '500' }]}>
                    {mod.title}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>{mod.desc}</Text>
                </View>
                <Switch
                  value={Boolean(modules[mod.key])}
                  onValueChange={(val) => toggleModule(mod.key, val)}
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
            ))}
          </View>
        </View>

        <Button title={saving ? '保存中…' : '保存布局'} onPress={() => void handleSave()} disabled={saving} fullWidth />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  limitChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderWidth: 1,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
  },
  listBox: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  tileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  tileInfo: {
    flex: 1,
    gap: 2,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    padding: 6,
  },
});
