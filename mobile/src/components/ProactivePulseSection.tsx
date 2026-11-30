import React, { useCallback, useMemo, useState } from 'react';
import {
  Animated as RNAnimated,
  PanResponder,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import type {
  CommunicationStyleMode,
  DeliverablePolicyMap,
  L4CockpitPayload,
  L4PolicyConfig,
  L4SubconsciousInsight,
} from '@/api';
import { summarizeDeliverablePolicy } from '@/components/ProactiveDeliveryPolicySheet';
import {
  type ProactiveAutonomyPrefs,
  type ProactiveDomain,
  type ProactivePulseItem,
} from '@/state/proactivePulse';
import { useTheme } from '@/theme';
import type { NotificationDiagnostics } from '@/utils/notifications';
import type { NotificationSoundMode } from '@/utils/notificationScheduler';
import {
  BreathingDot,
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

/*!
 * LeiBox-inspired Interactive CardSwap Deck + StackedMetadata Tags + BorderBeam perimeter
 * (adapted natively to React Native Animated + PanResponder — zero colored top stripes).
 */
function StackedMetaTags({ item }: { item: ProactivePulseItem }) {
  const { colors, isDark, typography } = useTheme();
  const [spread, setSpread] = useState(false);

  const tags = useMemo(() => {
    const out: { key: string; label: string; highlight?: boolean }[] = [];
    out.push({
      key: 'source',
      label: item.l4DraftReady ? '已备草稿' : SOURCE_LABEL[item.source],
      highlight: item.l4DraftReady || item.urgency === 'high',
    });
    if (typeof item.evidenceCount === 'number' && item.evidenceCount > 0) {
      out.push({ key: 'ev', label: `依据 ${item.evidenceCount}` });
    }
    if (typeof item.score === 'number') {
      out.push({ key: 'score', label: `${item.score}分` });
    }
    return out;
  }, [item.evidenceCount, item.l4DraftReady, item.score, item.source, item.urgency]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="展开或叠放标签"
      hitSlop={6}
      onPress={() => {
        triggerSelectionHaptic();
        setSpread((prev) => !prev);
      }}
      style={styles.stackedTagsWrap}>
      {tags.map((tag, idx) => (
        <View
          key={tag.key}
          style={[
            styles.metaTag,
            {
              marginLeft: idx === 0 ? 0 : spread ? 5 : -8,
              zIndex: tags.length - idx,
              backgroundColor: tag.highlight
                ? colors.accentSoft
                : isDark
                  ? colors.surfaceElevated
                  : colors.surfaceSoft,
              borderColor: tag.highlight ? colors.accentBorder : colors.border,
            },
          ]}>
          {tag.highlight ? (
            <BreathingDot color={colors.accent} size={5} periodMs={2600} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              typography.caption2,
              {
                color: tag.highlight ? colors.accent : colors.textMuted,
                fontWeight: '600',
                fontVariant: ['tabular-nums'],
              },
            ]}>
            {tag.label}
          </Text>
        </View>
      ))}
    </Pressable>
  );
}

function PulseCardSurface({
  item,
  stackIndex,
  totalCount,
  onCycleNext,
  onAction,
  onSnooze,
  onDismiss,
}: {
  item: ProactivePulseItem;
  stackIndex?: number;
  totalCount?: number;
  onCycleNext?: () => void;
  onAction: (item: ProactivePulseItem) => void;
  onSnooze?: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
}) {
  const { colors, isDark, radii, typography } = useTheme();
  const isHighlight = item.urgency === 'high' || Boolean(item.l4DraftReady);
  const isCloudL4 = item.source === 'edupi_l4_cloud' && Boolean(item.workCaseId);
  const showDeckCounter = typeof stackIndex === 'number' && typeof totalCount === 'number' && totalCount > 1;

  const content = (
    <View style={styles.pulseInner}>
      {/* Top Meta Row: crisp icon badge + LeiBox StackedMetadata overlapping pills + subtle dismiss */}
      <View style={styles.cardHeader}>
        <View
          style={[
            styles.pulseIconCapsule,
            {
              backgroundColor: isHighlight ? colors.accentSoft : colors.surfaceSoft,
              borderColor: isHighlight ? colors.accentBorder : colors.separator,
            },
          ]}>
          <SymbolIcon
            name={item.icon}
            size={14}
            color={isHighlight ? colors.accent : colors.textMuted}
            weight="semibold"
          />
        </View>

        <StackedMetaTags item={item} />

        <View style={{ flex: 1 }} />

        {showDeckCounter && onCycleNext ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="切换下一条主动建议"
            hitSlop={8}
            onPress={() => {
              triggerSelectionHaptic();
              onCycleNext();
            }}
            style={({ pressed }) => [
              styles.deckCounterPill,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.separator,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <Text
              style={[
                typography.caption2,
                { color: colors.textMuted, fontWeight: '600', fontVariant: ['tabular-nums'] },
              ]}>
              {stackIndex + 1}/{totalCount}
            </Text>
            <SymbolIcon name="chevron.right" size={9} color={colors.textDim} weight="bold" />
          </Pressable>
        ) : null}
      </View>

      {/* Clean Editorial Title & Actionable Context (Zero wasted padding) */}
      <View style={styles.pulseBody}>
        <Text numberOfLines={2} style={[typography.headline, { color: colors.text }]}>
          {item.title}
        </Text>
        <Text
          numberOfLines={3}
          style={[typography.footnote, { color: colors.textMuted, lineHeight: 19 }]}>
          {item.detail}
        </Text>
      </View>

      {/* Integrated Hairline Footer Strip: primary pill CTA + inline secondary controls */}
      <View style={[styles.pulseFooter, { borderTopColor: colors.separator }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerLightHaptic();
            onAction(item);
          }}
          style={({ pressed }) => [
            styles.primaryActionPill,
            {
              backgroundColor: isHighlight ? colors.text : colors.surfaceSoft,
              borderColor: isHighlight ? colors.text : colors.borderStrong,
              borderRadius: radii.pill,
              opacity: pressed ? 0.8 : 1,
              transform: [{ scale: pressed ? 0.97 : 1 }],
            },
          ]}>
          <Text
            style={[
              typography.caption1,
              {
                color: isHighlight ? colors.canvas : colors.text,
                fontWeight: '700',
              },
            ]}>
            {item.actionLabel}
          </Text>
          <SymbolIcon
            name="arrow.right"
            size={10}
            color={isHighlight ? colors.canvas : colors.textMuted}
            weight="bold"
          />
        </Pressable>

        <View style={{ flex: 1 }} />

        {isCloudL4 && onSnooze ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              triggerLightHaptic();
              onSnooze(item);
            }}
            style={({ pressed }) => [styles.ghostAction, { opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
              延后 3h
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="忽略此建议"
          hitSlop={8}
          onPress={() => {
            triggerLightHaptic();
            onDismiss(item);
          }}
          style={({ pressed }) => [styles.ghostAction, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[typography.caption1, { color: colors.textDim }]}>忽略</Text>
        </Pressable>
      </View>
    </View>
  );

  // Scheme A (M39): Editorial Apple Notes / Linear inset left accent rail + soft elevation + breathing dot
  // (replaces distracting rotating BorderBeam SVG lines and eliminates 30fps JS re-renders!)
  if (isHighlight) {
    return (
      <View
        style={[
          styles.editorialHighlightCard,
          {
            backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
            borderColor: colors.accentBorder,
            borderRadius: 16,
            shadowColor: colors.shadowColor,
            shadowOpacity: isDark ? 0.26 : 0.08,
          },
        ]}>
        <View
          pointerEvents="none"
          style={[styles.editorialRail, { backgroundColor: colors.accent }]}
        />
        {content}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.plainDeckCard,
        {
          backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
          borderColor: colors.border,
          borderRadius: 16,
        },
      ]}>
      {content}
    </View>
  );
}

/**
 * Interactive LeiBox CardSwap / Pigou CardDeck layered stack.
 * Swipe left/right with rubber-band physics (160 * tanh(dx/160)) or tap counter to cycle cards.
 */
function ProactivePulseDeck({
  items,
  onAction,
  onSnooze,
  onDismiss,
}: {
  items: ProactivePulseItem[];
  onAction: (item: ProactivePulseItem) => void;
  onSnooze?: (item: ProactivePulseItem) => void;
  onDismiss: (item: ProactivePulseItem) => void;
}) {
  const { colors, isDark } = useTheme();
  const [cursor, setCursor] = useState(0);
  const [dragX] = useState(() => new RNAnimated.Value(0));
  const [deckAnim] = useState(() => new RNAnimated.Value(1));
  const itemCount = items.length;
  const safeIndex = itemCount > 0 ? cursor % itemCount : 0;

  const cycleToNext = useCallback(
    (direction: -1 | 1 = -1) => {
      if (itemCount <= 1) return;
      RNAnimated.timing(dragX, {
        toValue: direction * 260,
        duration: 165,
        useNativeDriver: true,
      }).start(() => {
        setCursor((prev) => (prev + 1) % Math.max(1, itemCount));
        dragX.setValue(0);
        deckAnim.setValue(0.95);
        RNAnimated.spring(deckAnim, {
          toValue: 1,
          useNativeDriver: true,
          tension: 210,
          friction: 22,
        }).start();
      });
    },
    [deckAnim, dragX, itemCount],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gs) =>
          itemCount > 1 && Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.25,
        onPanResponderMove: (_evt, gs) => {
          // LeiBox card-swap rubber-band curve: 160 * tanh(delta / 160)
          const damped = 160 * Math.tanh(gs.dx / 160);
          dragX.setValue(damped);
        },
        onPanResponderRelease: (_evt, gs) => {
          if (itemCount > 1 && (Math.abs(gs.dx) > 58 || Math.abs(gs.vx) > 0.48)) {
            triggerSelectionHaptic();
            cycleToNext(gs.dx >= 0 ? 1 : -1);
          } else {
            RNAnimated.spring(dragX, {
              toValue: 0,
              useNativeDriver: true,
              tension: 220,
              friction: 22,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          RNAnimated.spring(dragX, {
            toValue: 0,
            useNativeDriver: true,
            tension: 220,
            friction: 22,
          }).start();
        },
      }),
    [cycleToNext, dragX, itemCount],
  );

  const rotate = dragX.interpolate({
    inputRange: [-180, 0, 180],
    outputRange: ['-4.5deg', '0deg', '4.5deg'],
    extrapolate: 'clamp',
  });

  const frontItem = items[safeIndex];
  const backCount = Math.min(2, Math.max(0, items.length - 1));

  if (!frontItem) return null;

  return (
    <View style={{ paddingBottom: backCount * 8 }}>
      {/* Layered depth cards peeking cleanly below (LeiBox CardSwap visual stack) */}
      {backCount >= 2 ? (
        <View
          pointerEvents="none"
          style={[
            styles.stackLayer,
            {
              bottom: 0,
              left: 16,
              right: 16,
              backgroundColor: isDark ? colors.surface : colors.surfaceSoft,
              borderColor: colors.separator,
              opacity: 0.45,
            },
          ]}
        />
      ) : null}
      {backCount >= 1 ? (
        <View
          pointerEvents="none"
          style={[
            styles.stackLayer,
            {
              bottom: backCount === 2 ? 8 : 0,
              left: 8,
              right: 8,
              backgroundColor: isDark ? colors.surface : colors.surfaceSoft,
              borderColor: colors.border,
              opacity: 0.78,
            },
          ]}
        />
      ) : null}

      {/* Front Interactive Swipable Card */}
      <RNAnimated.View
        {...panResponder.panHandlers}
        style={{
          transform: [{ translateX: dragX }, { rotate }, { scale: deckAnim }],
        }}>
        <PulseCardSurface
          item={frontItem}
          stackIndex={safeIndex}
          totalCount={items.length}
          onCycleNext={() => cycleToNext(-1)}
          onAction={onAction}
          onSnooze={onSnooze}
          onDismiss={onDismiss}
        />
      </RNAnimated.View>
    </View>
  );
}

function ExpandedPulseCard({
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
  const entryStyle = useAstryxEntry({ preset: 'slideUp', delay: index * 40, distance: 8 });
  return (
    <RNAnimated.View style={entryStyle}>
      <PulseCardSurface
        item={item}
        onAction={onAction}
        onSnooze={onSnooze}
        onDismiss={onDismiss}
      />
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
  const { colors, radii, spacing, typography } = useTheme();
  const [expandedAll, setExpandedAll] = useState(false);
  const insights = surfacedInsights ?? [];

  const titleSuffix =
    items.length > 0
      ? ` · ${items.length}`
      : budgetSummary
        ? ` · ${budgetSummary.used}/${budgetSummary.max}`
        : '';

  return (
    <View style={{ gap: spacing.xs }}>
      <SectionHeader
        title={`L4 主动副驾${titleSuffix}`}
        actionLabel="边界"
        onAction={onOpenSettings}
        trailing={
          <View style={styles.sectionHeaderActions}>
            {items.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerSelectionHaptic();
                  setExpandedAll((prev) => !prev);
                }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
                  {expandedAll ? '叠放' : '展开全部'}
                </Text>
              </Pressable>
            ) : null}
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
                {refreshing ? '巡检中…' : '巡检'}
              </Text>
            </Pressable>
          </View>
        }
      />

      {!enabled ? (
        <View
          style={[
            styles.compactStatusPill,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.separator,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon name="moon.zzz" size={14} color={colors.textDim} />
          <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
            主动巡检已暂停
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              triggerLightHaptic();
              onOpenSettings();
            }}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              恢复
            </Text>
          </Pressable>
        </View>
      ) : items.length > 0 ? (
        expandedAll || items.length === 1 ? (
          <View style={{ gap: spacing.sm }}>
            {items.map((item, idx) => (
              <ExpandedPulseCard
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
          <ProactivePulseDeck
            items={items}
            onAction={onAction}
            onSnooze={onSnooze}
            onDismiss={onDismiss}
          />
        )
      ) : (
        <View
          style={[
            styles.compactStatusPill,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.separator,
              borderRadius: radii.md,
            },
          ]}>
          <BreathingDot color={colors.success} size={6} periodMs={2800} />
          <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
            今日暂无紧急缺口 · 小派静默值守中
          </Text>
        </View>
      )}

      {enabled && insights.length > 0 ? (
        <View
          style={[
            styles.insightPanel,
            {
              backgroundColor: colors.surface,
              borderColor: colors.separator,
              borderRadius: radii.lg,
            },
          ]}>
          <View style={styles.cardHeader}>
            <SymbolIcon name="brain.head.profile" size={13} color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              潜意识趋势 · {insights.length} 条
            </Text>
          </View>
          {insights.slice(0, 2).map((ins) => (
            <View
              key={ins.memory_id}
              style={[styles.insightItem, { borderTopColor: colors.separator }]}>
              <Text style={[typography.footnote, { color: colors.text, lineHeight: 19 }]}>
                {ins.content}
              </Text>
              <View style={styles.insightFooter}>
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  依据 {ins.evidence_ids.length} 条 · 置信 {Math.round(ins.confidence * 100)}%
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
  notificationDiag,
  testingNotification,
  onEnableSystemAlerts,
  onTestSystemNotification,
  onOpenSystemSettings,
  onOpenDeliveryPolicy,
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
    deliverablePolicies?: Partial<DeliverablePolicyMap>;
    requireStyleBeforeAutoDeliver?: boolean;
    communicationStyle?: CommunicationStyleMode;
  }) => void;
  onRunDream?: () => void;
  onInsightFeedback?: (memoryId: string, feedback: 'accept' | 'dismiss') => void;
  notificationDiag?: NotificationDiagnostics | null;
  testingNotification?: boolean;
  onEnableSystemAlerts: () => void;
  onTestSystemNotification?: () => void;
  onOpenSystemSettings?: () => void;
  onOpenDeliveryPolicy?: () => void;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const cloudPolicy = l4Cockpit?.policy;
  const budget = l4Cockpit?.budget_summary;
  const signals = l4Cockpit?.signals ?? [];
  const surfaced = l4Cockpit?.surfaced_insights ?? [];
  const brewing = l4Cockpit?.brewing_insights ?? [];
  const deliverySummary = summarizeDeliverablePolicy(l4Cockpit);
  const commStyle: CommunicationStyleMode = cloudPolicy?.communicationStyle ?? 'ultra_brief';

  const effectiveEnabled = prefs.enabled && (cloudPolicy ? cloudPolicy.enabled : true);
  const effectiveQuiet = cloudPolicy ? cloudPolicy.quietHoursEnabled : prefs.quietHoursEnabled;
  const tempKey = nearestTemperatureKey(cloudPolicy?.temperatureThreshold ?? 0.5);
  const budgetRatio =
    budget && budget.max > 0 ? Math.min(1, Math.max(0, budget.used / budget.max)) : 0;

  return (
    <Sheet visible={visible} title="主动交付与提醒设置" onClose={onClose}>
      <View style={{ gap: spacing.lg }}>
        {/* M46 Top Hero: Categorized Proactive Delivery & Plain-Speech Style */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="主动交付授权与说话风格" />
          <GroupedList variant="flat">
            {onOpenDeliveryPolicy ? (
              <Row
                title="分类交付权限与版式记忆"
                subtitle={`学案/教案/小练/PPT 分级授权 · ${deliverySummary.autoCount} 项直出 · ${deliverySummary.configuredCount} 项已定版式`}
                icon="sparkles.rectangle.stack"
                iconTone="accent"
                trailing={<Pill label="去配置" tone="accent" />}
                chevron
                onPress={() => {
                  triggerLightHaptic();
                  onClose();
                  onOpenDeliveryPolicy();
                }}
              />
            ) : null}
          </GroupedList>
          <SegmentedControl<CommunicationStyleMode>
            value={commStyle}
            onChange={(val) => {
              triggerSelectionHaptic();
              onSaveCloudPolicy?.({ communicationStyle: val });
            }}
            options={[
              { value: 'ultra_brief', label: '极简人话' },
              { value: 'balanced', label: '适中' },
              { value: 'detailed', label: '详细' },
            ]}
          />
          <Text style={[typography.caption2, { color: colors.textDim, paddingHorizontal: 2 }]}>
            {commStyle === 'ultra_brief'
              ? '默认 3-5 行先给结论不说黑话，长成品放进 Word/PPT 文件卡片。'
              : commStyle === 'balanced'
                ? '120-260 字先结论后要点，不客套。'
                : '展开步骤与示例，依然先说结论。'}
          </Text>
        </View>

        {/* 0. iOS System Notification Link, Sound & Live Diagnostics */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader
            title="iOS 系统通知与提示音"
            actionLabel={notificationDiag?.permissionStatus === 'denied' ? '系统设置' : undefined}
            onAction={notificationDiag?.permissionStatus === 'denied' ? onOpenSystemSettings : undefined}
          />
          <Card variant="elevated" padding="sm">
            <View style={{ gap: 10 }}>
              <View style={styles.cardHeader}>
                <SymbolIcon
                  name={
                    notificationDiag?.permissionStatus === 'granted'
                      ? 'bell.badge.fill'
                      : 'bell.slash'
                  }
                  size={15}
                  color={
                    notificationDiag?.permissionStatus === 'granted'
                      ? colors.success
                      : colors.accent
                  }
                />
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                  {notificationDiag?.permissionStatus === 'granted'
                    ? 'iOS 系统通知链路已打通'
                    : notificationDiag?.permissionStatus === 'denied'
                      ? '系统通知已被关闭'
                      : '尚未完成 iOS 系统通知授权'}
                </Text>
                <Pill
                  label={
                    notificationDiag?.permissionStatus === 'granted'
                      ? `已排程 ${notificationDiag.scheduledCount} 条`
                      : notificationDiag?.permissionStatus === 'denied'
                        ? '去开启'
                        : '待授权'
                  }
                  tone={notificationDiag?.permissionStatus === 'granted' ? 'success' : 'accent'}
                />
              </View>

              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                {notificationDiag?.permissionStatus === 'granted'
                  ? notificationDiag.nextFireTitle
                    ? `下一条：${notificationDiag.nextFireAtLabel ? `${notificationDiag.nextFireAtLabel} · ` : ''}${notificationDiag.nextFireTitle}`
                    : '已就绪：将自动按课前 15 分钟、到期任务、L4 动态节点与每日收口响铃提醒。'
                  : '完成授权后，EduPi 将出现在「iOS 设置 → 通知」中，并支持锁屏横幅、角标与专属提示音。'}
              </Text>

              {notificationDiag?.apnsRegistered ? (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  APNs 远程推送通道已登记（Key QLMBSX2664 · {notificationDiag.apnsTokenPreview}）
                </Text>
              ) : (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  云端 APNs 密钥已就绪（QLMBSX2664），授权后自动登记本机离线推送通道
                </Text>
              )}

              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  通知提示音
                </Text>
                <SegmentedControl<NotificationSoundMode>
                  value={prefs.soundMode ?? 'edupi'}
                  onChange={(mode) => {
                    triggerSelectionHaptic();
                    onUpdatePrefs((prev) => ({ ...prev, soundMode: mode }));
                  }}
                  options={[
                    { value: 'edupi', label: '小派清音' },
                    { value: 'default', label: '系统默认' },
                    { value: 'silent', label: '静音横幅' },
                  ]}
                />
              </View>

              <View style={styles.inlineBtns}>
                {onTestSystemNotification ? (
                  <Button
                    title={testingNotification ? '排程中…' : '3 秒实机响铃测试'}
                    icon="speaker.wave.2.fill"
                    size="sm"
                    variant="primary"
                    loading={testingNotification}
                    onPress={onTestSystemNotification}
                    style={{ flex: 1 }}
                  />
                ) : null}
                <Button
                  title={
                    notificationDiag?.permissionStatus === 'denied'
                      ? '前往系统设置'
                      : '授权并同步排程'
                  }
                  icon={
                    notificationDiag?.permissionStatus === 'denied' ? 'gearshape' : 'arrow.clockwise'
                  }
                  size="sm"
                  variant="secondary"
                  onPress={
                    notificationDiag?.permissionStatus === 'denied' && onOpenSystemSettings
                      ? onOpenSystemSettings
                      : onEnableSystemAlerts
                  }
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </Card>
        </View>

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
                  今日自主思考与提前交付草稿
                </Text>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  {budget.max >= 999 ? `已执行 ${budget.used} 次 · 不设上限` : `${budget.used} / ${budget.max} 次`}
                </Text>
              </View>
              {budget.max < 999 ? (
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
              ) : null}
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                云端常驻 Headless Pi（Magpie coding-free → coding-l1）持续守护，交付事项自动提前备好 80% 初稿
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
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sectionHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  editorialHighlightCard: {
    position: 'relative',
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  editorialRail: {
    position: 'absolute',
    left: 0,
    top: 14,
    bottom: 14,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  plainDeckCard: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pulseInner: {
    paddingLeft: 17,
    paddingRight: 15,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 10,
  },
  pulseIconCapsule: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackedTagsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metaDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  deckCounterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pulseBody: {
    gap: 4,
  },
  pulseFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primaryActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ghostAction: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  stackLayer: {
    position: 'absolute',
    height: 28,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  compactStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  liveGreenDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  insightPanel: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
