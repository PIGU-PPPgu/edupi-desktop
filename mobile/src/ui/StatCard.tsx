/**
 * Native React Native translation of Pigou UI `stat-card` & compact KPI strip.
 * Preserves EduPi's Warm Paper / Deep Charcoal brand palette and tabular-nums alignment.
 */
import { type SFSymbol } from 'expo-symbols';
import React from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { usePressFeedback } from './motionHooks';
import { RollingNumber } from './RollingNumber';
import { SymbolIcon } from './SymbolIcon';

export type StatTone = 'default' | 'accent' | 'success' | 'warning';
export type StatTrend = 'up' | 'down' | 'flat';

export interface StatCardProps {
  label: string;
  value?: string | number;
  /** When provided as a non-negative integer, animates cleanly with RollingNumber */
  numericValue?: number;
  suffix?: string;
  change?: string;
  trend?: StatTrend;
  description?: string;
  icon?: SFSymbol;
  tone?: StatTone;
  /** Optional 0..1 progress bar (e.g. cloud quota or mastery rate) */
  progress?: number;
  progressColor?: string;
  footer?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function StatCard({
  label,
  value,
  numericValue,
  suffix,
  change,
  trend = 'flat',
  description,
  icon,
  tone = 'default',
  progress,
  progressColor,
  footer,
  onPress,
  accessibilityLabel,
  style,
}: StatCardProps) {
  const { colors, isDark, radii, shadows, spacing, typography } = useTheme();
  const { animatedStyle, pressHandlers } = usePressFeedback({
    scale: 0.985,
    disabled: !onPress,
  });

  const toneStyle = {
    default: {
      bg: colors.surface,
      border: colors.border,
      iconBg: colors.surfaceSoft,
      iconFg: colors.textMuted,
      valueFg: colors.text,
    },
    accent: {
      bg: isDark ? colors.surfaceElevated : colors.surface,
      border: colors.accentBorder,
      iconBg: colors.accentSoft,
      iconFg: colors.accent,
      valueFg: colors.accent,
    },
    success: {
      bg: colors.surface,
      border: colors.border,
      iconBg: colors.successSoft,
      iconFg: colors.success,
      valueFg: colors.success,
    },
    warning: {
      bg: colors.surface,
      border: colors.border,
      iconBg: colors.warningSoft,
      iconFg: colors.warning,
      valueFg: colors.warning,
    },
  }[tone];

  const trendColor =
    trend === 'up' ? colors.success : trend === 'down' ? colors.danger : colors.textMuted;
  const clampedProgress =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : null;

  const body = (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.topRow}>
        <Text
          numberOfLines={1}
          style={[typography.caption1, { color: colors.textMuted, fontWeight: '600', flex: 1 }]}>
          {label}
        </Text>
        {icon ? (
          <View
            style={[
              styles.iconBox,
              { backgroundColor: toneStyle.iconBg, borderRadius: radii.sm },
            ]}>
            <SymbolIcon name={icon} size={14} color={toneStyle.iconFg} weight="semibold" />
          </View>
        ) : null}
      </View>

      <View style={styles.valueRow}>
        {typeof numericValue === 'number' ? (
          <RollingNumber
            value={numericValue}
            lineHeight={30}
            style={{
              ...typography.title1,
              color: toneStyle.valueFg,
              fontWeight: '700',
            }}
          />
        ) : (
          <Text
            numberOfLines={1}
            style={[
              typography.title1,
              {
                color: toneStyle.valueFg,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              },
            ]}>
            {value !== undefined && value !== null && String(value).length > 0
              ? String(value)
              : '待补充'}
          </Text>
        )}
        {suffix ? (
          <Text
            style={[
              typography.footnote,
              { color: colors.textMuted, fontWeight: '600', marginBottom: 3 },
            ]}>
            {suffix}
          </Text>
        ) : null}
      </View>

      {clampedProgress !== null ? (
        <View
          style={[
            styles.progressTrack,
            { backgroundColor: colors.track, borderRadius: radii.pill },
          ]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.max(clampedProgress > 0 ? 3 : 0, Math.round(clampedProgress * 100))}%`,
                backgroundColor: progressColor || colors.accent,
                borderRadius: radii.pill,
              },
            ]}
          />
        </View>
      ) : null}

      {change || description ? (
        <View style={styles.metaRow}>
          {change ? (
            <Text
              style={[
                typography.caption1,
                { color: trendColor, fontWeight: '700', fontVariant: ['tabular-nums'] },
              ]}>
              {change}
            </Text>
          ) : null}
          {description ? (
            <Text
              numberOfLines={1}
              style={[typography.caption2, { color: colors.textDim, flex: 1 }]}>
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}

      {footer ? (
        <View style={[styles.footerWrap, { borderTopColor: colors.separator }]}>{footer}</View>
      ) : null}
    </View>
  );

  const containerStyle: StyleProp<ViewStyle> = [
    styles.card,
    {
      backgroundColor: toneStyle.bg,
      borderColor: toneStyle.border,
      borderRadius: radii.lg,
      padding: spacing.md,
    },
    isDark ? shadows.none : shadows.sm,
    style,
  ];

  if (onPress) {
    return (
      <RNAnimated.View style={animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel || label}
          onPress={() => {
            triggerLightHaptic();
            onPress();
          }}
          onPressIn={pressHandlers.onPressIn}
          onPressOut={pressHandlers.onPressOut}
          style={containerStyle}>
          {body}
        </Pressable>
      </RNAnimated.View>
    );
  }

  return <View style={containerStyle}>{body}</View>;
}

export interface StatStripItem {
  key: string;
  label: string;
  value?: string | number;
  numericValue?: number;
  accent?: boolean;
  onPress?: () => void;
}

export function StatStrip({
  items,
  style,
}: {
  items: readonly StatStripItem[];
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, isDark, radii, shadows, typography } = useTheme();
  if (items.length === 0) return null;

  return (
    <View
      style={[
        styles.stripRoot,
        !isDark && shadows.sm,
        {
          backgroundColor: colors.surface,
          borderColor: isDark ? colors.border : 'transparent',
          borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
          borderRadius: radii.lg,
        },
        style,
      ]}>
      {items.map((item, idx) => {
        const inner = (
          <>
            {typeof item.numericValue === 'number' ? (
              <RollingNumber
                value={item.numericValue}
                lineHeight={24}
                style={{
                  ...typography.title2,
                  color: item.accent ? colors.accent : colors.text,
                  fontWeight: '700',
                }}
              />
            ) : (
              <Text
                numberOfLines={1}
                style={[
                  typography.title3,
                  {
                    color: item.accent ? colors.accent : colors.text,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  },
                ]}>
                {item.value !== undefined && item.value !== null ? String(item.value) : '待补充'}
              </Text>
            )}
            <Text
              numberOfLines={1}
              style={[typography.caption2, { color: colors.textMuted, fontWeight: '500' }]}>
              {item.label}
            </Text>
          </>
        );

        return (
          <React.Fragment key={item.key}>
            {idx > 0 ? (
              <View style={[styles.stripDivider, { backgroundColor: colors.separator }]} />
            ) : null}
            {item.onPress ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => {
                  triggerLightHaptic();
                  item.onPress?.();
                }}
                style={({ pressed }) => [styles.stripCell, { opacity: pressed ? 0.65 : 1 }]}>
                {inner}
              </Pressable>
            ) : (
              <View style={styles.stripCell}>{inner}</View>
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconBox: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  progressTrack: {
    height: 5,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footerWrap: {
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stripRoot: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 13,
  },
  stripCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 2,
  },
  stripDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
});
