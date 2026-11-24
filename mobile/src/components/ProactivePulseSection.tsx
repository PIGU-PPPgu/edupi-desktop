import React from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import {
  type ProactiveAutonomyPrefs,
  type ProactiveDomain,
  type ProactivePulseItem,
} from '@/state/proactivePulse';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useAstryxEntry,
} from '@/ui';

const SOURCE_LABEL: Record<ProactivePulseItem['source'], string> = {
  edupi: 'EduPi 主动建议',
  wslh_heartbeat: '班务脉搏',
  wslh_reminder: '班务提醒',
  wslh_live: '实时巡检',
};

function PulseCard({
  item,
  index,
  onAction,
  onDismiss,
}: {
  item: ProactivePulseItem;
  index: number;
  onAction: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const entryStyle = useAstryxEntry({ preset: 'slideUp', delay: index * 45, distance: 8 });
  const isUrgent = item.urgency === 'high';

  return (
    <RNAnimated.View style={entryStyle}>
      <Card
        variant={isUrgent ? 'tinted' : 'surface'}
        accentStripeColor={isUrgent ? colors.accent : undefined}
        padding="md">
        <View style={{ gap: spacing.xs }}>
          <View style={styles.cardHeader}>
            <SymbolIcon
              name={item.icon}
              size={14}
              color={isUrgent ? colors.accent : colors.textMuted}
              weight="semibold"
            />
            <Pill
              label={SOURCE_LABEL[item.source]}
              tone={isUrgent ? 'accent' : 'neutral'}
              dot={isUrgent}
            />
            <View style={{ flex: 1 }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="暂不处理"
              hitSlop={8}
              onPress={() => {
                triggerLightHaptic();
                onDismiss(item);
              }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>忽略</Text>
            </Pressable>
          </View>

          <Text style={[typography.headline, { color: colors.text }]}>{item.title}</Text>
          <Text numberOfLines={2} style={[typography.footnote, { color: colors.textMuted }]}>
            {item.detail}
          </Text>

          <View style={styles.cardFooter}>
            <Button
              title={item.actionLabel}
              size="sm"
              variant={isUrgent ? 'accent' : 'secondary'}
              onPress={() => onAction(item)}
            />
          </View>
        </View>
      </Card>
    </RNAnimated.View>
  );
}

export function ProactivePulseSection({
  items,
  enabled,
  refreshing,
  wslhLinked,
  onRefreshPulse,
  onOpenSettings,
  onAction,
  onDismiss,
}: {
  items: ProactivePulseItem[];
  enabled: boolean;
  refreshing: boolean;
  wslhLinked: boolean;
  onRefreshPulse: () => void;
  onOpenSettings: () => void;
  onAction: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
}) {
  const { colors, spacing, typography } = useTheme();

  return (
    <View style={{ gap: spacing.xs }}>
      <SectionHeader
        title={`L4 主动副驾${items.length > 0 ? ` · ${items.length} 条建议` : ''}`}
        actionLabel="自治边界"
        onAction={onOpenSettings}
        trailing={
          wslhLinked ? (
            <Pressable
              accessibilityRole="button"
              disabled={refreshing}
              hitSlop={8}
              onPress={() => {
                triggerSelectionHaptic();
                onRefreshPulse();
              }}>
              <Text
                style={[
                  typography.caption1,
                  { color: refreshing ? colors.textDim : colors.accent, fontWeight: '600' },
                ]}>
                {refreshing ? '巡检中…' : '立即巡检'}
              </Text>
            </Pressable>
          ) : null
        }
      />

      {!enabled ? (
        <Card variant="soft" padding="sm">
          <View style={styles.pausedRow}>
            <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
              主动巡检提醒已暂停，可随时在「自治边界」恢复。
            </Text>
            <Button title="开启" size="sm" variant="secondary" onPress={onOpenSettings} />
          </View>
        </Card>
      ) : items.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          {items.map((item, idx) => (
            <PulseCard
              key={item.id}
              item={item}
              index={idx}
              onAction={onAction}
              onDismiss={onDismiss}
            />
          ))}
        </View>
      ) : (
        <Card variant="soft" padding="sm">
          <View style={styles.pausedRow}>
            <SymbolIcon name="checkmark.seal" size={15} color={colors.textMuted} />
            <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
              今日考勤、任务与重点关注均无紧急缺口，小派持续静默值守中。
            </Text>
          </View>
        </Card>
      )}
    </View>
  );
}

const DOMAIN_ROWS: readonly { key: ProactiveDomain; title: string; subtitle: string }[] = [
  { key: 'lesson_prep', title: '课前主动准备', subtitle: '根据今日课表与近期薄弱点提示一键备课' },
  { key: 'attendance_duty', title: '考勤与值日巡检', subtitle: '未打卡时段提醒与放学前值日验收提示' },
  { key: 'risk_followup', title: '风险与家校跟进', subtitle: '聚合万事留痕脉搏、待跟进与重点风险预警' },
  { key: 'fact_review', title: '学情事实与待办确认', subtitle: '汇总待确认学生观察与任务提醒收件箱' },
];

export function ProactiveAutonomySheet({
  visible,
  prefs,
  onUpdatePrefs,
  onEnableSystemAlerts,
  onClose,
}: {
  visible: boolean;
  prefs: ProactiveAutonomyPrefs;
  onUpdatePrefs: (updater: (prev: ProactiveAutonomyPrefs) => ProactiveAutonomyPrefs) => void;
  onEnableSystemAlerts: () => void;
  onClose: () => void;
}) {
  const { colors, spacing } = useTheme();

  return (
    <Sheet visible={visible} title="L4 主动副驾与自治边界" onClose={onClose}>
      <View style={{ gap: spacing.lg }}>
        <GroupedList
          variant="flat"
          footer="所有敏感写操作与家校沟通均严格遵守人工确认边界，绝不未经同意自动外发或改数。">
          <Row
            title="开启 L4 主动副驾脉冲"
            subtitle="打开首页自动汇总课前备课、班务脉搏与关键缺口"
            trailing={
              <Switch
                value={prefs.enabled}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, enabled: val }));
                }}
              />
            }
          />
          <Row
            title="定时系统通知提醒"
            subtitle="工作日 08:10 早读考勤提醒 · 17:20 放学前收口提醒"
            trailing={
              <Switch
                value={prefs.localAlertsEnabled}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, localAlertsEnabled: val }));
                }}
              />
            }
          />
          <Row
            title="夜间静默时段"
            subtitle="21:30 – 07:00 停止非紧急主动提示"
            trailing={
              <Switch
                value={prefs.quietHoursEnabled}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, quietHoursEnabled: val }));
                }}
              />
            }
          />
        </GroupedList>

        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="分域授权开关" />
          <GroupedList variant="flat">
            {DOMAIN_ROWS.map((d) => (
              <Row
                key={d.key}
                title={d.title}
                subtitle={d.subtitle}
                trailing={
                  <Switch
                    value={prefs.domains[d.key]}
                    disabled={!prefs.enabled}
                    trackColor={{ true: colors.accent }}
                    onValueChange={(val) => {
                      triggerSelectionHaptic();
                      onUpdatePrefs((prev) => ({
                        ...prev,
                        domains: { ...prev.domains, [d.key]: val },
                      }));
                    }}
                  />
                }
              />
            ))}
          </GroupedList>
        </View>

        <Button
          title="授权并立即同步系统定时通知"
          icon="bell.badge"
          variant="secondary"
          onPress={onEnableSystemAlerts}
          fullWidth
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  pausedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
