import React from 'react';
import { Animated as RNAnimated, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import type { L4CockpitPayload, L4PolicyConfig, L4SubconsciousInsight } from '@/api';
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
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useAstryxEntry,
} from '@/ui';

const SOURCE_LABEL: Record<ProactivePulseItem['source'], string> = {
  edupi_l4_cloud: 'L4 主动引擎',
  edupi: 'EduPi 主动建议',
  wslh_heartbeat: '班务脉搏',
  wslh_reminder: '班务提醒',
  wslh_live: '实时巡检',
};

const TEMPERATURE_OPTIONS: readonly { value: string; label: string; threshold: number }[] = [
  { value: '0.25', label: '宽松', threshold: 0.25 },
  { value: '0.5', label: '平衡', threshold: 0.5 },
  { value: '0.7', label: '严谨', threshold: 0.7 },
  { value: '0.85', label: '极简', threshold: 0.85 },
];

function nearestTemperatureKey(threshold: number): string {
  let best = TEMPERATURE_OPTIONS[1];
  let bestDiff = Math.abs(threshold - best.threshold);
  for (const opt of TEMPERATURE_OPTIONS) {
    const d = Math.abs(threshold - opt.threshold);
    if (d < bestDiff) {
      best = opt;
      bestDiff = d;
    }
  }
  return best.value;
}

function PulseCard({
  item,
  index,
  onAction,
  onSnooze,
  onDismiss,
}: {
  item: ProactivePulseItem;
  index: number;
  onAction: (item: ProactivePulseItem) => void;
  onSnooze?: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const entryStyle = useAstryxEntry({ preset: 'slideUp', delay: index * 45, distance: 8 });
  const isUrgent = item.urgency === 'high';
  const isCloudL4 = item.source === 'edupi_l4_cloud' && Boolean(item.workCaseId);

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
              color={isUrgent || item.l4DraftReady ? colors.accent : colors.textMuted}
              weight="semibold"
            />
            <Pill
              label={item.l4DraftReady ? '已备草稿' : SOURCE_LABEL[item.source]}
              tone={isUrgent || item.l4DraftReady ? 'accent' : 'neutral'}
              dot={isUrgent || item.l4DraftReady}
            />
            {typeof item.evidenceCount === 'number' && item.evidenceCount > 0 ? (
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                证据 {item.evidenceCount}
              </Text>
            ) : null}
            {typeof item.score === 'number' ? (
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                分值 {item.score}
              </Text>
            ) : null}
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
          <Text numberOfLines={3} style={[typography.footnote, { color: colors.textMuted }]}>
            {item.detail}
          </Text>

          <View style={styles.cardFooter}>
            <Button
              title={item.actionLabel}
              size="sm"
              variant={isUrgent || item.l4DraftReady ? 'accent' : 'secondary'}
              onPress={() => onAction(item)}
            />
            {isCloudL4 && onSnooze ? (
              <Button
                title="延后 3h"
                size="sm"
                variant="plain"
                onPress={() => {
                  triggerLightHaptic();
                  onSnooze(item);
                }}
              />
            ) : null}
          </View>
        </View>
      </Card>
    </RNAnimated.View>
  );
}

