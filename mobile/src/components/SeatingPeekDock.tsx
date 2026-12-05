import React, { useMemo, useState } from 'react';
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { Button, Pill, SymbolIcon, triggerLightHaptic } from '@/ui';
import type {
  SeatCoord,
  SeatPairRule,
  SeatStudent,
  SwapCandidateEval,
} from '@/utils/classroomStudioLogic';

export interface SeatingDockPayload {
  selected: SeatCoord;
  selectedStudent: SeatStudent;
  groupLabel: string;
  locked: boolean;
  showSlots: boolean;
  avoidPairs: SeatPairRule[];
  bestCandidates: SwapCandidateEval[];
  previewSwap: SwapCandidateEval | null;
  busy: boolean;
  onToggleLock: () => void;
  onPickCandidate: (cand: SwapCandidateEval) => void;
  onConfirmSwap: (cand: SwapCandidateEval) => void;
  onCancelPreview: () => void;
  onUnseat: () => void;
  onClose: () => void;
}

interface SeatingPeekDockProps {
  payload: SeatingDockPayload | null;
}

export function SeatingPeekDock({ payload }: SeatingPeekDockProps) {
  const { colors, radii, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: winHeight } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);

  const onCloseCallback = payload?.onClose;
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gs) =>
          Math.abs(gs.dy) > 10 && Math.abs(gs.dy) > Math.abs(gs.dx),
        onPanResponderRelease: (_evt, gs) => {
          if (gs.dy < -24) {
            triggerLightHaptic();
            setExpanded(true);
          } else if (gs.dy > 24) {
            triggerLightHaptic();
            if (expanded) {
              setExpanded(false);
            } else if (gs.dy > 52) {
              onCloseCallback?.();
            }
          }
        },
      }),
    [expanded, onCloseCallback],
  );

  if (!payload) return null;

  const {
    selectedStudent,
    groupLabel,
    locked,
    showSlots,
    avoidPairs,
    bestCandidates,
    previewSwap,
    busy,
  } = payload;

  const topCand = bestCandidates[0];
  const studentAvoids = avoidPairs.filter(
    (p) => p.active !== false && (p.a === selectedStudent.name || p.b === selectedStudent.name),
  );
  const maxBodyHeight = Math.max(180, Math.min(340, Math.round(winHeight * 0.36)));

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlayWrap,
        {
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}>
      <View
        style={[
          styles.dockCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
            borderRadius: radii.xl,
          },
        ]}>
        {/* Swipeable handle & compact header */}
        <View {...panResponder.panHandlers}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? '收起换座建议' : '展开换座建议'}
            onPress={() => {
              triggerLightHaptic();
              setExpanded((v) => !v);
            }}
            style={styles.handleArea}>
            <View style={[styles.handlePill, { backgroundColor: colors.borderStrong }]} />
          </Pressable>

          {previewSwap ? (
            <View style={styles.headerRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  互换：{previewSwap.srcName} ↔ {previewSwap.dstName}
                </Text>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  换后平衡度 {previewSwap.afterBalanceScore}（
                  {previewSwap.deltaBalance >= 0
                    ? `+${previewSwap.deltaBalance}`
                    : previewSwap.deltaBalance}
                  ）{previewSwap.locked ? ' · 含锁定座位' : ''}
                </Text>
              </View>
              <Pressable
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  payload.onCancelPreview();
                }}
                style={[styles.iconChip, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>返回</Text>
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  setExpanded(false);
                  payload.onClose();
                }}
                style={styles.closeBtn}>
                <SymbolIcon name="xmark" size={13} color={colors.textMuted} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.headerRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.inlineRow}>
                  <Text
                    numberOfLines={1}
                    style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    {selectedStudent.name}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>{groupLabel}</Text>
                  {locked ? <Pill label="已锁" tone="accent" /> : null}
                </View>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  {topCand
                    ? `最佳：${topCand.dstName}（第${topCand.dst.gi + 1}组 ${
                        topCand.deltaBalance >= 0 ? `+${topCand.deltaBalance}` : topCand.deltaBalance
                      }）· 也可直接点上方绿/红框`
                    : '直接点上方任意座位或空座即可预览互换'}
                </Text>
              </View>
              <Pressable
                disabled={busy}
                hitSlop={6}
                onPress={() => payload.onToggleLock()}
                style={[styles.iconChip, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}>
                <Text style={[typography.caption2, { color: colors.text }]}>
                  {locked ? '解锁' : '锁定'}
                </Text>
              </Pressable>
              <Pressable
                hitSlop={6}
                onPress={() => {
                  triggerLightHaptic();
                  setExpanded((v) => !v);
                }}
                style={[
                  styles.iconChip,
                  { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
                ]}>
                <SymbolIcon
                  name={expanded ? 'chevron.down' : 'chevron.up'}
                  size={11}
                  color={colors.accent}
                />
                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                  {expanded ? '收起' : '推荐'}
                </Text>
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  setExpanded(false);
                  payload.onClose();
                }}
                style={styles.closeBtn}>
                <SymbolIcon name="xmark" size={13} color={colors.textMuted} />
              </Pressable>
            </View>
          )}
        </View>

        {/* Inline swap confirmation panel (never covers the seating chart!) */}
        {previewSwap ? (
          <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 8 }}>
            <ScrollView style={{ maxHeight: expanded ? maxBodyHeight : 88 }} showsVerticalScrollIndicator={false}>
              <View style={{ gap: 3 }}>
                {previewSwap.reasons.slice(0, expanded ? 8 : 3).map((r, i) => (
                  <Text key={i} style={[typography.caption1, { color: colors.text }]}>
                    · {r}
                  </Text>
                ))}
              </View>
            </ScrollView>
            <Button
              title={previewSwap.locked ? '含锁定座位，请先解锁' : busy ? '互换中…' : '确认互换座位'}
              variant={previewSwap.isHardBad ? 'secondary' : 'primary'}
              size="sm"
              disabled={previewSwap.locked || busy}
              onPress={() => payload.onConfirmSwap(previewSwap)}
              fullWidth
            />
          </View>
        ) : expanded ? (
          <ScrollView
            style={{ maxHeight: maxBodyHeight }}
            contentContainerStyle={styles.expandedBody}
            showsVerticalScrollIndicator={false}>
            {/* Tags */}
            <View style={styles.inlineWrap}>
              {selectedStudent.biasDir ? <Pill label={selectedStudent.biasDir} tone="neutral" /> : null}
              {selectedStudent.frontPriority ? (
                <Pill
                  label={`前排${selectedStudent.frontReason ? `：${selectedStudent.frontReason}` : ''}`}
                  tone="warning"
                />
              ) : null}
              {showSlots && selectedStudent.slot ? (
                <Pill label={`${selectedStudent.slot}号段`} tone="neutral" />
              ) : null}
              {showSlots && selectedStudent.rank ? (
                <Pill label={`#${selectedStudent.rank}`} tone="neutral" />
              ) : null}
              <Pressable
                disabled={busy || locked}
                onPress={() => payload.onUnseat()}
                style={[
                  styles.iconChip,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSoft,
                    opacity: busy || locked ? 0.45 : 1,
                  },
                ]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>移至待入座</Text>
              </Pressable>
            </View>

            {selectedStudent.note ? (
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                备注：{selectedStudent.note}
              </Text>
            ) : null}

            {studentAvoids.map((p, i) => (
              <View
                key={i}
                style={[
                  styles.avoidBar,
                  { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
                ]}>
                <Text style={[typography.caption2, { color: colors.danger }]}>
                  避让：{p.a} / {p.b}
                  {p.reason ? `（${p.reason}）` : ''}
                </Text>
              </View>
            ))}

            <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
              推荐互换 Top {Math.min(5, bestCandidates.length)}（点按预览，上方同步高亮）
            </Text>
            {bestCandidates.slice(0, 5).map((cand) => (
              <Pressable
                key={`${cand.dst.gi}:${cand.dst.pos}`}
                disabled={busy}
                onPress={() => {
                  triggerLightHaptic();
                  payload.onPickCandidate(cand);
                }}
                style={[
                  styles.candCard,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: cand.tone === 'good' ? colors.success : colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={styles.candTop}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    {cand.dstName}（第 {cand.dst.gi + 1} 组）
                  </Text>
                  <Pill
                    label={`平衡度 ${cand.deltaBalance >= 0 ? `+${cand.deltaBalance}` : cand.deltaBalance}`}
                    tone={cand.tone === 'good' ? 'success' : 'neutral'}
                  />
                </View>
                <Text numberOfLines={2} style={[typography.caption2, { color: colors.textMuted }]}>
                  {cand.reasons.join(' · ')}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayWrap: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 0,
    zIndex: 40,
  },
  dockCard: {
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -2 },
    elevation: 10,
    overflow: 'hidden',
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: 7,
    paddingBottom: 4,
  },
  handlePill: {
    width: 34,
    height: 4,
    borderRadius: 2,
    opacity: 0.65,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingBottom: 11,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  iconChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    padding: 5,
  },
  expandedBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 8,
  },
  avoidBar: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  candCard: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    gap: 3,
  },
  candTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
});
