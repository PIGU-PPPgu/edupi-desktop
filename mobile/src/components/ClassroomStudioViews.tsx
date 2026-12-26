import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  assignClassroomSeat,
  auditClassCommentsApi,
  configureClassroomSeatingLayout,
  confirmClassroomSeating,
  generateClassroomCommentsAi,
  mutateClassroomPoints,
  optimizeSeatingFromGraphApi,
  redeemClassroomPoints,
  saveClassroomComment,
  setClassroomSeatPodium,
  StudioApiError,
  swapClassroomDuty,
  swapClassroomSeats,
  syncCommentsFromGraphApi,
  toggleClassroomDuty,
  toggleClassroomSeatLock,
  undoClassroomPoints,
  type ClassCommentsAuditReport,
  type ClassroomStudioRecord,
  type OptimizeSeatingGraphResponse,
} from '@/api';
import type { IngestReflexResult } from '@/api/classroomStudios';
import type { SeatingDockPayload } from '@/components/SeatingPeekDock';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SearchField,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import {
  buildCommentsClassPrintHtml,
  exportHtmlPdfAndShare,
  exportUtf8BomCsvAndShare,
} from '@/utils/artifactExport';
import {
  buildDutyStudioPrintHtml,
  buildSeatingStudioPrintHtml,
} from '@/utils/classroomStudioPrintHtml';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
} from '@/utils/offlineOutbox';
import {
  buildMeetingTeleprompterSections,
  computeDutyFairness,
  computeGroupPointsRanking,
  computePersonalPointsRanking,
  evaluateSeatingArrangement,
  evaluateSeatingSwap,
  findTodayOrNextDutyIndex,
  getMeetingSnapshotStaleness,
  lintStudentComment,
  rankSwapCandidatesForSeat,
  type CommentsStudioState,
  type CommentStudent,
  type DutyStudioState,
  type ParentMeetingState,
  type PointsReward,
  type PointsRule,
  type PointsStudioState,
  type SeatCoord,
  type SeatingStudioState,
  type SwapCandidateEval,
} from '@/utils/classroomStudioLogic';