export function ProactivePulseSection({
  items,
  surfacedInsights,
  budgetSummary,
  enabled,
  refreshing,
  onRefreshPulse,
  onOpenSettings,
  onAction,
  onSnooze,
  onDismiss,
  onInsightFeedback,
}: {
  items: ProactivePulseItem[];
  surfacedInsights?: L4SubconsciousInsight[];
  budgetSummary?: L4CockpitPayload['budget_summary'] | null;
  enabled: boolean;
  refreshing: boolean;
  wslhLinked?: boolean;
  onRefreshPulse: () => void;
  onOpenSettings: () => void;
  onAction: (item: ProactivePulseItem) => void;
  onSnooze?: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
  onInsightFeedback?: (memoryId: string, feedback: 'accept' | 'dismiss') => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const insights = surfacedInsights ?? [];

  const titleSuffix =
    items.length > 0
      ? ` · ${items.length} 条建议`
      : budgetSummary
        ? ` · 预算 ${budgetSummary.used}/${budgetSummary.max}`
        : '';

  return (
    <View style={{ gap: spacing.xs }}>
      <SectionHeader
        title={`L4 主动副驾${titleSuffix}`}
        actionLabel="自治边界"
        onAction={onOpenSettings}
        trailing={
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
              onSnooze={onSnooze}
              onDismiss={onDismiss}
            />
          ))}
        </View>
      ) : (
        <Card variant="soft" padding="sm">
          <View style={styles.pausedRow}>
            <SymbolIcon name="checkmark.seal" size={15} color={colors.textMuted} />
            <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
              今日课前、学情与班务暂无紧急缺口，小派持续每小时静默值守中。
            </Text>
          </View>
        </Card>
      )}

      {enabled && insights.length > 0 ? (
        <Card variant="soft" padding="md">
          <View style={{ gap: spacing.xs }}>
            <View style={styles.cardHeader}>
              <SymbolIcon name="brain.head.profile" size={14} color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                潜意识洞察 · {insights.length} 条有证据趋势
              </Text>
            </View>
            {insights.slice(0, 2).map((ins) => (
              <View
                key={ins.memory_id}
                style={[styles.insightItem, { borderTopColor: colors.separator }]}>
                <Text style={[typography.footnote, { color: colors.text }]}>{ins.content}</Text>
                <View style={styles.insightFooter}>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    依据 {ins.evidence_ids.length} 条记录 · 置信 {Math.round(ins.confidence * 100)}%
                  </Text>
                  <View style={{ flex: 1 }} />
                  {onInsightFeedback ? (
                    <>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          triggerLightHaptic();
                          onInsightFeedback(ins.memory_id, 'accept');
                        }}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.accent, fontWeight: '600' },
                          ]}>
                          采纳
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          triggerLightHaptic();
                          onInsightFeedback(ins.memory_id, 'dismiss');
                        }}>
                        <Text style={[typography.caption1, { color: colors.textDim }]}>忽略</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const CLOUD_DOMAIN_ROWS: readonly {
  key: keyof L4PolicyConfig['domains'];
  title: string;
  subtitle: string;
}[] = [
  { key: 'g1_prep', title: 'G1 课前主动备课', subtitle: '课前 24h 自动筹备教案与随堂测草稿' },
  { key: 'g2_followup', title: 'G2 学生跟进洞察', subtitle: '聚合反复错因、缺交与情绪/行为观察' },
  { key: 'g3_admin', title: 'G3 行政与校历截止', subtitle: '72h 内校历节点与待办任务预警' },
  { key: 'g4_reflection', title: 'G4 课后复盘提醒', subtitle: '放学前沉淀 30 秒课堂卡点与微调建议' },
  { key: 'g5_parent', title: 'G5 家校沟通草稿', subtitle: '仅生成供老师审阅的温和草稿，绝不外发' },
];

const LOCAL_DOMAIN_ROWS: readonly { key: ProactiveDomain; title: string; subtitle: string }[] = [
  { key: 'attendance_duty', title: '班务考勤与值日巡检', subtitle: '未打卡时段提醒与放学前值日验收' },
];

