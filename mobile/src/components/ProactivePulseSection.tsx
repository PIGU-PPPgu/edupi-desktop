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
  PI_PLANET_DECK_LAYERS,
  PI_PLANET_DECK_LAYERS_DARK,
  PiPlanetPillBadge,
} from '@/components/PiPlanetDecor';
import {
  type ProactiveAutonomyPrefs,
  type ProactiveDomain,
  type ProactivePulseItem,
} from '@/state/proactivePulse';
import { useTheme } from '@/theme';
import type { NotificationDiagnostics } from '@/utils/notifications';
import type { NotificationSoundMode } from '@/utils/notificationScheduler';
import {
  ASTRYX_EASING,
  Button,
  Card,
  configureSpringLayout,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SPRING_CONFIGS,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  useAstryxEntry,
  useReducedMotion,
} from '@/ui';

const SOURCE_LABEL: Record<ProactivePulseItem['source'], string> = {
  edupi_l4_cloud: '课前备课建议',
  edupi: '教学建议',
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
function PulseMetaLine({ item }: { item: ProactivePulseItem }) {
  const { colors, typography } = useTheme();
  const isHighlight = item.l4DraftReady || item.urgency === 'high';
  const primaryLabel = item.l4DraftReady ? '已备草稿' : SOURCE_LABEL[item.source];
  const extras: string[] = [];
  if (typeof item.evidenceCount === 'number' && item.evidenceCount > 0) {
    extras.push(`依据 ${item.evidenceCount} 条`);
  }
  if (typeof item.score === 'number') {
    extras.push(`${item.score}分`);
  }

  return (
    <View style={styles.metaInlineRow}>
      <Text
        numberOfLines={1}
        style={[
          typography.caption1,
          {
            color: isHighlight ? colors.accent : colors.textMuted,
            fontWeight: '600',
          },
        ]}>
        {primaryLabel}
      </Text>
      {extras.length > 0 ? (
        <Text
          numberOfLines={1}
          style={[
            typography.caption2,
            {
              color: colors.textDim,
              fontVariant: ['tabular-nums'],
            },
          ]}>
          · {extras.join(' · ')}
        </Text>
      ) : null}
    </View>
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
  const { colors, isDark, isPiPlanet, radii, shadows, typography } = useTheme();
  const isHighlight = item.urgency === 'high' || Boolean(item.l4DraftReady);
  const isCloudL4 = item.source === 'edupi_l4_cloud' && Boolean(item.workCaseId);
  const showDeckCounter = typeof stackIndex === 'number' && typeof totalCount === 'number' && totalCount > 1;
  const piStyle = isPiPlanet;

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

        <PulseMetaLine item={item} />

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

  // Scheme C (π Planet): Crisp airy white rounded card, centered π insight badge, electric cobalt full-width CTA
  if (piStyle) {
    return (
      <View
        style={[
          styles.plainDeckCard,
          shadows.md,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: 22,
          },
        ]}>
        <View style={[styles.pulseInner, { gap: 12, paddingHorizontal: 18, paddingVertical: 18 }]}>
          <PiPlanetPillBadge
            label={
              item.l4DraftReady
                ? showDeckCounter
                  ? `π 星球草稿 · ${stackIndex + 1}/${totalCount}`
                  : 'π 星球已备草稿'
                : showDeckCounter
                  ? `π 星球洞察 · ${stackIndex + 1}/${totalCount}`
                  : `π 星球洞察 · ${SOURCE_LABEL[item.source]}`
            }
          />
          <View style={{ gap: 6, alignItems: 'center' }}>
            <Text
              numberOfLines={2}
              style={[
                typography.headline,
                { color: colors.text, textAlign: 'center', fontWeight: '800', fontSize: 17 },
              ]}>
              {item.title}
            </Text>
            <Text
              numberOfLines={3}
              style={[
                typography.footnote,
                { color: colors.textMuted, textAlign: 'center', lineHeight: 19 },
              ]}>
              {item.detail}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              onAction(item);
            }}
            style={({ pressed }) => [
              styles.piPrimaryCta,
              {
                backgroundColor: colors.accent,
                borderRadius: radii.pill,
                opacity: pressed ? 0.86 : 1,
                transform: [{ scale: pressed ? 0.975 : 1 }],
              },
            ]}>
            <Text style={[typography.subheadline, { color: colors.accentContrast, fontWeight: '700' }]}>
              {item.actionLabel}
            </Text>
          </Pressable>
          <View style={styles.piFooterMetaRow}>
            {isCloudL4 && onSnooze ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  onSnooze(item);
                }}>
                <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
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
              }}>
              <Text style={[typography.caption2, { color: colors.textDim }]}>忽略</Text>
            </Pressable>
            {showDeckCounter && onCycleNext ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  triggerSelectionHaptic();
                  onCycleNext();
                }}>
                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                  下一条 →
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  // Scheme A (M39): Editorial Apple Notes / Linear inset left accent rail + soft elevation + breathing dot
  // (replaces distracting rotating BorderBeam SVG lines and eliminates 30fps JS re-renders!)
  if (isHighlight) {
    return (
      <View
        style={[
          styles.editorialHighlightCard,
          shadows.md,
          {
            backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
            borderColor: colors.accentBorder,
            borderRadius: 16,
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
        shadows.sm,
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
  const { colors, isDark, isPiPlanet } = useTheme();
  const reduced = useReducedMotion();
  const piStyle = isPiPlanet;
  const deckLayers = isDark ? PI_PLANET_DECK_LAYERS_DARK : PI_PLANET_DECK_LAYERS;
  const [cursor, setCursor] = useState(0);
  const [dragX] = useState(() => new RNAnimated.Value(0));
  const [deckAnim] = useState(() => new RNAnimated.Value(1));
  const itemCount = items.length;
  const safeIndex = itemCount > 0 ? cursor % itemCount : 0;

  const cycleToNext = useCallback(
    (direction: -1 | 1 = -1) => {
      if (itemCount <= 1) return;
      if (reduced) {
        dragX.setValue(0);
        deckAnim.setValue(1);
        setCursor((prev) => (prev + 1) % Math.max(1, itemCount));
        return;
      }
      RNAnimated.timing(dragX, {
        toValue: direction * 260,
        duration: 150,
        easing: ASTRYX_EASING.standard,
        useNativeDriver: true,
      }).start(() => {
        setCursor((prev) => (prev + 1) % Math.max(1, itemCount));
        dragX.setValue(0);
        deckAnim.setValue(0.96);
        RNAnimated.spring(deckAnim, {
          toValue: 1,
          ...SPRING_CONFIGS.gentle,
        }).start();
      });
    },
    [deckAnim, dragX, itemCount, reduced],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gs) =>
          itemCount > 1 && Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.25,
        onPanResponderMove: (_evt, gs) => {
          // Pigou card-deck rubber-band curve: 160 * tanh(delta / 160)
          const damped = 160 * Math.tanh(gs.dx / 160);
          dragX.setValue(damped);
        },
        onPanResponderRelease: (_evt, gs) => {
          if (itemCount > 1 && (Math.abs(gs.dx) > 55 || Math.abs(gs.vx) > 0.42)) {
            triggerSelectionHaptic();
            cycleToNext(gs.dx >= 0 ? 1 : -1);
          } else if (reduced) {
            dragX.setValue(0);
          } else {
            RNAnimated.spring(dragX, {
              toValue: 0,
              ...SPRING_CONFIGS.gentle,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          if (reduced) {
            dragX.setValue(0);
          } else {
            RNAnimated.spring(dragX, {
              toValue: 0,
              ...SPRING_CONFIGS.gentle,
            }).start();
          }
        },
      }),
    [cycleToNext, dragX, itemCount, reduced],
  );

  const rotate = dragX.interpolate({
    inputRange: [-180, 0, 180],
    outputRange: ['-4.5deg', '0deg', '4.5deg'],
    extrapolate: 'clamp',
  });
  const frontOpacity = dragX.interpolate({
    inputRange: [-260, -140, 0, 140, 260],
    outputRange: [0.16, 0.92, 1, 0.92, 0.16],
    extrapolate: 'clamp',
  });
  const back1Scale = dragX.interpolate({
    inputRange: [-150, 0, 150],
    outputRange: [1, 0.96, 1],
    extrapolate: 'clamp',
  });
  const back1TranslateY = dragX.interpolate({
    inputRange: [-150, 0, 150],
    outputRange: [0, 4, 0],
    extrapolate: 'clamp',
  });
  const back2Scale = dragX.interpolate({
    inputRange: [-150, 0, 150],
    outputRange: [0.96, 0.92, 0.96],
    extrapolate: 'clamp',
  });

  const frontItem = items[safeIndex];
  const backCount = Math.min(2, Math.max(0, items.length - 1));

  if (!frontItem) return null;

  return (
    <View style={{ gap: piStyle ? 10 : 0 }}>
      <View
        style={
          piStyle
            ? { paddingTop: backCount * 9 }
            : { paddingBottom: backCount * 8 }
        }>
        {/* Layered depth cards smoothly lifting as top card drags */}
        {backCount >= 2 ? (
          <RNAnimated.View
            pointerEvents="none"
            style={[
              styles.stackLayer,
              piStyle
                ? {
                    top: 0,
                    bottom: undefined,
                    height: 36,
                    left: 22,
                    right: 22,
                    borderRadius: 18,
                    backgroundColor: deckLayers.back2Bg,
                    borderColor: deckLayers.back2Border,
                    opacity: 0.92,
                    transform: [{ scale: back2Scale }],
                  }
                : {
                    bottom: 0,
                    left: 16,
                    right: 16,
                    backgroundColor: isDark ? colors.surface : colors.surfaceSoft,
                    borderColor: colors.separator,
                    opacity: 0.45,
                    transform: [{ scale: back2Scale }],
                  },
            ]}
          />
        ) : null}
        {backCount >= 1 ? (
          <RNAnimated.View
            pointerEvents="none"
            style={[
              styles.stackLayer,
              piStyle
                ? {
                    top: backCount === 2 ? 9 : 0,
                    bottom: undefined,
                    height: 36,
                    left: 11,
                    right: 11,
                    borderRadius: 20,
                    backgroundColor: deckLayers.back1Bg,
                    borderColor: deckLayers.back1Border,
                    opacity: 0.96,
                    transform: [{ scale: back1Scale }],
                  }
                : {
                    bottom: backCount === 2 ? 8 : 0,
                    left: 8,
                    right: 8,
                    backgroundColor: isDark ? colors.surface : colors.surfaceSoft,
                    borderColor: colors.border,
                    opacity: 0.78,
                    transform: [{ scale: back1Scale }, { translateY: back1TranslateY }],
                  },
            ]}
          />
        ) : null}

        {/* Front Interactive Swipable Card */}
        <RNAnimated.View
          {...panResponder.panHandlers}
          style={{
            opacity: frontOpacity,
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

      {piStyle && items.length > 1 ? (
        <View style={styles.piDotsRow}>
          {items.slice(0, 6).map((it, i) => (
            <View
              key={it.id}
              style={[
                styles.piDot,
                {
                  width: i === safeIndex ? 14 : 6,
                  backgroundColor: i === safeIndex ? colors.accent : colors.borderStrong,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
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
  const reduced = useReducedMotion();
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
        title={`今日建议${titleSuffix}`}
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
                  configureSpringLayout(reduced);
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
          <SymbolIcon name="checkmark.circle" size={14} color={colors.success} />
          <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
            今天暂时没有紧急的事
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
            <SymbolIcon name="lightbulb" size={13} color={colors.textMuted} />
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              近期教学趋势 · {insights.length} 条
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
  { key: 'g1_prep', title: '课前主动备课', subtitle: '课前 24 小时自动筹备教案与随堂测草稿' },
  { key: 'g2_followup', title: '学生跟进洞察', subtitle: '聚合反复错因、缺交与课堂观察' },
  { key: 'g3_admin', title: '行政与校历截止', subtitle: '72 小时内校历节点与待办任务预警' },
  { key: 'g4_reflection', title: '课后复盘提醒', subtitle: '放学前沉淀 30 秒课堂卡点与微调建议' },
  { key: 'g5_parent', title: '家校沟通草稿', subtitle: '先写成草稿给你看，不会直接发出去' },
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
    <Sheet visible={visible} title="自动帮忙与提醒设置" onClose={onClose}>
      <View style={{ gap: spacing.lg }}>
        {/* M46 Top Hero: Categorized Proactive Delivery & Plain-Speech Style */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="提前帮忙与说话风格" />
          <GroupedList variant="flat">
            {onOpenDeliveryPolicy ? (
              <Row
                title="各类文件的帮忙方式与排版习惯"
                subtitle={`学案/教案/小练/PPT 分级授权 · ${deliverySummary.autoCount} 项直出 · ${deliverySummary.configuredCount} 项已定版式`}
                icon="slider.horizontal.3"
                iconTone="neutral"
                value="去配置"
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
              { value: 'ultra_brief', label: '简洁直给' },
              { value: 'balanced', label: '适中' },
              { value: 'detailed', label: '详细' },
            ]}
          />
          <Text style={[typography.caption2, { color: colors.textDim, paddingHorizontal: 2 }]}>
            {commStyle === 'ultra_brief'
              ? '默认 3–5 行先给结论，完整资料放入文件卡片。'
              : commStyle === 'balanced'
                ? '120–260 字先结论后要点。'
                : '展开步骤与示例，先说结论。'}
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
                    : '已开启：会在课前 15 分钟、临近截止和放学前提醒你。'
                  : '完成授权后，EduPi 将支持锁屏横幅、角标与专属提示音。'}
              </Text>

              {notificationDiag?.apnsRegistered ? (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  后台离线推送已连接
                </Text>
              ) : (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  授权通知后将自动开启后台离线推送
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
          footer="紧急安全情况会直接提醒；家长消息和学生记录都会先存草稿，由你确认后再用。">
          <Row
            title="开启主动协助"
            subtitle="工作日定时关注课程与班务，夜间 22:30 自动整理观察摘要"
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
            subtitle="仅推送你主动预约的提醒与重要变化，默认静默不刷屏"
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
            title="夜间免打扰时段"
            subtitle="21:30 – 07:30 停止非安全类主动打扰"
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
                  今天提前备好的草稿与提醒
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
                云端持续守护，重要事项自动提前备好初稿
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

        {/* 4. Recent Observations & Nightly Consolidation */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader
            title={`近期观察（${signals.length}）与趋势（${surfaced.length + brewing.length}）`}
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
                日常对话与学生记录会自动沉淀教学线索，每晚 22:30 自动整理成观察趋势。
              </Text>
            </Card>
          )}

          {onRunDream ? (
            <Button
              title={runningDream ? '正在汇总教学观察…' : '立即汇总近期教学观察'}
              icon="lightbulb"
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
    borderWidth: StyleSheet.hairlineWidth,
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
    padding: 16,
    gap: 10,
  },
  pulseIconCapsule: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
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
  piPrimaryCta: {
    width: '100%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piFooterMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingTop: 2,
  },
  piDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  piDot: {
    height: 6,
    borderRadius: 3,
  },
});