function formatShortTime(raw: string): string {
  const s = String(raw || '');
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function todayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ===========================================================================
// 1. POINTS STUDIO VIEW (P0)
// ===========================================================================

interface PointsViewProps {
  workspaceId: string;
  record?: ClassroomStudioRecord<PointsStudioState>;
  onUpdated: (next: ClassroomStudioRecord<PointsStudioState>) => void;
  onConflictRefresh: () => void;
  onReflex?: (reflex: IngestReflexResult) => void;
}

export function PointsStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
  onReflex,
}: PointsViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'groups' | 'students' | 'rewards' | 'logs'>('groups');
  const [search, setSearch] = useState('');
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Redeem modal state
  const [redeemReward, setRedeemReward] = useState<PointsReward | null>(null);
  const [redeemStudentName, setRedeemStudentName] = useState<string | null>(null);
  const [redeemSearch, setRedeemSearch] = useState('');

  const state = record?.state_json;
  const students = useMemo(() => state?.students ?? [], [state?.students]);
  const rules = useMemo(() => state?.rules ?? [], [state?.rules]);
  const rewards = useMemo(() => state?.rewards ?? [], [state?.rewards]);
  const logs = useMemo(() => state?.logs ?? [], [state?.logs]);

  const activeRule: PointsRule | null = useMemo(
    () => rules.find((r) => r.id === selectedRuleId) ?? null,
    [rules, selectedRuleId],
  );

  const groupRows = useMemo(() => computeGroupPointsRanking(students), [students]);

  const personalData = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      const matched = students
        .filter((s) => s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q))
        .sort((a, b) => b.total - a.total);
      return { visible: matched, hiddenCount: 0, filtering: true };
    }
    const ranked = computePersonalPointsRanking(students, showAllStudents, 15);
    return { ...ranked, filtering: false };
  }, [students, search, showAllStudents]);

  const redeemCandidates = useMemo(() => {
    const q = redeemSearch.trim().toLowerCase();
    return [...students]
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q))
      .sort((a, b) => b.balance - a.balance);
  }, [students, redeemSearch]);

  if (!record || !state) {
    return (
      <EmptyState
        icon="star.circle"
        title="暂无班级积分数据"
        message="请先同步本班积分数据或从名册初始化。"
      />
    );
  }

  const handleApiError = (err: unknown) => {
    triggerErrorHaptic();
    if (err instanceof StudioApiError && err.code === 'revision_conflict') {
      showToast('云端有新改动，已自动刷新', 'info');
      onConflictRefresh();
      return;
    }
    showToast(err instanceof Error ? err.message : '操作失败', 'error');
  };

  const applyDelta = async (
    scope: 'student' | 'group',
    target: string,
    delta: number,
    reason?: string,
  ) => {
    if (busy) return;
    setBusy(true);
    const cleanReason = reason || (delta > 0 ? `加 ${delta} 分` : `扣 ${Math.abs(delta)} 分`);
    try {
      const res = await mutateClassroomPoints(workspaceId, {
        className: record.class_name,
        scope,
        target,
        delta,
        reason: cleanReason,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      if (res.reflex && res.reflex.level !== 'quiet') {
        onReflex?.(res.reflex);
      }
      triggerSuccessHaptic();
      showToast(`${target} ${delta > 0 ? `+${delta}` : delta}`, 'success');
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          workspaceId,
          kind: 'studio_points_mutate',
          label: `积分 · ${target} ${delta > 0 ? `+${delta}` : delta}`,
          payload: {
            className: record.class_name,
            scope,
            target,
            delta,
            reason: cleanReason,
          },
        });
        triggerSuccessHaptic();
        showToast('网络不稳定，积分已暂存本地，联网后自动补传', 'info');
      } else {
        handleApiError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async (logId?: string) => {
    if (busy || logs.length === 0) return;
    setBusy(true);
    try {
      const res = await undoClassroomPoints(workspaceId, {
        className: record.class_name,
        logId,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerSuccessHaptic();
      showToast('已撤销该条记录', 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const confirmRedeem = async (studentName: string, reward: PointsReward) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await redeemClassroomPoints(workspaceId, {
        className: record.class_name,
        studentName,
        rewardId: reward.id,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      setRedeemReward(null);
      setRedeemStudentName(null);
      setRedeemSearch('');
      triggerSuccessHaptic();
      showToast(`${studentName} 已兑换「${reward.name}」（荣誉分不变）`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const quickStudentRedeemTarget = redeemStudentName
    ? students.find((s) => s.name === redeemStudentName) ?? null
    : null;

  return (
    <View style={{ gap: spacing.sm }}>
      {/* Summary & Undo bar */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <View style={{ flex: 1 }}>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            {students.length} 人 · {groupRows.length} 组 · 兑换仅扣可用余额，荣誉分不减
          </Text>
        </View>
        {logs.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="撤销上一步"
            disabled={busy}
            onPress={() => {
              triggerLightHaptic();
              void handleUndo(logs[0]?.id);
            }}
            style={[
              styles.inlineBtn,
              {
                borderColor: colors.borderStrong,
                backgroundColor: colors.surfaceSoft,
                opacity: busy ? 0.5 : 1,
              },
            ]}>
            <SymbolIcon name="arrow.uturn.backward" size={13} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              撤销
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Sub-tabs */}
      <View style={styles.segmentRow}>
        {(
          [
            { id: 'groups', label: '小组均分' },
            { id: 'students', label: '个人榜' },
            { id: 'rewards', label: '奖品兑换' },
            { id: 'logs', label: `流水${logs.length > 0 ? ` ${logs.length}` : ''}` },
          ] as const
        ).map((item) => {
          const active = subTab === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                triggerSelectionHaptic();
                setSubTab(item.id);
              }}
              style={[
                styles.segmentBtn,
                {
                  backgroundColor: active ? colors.actionBg : colors.surface,
                  borderColor: active ? colors.actionBg : colors.border,
                },
              ]}>
              <Text
                style={[
                  typography.caption1,
                  {
                    color: active ? colors.actionContrast : colors.textMuted,
                    fontWeight: active ? '600' : '500',
                  },
                ]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Optional rule selector chips */}
      {(subTab === 'groups' || subTab === 'students') && rules.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              setSelectedRuleId(null);
            }}
            style={[
              styles.chipBtn,
              {
                backgroundColor: !activeRule ? colors.surfaceSoft : colors.surface,
                borderColor: !activeRule ? colors.borderStrong : colors.border,
              },
            ]}>
            <Text style={[typography.caption2, { color: colors.text }]}>快捷 +1/+2/-1</Text>
          </Pressable>
          {rules.map((r) => {
            const on = selectedRuleId === r.id;
            const sign = r.delta > 0 ? `+${r.delta}` : String(r.delta);
            return (
              <Pressable
                key={r.id}
                onPress={() => {
                  triggerSelectionHaptic();
                  setSelectedRuleId(on ? null : r.id);
                }}
                style={[
                  styles.chipBtn,
                  {
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                    borderColor: on ? colors.accentBorder : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption2,
                    { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '600' : '400' },
                  ]}>
                  {r.label} {sign}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Sub-tab: Group Fairness Leaderboard */}
      {subTab === 'groups' ? (
        <View style={{ gap: 8 }}>
          {groupRows.map((row, idx) => {
            const isOpen = expandedGroup === row.group;
            return (
              <View
                key={row.group}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radius.md,
                  },
                ]}>
                <View style={styles.cardRow}>
                  <Pressable
                    style={{ flex: 1, gap: 2 }}
                    onPress={() => {
                      triggerLightHaptic();
                      setExpandedGroup(isOpen ? null : row.group);
                    }}>
                    <View style={styles.inlineRow}>
                      <Text
                        style={[
                          typography.caption1,
                          {
                            color: idx < 3 ? colors.accent : colors.textDim,
                            fontWeight: '700',
                            width: 22,
                          },
                        ]}>
                        {idx + 1}
                      </Text>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        {row.group}
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {row.memberCount} 人
                      </Text>
                      <SymbolIcon
                        name={isOpen ? 'chevron.up' : 'chevron.down'}
                        size={11}
                        color={colors.textDim}
                      />
                    </View>
                    <Text style={[typography.caption1, { color: colors.textMuted, paddingLeft: 22 }]}>
                      组均 {row.avgTotal} · 合计 {row.totalSum}
                    </Text>
                  </Pressable>

                  <View style={styles.deltaGroup}>
                    {activeRule ? (
                      <Pressable
                        disabled={busy}
                        onPress={() =>
                          void applyDelta('group', row.group, activeRule.delta, activeRule.label)
                        }
                        style={[
                          styles.deltaPill,
                          {
                            backgroundColor:
                              activeRule.delta > 0 ? colors.successSoft : colors.dangerSoft,
                            borderColor: colors.border,
                            paddingHorizontal: 10,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: activeRule.delta > 0 ? colors.success : colors.danger,
                              fontWeight: '600',
                            },
                          ]}>
                          全组 {activeRule.delta > 0 ? `+${activeRule.delta}` : activeRule.delta}
                        </Text>
                      </Pressable>
                    ) : (
                      <>
                        {([-1, 1, 2] as const).map((d) => (
                          <Pressable
                            key={d}
                            disabled={busy}
                            onPress={() =>
                              void applyDelta(
                                'group',
                                row.group,
                                d,
                                d > 0 ? '全组表现加分' : '全组纪律提醒',
                              )
                            }
                            style={[
                              styles.deltaPill,
                              {
                                backgroundColor: d > 0 ? colors.successSoft : colors.dangerSoft,
                                borderColor: colors.border,
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                {
                                  color: d > 0 ? colors.success : colors.danger,
                                  fontWeight: '700',
                                },
                              ]}>
                              {d > 0 ? `+${d}` : d}
                            </Text>
                          </Pressable>
                        ))}
                      </>
                    )}
                  </View>
                </View>

                {isOpen ? (
                  <View
                    style={{
                      marginTop: 10,
                      paddingTop: 10,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                      gap: 8,
                    }}>
                    {row.members.map((st) => (
                      <View key={st.name} style={styles.memberRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.body, { color: colors.text, fontSize: 14 }]}>
                            {st.name}
                          </Text>
                          <Text style={[typography.caption2, { color: colors.textMuted }]}>
                            荣誉 {st.total} · 余额 {st.balance}
                          </Text>
                        </View>
                        <View style={styles.deltaGroup}>
                          {([-1, 1, 2] as const).map((d) => (
                            <Pressable
                              key={d}
                              disabled={busy}
                              onPress={() =>
                                void applyDelta(
                                  'student',
                                  st.name,
                                  d,
                                  activeRule ? activeRule.label : d > 0 ? '课堂加分' : '课堂提醒',
                                )
                              }
                              style={[
                                styles.deltaPillSm,
                                {
                                  backgroundColor: d > 0 ? colors.successSoft : colors.dangerSoft,
                                  borderColor: colors.border,
                                },
                              ]}>
                              <Text
                                style={[
                                  typography.caption2,
                                  {
                                    color: d > 0 ? colors.success : colors.danger,
                                    fontWeight: '700',
                                  },
                                ]}>
                                {d > 0 ? `+${d}` : d}
                              </Text>
                            </Pressable>
                          ))}
                          <Pressable
                            disabled={busy || rewards.length === 0}
                            onPress={() => {
                              triggerLightHaptic();
                              setRedeemStudentName(st.name);
                            }}
                            style={[
                              styles.deltaPillSm,
                              {
                                backgroundColor: colors.surfaceSoft,
                                borderColor: colors.border,
                                paddingHorizontal: 8,
                              },
                            ]}>
                            <Text style={[typography.caption2, { color: colors.text }]}>兑</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Sub-tab: Personal Leaderboard (Top 15 default for anti-labeling) */}
      {subTab === 'students' ? (
        <View style={{ gap: 8 }}>
          <SearchField value={search} onChangeText={setSearch} placeholder="搜姓名或组别" />
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.md,
                paddingVertical: 4,
              },
            ]}>
            {personalData.visible.map((st, idx) => (
              <View
                key={st.name}
                style={[
                  styles.memberRow,
                  {
                    paddingVertical: 9,
                    borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: colors.separator,
                  },
                ]}>
                {!personalData.filtering ? (
                  <Text
                    style={[
                      typography.caption1,
                      {
                        width: 24,
                        color: idx < 3 ? colors.accent : colors.textDim,
                        fontWeight: '700',
                      },
                    ]}>
                    {idx + 1}
                  </Text>
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '500' }]}>
                    {st.name}
                    <Text style={[typography.caption2, { color: colors.textDim }]}>
                      {'  '}
                      {st.group}
                    </Text>
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    荣誉 {st.total} · 余额 {st.balance}
                  </Text>
                </View>
                <View style={styles.deltaGroup}>
                  {activeRule ? (
                    <Pressable
                      disabled={busy}
                      onPress={() =>
                        void applyDelta('student', st.name, activeRule.delta, activeRule.label)
                      }
                      style={[
                        styles.deltaPillSm,
                        {
                          backgroundColor:
                            activeRule.delta > 0 ? colors.successSoft : colors.dangerSoft,
                          borderColor: colors.border,
                          paddingHorizontal: 10,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: activeRule.delta > 0 ? colors.success : colors.danger,
                            fontWeight: '700',
                          },
                        ]}>
                        {activeRule.delta > 0 ? `+${activeRule.delta}` : activeRule.delta}
                      </Text>
                    </Pressable>
                  ) : (
                    <>
                      {([-1, 1, 2] as const).map((d) => (
                        <Pressable
                          key={d}
                          disabled={busy}
                          onPress={() =>
                            void applyDelta(
                              'student',
                              st.name,
                              d,
                              d > 0 ? '课堂加分' : '课堂提醒',
                            )
                          }
                          style={[
                            styles.deltaPillSm,
                            {
                              backgroundColor: d > 0 ? colors.successSoft : colors.dangerSoft,
                              borderColor: colors.border,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption2,
                              {
                                color: d > 0 ? colors.success : colors.danger,
                                fontWeight: '700',
                              },
                            ]}>
                            {d > 0 ? `+${d}` : d}
                          </Text>
                        </Pressable>
                      ))}
                    </>
                  )}
                  <Pressable
                    disabled={busy || rewards.length === 0}
                    onPress={() => {
                      triggerLightHaptic();
                      setRedeemStudentName(st.name);
                    }}
                    style={[
                      styles.deltaPillSm,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        paddingHorizontal: 8,
                      },
                    ]}>
                    <Text style={[typography.caption2, { color: colors.text }]}>兑</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
          {!personalData.filtering && (personalData.hiddenCount > 0 || showAllStudents) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setShowAllStudents((v) => !v);
              }}
              style={[
                styles.footerToggle,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {showAllStudents
                  ? '收起，仅显示前 15 名（防标签保护）'
                  : `默认仅显示前 15 名 · 展开其余 ${personalData.hiddenCount} 人`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Sub-tab: Rewards */}
      {subTab === 'rewards' ? (
        <View style={{ gap: 8 }}>
          {rewards.length === 0 ? (
            <EmptyState icon="gift" title="暂无奖品项" message="当前积分表未配置可兑换奖品。" />
          ) : (
            rewards.map((rw) => (
              <Pressable
                key={rw.id}
                onPress={() => {
                  triggerLightHaptic();
                  setRedeemReward(rw);
                }}
                style={[
                  styles.card,
                  styles.cardRow,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radius.md,
                  },
                ]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    {rw.name}
                  </Text>
                  {rw.desc ? (
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>{rw.desc}</Text>
                  ) : null}
                </View>
                <Pill label={`${rw.cost} 余额`} tone="accent" />
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {/* Sub-tab: Logs */}
      {subTab === 'logs' ? (
        logs.length === 0 ? (
          <EmptyState icon="clock" title="暂无积分流水" message="加减分或兑换记录会显示在这里。" />
        ) : (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.md,
                paddingVertical: 4,
              },
            ]}>
            {logs.slice(0, 60).map((lg, i) => (
              <View
                key={lg.id || `${lg.time}-${i}`}
                style={[
                  styles.memberRow,
                  {
                    paddingVertical: 9,
                    borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: colors.separator,
                  },
                ]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.inlineRow}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '500' }]}>
                      {lg.target}
                    </Text>
                    <Pill
                      label={lg.kind === 'redeem' ? '兑换' : lg.kind === 'group' ? '全组' : '个人'}
                      tone={lg.kind === 'redeem' ? 'warning' : 'neutral'}
                    />
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {lg.reason} · {formatShortTime(lg.time)}
                  </Text>
                </View>
                <Text
                  style={[
                    typography.subheadline,
                    {
                      color:
                        lg.kind === 'redeem'
                          ? colors.warning
                          : lg.delta > 0
                            ? colors.success
                            : colors.danger,
                      fontWeight: '700',
                      marginRight: 8,
                    },
                  ]}>
                  {lg.delta > 0 ? `+${lg.delta}` : lg.delta}
                </Text>
                <Pressable
                  disabled={busy}
                  onPress={() => void handleUndo(lg.id)}
                  style={[
                    styles.deltaPillSm,
                    { backgroundColor: colors.surfaceSoft, borderColor: colors.border, paddingHorizontal: 8 },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>撤销</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )
      ) : null}

      {/* Sheet A: Pick student for a selected reward */}
      <Sheet
        visible={Boolean(redeemReward)}
        title={redeemReward ? `兑换：${redeemReward.name}（${redeemReward.cost} 分）` : '奖品兑换'}
        onClose={() => {
          setRedeemReward(null);
          setRedeemSearch('');
        }}>
        <View style={{ gap: 10 }}>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            只扣可用余额，累计荣誉分保持不变。
          </Text>
          <SearchField value={redeemSearch} onChangeText={setRedeemSearch} placeholder="搜索学生" />
          {redeemCandidates.map((st) => {
            const enough = redeemReward ? st.balance >= redeemReward.cost : false;
            return (
              <View
                key={st.name}
                style={[
                  styles.memberRow,
                  {
                    paddingVertical: 10,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                  },
                ]}>
                <View style={{ flex: 1 }}>
                  <Text style={[typography.body, { color: colors.text, fontSize: 15 }]}>
                    {st.name}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {st.group} · 余额 {st.balance} · 荣誉 {st.total}
                  </Text>
                </View>
                <Button
                  title={enough ? '确认兑换' : '余额不足'}
                  size="sm"
                  variant={enough ? 'primary' : 'secondary'}
                  disabled={!enough || busy}
                  onPress={() => {
                    if (redeemReward) void confirmRedeem(st.name, redeemReward);
                  }}
                />
              </View>
            );
          })}
        </View>
      </Sheet>

      {/* Sheet B: Pick reward for a selected student */}
      <Sheet
        visible={Boolean(quickStudentRedeemTarget)}
        title={quickStudentRedeemTarget ? `${quickStudentRedeemTarget.name} · 兑换奖品` : '兑换奖品'}
        onClose={() => setRedeemStudentName(null)}>
        {quickStudentRedeemTarget ? (
          <View style={{ gap: 10 }}>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              当前可用余额 {quickStudentRedeemTarget.balance} · 荣誉分 {quickStudentRedeemTarget.total}
              （兑换后荣誉分不变）
            </Text>
            {rewards.map((rw) => {
              const enough = quickStudentRedeemTarget.balance >= rw.cost;
              return (
                <View
                  key={rw.id}
                  style={[
                    styles.memberRow,
                    {
                      paddingVertical: 10,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: colors.separator,
                    },
                  ]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      {rw.name}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      需 {rw.cost} 余额{rw.desc ? ` · ${rw.desc}` : ''}
                    </Text>
                  </View>
                  <Button
                    title={enough ? '兑换' : '不足'}
                    size="sm"
                    variant={enough ? 'primary' : 'secondary'}
                    disabled={!enough || busy}
                    onPress={() => void confirmRedeem(quickStudentRedeemTarget.name, rw)}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

// ===========================================================================
// 2. DUTY ROSTER VIEW (P0)
// ===========================================================================

interface DutyViewProps {
  workspaceId: string;
  record?: ClassroomStudioRecord<DutyStudioState>;
  onUpdated: (next: ClassroomStudioRecord<DutyStudioState>) => void;
  onConflictRefresh: () => void;
  onReflex?: (reflex: IngestReflexResult) => void;
}

export function DutyStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
  onReflex,
}: DutyViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  const [swapMode, setSwapMode] = useState(false);
  const [swapFirstIdx, setSwapFirstIdx] = useState<number | null>(null);
  const [noteIdx, setNoteIdx] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const state = record?.state_json;
  const slots = useMemo(() => state?.slots ?? [], [state?.slots]);
  const todayIso = useMemo(() => todayLocalIso(), []);
  const focusIdx = useMemo(() => findTodayOrNextDutyIndex(slots, todayIso), [slots, todayIso]);
  const fairness = useMemo(
    () => (state ? state.fairness ?? computeDutyFairness(state) : null),
    [state],
  );
  const doneCount = useMemo(() => slots.filter((s) => s.done).length, [slots]);

  const weekGroups = useMemo(() => {
    const map = new Map<number, { idx: number; slot: DutyStudioState['slots'][number] }[]>();
    slots.forEach((slot, idx) => {
      const w = Number(slot.week || 1);
      const list = map.get(w) ?? [];
      list.push({ idx, slot });
      map.set(w, list);
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [slots]);

  if (!record || !state) {
    return (
      <EmptyState
        icon="checklist"
        title="暂无值日轮岗表"
        message="请先同步本班值日表或从名册初始化。"
      />
    );
  }

  const handleApiError = (err: unknown) => {
    triggerErrorHaptic();
    if (err instanceof StudioApiError && err.code === 'revision_conflict') {
      showToast('云端有新改动，已自动刷新', 'info');
      onConflictRefresh();
      return;
    }
    showToast(err instanceof Error ? err.message : '操作失败', 'error');
  };

  const handleToggle = async (slotIndex: number, done?: boolean, note?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await toggleClassroomDuty(workspaceId, {
        className: record.class_name,
        slotIndex,
        done,
        note,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      if (res.reflex && res.reflex.level !== 'quiet') {
        onReflex?.(res.reflex);
      }
      triggerSuccessHaptic();
      showToast(done === false ? '已取消完成标记' : '值日状态已保存', 'success');
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `duty:${record.class_name}:${slotIndex}:${done === false ? '0' : '1'}`,
          workspaceId,
          kind: 'studio_duty_toggle',
          label: `值日打卡 · ${record.class_name} #${slotIndex + 1}`,
          payload: {
            className: record.class_name,
            slotIndex,
            done,
            note,
          },
        });
        triggerSuccessHaptic();
        showToast('网络不稳定，值日状态已暂存本地，联网后自动补传', 'info');
      } else {
        handleApiError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSwapTap = (idx: number) => {
    if (swapFirstIdx === null) {
      triggerSelectionHaptic();
      setSwapFirstIdx(idx);
      return;
    }
    if (swapFirstIdx === idx) {
      setSwapFirstIdx(null);
      return;
    }
    const a = slots[swapFirstIdx];
    const b = slots[idx];
    const first = swapFirstIdx;
    Alert.alert(
      '确认调班互换',
      `将 ${a.date.slice(5)}（${a.unit}）与 ${b.date.slice(5)}（${b.unit}）的值日安排互换，并重新计算公平差值。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认互换',
          onPress: () => {
            setBusy(true);
            void swapClassroomDuty(workspaceId, {
              className: record.class_name,
              indexA: first,
              indexB: idx,
              reason: `与 ${b.date.slice(5)}/${a.date.slice(5)} 互换`,
              expectedRevision: record.revision,
            })
              .then((res) => {
                onUpdated(res.studio);
                setSwapFirstIdx(null);
                setSwapMode(false);
                triggerSuccessHaptic();
                showToast('已完成调班并重算次数差', 'success');
              })
              .catch(handleApiError)
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const focusSlot = focusIdx >= 0 ? slots[focusIdx] : null;
  const noteSlot = noteIdx !== null ? slots[noteIdx] : null;

  const handleExportDutyPdf = async () => {
    if (exportingPdf || slots.length === 0) return;
    triggerLightHaptic();
    setExportingPdf(true);
    try {
      const html = buildDutyStudioPrintHtml({
        className: record.class_name,
        state,
        fairness,
      });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${record.class_name} 值日轮换表`,
      });
      triggerSuccessHaptic();
      showToast('已生成白底省墨值日表 PDF', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成值日表 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <View style={{ gap: spacing.sm }}>
      {/* Fairness strip */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, flexWrap: 'wrap', gap: 6 },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1, minWidth: 160 }]}>
          已完成 {doneCount}/{slots.length} · 总次数差 {fairness?.maxSpread ?? 0} · 周五差{' '}
          {fairness?.fridaySpread ?? 0}
        </Text>
        <View style={styles.inlineRow}>
          <Pressable
            accessibilityRole="button"
            disabled={exportingPdf || slots.length === 0}
            onPress={() => void handleExportDutyPdf()}
            style={[
              styles.inlineBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.borderStrong,
                opacity: exportingPdf || slots.length === 0 ? 0.55 : 1,
              },
            ]}>
            <SymbolIcon name="printer" size={12} color={colors.text} />
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              {exportingPdf ? '生成中…' : '打印表'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerSelectionHaptic();
              setSwapMode((v) => !v);
              setSwapFirstIdx(null);
            }}
            style={[
              styles.inlineBtn,
              {
                backgroundColor: swapMode ? colors.accentSoft : colors.surfaceSoft,
                borderColor: swapMode ? colors.accentBorder : colors.borderStrong,
              },
            ]}>
            <SymbolIcon
              name="arrow.left.arrow.right"
              size={12}
              color={swapMode ? colors.accent : colors.text}
            />
            <Text
              style={[
                typography.caption1,
                { color: swapMode ? colors.accent : colors.text, fontWeight: '600' },
              ]}>
              {swapMode ? '退出调班' : '调班互换'}
            </Text>
          </Pressable>
        </View>
      </View>

      {swapMode ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accentBorder,
              borderRadius: radius.sm,
            },
          ]}>
          <Text style={[typography.caption1, { color: colors.accent }]}>
            {swapFirstIdx === null
              ? '点选第一个需要调班的日期'
              : `已选 ${slots[swapFirstIdx]?.date.slice(5)}（${slots[swapFirstIdx]?.unit}），请点选要互换的目标日期`}
          </Text>
        </View>
      ) : null}

      {/* Today / Next Spotlight */}
      {focusSlot ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.borderStrong,
              borderRadius: radius.md,
              gap: 10,
            },
          ]}>
          <View style={styles.cardRow}>
            <View style={{ gap: 2 }}>
              <View style={styles.inlineRow}>
                <Pill
                  label={focusSlot.date === todayIso ? '今日值日' : '下一班'}
                  tone="accent"
                />
                {focusSlot.isHeavy ? <Pill label="周五大扫除" tone="warning" /> : null}
              </View>
              <Text style={[typography.headline, { color: colors.text, marginTop: 4 }]}>
                {focusSlot.date.slice(5)} {focusSlot.weekday} · {focusSlot.unit}
              </Text>
            </View>
            <Button
              title={focusSlot.done ? '已完成' : '打卡完成'}
              size="sm"
              variant={focusSlot.done ? 'secondary' : 'primary'}
              disabled={busy}
              onPress={() => void handleToggle(focusIdx, !focusSlot.done)}
            />
          </View>
          {focusSlot.assignments && focusSlot.assignments.length > 0 ? (
            <View style={styles.assignWrap}>
              {focusSlot.assignments.map((a, ai) => (
                <View
                  key={`${a.role}-${a.name}-${ai}`}
                  style={[
                    styles.assignChip,
                    { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>{a.role}</Text>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    {a.name}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Week-grouped schedule */}
      {weekGroups.map(([week, items]) => (
        <View key={week} style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600', paddingLeft: 2 }]}>
            第 {week} 周
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.md,
                paddingVertical: 4,
              },
            ]}>
            {items.map(({ idx, slot }, pos) => {
              const selected = swapMode && swapFirstIdx === idx;
              return (
                <Pressable
                  key={`${slot.date}-${idx}`}
                  onPress={() => {
                    if (swapMode) {
                      handleSwapTap(idx);
                    } else {
                      triggerLightHaptic();
                      setNoteIdx(idx);
                      setNoteDraft(slot.note || '');
                    }
                  }}
                  style={[
                    styles.memberRow,
                    {
                      paddingVertical: 10,
                      paddingHorizontal: 4,
                      borderTopWidth: pos === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                      backgroundColor: selected ? colors.accentSoft : 'transparent',
                      borderRadius: selected ? 8 : 0,
                    },
                  ]}>
                  {!swapMode ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: slot.done }}
                      hitSlop={8}
                      disabled={busy}
                      onPress={() => void handleToggle(idx, !slot.done)}
                      style={{ marginRight: 10 }}>
                      <SymbolIcon
                        name={slot.done ? 'checkmark.circle.fill' : 'circle'}
                        size={20}
                        color={slot.done ? colors.success : colors.textDim}
                      />
                    </Pressable>
                  ) : (
                    <View style={{ marginRight: 10 }}>
                      <SymbolIcon
                        name={selected ? 'checkmark.circle.fill' : 'arrow.left.arrow.right.circle'}
                        size={18}
                        color={selected ? colors.accent : colors.textDim}
                      />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.inlineRow}>
                      <Text
                        style={[
                          typography.subheadline,
                          {
                            color: slot.done ? colors.textMuted : colors.text,
                            fontWeight: '600',
                            textDecorationLine: slot.done ? 'line-through' : 'none',
                          },
                        ]}>
                        {slot.date.slice(5)} {slot.weekday}
                      </Text>
                      <Text style={[typography.subheadline, { color: colors.text }]}>
                        {slot.unit}
                      </Text>
                      {slot.isHeavy ? <Pill label="大扫除" tone="warning" /> : null}
                    </View>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {(slot.assignments || []).map((a) => `${a.name}`).join(' · ')}
                      {slot.note ? `  (${slot.note})` : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}

      {/* Note & detail sheet */}
      <Sheet
        visible={Boolean(noteSlot)}
        title={noteSlot ? `${noteSlot.date.slice(5)} ${noteSlot.weekday} · ${noteSlot.unit}` : '值日详情'}
        trailingLabel="保存"
        trailingDisabled={busy}
        onTrailingPress={() => {
          if (noteIdx === null || !noteSlot) return;
          void handleToggle(noteIdx, noteSlot.done, noteDraft).then(() => setNoteIdx(null));
        }}
        onClose={() => setNoteIdx(null)}>
        {noteSlot ? (
          <View style={{ gap: 12 }}>
            <View style={styles.assignWrap}>
              {(noteSlot.assignments || []).map((a, i) => (
                <View
                  key={`${a.role}-${i}`}
                  style={[
                    styles.assignChip,
                    { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>{a.role}</Text>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    {a.name}
                  </Text>
                </View>
              ))}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>备注（如代班、卫生检查）</Text>
              <TextInput
                value={noteDraft}
                onChangeText={setNoteDraft}
                placeholder="可选填写备注"
                placeholderTextColor={colors.textDim}
                maxLength={140}
                style={[
                  styles.textBox,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    minHeight: 72,
                  },
                ]}
                multiline
              />
            </View>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

// ===========================================================================
// 3. SEATING STUDIO VIEW (P1) — True New-Neighbor Swap Evaluator
// ===========================================================================

interface SeatingViewProps {
  workspaceId: string;
  record?: ClassroomStudioRecord<SeatingStudioState>;
  onUpdated: (next: ClassroomStudioRecord<SeatingStudioState>) => void;
  onConflictRefresh: () => void;
  onDockChange?: (payload: SeatingDockPayload | null) => void;
}

const SEAT_COL_OPTIONS = [2, 3, 4, 5, 6] as const;
const SEAT_GROUP_SIZE_OPTIONS = [1, 2, 4, 5, 6, 8] as const;

export function SeatingStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
  onDockChange,
}: SeatingViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  // Default HIDE 1–4 slot numbers & personal ranks (public projection safe)
  const [showSlots, setShowSlots] = useState(false);
  const [selected, setSelected] = useState<SeatCoord | null>(null);
  const [previewSwap, setPreviewSwap] = useState<SwapCandidateEval | null>(null);
  const [pendingUnseatedIdx, setPendingUnseatedIdx] = useState<number | null>(null);
  const [compactFit, setCompactFit] = useState(false);
  const [layoutSheetOpen, setLayoutSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [graphOptPreview, setGraphOptPreview] = useState<OptimizeSeatingGraphResponse | null>(null);
  const [graphOptBusy, setGraphOptBusy] = useState(false);

  const state = record?.state_json;
  const students = useMemo(() => state?.students ?? [], [state?.students]);
  const groups = useMemo(() => state?.groups ?? [], [state?.groups]);
  const lockedSet = useMemo(() => new Set(state?.lockedNames ?? []), [state?.lockedNames]);
  const podiumPos: 'top' | 'bottom' = state?.podiumPos === 'top' ? 'top' : 'bottom';
  const activeCols = Math.max(2, Math.min(6, Math.round(Number(state?.colsPerRow || 4))));
  const activeGroupSize = Math.max(
    1,
    Math.round(Number(state?.groupSize || groups[0]?.length || 4)),
  );
  const activeLayoutMode: 'group' | 'desk' = state?.layoutMode === 'desk' ? 'desk' : 'group';

  // Layout editor / first-time wizard draft state
  const [draftMode, setDraftMode] = useState<'group' | 'desk'>(activeLayoutMode);
  const [draftCols, setDraftCols] = useState<number>(activeCols);
  const [draftGroupSize, setDraftGroupSize] = useState<number>(activeGroupSize);
  const [draftPodium, setDraftPodium] = useState<'top' | 'bottom'>(podiumPos);
  const [draftGroupCount, setDraftGroupCount] = useState<number>(
    Math.max(1, groups.length || Math.ceil(students.length / Math.max(1, activeGroupSize))),
  );

  const openLayoutEditor = () => {
    setDraftMode(activeLayoutMode);
    setDraftCols(activeCols);
    setDraftGroupSize(activeGroupSize);
    setDraftPodium(podiumPos);
    setDraftGroupCount(
      Math.max(1, groups.length || Math.ceil(students.length / Math.max(1, activeGroupSize))),
    );
    setLayoutSheetOpen(true);
  };

  const unassignedIndices = useMemo(() => {
    const seated = new Set<number>();
    for (const g of groups) {
      for (const si of g || []) {
        if (typeof si === 'number') seated.add(si);
      }
    }
    const out: number[] = [];
    for (let i = 0; i < students.length; i += 1) {
      if (!seated.has(i)) out.push(i);
    }
    return out;
  }, [groups, students.length]);

  const liveEval = useMemo(() => {
    if (!state) return null;
    return evaluateSeatingArrangement(
      groups,
      students,
      state.avoidPairs,
      state.buddyPairs,
      activeCols,
    );
  }, [state, groups, students, activeCols]);

  const ranked = useMemo(() => {
    if (!state || !selected) return null;
    return rankSwapCandidatesForSeat(state, selected, { exposeSlots: showSlots });
  }, [state, selected, showSlots]);

  const selectedSi = selected ? groups[selected.gi]?.[selected.pos] : null;
  const selectedStudent =
    selectedSi !== null && selectedSi !== undefined ? students[selectedSi] ?? null : null;

  const actionsRef = useRef({
    toggleLock: (_name: string) => {},
    executeSwap: (_ev: SwapCandidateEval) => {},
    unseatStudent: (_si: number) => {},
  });

  useEffect(() => {
    if (!onDockChange) return;
    if (!selected || !selectedStudent || !state || !ranked) {
      onDockChange(null);
      return;
    }
    onDockChange({
      selected,
      selectedStudent,
      groupLabel: `${activeLayoutMode === 'desk' ? '第 ' : '第 '}${selected.gi + 1} ${activeLayoutMode === 'desk' ? '桌' : '组'}`,
      locked: lockedSet.has(selectedStudent.name),
      showSlots,
      avoidPairs: state.avoidPairs ?? [],
      bestCandidates: ranked.best,
      previewSwap,
      busy,
      onToggleLock: () => actionsRef.current.toggleLock(selectedStudent.name),
      onPickCandidate: (cand) => setPreviewSwap(cand),
      onConfirmSwap: (cand) => actionsRef.current.executeSwap(cand),
      onCancelPreview: () => setPreviewSwap(null),
      onUnseat: () => {
        if (typeof selectedSi === 'number') actionsRef.current.unseatStudent(selectedSi);
      },
      onClose: () => {
        setSelected(null);
        setPreviewSwap(null);
      },
    });
  }, [
    onDockChange,
    selected,
    selectedSi,
    selectedStudent,
    state,
    ranked,
    activeLayoutMode,
    lockedSet,
    showSlots,
    previewSwap,
    busy,
  ]);

  useEffect(() => {
    return () => {
      onDockChange?.(null);
    };
  }, [onDockChange]);

  const handleApiError = (err: unknown) => {
    triggerErrorHaptic();
    if (err instanceof StudioApiError && err.code === 'revision_conflict') {
      showToast('云端有新改动，已自动刷新', 'info');
      onConflictRefresh();
      return;
    }
    showToast(err instanceof Error ? err.message : '操作失败', 'error');
  };

  const executeSwap = async (ev: SwapCandidateEval) => {
    if (!record || busy) return;
    if (ev.locked) {
      showToast('所选座位已锁定，请先解锁', 'info');
      return;
    }
    setBusy(true);
    try {
      const res = await swapClassroomSeats(workspaceId, {
        className: record.class_name,
        srcGi: ev.src.gi,
        srcPos: ev.src.pos,
        dstGi: ev.dst.gi,
        dstPos: ev.dst.pos,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      setPreviewSwap(null);
      setSelected(null);
      triggerSuccessHaptic();
      showToast(`已互换 ${ev.srcName} ↔ ${ev.dstName}`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const moveSeatToEmpty = async (src: SeatCoord, dst: SeatCoord, srcName: string) => {
    if (!record || busy) return;
    setBusy(true);
    try {
      const res = await swapClassroomSeats(workspaceId, {
        className: record.class_name,
        srcGi: src.gi,
        srcPos: src.pos,
        dstGi: dst.gi,
        dstPos: dst.pos,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      setPreviewSwap(null);
      setSelected(null);
      triggerSuccessHaptic();
      showToast(`已将 ${srcName} 移至第 ${dst.gi + 1} ${activeLayoutMode === 'desk' ? '桌' : '组'}`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const assignStudentToSlot = async (studentIndex: number, dstGi: number, dstPos: number) => {
    if (!record || busy) return;
    setBusy(true);
    try {
      const res = await assignClassroomSeat(workspaceId, {
        className: record.class_name,
        studentIndex,
        dstGi,
        dstPos,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      setPendingUnseatedIdx(null);
      if (dstGi < 0) {
        setSelected(null);
        setPreviewSwap(null);
        showToast(`已将 ${students[studentIndex]?.name ?? '学生'} 移至待入座`, 'info');
      } else {
        triggerSuccessHaptic();
        showToast(`已安排 ${students[studentIndex]?.name ?? '学生'} 入座`, 'success');
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleLock = async (studentName: string) => {
    if (!record || busy) return;
    setBusy(true);
    try {
      const res = await toggleClassroomSeatLock(workspaceId, {
        className: record.class_name,
        studentName,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerLightHaptic();
      showToast(res.locked ? `已锁定 ${studentName}` : `已解锁 ${studentName}`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    actionsRef.current = {
      toggleLock: (name) => void toggleLock(name),
      executeSwap: (ev) => void executeSwap(ev),
      unseatStudent: (si) => void assignStudentToSlot(si, -1, -1),
    };
  });

  if (!record || !state || !liveEval) {
    return (
      <EmptyState
        icon="rectangle.grid.3x2"
        title="暂无座位编排数据"
        message="请先从班级名册初始化，再按实际列数与组数排座。"
      />
    );
  }

  const flipPodium = async () => {
    if (busy) return;
    const nextPos: 'top' | 'bottom' = podiumPos === 'top' ? 'bottom' : 'top';
    setBusy(true);
    try {
      const res = await setClassroomSeatPodium(workspaceId, {
        className: record.class_name,
        podiumPos: nextPos,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerLightHaptic();
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const applyLayout = async (mode: 'preserve' | 'balanced' | 'clear') => {
    if (busy) return;
    const run = async () => {
      setBusy(true);
      try {
        const res = await configureClassroomSeatingLayout(workspaceId, {
          className: record.class_name,
          layoutMode: draftMode,
          colsPerRow: draftCols,
          groupSize: draftGroupSize,
          groupCount: draftGroupCount,
          podiumPos: draftPodium,
          mode,
          markConfirmed: true,
          expectedRevision: record.revision,
        });
        onUpdated(res.studio);
        setSelected(null);
        setPreviewSwap(null);
        setPendingUnseatedIdx(null);
        setLayoutSheetOpen(false);
        triggerSuccessHaptic();
        showToast(
          mode === 'clear'
            ? `已建 ${draftCols} 列空位，可点选学生入座`
            : mode === 'balanced'
              ? `已按 ${draftCols} 列 × ${draftGroupSize} 人均衡排座`
              : `已按 ${draftCols} 列 × ${draftGroupSize} 人迁移布局`,
          'success',
        );
      } catch (err) {
        handleApiError(err);
      } finally {
        setBusy(false);
      }
    };
    if (mode === 'clear' && groups.length > 0 && unassignedIndices.length < students.length) {
      Alert.alert(
        '确认清空现有座位？',
        '所有学生会移回「待入座」列表，不会删除学生名单。',
        [
          { text: '取消', style: 'cancel' },
          { text: '清空重排', style: 'destructive', onPress: () => void run() },
        ],
      );
      return;
    }
    await run();
  };

  const handleConfirmExisting = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await confirmClassroomSeating(workspaceId, {
        className: record.class_name,
        confirmed: true,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerSuccessHaptic();
      showToast('已确认采用当前座位表', 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewGraphSeating = async () => {
    if (busy || graphOptBusy) return;
    triggerLightHaptic();
    setGraphOptBusy(true);
    try {
      const res = await optimizeSeatingFromGraphApi(workspaceId, {
        className: record.class_name,
        apply: false,
      });
      setGraphOptPreview(res);
      triggerSuccessHaptic();
      if (!res.improved) {
        showToast('当前座位已处于融合图谱高均衡状态，无需调换', 'info');
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setGraphOptBusy(false);
    }
  };

  const handleExportSeatingPdf = async () => {
    if (exportingPdf || groups.length === 0) return;
    triggerLightHaptic();
    setExportingPdf(true);
    try {
      const html = buildSeatingStudioPrintHtml({
        className: record.class_name,
        state,
      });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${record.class_name} 教室座位表`,
      });
      triggerSuccessHaptic();
      showToast('已生成白底省墨座位表 PDF（已自动隐藏成绩与隐私备注）', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成座位表 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleApplyGraphSeating = async () => {
    if (busy || graphOptBusy) return;
    setGraphOptBusy(true);
    try {
      const res = await optimizeSeatingFromGraphApi(workspaceId, {
        className: record.class_name,
        apply: true,
      });
      if (!res.applied || !res.studio) {
        showToast('未执行换座（当前座位已均衡或受锁定条件限制）', 'info');
        setGraphOptPreview(null);
        return;
      }
      onUpdated(res.studio as ClassroomStudioRecord<SeatingStudioState>);
      setGraphOptPreview(null);
      setSelected(null);
      setPreviewSwap(null);
      triggerSuccessHaptic();
      showToast(`已应用融合图谱智能换座（调换 ${res.swaps.length} 组）`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setGraphOptBusy(false);
    }
  };

  const minGroupsNeeded = Math.max(1, Math.ceil(students.length / Math.max(1, draftGroupSize)));
  const renderLayoutControls = () => (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 6 }}>
        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
          排布模式
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(
            [
              { id: 'group', label: '小组围坐' },
              { id: 'desk', label: '排桌模式' },
            ] as const
          ).map((m) => {
            const on = draftMode === m.id;
            return (
              <Pressable
                key={m.id}
                onPress={() => {
                  triggerSelectionHaptic();
                  setDraftMode(m.id);
                  if (m.id === 'desk' && draftGroupSize > 2) {
                    setDraftGroupSize(2);
                    setDraftGroupCount(Math.max(1, Math.ceil(students.length / 2)));
                  } else if (m.id === 'group' && draftGroupSize < 4) {
                    setDraftGroupSize(4);
                    setDraftGroupCount(Math.max(1, Math.ceil(students.length / 4)));
                  }
                }}
                style={[
                  styles.chipBtn,
                  {
                    flex: 1,
                    alignItems: 'center',
                    paddingVertical: 9,
                    backgroundColor: on ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: on ? colors.accent : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    typography.subheadline,
                    { color: on ? colors.accent : colors.text, fontWeight: on ? '600' : '400' },
                  ]}>
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
          每排大列数（当前 {draftCols} 列）
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SEAT_COL_OPTIONS.map((c) => {
            const on = draftCols === c;
            return (
              <Pressable
                key={c}
                onPress={() => {
                  triggerSelectionHaptic();
                  setDraftCols(c);
                }}
                style={[
                  styles.chipBtn,
                  {
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    backgroundColor: on ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: on ? colors.accent : colors.border,
                  },
                ]}>
                <Text style={[typography.caption1, { color: on ? colors.accent : colors.text, fontWeight: on ? '600' : '400' }]}>
                  {c} 列
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
          每{draftMode === 'desk' ? '桌' : '组'}人数
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SEAT_GROUP_SIZE_OPTIONS.map((sz) => {
            const on = draftGroupSize === sz;
            return (
              <Pressable
                key={sz}
                onPress={() => {
                  triggerSelectionHaptic();
                  setDraftGroupSize(sz);
                  setDraftGroupCount(Math.max(1, Math.ceil(students.length / sz)));
                }}
                style={[
                  styles.chipBtn,
                  {
                    paddingHorizontal: 13,
                    paddingVertical: 7,
                    backgroundColor: on ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: on ? colors.accent : colors.border,
                  },
                ]}>
                <Text style={[typography.caption1, { color: on ? colors.accent : colors.text, fontWeight: on ? '600' : '400' }]}>
                  {sz} 人
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.cardRow}>
        <View style={{ gap: 2 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            {draftMode === 'desk' ? '总桌数' : '总组数'}（全班 {students.length} 人至少 {minGroupsNeeded}）
          </Text>
          <Text style={[typography.caption2, { color: colors.textDim }]}>
            约 {Math.ceil(Math.max(draftGroupCount, 1) / draftCols)} 排 × {draftCols} 列
          </Text>
        </View>
        <View style={styles.inlineRow}>
          <Pressable
            onPress={() => setDraftGroupCount((n) => Math.max(1, n - 1))}
            style={[styles.inlineBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.border }]}>
            <Text style={[typography.subheadline, { color: colors.text }]}>−</Text>
          </Pressable>
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600', minWidth: 28, textAlign: 'center' }]}>
            {draftGroupCount}
          </Text>
          <Pressable
            onPress={() => setDraftGroupCount((n) => Math.min(80, n + 1))}
            style={[styles.inlineBtn, { backgroundColor: colors.surfaceSoft, borderColor: colors.border }]}>
            <Text style={[typography.subheadline, { color: colors.text }]}>+</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.cardRow}>
        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
          讲台方向
        </Text>
        <View style={styles.inlineRow}>
          {(
            [
              { id: 'bottom', label: '讲台在下' },
              { id: 'top', label: '讲台在上' },
            ] as const
          ).map((p) => {
            const on = draftPodium === p.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => setDraftPodium(p.id)}
                style={[
                  styles.chipBtn,
                  {
                    backgroundColor: on ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: on ? colors.accent : colors.border,
                  },
                ]}>
                <Text style={[typography.caption2, { color: on ? colors.accent : colors.text }]}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );

  // First-time / unconfigured seating wizard — NEVER arranges seats without asking!
  if (groups.length === 0) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, gap: 16, padding: 16 },
        ]}>
        <View style={{ gap: 4 }}>
          <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
            先设置教室座位布局
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            {record.class_name} 共 {students.length} 名学生。确认列数与每组人数后再生成座位，不会未经允许自动排座。
          </Text>
        </View>
        {renderLayoutControls()}
        <View style={{ gap: 8 }}>
          <Button
            title={busy ? '生成中…' : '按规则均衡生成座位'}
            variant="primary"
            disabled={busy}
            onPress={() => void applyLayout('balanced')}
            fullWidth
          />
          <Button
            title="先建空位，手动安排"
            variant="secondary"
            disabled={busy}
            onPress={() => void applyLayout('clear')}
            fullWidth
          />
        </View>
      </View>
    );
  }

  // Partition groups into TRUE `activeCols` rows (2–6 columns, never hardcoded 2!)
  const groupRows: number[][] = [];
  for (let i = 0; i < groups.length; i += activeCols) {
    const row: number[] = [];
    for (let c = 0; c < activeCols && i + c < groups.length; c += 1) {
      row.push(i + c);
    }
    groupRows.push(row);
  }
  // Keep row 0 closest to podium while preserving left-to-right column order
  if (podiumPos === 'bottom') groupRows.reverse();

  const useHorizontalScroll = activeCols >= 3 && !compactFit;
  const unitLabel = activeLayoutMode === 'desk' ? '桌' : '组';
  const showConfirmBanner = state.confirmed !== true;
  const sourceLabel =
    record.source === 'local_sync'
      ? '本地同步'
      : record.source === 'edupi_roster'
        ? '名册导入'
        : '已有排布';
  const dateHint = record.snapshot_as_of
    ? `（${record.snapshot_as_of}）`
    : record.updated_at
      ? `（${record.updated_at.slice(0, 10)}）`
      : '';

  const podiumBar = (
    <View
      style={[
        styles.podiumBar,
        { backgroundColor: colors.surfaceSoft, borderColor: colors.borderStrong },
      ]}>
      <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
        讲台（前排方向 · {activeCols} 列 × {groups.length} {unitLabel}）
      </Text>
    </View>
  );

  const gridCardWidth = activeGroupSize === 1 ? 104 : 154;

  const gridContent = (
    <View style={{ gap: 8, minWidth: useHorizontalScroll ? activeCols * gridCardWidth + (activeCols - 1) * 8 : undefined }}>
      {groupRows.map((rowIndices, rIdx) => (
        <View key={rIdx} style={{ flexDirection: 'row', gap: 8 }}>
          {rowIndices.map((gi) => {
            const g = groups[gi] || [];
            const cellWidth = g.length <= 1 ? '100%' : '48%';
            return (
              <View
                key={gi}
                style={[
                  styles.seatGroupCard,
                  {
                    width: useHorizontalScroll ? gridCardWidth : undefined,
                    flex: useHorizontalScroll ? 0 : 1,
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderRadius: radius.md,
                    padding: compactFit && activeCols >= 4 ? 5 : 8,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption2,
                    { color: colors.textDim, fontWeight: '600', marginBottom: 5, fontSize: compactFit && activeCols >= 4 ? 10 : 11 },
                  ]}>
                  第 {gi + 1} {unitLabel}
                </Text>
                <View style={styles.seatGrid}>
                  {g.map((si, pos) => {
                    const st = si !== null && si !== undefined ? students[si] : null;
                    if (!st) {
                      const canPlace = pendingUnseatedIdx !== null || Boolean(selected && selectedStudent);
                      return (
                        <Pressable
                          key={pos}
                          disabled={!canPlace || busy}
                          onPress={() => {
                            if (pendingUnseatedIdx !== null) {
                              void assignStudentToSlot(pendingUnseatedIdx, gi, pos);
                            } else if (selected && selectedStudent) {
                              void moveSeatToEmpty(selected, { gi, pos }, selectedStudent.name);
                            }
                          }}
                          style={[
                            styles.seatCell,
                            {
                              width: cellWidth,
                              backgroundColor: canPlace ? colors.accentSoft : colors.canvas,
                              borderColor: canPlace ? colors.accent : colors.separator,
                              borderWidth: canPlace ? 1 : StyleSheet.hairlineWidth,
                              paddingVertical: compactFit && activeCols >= 4 ? 5 : 7,
                            },
                          ]}>
                          <Text style={[typography.caption2, { color: canPlace ? colors.accent : colors.textDim, fontSize: compactFit && activeCols >= 4 ? 9.5 : 11 }]}>
                            {canPlace ? '入座' : '空座'}
                          </Text>
                        </Pressable>
                      );
                    }
                    const isSel = selected?.gi === gi && selected?.pos === pos;
                    const isPreviewDst = previewSwap?.dst.gi === gi && previewSwap?.dst.pos === pos;
                    const isLocked = lockedSet.has(st.name);
                    const isConflict = liveEval.conflictStudentNames.has(st.name);
                    const ev = ranked?.byCoordKey.get(`${gi}:${pos}`);

                    let cellBorder = colors.border;
                    let cellBg = colors.surfaceElevated;
                    if (isSel || isPreviewDst) {
                      cellBorder = colors.accent;
                      cellBg = colors.accentSoft;
                    } else if (ev?.tone === 'good' && !ev.locked) {
                      cellBorder = colors.success;
                      cellBg = colors.successSoft;
                    } else if (ev?.tone === 'bad') {
                      cellBorder = colors.danger;
                      cellBg = colors.dangerSoft;
                    } else if (isConflict) {
                      cellBorder = colors.danger;
                    }

                    return (
                      <Pressable
                        key={pos}
                        accessibilityRole="button"
                        accessibilityLabel={`${st.name}，第${gi + 1}${unitLabel}`}
                        onPress={() => {
                          triggerLightHaptic();
                          if (pendingUnseatedIdx !== null) {
                            void assignStudentToSlot(pendingUnseatedIdx, gi, pos);
                            return;
                          }
                          if (!selected) {
                            // Non-blocking: highlight green/red boxes + peek bottom dock!
                            setSelected({ gi, pos });
                            setPreviewSwap(null);
                            return;
                          }
                          if (isSel) {
                            setSelected(null);
                            setPreviewSwap(null);
                            return;
                          }
                          const swapEval =
                            ev ??
                            evaluateSeatingSwap(state, selected, { gi, pos }, liveEval, {
                              exposeSlots: showSlots,
                            });
                          if (swapEval) setPreviewSwap(swapEval);
                        }}
                        style={[
                          styles.seatCell,
                          {
                            width: cellWidth,
                            borderColor: cellBorder,
                            borderWidth: isSel || isPreviewDst ? 2 : ev && ev.tone !== 'neutral' ? 1.5 : 1,
                            backgroundColor: cellBg,
                            paddingHorizontal: compactFit && activeCols >= 4 ? 2 : 6,
                            paddingVertical: compactFit && activeCols >= 4 ? 5 : 7,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            typography.caption1,
                            {
                              color: isSel || isPreviewDst ? colors.accent : colors.text,
                              fontWeight: '600',
                              fontSize: compactFit && activeCols >= 4 ? 10 : 12.5,
                            },
                          ]}>
                          {isLocked ? '🔒' : ''}
                          {st.name}
                        </Text>
                        {ev && !isSel ? (
                          <Text
                            style={{
                              fontSize: compactFit && activeCols >= 4 ? 8.5 : 10,
                              fontWeight: '600',
                              color:
                                ev.tone === 'good'
                                  ? colors.success
                                  : ev.tone === 'bad'
                                    ? colors.danger
                                    : colors.textDim,
                            }}>
                            {ev.deltaBalance > 0
                              ? `+${ev.deltaBalance}`
                              : ev.deltaBalance === 0
                                ? '持平'
                                : `${ev.deltaBalance}`}
                          </Text>
                        ) : showSlots && st.slot ? (
                          <Text style={{ fontSize: 10, color: colors.textDim }}>
                            {st.slot}号{st.rank ? `·#${st.rank}` : ''}
                          </Text>
                        ) : st.frontPriority ? (
                          <Text style={{ fontSize: 10, color: colors.warning }}>前排</Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
          {!useHorizontalScroll && rowIndices.length < activeCols
            ? Array.from({ length: activeCols - rowIndices.length }).map((_, k) => (
                <View key={`pad-${k}`} style={{ flex: 1 }} />
              ))
            : null}
        </View>
      ))}
    </View>
  );

  return (
    <View style={{ gap: spacing.sm, paddingBottom: selected ? 136 : 16 }}>
      {/* Source & confirmation strip for imported / unconfirmed seating */}
      {showConfirmBanner ? (
        <View
          style={[
            styles.stripCard,
            {
              backgroundColor: colors.warningSoft,
              borderColor: colors.warning,
              borderRadius: radius.md,
              flexWrap: 'wrap',
              gap: 8,
            },
          ]}>
          <Text style={[typography.caption1, { color: colors.text, flex: 1, minWidth: 160 }]}>
            当前座位来自{sourceLabel}
            {dateHint} · 尚未确认
          </Text>
          <View style={styles.inlineRow}>
            <Pressable
              disabled={busy}
              onPress={() => void handleConfirmExisting()}
              style={[styles.inlineBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}>
              <Text style={[typography.caption2, { color: '#FFFFFF', fontWeight: '600' }]}>确认采用</Text>
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={openLayoutEditor}
              style={[styles.inlineBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[typography.caption2, { color: colors.text }]}>重新设置</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Metrics & Controls */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, flexWrap: 'wrap', gap: 6 },
        ]}>
        <View style={{ flex: 1, minWidth: 150, gap: 2 }}>
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            平衡度 {liveEval.balanceScore} · 冲突 {liveEval.avoidViolations.length} · {activeCols}列
          </Text>
          <Text style={[typography.caption2, { color: colors.textMuted }]}>
            点选学生直接看绿/红框换座建议，底部可上拉详情
          </Text>
        </View>
        <View style={styles.inlineRow}>
          <Pressable
            disabled={busy || graphOptBusy}
            onPress={() => void handlePreviewGraphSeating()}
            style={[
              styles.inlineBtn,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.accent,
                opacity: busy || graphOptBusy ? 0.55 : 1,
              },
            ]}>
            <SymbolIcon name="sparkles" size={12} color={colors.accent} />
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
              {graphOptBusy ? '计算中…' : '图谱智能换座'}
            </Text>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={openLayoutEditor}
            style={[
              styles.inlineBtn,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
            ]}>
            <SymbolIcon name="slider.horizontal.3" size={12} color={colors.text} />
            <Text style={[typography.caption2, { color: colors.text }]}>布局设置</Text>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={() => void flipPodium()}
            style={[
              styles.inlineBtn,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border },
            ]}>
            <SymbolIcon name="arrow.up.arrow.down" size={12} color={colors.text} />
            <Text style={[typography.caption2, { color: colors.text }]}>
              讲台在{podiumPos === 'top' ? '上' : '下'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={exportingPdf || groups.length === 0}
            onPress={() => void handleExportSeatingPdf()}
            style={[
              styles.inlineBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                opacity: exportingPdf || groups.length === 0 ? 0.55 : 1,
              },
            ]}>
            <SymbolIcon name="printer" size={12} color={colors.text} />
            <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
              {exportingPdf ? '生成中…' : '打印座位表'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* M95 Graph-Driven Smart Seating Preview Panel */}
      {graphOptPreview ? (
        <Card variant="elevated" padding="sm">
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <SymbolIcon name="sparkles" size={14} color={colors.accent} />
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                  融合图谱智能换座方案预览
                </Text>
              </View>
              <Pressable onPress={() => setGraphOptPreview(null)} hitSlop={8}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>关闭</Text>
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Pill
                label={`学情方差 ${graphOptPreview.before_metrics.academic_sd} → ${graphOptPreview.after_metrics.academic_sd}`}
                tone="accent"
              />
              <Pill
                label={`冲突 ${graphOptPreview.before_metrics.avoid_violations} → ${graphOptPreview.after_metrics.avoid_violations}`}
                tone="neutral"
              />
              <Pill
                label={`互助同组 ${graphOptPreview.before_metrics.buddy_together} → ${graphOptPreview.after_metrics.buddy_together}`}
                tone="neutral"
              />
              {graphOptPreview.locked_preserved > 0 ? (
                <Pill label={`锁定 ${graphOptPreview.locked_preserved} 人保持不动`} tone="neutral" />
              ) : null}
            </View>
            {graphOptPreview.swaps.length === 0 ? (
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                当前座位表已充分避开冲突并兼顾前排与学情均衡，暂无需调换。
              </Text>
            ) : (
              <View style={{ gap: 5 }}>
                {graphOptPreview.swaps.map((sw, idx) => (
                  <View
                    key={`${sw.student_a}-${sw.student_b}-${idx}`}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 6,
                      borderRadius: radius.sm,
                      backgroundColor: colors.surfaceSoft,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.separator,
                      gap: 2,
                    }}>
                    <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                      {sw.student_a}（{sw.group_a_label}）↔ {sw.student_b}（{sw.group_b_label}）
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>{sw.reason}</Text>
                  </View>
                ))}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <Button
                    title="取消"
                    variant="secondary"
                    size="sm"
                    onPress={() => setGraphOptPreview(null)}
                  />
                  <View style={{ flex: 1 }}>
                    <Button
                      title={graphOptBusy ? '正在应用…' : `确认应用这 ${graphOptPreview.swaps.length} 组换座`}
                      icon="checkmark.circle.fill"
                      size="sm"
                      fullWidth
                      disabled={graphOptBusy}
                      onPress={() => void handleApplyGraphSeating()}
                    />
                  </View>
                </View>
              </View>
            )}
          </View>
        </Card>
      ) : null}

      {/* Privacy toggle + fit toggle */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          显示分层与名次（投屏建议关闭）
        </Text>
        {activeCols >= 3 ? (
          <Pressable
            onPress={() => {
              triggerSelectionHaptic();
              setCompactFit((v) => !v);
            }}
            style={[
              styles.inlineBtn,
              { backgroundColor: colors.surfaceSoft, borderColor: colors.border, marginRight: 6 },
            ]}>
            <Text style={[typography.caption2, { color: colors.text }]}>
              {compactFit ? '横向放大' : '全览适应'}
            </Text>
          </Pressable>
        ) : null}
        <Switch
          value={showSlots}
          onValueChange={(v) => {
            triggerSelectionHaptic();
            setShowSlots(v);
          }}
          trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
        />
      </View>

      {/* Unassigned students pool (after clear or unseat) */}
      {unassignedIndices.length > 0 ? (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, gap: 6 },
          ]}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            待入座（{unassignedIndices.length} 人）· 点学生再点空座入座
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {unassignedIndices.map((si) => {
              const st = students[si];
              if (!st) return null;
              const picked = pendingUnseatedIdx === si;
              return (
                <Pressable
                  key={si}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelected(null);
                    setPreviewSwap(null);
                    setPendingUnseatedIdx(picked ? null : si);
                  }}
                  style={[
                    styles.chipBtn,
                    {
                      backgroundColor: picked ? colors.accent : colors.surfaceSoft,
                      borderColor: picked ? colors.accent : colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: picked ? '#FFFFFF' : colors.text, fontWeight: picked ? '600' : '400' },
                    ]}>
                    {st.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {podiumPos === 'top' ? podiumBar : null}

      {useHorizontalScroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ paddingBottom: 4 }}>
          {gridContent}
        </ScrollView>
      ) : (
        gridContent
      )}

      {podiumPos === 'bottom' ? podiumBar : null}

      {/* Layout Settings Sheet */}
      <Sheet
        visible={layoutSheetOpen}
        title="教室座位布局设置"
        onClose={() => setLayoutSheetOpen(false)}>
        <View style={{ gap: 16 }}>
          {renderLayoutControls()}
          <View style={{ gap: 8 }}>
            <Button
              title={busy ? '处理中…' : '保留原序迁移（不丢学生）'}
              variant="primary"
              disabled={busy}
              onPress={() => void applyLayout('preserve')}
              fullWidth
            />
            <Button
              title="按规则均衡重排"
              variant="secondary"
              disabled={busy}
              onPress={() => void applyLayout('balanced')}
              fullWidth
            />
            <Button
              title="清空座位手动排"
              variant="secondary"
              disabled={busy}
              onPress={() => void applyLayout('clear')}
              fullWidth
            />
          </View>
        </View>
      </Sheet>
    </View>
  );
}

// ===========================================================================
// 4. COMMENTS STUDIO VIEW (P1) — Evidence + Live Redline/Cross-Name/Jaccard Lint
// ===========================================================================

interface CommentsViewProps {
  workspaceId: string;
  record?: ClassroomStudioRecord<CommentsStudioState>;
  onUpdated: (next: ClassroomStudioRecord<CommentsStudioState>) => void;
  onConflictRefresh: () => void;
}

export function CommentsStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
}: CommentsViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved'>('all');
  const [richFilter, setRichFilter] = useState<'all' | '充足' | '适中' | '偏少'>('all');
  const [search, setSearch] = useState('');
  const [editingName, setEditingName] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [showEvidence, setShowEvidence] = useState(true);
  const [tone, setTone] = useState<'warm' | 'strict'>('warm');
  const [lengthMode, setLengthMode] = useState<'short' | 'standard'>('standard');
  const [aiBusyName, setAiBusyName] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const batchCancelRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [syncingGraph, setSyncingGraph] = useState(false);
  const [auditingAll, setAuditingAll] = useState(false);
  const [auditReport, setAuditReport] = useState<ClassCommentsAuditReport | null>(null);
  const [auditRevision, setAuditRevision] = useState<string | null>(null);

  const state = record?.state_json;
  const students = useMemo(() => state?.students ?? [], [state?.students]);

  const approvedCount = useMemo(() => students.filter((s) => s.approved).length, [students]);
  const draftedCount = useMemo(
    () => students.filter((s) => String(s.comment || '').trim().length > 0).length,
    [students],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter === 'approved' && !s.approved) return false;
      if (statusFilter === 'pending' && s.approved) return false;
      if (richFilter !== 'all' && s.richness !== richFilter) return false;
      if (q && !s.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [students, statusFilter, richFilter, search]);

  const pagedComments = usePaginatedList(filtered, {
    initialSize: 12,
    pageSize: 12,
    resetKey: `${record?.class_name ?? ''}-${statusFilter}-${richFilter}-${search}`,
  });

  const editingStudent: CommentStudent | null = useMemo(
    () => (editingName ? students.find((s) => s.name === editingName) ?? null : null),
    [students, editingName],
  );

  const liveLint = useMemo(() => {
    if (!editingStudent) return null;
    return lintStudentComment(students, editingStudent.name, draftText);
  }, [students, editingStudent, draftText]);

  if (!record || !state) {
    return (
      <EmptyState
        icon="doc.text"
        title="暂无评语审校素材"
        message="请先同步本班评语素材或从名册初始化。"
      />
    );
  }

  const copyComment = async (name: string, text: string) => {
    const clean = String(text || '').trim();
    if (!clean) {
      showToast('评语为空，无法复制', 'info');
      return;
    }
    await Clipboard.setStringAsync(clean);
    triggerSuccessHaptic();
    showToast(`已复制 ${name} 的评语`, 'success');
  };

  const handleSave = async (approve: boolean) => {
    if (!editingStudent || busy) return;
    setBusy(true);
    try {
      const res = await saveClassroomComment(workspaceId, {
        className: record.class_name,
        studentName: editingStudent.name,
        comment: draftText,
        approved: approve,
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerSuccessHaptic();
      showToast(approve ? '已保存并定稿' : '草稿已保存', 'success');
      if (approve) setEditingName(null);
    } catch (err) {
      triggerErrorHaptic();
      if (err instanceof StudioApiError && err.code === 'revision_conflict') {
        showToast('云端有新改动，已自动刷新', 'info');
        onConflictRefresh();
      } else {
        showToast(err instanceof Error ? err.message : '保存失败', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const runExportCommentsPdf = async (onlyApproved: boolean) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const built = buildCommentsClassPrintHtml({
        className: record.class_name,
        onlyApproved,
        students: students.map((s) => ({
          name: s.name,
          comment: String(s.comment || ''),
          approved: Boolean(s.approved),
          richness: s.richness,
        })),
      });
      if (built.includedCount === 0) {
        showToast('没有符合条件的可导出评语', 'info');
        return;
      }
      await exportHtmlPdfAndShare({
        html: built.html,
        dialogTitle: `${record.class_name} 期末评语汇总（${built.includedCount}人）`,
      });
      triggerSuccessHaptic();
      showToast(`已生成 ${built.includedCount} 人期末评语 A4 PDF`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSyncGraphEvidence = async () => {
    if (syncingGraph || busy) return;
    setSyncingGraph(true);
    try {
      const res = await syncCommentsFromGraphApi(workspaceId, record.class_name);
      if (res.studio) {
        onUpdated(res.studio as ClassroomStudioRecord<CommentsStudioState>);
      }
      triggerSuccessHaptic();
      showToast(
        res.added_bullets > 0
          ? `已为 ${res.enriched_students} 名同学灌入 ${res.added_bullets} 条融合图谱证据`
          : '全班融合图谱证据已是最新',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '灌入图谱素材失败', 'error');
    } finally {
      setSyncingGraph(false);
    }
  };

  const currentAuditKey = `${record.studio_id}:${record.revision}`;
  const visibleAuditReport =
    auditReport && auditRevision === currentAuditKey ? auditReport : null;

  const handleAuditAllClass = async () => {
    if (auditingAll) return;
    setAuditingAll(true);
    try {
      const res = await auditClassCommentsApi(workspaceId, { className: record.class_name });
      setAuditReport(res.audit);
      setAuditRevision(currentAuditKey);
      triggerSuccessHaptic();
      showToast(
        res.audit.hard_error_count === 0 && res.audit.duplicate_pairs.length === 0
          ? `全班质检通过（通过率 ${res.audit.pass_rate_pct}%）`
          : `检出硬错 ${res.audit.hard_error_count} 处 · 雷同对 ${res.audit.duplicate_pairs.length} 组`,
        res.audit.hard_error_count > 0 ? 'warning' : 'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '全班质检失败', 'error');
    } finally {
      setAuditingAll(false);
    }
  };

  const handleCopyAcademicCsv = async () => {
    if (auditingAll) return;
    setAuditingAll(true);
    try {
      // M97 (P1-5): Always fetch fresh server CSV so edits made after an earlier audit are never stale.
      const res = await auditClassCommentsApi(workspaceId, { className: record.class_name });
      setAuditReport(res.audit);
      setAuditRevision(currentAuditKey);
      await Clipboard.setStringAsync(res.csv_text);
      triggerSuccessHaptic();
      showToast('已复制最新教务系统 CSV，可直接粘贴进表格', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出教务 CSV 失败', 'error');
    } finally {
      setAuditingAll(false);
    }
  };

  const handleShareAcademicCsvFile = async () => {
    if (auditingAll) return;
    setAuditingAll(true);
    try {
      const res = await auditClassCommentsApi(workspaceId, { className: record.class_name });
      setAuditReport(res.audit);
      setAuditRevision(currentAuditKey);
      await exportUtf8BomCsvAndShare({
        fileName: `${record.class_name}_期末评语_${new Date().toISOString().slice(0, 10)}.csv`,
        csvText: res.csv_text,
        dialogTitle: `${record.class_name} 教务评语 CSV（UTF-8 BOM）`,
      });
      triggerSuccessHaptic();
      showToast('已生成带 UTF-8 BOM 的 .csv 文件，Excel 打开无乱码', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '分享 CSV 文件失败', 'error');
    } finally {
      setAuditingAll(false);
    }
  };

  const jumpToStudentEditor = (studentName: string) => {
    const found = students.find((s) => s.name === studentName);
    if (!found) return;
    triggerSelectionHaptic();
    setEditingName(found.name);
    setDraftText(String(found.comment || ''));
  };

  const handleExportPdfTrigger = () => {
    if (draftedCount === 0) {
      showToast('暂无可导出的评语，请先生成或填写评语', 'info');
      return;
    }
    triggerLightHaptic();
    if (approvedCount > 0 && approvedCount < draftedCount) {
      Alert.alert(
        '导出全班评语 PDF',
        `当前已定稿 ${approvedCount} 人，已起草共 ${draftedCount} 人，请选择导出范围：`,
        [
          { text: '取消', style: 'cancel' },
          { text: `仅导出已定稿（${approvedCount}人）`, onPress: () => void runExportCommentsPdf(true) },
          { text: `导出全部已起草（${draftedCount}人）`, onPress: () => void runExportCommentsPdf(false) },
        ],
      );
    } else {
      void runExportCommentsPdf(false);
    }
  };

  const handleAiGenerateOne = async (studentName: string, rephrase = false) => {
    if (aiBusyName || batchProgress || busy) return;
    const target = students.find((s) => s.name === studentName);
    if (target?.approved) {
      Alert.alert(
        '该生评语已定稿',
        '重新生成会替换当前文本并将状态改为待定稿，确认继续吗？',
        [
          { text: '取消', style: 'cancel' },
          { text: '重新生成', onPress: () => void runAiOne(studentName, rephrase, true) },
        ],
      );
      return;
    }
    await runAiOne(studentName, rephrase, false);
  };

  const runAiOne = async (studentName: string, rephrase: boolean, force: boolean) => {
    setAiBusyName(studentName);
    try {
      const res = await generateClassroomCommentsAi(workspaceId, {
        className: record.class_name,
        studentName,
        tone,
        length: lengthMode,
        force,
        extraHint: rephrase ? '请换一种开头和句式重新表达，避免与上一稿重复' : undefined,
      });
      onUpdated(res.studio);
      const hit = res.generated.find((g) => g.name === studentName);
      if (hit) {
        setDraftText(hit.comment);
        triggerSuccessHaptic();
        showToast(
          hit.low_evidence ? '已生成草稿（该生证据偏少，请核对补充）' : '已生成 AI 评语草稿',
          hit.low_evidence ? 'info' : 'success',
        );
      } else {
        showToast('未返回新评语，请重试', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : 'AI 生成评语失败', 'error');
    } finally {
      setAiBusyName(null);
    }
  };

  const runBatchAi = async (targetNames: string[]) => {
    if (targetNames.length === 0 || batchProgress || aiBusyName) return;
    batchCancelRef.current = false;
    setBatchProgress({ done: 0, total: targetNames.length });
    let generatedTotal = 0;
    try {
      const chunkSize = 5;
      for (let i = 0; i < targetNames.length; i += chunkSize) {
        if (batchCancelRef.current) break;
        const slice = targetNames.slice(i, i + chunkSize);
        const res = await generateClassroomCommentsAi(workspaceId, {
          className: record.class_name,
          studentNames: slice,
          tone,
          length: lengthMode,
          force: false,
        });
        onUpdated(res.studio);
        generatedTotal += res.generated.length;
        setBatchProgress({ done: Math.min(i + slice.length, targetNames.length), total: targetNames.length });
      }
      triggerSuccessHaptic();
      showToast(
        batchCancelRef.current
          ? `已停止，本次生成 ${generatedTotal} 条草稿`
          : `已生成 ${generatedTotal} 条评语草稿（已定稿自动跳过）`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(
        `已生成 ${generatedTotal} 条，后续失败：${err instanceof Error ? err.message : '请重试'}`,
        'error',
      );
    } finally {
      setBatchProgress(null);
    }
  };

  const handleBatchAiTrigger = () => {
    const emptyPending = students
      .filter((s) => !s.approved && String(s.comment || '').trim().length === 0)
      .map((s) => s.name);
    const allPending = students.filter((s) => !s.approved).map((s) => s.name);
    if (allPending.length === 0) {
      showToast('全班评语均已定稿', 'info');
      return;
    }
    if (emptyPending.length > 0) {
      Alert.alert(
        '批量 AI 写评语',
        `将分批生成（每批 5 人），绝不覆盖已定稿评语。当前 ${emptyPending.length} 人空白，共 ${allPending.length} 人未定稿。`,
        [
          { text: '取消', style: 'cancel' },
          { text: `仅生成空白（${emptyPending.length}人）`, onPress: () => void runBatchAi(emptyPending) },
          ...(allPending.length > emptyPending.length
            ? [{ text: `全部待定稿（${allPending.length}人）`, onPress: () => void runBatchAi(allPending) }]
            : []),
        ],
      );
    } else {
      Alert.alert(
        '重生成未定稿评语？',
        `当前所有未定稿学生（${allPending.length} 人）已有草稿，是否重新生成？已定稿评语不会被覆盖。`,
        [
          { text: '取消', style: 'cancel' },
          { text: `重生成 ${allPending.length} 人`, onPress: () => void runBatchAi(allPending) },
        ],
      );
    }
  };

  const evGroups = editingStudent?.evidence
    ? ([
        ['特征', editingStudent.evidence.traits],
        ['事件', editingStudent.evidence.events],
        ['变化', editingStudent.evidence.trajectory],
        ['错因', editingStudent.evidence.errorPatterns],
        ['洞察', editingStudent.evidence.insights],
        ['家校', editingStudent.evidence.parentNotes],
      ] as [string, string[] | undefined][]).filter(([, list]) => Array.isArray(list) && list.length > 0)
    : [];

  return (
    <View style={{ gap: spacing.sm }}>
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, flexWrap: 'wrap', gap: 8 },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1, minWidth: 160 }]}>
          已定稿 {approvedCount}/{students.length} · 已起草 {draftedCount} · 仅草稿，不外发
        </Text>
        {batchProgress ? (
          <Pressable
            onPress={() => {
              batchCancelRef.current = true;
            }}
            style={[styles.inlineBtn, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <ActivityIndicator size="small" color={colors.danger} />
            <Text style={[typography.caption2, { color: colors.danger, fontWeight: '600' }]}>
              {batchProgress.done}/{batchProgress.total} · 停止
            </Text>
          </Pressable>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable
              disabled={exportingPdf || draftedCount === 0}
              onPress={handleExportPdfTrigger}
              style={[
                styles.inlineBtn,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  opacity: draftedCount === 0 ? 0.5 : 1,
                },
              ]}>
              {exportingPdf ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <SymbolIcon name="doc.richtext" size={12} color={colors.text} />
              )}
              <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                导出 PDF
              </Text>
            </Pressable>
            <Pressable
              disabled={busy || Boolean(aiBusyName)}
              onPress={handleBatchAiTrigger}
              style={[styles.inlineBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }]}>
              <SymbolIcon name="sparkles" size={12} color={colors.accent} />
              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                批量 AI 生成
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* M96 (#7): Graph evidence enrichment + class-wide anti-error audit + academic CSV */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        <Pressable
          disabled={syncingGraph || busy}
          onPress={() => void handleSyncGraphEvidence()}
          style={[
            styles.inlineBtn,
            { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
          ]}>
          {syncingGraph ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SymbolIcon name="link" size={12} color={colors.accent} />
          )}
          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
            灌入融合图谱素材
          </Text>
        </Pressable>
        <Pressable
          disabled={auditingAll || draftedCount === 0}
          onPress={() => void handleAuditAllClass()}
          style={[
            styles.inlineBtn,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              opacity: draftedCount === 0 ? 0.5 : 1,
            },
          ]}>
          {auditingAll ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SymbolIcon name="checkmark.shield" size={12} color={colors.text} />
          )}
          <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
            全班防雷质检
          </Text>
        </Pressable>
        <Pressable
          disabled={auditingAll || draftedCount === 0}
          onPress={() => void handleCopyAcademicCsv()}
          style={[
            styles.inlineBtn,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              opacity: draftedCount === 0 ? 0.5 : 1,
            },
          ]}>
          <SymbolIcon name="doc.on.clipboard" size={12} color={colors.text} />
          <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
            复制教务 CSV
          </Text>
        </Pressable>
        <Pressable
          disabled={auditingAll || draftedCount === 0}
          onPress={() => void handleShareAcademicCsvFile()}
          style={[
            styles.inlineBtn,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              opacity: draftedCount === 0 ? 0.5 : 1,
            },
          ]}>
          <SymbolIcon name="square.and.arrow.up" size={12} color={colors.text} />
          <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
            分享 .csv 文件
          </Text>
        </Pressable>
      </ScrollView>

      {visibleAuditReport ? (
        <Card padding="md">
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                全班防雷质检 · 通过率 {visibleAuditReport.pass_rate_pct}%
              </Text>
              <Pressable onPress={() => setAuditReport(null)} hitSlop={8}>
                <SymbolIcon name="xmark" size={13} color={colors.textMuted} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Pill label={`已起草 ${visibleAuditReport.drafted_count}/${visibleAuditReport.total_students}`} tone="neutral" />
              <Pill
                label={`硬错 ${visibleAuditReport.hard_error_count}`}
                tone={visibleAuditReport.hard_error_count > 0 ? 'danger' : 'success'}
              />
              <Pill
                label={`雷同对 ${visibleAuditReport.duplicate_pairs.length}`}
                tone={visibleAuditReport.duplicate_pairs.length > 0 ? 'warning' : 'success'}
              />
              {visibleAuditReport.cliche_warning_count > 0 ? (
                <Pill label={`套话提醒 ${visibleAuditReport.cliche_warning_count}`} tone="warning" />
              ) : null}
            </View>

            {visibleAuditReport.hard_error_students.length > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={[typography.caption2, { color: colors.danger, fontWeight: '700' }]}>
                  需立刻修正（错名串档 / 红线词 / 字数超限）：
                </Text>
                {visibleAuditReport.hard_error_students.slice(0, 8).map((item) => (
                  <Pressable
                    key={item.name}
                    onPress={() => jumpToStudentEditor(item.name)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 5,
                      paddingHorizontal: 8,
                      borderRadius: 8,
                      backgroundColor: colors.dangerSoft,
                    }}>
                    <Text style={[typography.caption2, { color: colors.danger, flex: 1 }]} numberOfLines={2}>
                      {item.name}：{item.errors.join('；')}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.danger, fontWeight: '700', marginLeft: 6 }]}>
                      去改 →
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {visibleAuditReport.duplicate_pairs.length > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={[typography.caption2, { color: colors.warning, fontWeight: '700' }]}>
                  两两查重偏高（建议调整句式）：
                </Text>
                {visibleAuditReport.duplicate_pairs.slice(0, 6).map((pair) => (
                  <Pressable
                    key={`${pair.student_a}-${pair.student_b}`}
                    onPress={() => jumpToStudentEditor(pair.student_a)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 4,
                      paddingHorizontal: 8,
                      borderRadius: 8,
                      backgroundColor: colors.surfaceSoft,
                    }}>
                    <Text style={[typography.caption2, { color: colors.text }]}>
                      {pair.student_a} ↔ {pair.student_b}（相似度 {pair.similarity_pct}%）
                    </Text>
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                      点改 {pair.student_a}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {visibleAuditReport.hard_error_students.length === 0 && visibleAuditReport.duplicate_pairs.length === 0 ? (
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                未检出串档写错姓名、红线词或高雷同评语，可直接点上方「分享 .csv 文件」或「导出 PDF」。
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* Tone & Length selectors for AI comments */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {(
          [
            { id: 'warm', label: '语气：温暖平实' },
            { id: 'strict', label: '语气：严谨鼓励' },
          ] as const
        ).map((t) => {
          const on = tone === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => {
                triggerSelectionHaptic();
                setTone(t.id);
              }}
              style={[
                styles.chipBtn,
                {
                  backgroundColor: on ? colors.accentSoft : colors.surface,
                  borderColor: on ? colors.accentBorder : colors.border,
                },
              ]}>
              <Text style={[typography.caption2, { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '600' : '400' }]}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
        {(
          [
            { id: 'short', label: '简短 ~95字' },
            { id: 'standard', label: '标准 ~140字' },
          ] as const
        ).map((l) => {
          const on = lengthMode === l.id;
          return (
            <Pressable
              key={l.id}
              onPress={() => {
                triggerSelectionHaptic();
                setLengthMode(l.id);
              }}
              style={[
                styles.chipBtn,
                {
                  backgroundColor: on ? colors.surfaceSoft : colors.surface,
                  borderColor: on ? colors.borderStrong : colors.border,
                },
              ]}>
              <Text style={[typography.caption2, { color: on ? colors.text : colors.textMuted, fontWeight: on ? '600' : '400' }]}>
                {l.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <SearchField value={search} onChangeText={setSearch} placeholder="搜学生姓名" />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}>
        {(
          [
            { id: 'all', label: '全部状态' },
            { id: 'pending', label: '待定稿' },
            { id: 'approved', label: '已定稿' },
          ] as const
        ).map((it) => {
          const on = statusFilter === it.id;
          return (
            <Pressable
              key={it.id}
              onPress={() => {
                triggerSelectionHaptic();
                setStatusFilter(it.id);
              }}
              style={[
                styles.chipBtn,
                {
                  backgroundColor: on ? colors.actionBg : colors.surface,
                  borderColor: on ? colors.actionBg : colors.border,
                },
              ]}>
              <Text
                style={[
                  typography.caption2,
                  { color: on ? colors.actionContrast : colors.textMuted, fontWeight: on ? '600' : '400' },
                ]}>
                {it.label}
              </Text>
            </Pressable>
          );
        })}
        {(['all', '充足', '适中', '偏少'] as const).map((r) => {
          const on = richFilter === r;
          return (
            <Pressable
              key={r}
              onPress={() => {
                triggerSelectionHaptic();
                setRichFilter(r);
              }}
              style={[
                styles.chipBtn,
                {
                  backgroundColor: on ? colors.accentSoft : colors.surface,
                  borderColor: on ? colors.accentBorder : colors.border,
                },
              ]}>
              <Text
                style={[
                  typography.caption2,
                  { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '600' : '400' },
                ]}>
                {r === 'all' ? '全部素材' : `素材${r}`}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderRadius: radius.md,
            paddingVertical: 4,
          },
        ]}>
        {filtered.length === 0 ? (
          <Text style={[typography.caption1, { color: colors.textMuted, padding: 16, textAlign: 'center' }]}>
            没有符合条件的学生
          </Text>
        ) : (
          <>
            {pagedComments.visibleItems.map((st, idx) => {
              const len = String(st.comment || '').replace(/\s+/g, '').length;
              const richTone =
                st.richness === '充足' ? 'success' : st.richness === '适中' ? 'neutral' : 'warning';
              return (
                <Pressable
                  key={st.name}
                  onPress={() => {
                    triggerLightHaptic();
                    setEditingName(st.name);
                    setDraftText(st.comment || '');
                  }}
                  style={[
                    styles.memberRow,
                    {
                      paddingVertical: 10,
                      borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                    },
                  ]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.inlineRow}>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                        {st.name}
                      </Text>
                      {st.richness ? <Pill label={st.richness} tone={richTone} /> : null}
                      {st.lowEvidence ? <Pill label="证据偏少" tone="warning" /> : null}
                      {st.approved ? <Pill label="已定稿" tone="success" /> : null}
                    </View>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {len > 0 ? st.comment : '待撰写评语'}
                    </Text>
                  </View>
                  {len > 0 ? (
                    <Pressable
                      accessibilityLabel={`复制 ${st.name} 评语`}
                      hitSlop={8}
                      onPress={() => void copyComment(st.name, st.comment)}
                      style={[
                        styles.deltaPillSm,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          paddingHorizontal: 8,
                          marginLeft: 8,
                        },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.text }]}>复制</Text>
                    </Pressable>
                  ) : (
                    <SymbolIcon name="chevron.right" size={12} color={colors.textDim} />
                  )}
                </Pressable>
              );
            })}
            <View style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
              <ListFoldFooter
                totalCount={pagedComments.totalCount}
                visibleCount={pagedComments.visibleCount}
                initialSize={pagedComments.initialSize}
                nextStep={pagedComments.nextStep}
                hasMore={pagedComments.hasMore}
                canCollapse={pagedComments.canCollapse}
                currentPage={pagedComments.currentPage}
                totalPages={pagedComments.totalPages}
                unitLabel="人"
                onLoadMore={pagedComments.nextPage}
                onCollapse={pagedComments.prevPage}
                onPageChange={pagedComments.goToPage}
              />
            </View>
          </>
        )}
      </View>

      {/* Comment editor & live lint Sheet */}
      <Sheet
        visible={Boolean(editingStudent)}
        title={editingStudent ? `${editingStudent.name} · 评语审校` : '评语审校'}
        trailingLabel="复制"
        onTrailingPress={() => {
          if (editingStudent) void copyComment(editingStudent.name, draftText);
        }}
        onClose={() => setEditingName(null)}>
        {editingStudent && liveLint ? (
          <View style={{ gap: 12 }}>
            {editingStudent.richness === '偏少' ? (
              <View
                style={[
                  styles.banner,
                  { backgroundColor: colors.warningSoft, borderColor: colors.warning, borderRadius: 8 },
                ]}>
                <Text style={[typography.caption1, { color: colors.warning }]}>
                  当前素材偏少，建议先补 1–2 个具体观察点或写克制短评，避免虚构事例。
                </Text>
              </View>
            ) : null}

            {/* Evidence drawer */}
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: 10, gap: 6 },
              ]}>
              <Pressable
                style={styles.cardRow}
                onPress={() => setShowEvidence((v) => !v)}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  原始成长证据（素材{editingStudent.richness || '待补'}）
                </Text>
                <SymbolIcon
                  name={showEvidence ? 'chevron.up' : 'chevron.down'}
                  size={12}
                  color={colors.textMuted}
                />
              </Pressable>
              {showEvidence ? (
                evGroups.length === 0 ? (
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    暂无记录条目。
                  </Text>
                ) : (
                  evGroups.map(([label, list]) => (
                    <View key={label} style={{ gap: 2 }}>
                      <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                        {label}
                      </Text>
                      {(list || []).slice(0, 4).map((line, i) => (
                        <Text key={i} style={[typography.caption2, { color: colors.text }]}>
                          · {line}
                        </Text>
                      ))}
                    </View>
                  ))
                )
              ) : null}
            </View>

            {/* Draft editor */}
            <View style={{ gap: 6 }}>
              <View style={styles.cardRow}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  评语正文（{liveLint.length} 字）
                </Text>
                <Pressable
                  disabled={busy || Boolean(aiBusyName) || Boolean(batchProgress)}
                  onPress={() =>
                    void handleAiGenerateOne(editingStudent.name, draftText.trim().length > 0)
                  }
                  style={[
                    styles.inlineBtn,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.accentBorder,
                      opacity: busy || Boolean(aiBusyName) || Boolean(batchProgress) ? 0.5 : 1,
                    },
                  ]}>
                  {aiBusyName === editingStudent.name ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <SymbolIcon name="sparkles" size={12} color={colors.accent} />
                  )}
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                    {aiBusyName === editingStudent.name
                      ? '生成中…'
                      : draftText.trim().length > 0
                        ? '换种句式'
                        : 'AI 写评语'}
                  </Text>
                </Pressable>
              </View>
              <TextInput
                value={draftText}
                onChangeText={setDraftText}
                multiline
                placeholder="具体观察事实 + 阶段变化 + 1 条可执行建议"
                placeholderTextColor={colors.textDim}
                style={[
                  styles.textBox,
                  {
                    color: colors.text,
                    backgroundColor: colors.surface,
                    borderColor: liveLint.errors.length > 0 ? colors.danger : colors.border,
                    minHeight: 132,
                  },
                ]}
              />
            </View>

            {/* Live lint feedback */}
            {liveLint.errors.length > 0 ? (
              <View style={{ gap: 4 }}>
                {liveLint.errors.map((e, i) => (
                  <Text key={i} style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                    必改：{e}
                  </Text>
                ))}
              </View>
            ) : null}
            {liveLint.warnings.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {liveLint.warnings.map((w, i) => (
                  <Pill key={i} label={w} tone="warning" />
                ))}
              </View>
            ) : liveLint.length > 0 && liveLint.errors.length === 0 ? (
              <Pill label="已通过错名、标签词与查重校验" tone="success" />
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="保存草稿"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void handleSave(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={editingStudent.approved ? '更新定稿' : '保存并定稿'}
                  variant="primary"
                  disabled={busy || liveLint.errors.length > 0 || liveLint.length === 0}
                  onPress={() => void handleSave(true)}
                />
              </View>
            </View>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

// ===========================================================================
// 5. PARENT MEETING VIEW (P2) — Strictly Zero-Name + Teleprompter Mode
// ===========================================================================

interface MeetingViewProps {
  record?: ClassroomStudioRecord<ParentMeetingState>;
}

export function ParentMeetingView({ record }: MeetingViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const [teleprompter, setTeleprompter] = useState(false);
  const [fontSize, setFontSize] = useState(21);
  const [sectionIdx, setSectionIdx] = useState(0);

  const data = record?.state_json;
  const staleness = useMemo(
    () =>
      record?.staleness ??
      getMeetingSnapshotStaleness(data?.snapshotAsOf ?? record?.snapshot_as_of),
    [record, data?.snapshotAsOf],
  );
  const sections = useMemo(
    () => (data ? buildMeetingTeleprompterSections(data) : []),
    [data],
  );

  if (!record || !data) {
    return (
      <EmptyState
        icon="person.3"
        title="暂无家长会汇总数据"
        message="请先同步本班脱敏汇总数据。"
      />
    );
  }

  const maxBand = Math.max(1, ...(data.bands || []).map((b) => Number(b.count || 0)));
  const activeSection = sections[sectionIdx] ?? sections[0];

  return (
    <View style={{ gap: spacing.sm }}>
      {/* Privacy status & mode toggle */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <Pill label="零姓名汇总" tone="success" />
        <Text style={[typography.caption2, { color: colors.textMuted, flex: 1, marginLeft: 8 }]}>
          {data.subject || '学科'} · {data.period || '阶段汇报'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerSelectionHaptic();
            setTeleprompter((v) => !v);
          }}
          style={[
            styles.inlineBtn,
            {
              backgroundColor: teleprompter ? colors.actionBg : colors.surfaceSoft,
              borderColor: teleprompter ? colors.actionBg : colors.borderStrong,
            },
          ]}>
          <Text
            style={[
              typography.caption1,
              {
                color: teleprompter ? colors.actionContrast : colors.text,
                fontWeight: '600',
              },
            ]}>
            {teleprompter ? '看数据' : '提词器'}
          </Text>
        </Pressable>
      </View>

      {/* Explicit >14d stale warning */}
      {staleness.isStale ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: colors.warningSoft,
              borderColor: colors.warning,
              borderRadius: radius.sm,
            },
          ]}>
          <Text style={[typography.caption1, { color: colors.warning, fontWeight: '500' }]}>
            快照截至 {staleness.snapshotAsOf}（距今 {staleness.ageDays} 天，已超过 14 天），开会前请确认是否需要更新数据。
          </Text>
        </View>
      ) : staleness.snapshotAsOf ? (
        <Text style={[typography.caption2, { color: colors.textDim, paddingLeft: 2 }]}>
          数据截至 {staleness.snapshotAsOf}
        </Text>
      ) : null}

      {teleprompter && activeSection ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.borderStrong,
              borderRadius: radius.lg,
              padding: 18,
              gap: 16,
            },
          ]}>
          <View style={styles.cardRow}>
            <View>
              <Text style={[typography.headline, { color: colors.text }]}>
                {activeSection.heading}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                {sectionIdx + 1}/{sections.length} · {activeSection.minutes}
              </Text>
            </View>
            <View style={styles.deltaGroup}>
              <Pressable
                onPress={() => setFontSize((s) => Math.max(16, s - 2))}
                style={[styles.inlineBtn, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}>
                <Text style={[typography.caption1, { color: colors.text }]}>A-</Text>
              </Pressable>
              <Pressable
                onPress={() => setFontSize((s) => Math.min(28, s + 2))}
                style={[styles.inlineBtn, { borderColor: colors.border, backgroundColor: colors.surfaceSoft }]}>
                <Text style={[typography.caption1, { color: colors.text }]}>A+</Text>
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 14 }}>
            {activeSection.lines.map((line, i) => (
              <Text
                key={i}
                style={{
                  fontSize,
                  lineHeight: Math.round(fontSize * 1.55),
                  color: colors.text,
                  fontWeight: '400',
                }}>
                {line}
              </Text>
            ))}
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                title="上一段"
                variant="secondary"
                disabled={sectionIdx <= 0}
                onPress={() => {
                  triggerLightHaptic();
                  setSectionIdx((i) => Math.max(0, i - 1));
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={sectionIdx >= sections.length - 1 ? '已到末段' : '下一段'}
                variant="primary"
                disabled={sectionIdx >= sections.length - 1}
                onPress={() => {
                  triggerLightHaptic();
                  setSectionIdx((i) => Math.min(sections.length - 1, i + 1));
                }}
              />
            </View>
          </View>
        </View>
      ) : (
        <>
          {/* 2x2 Key aggregate metrics */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={[styles.metricTile, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md }]}>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>班级人数</Text>
              <Text style={[typography.title2, { color: colors.text }]}>{data.studentCount ?? '-'}</Text>
            </View>
            <View style={[styles.metricTile, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md }]}>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>有效作业</Text>
              <Text style={[typography.title2, { color: colors.text }]}>{data.validHw ?? '-'}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={[styles.metricTile, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md }]}>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>平均提交率</Text>
              <Text style={[typography.title2, { color: colors.text }]}>
                {typeof data.submitRate === 'number' ? `${data.submitRate}%` : '-'}
              </Text>
            </View>
            <View style={[styles.metricTile, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md }]}>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>阶段均分</Text>
              <Text style={[typography.title2, { color: colors.text }]}>
                {typeof data.avgScore === 'number' ? `${data.avgScore}` : '-'}
              </Text>
            </View>
          </View>

          {/* Score bands */}
          {(data.bands ?? []).length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, gap: 8 }]}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                分数段分布
              </Text>
              {(data.bands ?? []).map((b, i) => (
                <View key={i} style={{ gap: 3 }}>
                  <View style={styles.cardRow}>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>{b.label}</Text>
                    <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                      {b.count} 人
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.surfaceSoft }]}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          backgroundColor: colors.actionBg,
                          width: `${Math.max(4, Math.round((Number(b.count || 0) / maxBand) * 100))}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {/* Weak topics */}
          {(data.weakTopics ?? []).length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, gap: 8 }]}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                落后年级知识点（{(data.weakTopics ?? []).length} 项）
              </Text>
              {(data.weakTopics ?? []).map((w, i) => (
                <View
                  key={i}
                  style={[
                    styles.cardRow,
                    {
                      paddingTop: i === 0 ? 0 : 8,
                      borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                    },
                  ]}>
                  <Text style={[typography.body, { color: colors.text, fontSize: 14, flex: 1 }]}>
                    {w.name}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                    本班 {w.rate}%
                  </Text>
                  {typeof w.gradeRate === 'number' ? (
                    <Text style={[typography.caption2, { color: colors.textDim, marginLeft: 8 }]}>
                      年级 {w.gradeRate}%
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {/* Wrong-item hotspots */}
          {(data.hotspots ?? []).length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, gap: 8 }]}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                作业高频错题热点（前 6 项）
              </Text>
              {(data.hotspots ?? []).slice(0, 6).map((h, i) => (
                <View
                  key={i}
                  style={[
                    styles.cardRow,
                    {
                      paddingTop: i === 0 ? 0 : 8,
                      borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: colors.separator,
                    },
                  ]}>
                  <Text style={[typography.body, { color: colors.text, fontSize: 14, flex: 1 }]}>
                    {h.topic}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    人均 {h.perStudent} · 共 {h.wrongItems} 题次
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stripCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  card: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  inlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  deltaGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deltaPill: {
    minWidth: 34,
    height: 30,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deltaPillSm: {
    minWidth: 30,
    height: 27,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerToggle: {
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  banner: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  assignWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  assignChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 21,
    textAlignVertical: 'top',
  },
  podiumBar: {
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    marginHorizontal: 32,
  },
  seatGroupCard: {
    flex: 1,
    padding: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  seatCell: {
    width: '48%',
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  metricTile: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: 7,
    borderRadius: 999,
  },
});