export function ProactiveAutonomySheet({
  visible,
  prefs,
  l4Cockpit,
  savingPolicy,
  runningDream,
  onUpdatePrefs,
  onSaveCloudPolicy,
  onRunDream,
  onInsightFeedback,
  onEnableSystemAlerts,
  onClose,
}: {
  visible: boolean;
  prefs: ProactiveAutonomyPrefs;
  l4Cockpit?: L4CockpitPayload | null;
  savingPolicy?: boolean;
  runningDream?: boolean;
  onUpdatePrefs: (updater: (prev: ProactiveAutonomyPrefs) => ProactiveAutonomyPrefs) => void;
  onSaveCloudPolicy?: (patch: {
    enabled?: boolean;
    temperatureThreshold?: number;
    quietHoursEnabled?: boolean;
    domains?: Partial<L4PolicyConfig['domains']>;
  }) => void;
  onRunDream?: () => void;
  onInsightFeedback?: (memoryId: string, feedback: 'accept' | 'dismiss') => void;
  onEnableSystemAlerts: () => void;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const cloudPolicy = l4Cockpit?.policy;
  const budget = l4Cockpit?.budget_summary;
  const signals = l4Cockpit?.signals ?? [];
  const surfaced = l4Cockpit?.surfaced_insights ?? [];
  const brewing = l4Cockpit?.brewing_insights ?? [];

  const effectiveEnabled = prefs.enabled && (cloudPolicy ? cloudPolicy.enabled : true);
  const effectiveQuiet = cloudPolicy ? cloudPolicy.quietHoursEnabled : prefs.quietHoursEnabled;
  const tempKey = nearestTemperatureKey(cloudPolicy?.temperatureThreshold ?? 0.5);
  const budgetRatio =
    budget && budget.max > 0 ? Math.min(1, Math.max(0, budget.used / budget.max)) : 0;

  return (
    <Sheet visible={visible} title="L4 主动副驾与自治边界" onClose={onClose}>
      <View style={{ gap: spacing.lg }}>
        {/* 1. Core Switches */}
        <GroupedList
          variant="flat"
          footer="安全风险永远绕过静默直达提醒；所有家校草稿与档案改写严守人工审阅，绝不自动外发。">
          <Row
            title="开启 L4 主动副驾"
            subtitle="云端工作日每小时算法打分 + 按需后台草稿，夜间 22:30 潜意识整理"
            trailing={
              <Switch
                value={effectiveEnabled}
                disabled={savingPolicy}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, enabled: val }));
                  onSaveCloudPolicy?.({ enabled: val });
                }}
              />
            }
          />
          <Row
            title="动态节点与系统通知"
            subtitle="按下次唤醒时间精确调度 iOS 提醒 · 含 08:10 考勤与 17:20 收口"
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
            subtitle="21:30 – 07:00 停止非安全类主动打扰"
            trailing={
              <Switch
                value={effectiveQuiet}
                disabled={savingPolicy}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, quietHoursEnabled: val }));
                  onSaveCloudPolicy?.({ quietHoursEnabled: val });
                }}
              />
            }
          />
          <Row
            title="显示早读/放学或课堂节奏卡"
            subtitle="按本班教师身份自动切换；学校刷卡考勤时可随时关闭"
            trailing={
              <Switch
                value={prefs.showQuickCloseCard !== false}
                trackColor={{ true: colors.accent }}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  onUpdatePrefs((prev) => ({ ...prev, showQuickCloseCard: val }));
                }}
              />
            }
          />
        </GroupedList>

        {/* 2. Temperature Gate & Daily Model Budget */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="主动提醒温度（灵敏度）" />
          <SegmentedControl<string>
            value={tempKey}
            onChange={(val) => {
              const found = TEMPERATURE_OPTIONS.find((o) => o.value === val);
              if (!found) return;
              triggerSelectionHaptic();
              onSaveCloudPolicy?.({ temperatureThreshold: found.threshold });
            }}
            options={TEMPERATURE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          />
          <Text style={[typography.caption1, { color: colors.textMuted, paddingHorizontal: 2 }]}>
            {tempKey === '0.25'
              ? '宽松（0.25）：更积极地提前备课与跟进提醒'
              : tempKey === '0.7'
                ? '严谨（0.70）：仅在证据充分且临近截止时出声'
                : tempKey === '0.85'
                  ? '极简（0.85）：仅高优截止与安全事项打扰'
                  : '平衡（0.50，推荐）：日常备课与重点学情适度主动'}
          </Text>
        </View>

        {budget ? (
          <Card variant="soft" padding="sm">
            <View style={{ gap: 6 }}>
              <View style={styles.budgetHeader}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  今日自主思考与后台草稿预算
                </Text>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  {budget.used} / {budget.max} 次
                </Text>
              </View>
              <View
                style={[
                  styles.budgetTrack,
                  { backgroundColor: colors.separator, borderRadius: radii.pill },
                ]}>
                <View
                  style={[
                    styles.budgetFill,
                    {
                      width: `${Math.round(budgetRatio * 100)}%`,
                      backgroundColor: budgetRatio >= 0.9 ? colors.danger : colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                />
              </View>
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                算法层零 Token 每小时运行，模型调用严格控量防打扰
              </Text>
            </View>
          </Card>
        ) : null}

        {/* 3. Cloud 5-Domain & Local Switches */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="分域授权开关" />
          <GroupedList variant="flat">
            {CLOUD_DOMAIN_ROWS.map((d) => {
              const checked = cloudPolicy ? cloudPolicy.domains[d.key] : true;
              return (
                <Row
                  key={d.key}
                  title={d.title}
                  subtitle={d.subtitle}
                  trailing={
                    <Switch
                      value={checked}
                      disabled={!effectiveEnabled || savingPolicy}
                      trackColor={{ true: colors.accent }}
                      onValueChange={(val) => {
                        triggerSelectionHaptic();
                        onSaveCloudPolicy?.({ domains: { [d.key]: val } });
                      }}
                    />
                  }
                />
              );
            })}
            {LOCAL_DOMAIN_ROWS.map((d) => (
              <Row
                key={d.key}
                title={d.title}
                subtitle={d.subtitle}
                trailing={
                  <Switch
                    value={prefs.domains[d.key]}
                    disabled={!effectiveEnabled}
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

        {/* 4. Subconscious Weak Signals & Nightly Dream Consolidation */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader
            title={`潜意识弱信号（${signals.length}）与洞察（${surfaced.length + brewing.length}）`}
          />
          {surfaced.length > 0 ? (
            <GroupedList variant="flat">
              {surfaced.slice(0, 4).map((ins) => (
                <Row
                  key={ins.memory_id}
                  title={ins.content}
                  subtitle={`证据 ${ins.evidence_ids.length} 条 · 置信 ${Math.round(ins.confidence * 100)}%`}
                  trailing={
                    onInsightFeedback ? (
                      <View style={styles.inlineBtns}>
                        <Pressable
                          hitSlop={8}
                          onPress={() => onInsightFeedback(ins.memory_id, 'accept')}>
                          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                            采纳
                          </Text>
                        </Pressable>
                        <Pressable
                          hitSlop={8}
                          onPress={() => onInsightFeedback(ins.memory_id, 'dismiss')}>
                          <Text style={[typography.caption1, { color: colors.textDim }]}>忽略</Text>
                        </Pressable>
                      </View>
                    ) : null
                  }
                />
              ))}
            </GroupedList>
          ) : null}

          {signals.length > 0 ? (
            <GroupedList variant="flat">
              {signals.slice(0, 5).map((sig) => (
                <Row
                  key={sig.memory_id}
                  title={sig.content}
                  subtitle={
                    [
                      sig.student_names.length > 0 ? sig.student_names.join('、') : null,
                      sig.signal_type,
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  }
                  trailing={<Pill label={`×${sig.strength}`} tone={sig.strength >= 3 ? 'accent' : 'neutral'} />}
                />
              ))}
            </GroupedList>
          ) : (
            <Card variant="soft" padding="sm">
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                日常对话与学生记录会自动沉淀隐式弱信号，夜间 22:30 自动整理成有证据洞察。
              </Text>
            </Card>
          )}

          {onRunDream ? (
            <Button
              title={runningDream ? '正在整理潜意识…' : '立即整理潜意识（Dream）'}
              icon="sparkles"
              variant="secondary"
              loading={runningDream}
              onPress={onRunDream}
              fullWidth
            />
          ) : null}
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
    gap: 8,
    marginTop: 4,
  },
  pausedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  insightItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 6,
  },
  insightFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  budgetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  budgetTrack: {
    height: 6,
    overflow: 'hidden',
  },
  budgetFill: {
    height: 6,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
