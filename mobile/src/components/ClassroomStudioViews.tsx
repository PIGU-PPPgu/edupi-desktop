import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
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
  mutateClassroomPoints,
  redeemClassroomPoints,
  saveClassroomComment,
  setClassroomSeatPodium,
  StudioApiError,
  swapClassroomDuty,
  swapClassroomSeats,
  toggleClassroomDuty,
  toggleClassroomSeatLock,
  undoClassroomPoints,
  type ClassroomStudioRecord,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  Pill,
  SearchField,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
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
}

export function PointsStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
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
    try {
      const res = await mutateClassroomPoints(workspaceId, {
        className: record.class_name,
        scope,
        target,
        delta,
        reason: reason || (delta > 0 ? `加 ${delta} 分` : `扣 ${Math.abs(delta)} 分`),
        expectedRevision: record.revision,
      });
      onUpdated(res.studio);
      triggerSuccessHaptic();
      showToast(`${target} ${delta > 0 ? `+${delta}` : delta}`, 'success');
    } catch (err) {
      handleApiError(err);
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
}

export function DutyStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
}: DutyViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  const [swapMode, setSwapMode] = useState(false);
  const [swapFirstIdx, setSwapFirstIdx] = useState<number | null>(null);
  const [noteIdx, setNoteIdx] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busy, setBusy] = useState(false);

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
      triggerSuccessHaptic();
      showToast(done === false ? '已取消完成标记' : '值日状态已保存', 'success');
    } catch (err) {
      handleApiError(err);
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

  return (
    <View style={{ gap: spacing.sm }}>
      {/* Fairness strip */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          已完成 {doneCount}/{slots.length} · 总次数差 {fairness?.maxSpread ?? 0} · 周五差{' '}
          {fairness?.fridaySpread ?? 0}
        </Text>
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
}

export function SeatingStudioView({
  workspaceId,
  record,
  onUpdated,
  onConflictRefresh,
}: SeatingViewProps) {
  const { colors, spacing, typography, radii: radius } = useTheme();
  const { showToast } = useToast();
  // Default HIDE 1–4 slot numbers & personal ranks (public projection safe)
  const [showSlots, setShowSlots] = useState(false);
  const [selected, setSelected] = useState<SeatCoord | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [previewSwap, setPreviewSwap] = useState<SwapCandidateEval | null>(null);
  const [busy, setBusy] = useState(false);

  const state = record?.state_json;
  const students = useMemo(() => state?.students ?? [], [state?.students]);
  const groups = useMemo(() => state?.groups ?? [], [state?.groups]);
  const lockedSet = useMemo(() => new Set(state?.lockedNames ?? []), [state?.lockedNames]);
  const podiumPos: 'top' | 'bottom' = state?.podiumPos === 'top' ? 'top' : 'bottom';

  const liveEval = useMemo(() => {
    if (!state) return null;
    return evaluateSeatingArrangement(
      groups,
      students,
      state.avoidPairs,
      state.buddyPairs,
      state.colsPerRow ?? 4,
    );
  }, [state, groups, students]);

  const ranked = useMemo(() => {
    if (!state || !selected) return null;
    return rankSwapCandidatesForSeat(state, selected, { exposeSlots: showSlots });
  }, [state, selected, showSlots]);

  if (!record || !state || !liveEval) {
    return (
      <EmptyState
        icon="rectangle.grid.3x2"
        title="暂无座位编排数据"
        message="请先同步本班排座数据或从名册初始化。"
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

  const selectedSi = selected ? groups[selected.gi]?.[selected.pos] : null;
  const selectedStudent =
    selectedSi !== null && selectedSi !== undefined ? students[selectedSi] ?? null : null;

  const executeSwap = async (ev: SwapCandidateEval) => {
    if (busy) return;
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
      setDetailSheetOpen(false);
      setSelected(null);
      triggerSuccessHaptic();
      showToast(`已互换 ${ev.srcName} ↔ ${ev.dstName}`, 'success');
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleLock = async (studentName: string) => {
    if (busy) return;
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

  const orderedGroupIndices = groups.map((_, i) => i);
  if (podiumPos === 'bottom') orderedGroupIndices.reverse();
  const groupPairs: number[][] = [];
  for (let i = 0; i < orderedGroupIndices.length; i += 2) {
    groupPairs.push(orderedGroupIndices.slice(i, i + 2));
  }

  const podiumBar = (
    <View
      style={[
        styles.podiumBar,
        { backgroundColor: colors.surfaceSoft, borderColor: colors.borderStrong },
      ]}>
      <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
        讲台（前排方向）
      </Text>
    </View>
  );

  return (
    <View style={{ gap: spacing.sm }}>
      {/* Metrics & Controls */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            平衡度 {liveEval.balanceScore} · 避让冲突 {liveEval.avoidViolations.length}
          </Text>
          <Text style={[typography.caption2, { color: colors.textMuted }]}>
            轻点学生按新邻座净收益显示绿/红框建议
          </Text>
        </View>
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
      </View>

      {/* Privacy toggle: Hide 1–4 slot numbers by default */}
      <View
        style={[
          styles.stripCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          仅教师查看：显示 1–4 分层与名次（投屏建议关闭）
        </Text>
        <Switch
          value={showSlots}
          onValueChange={(v) => {
            triggerSelectionHaptic();
            setShowSlots(v);
          }}
          trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
        />
      </View>

      {/* Active selection bar */}
      {selected && selectedStudent ? (
        <View
          style={[
            styles.stripCard,
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accentBorder,
              borderRadius: radius.md,
            },
          ]}>
          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600', flex: 1 }]}>
            已选：{selectedStudent.name}（第 {selected.gi + 1} 组）· 点任一座位预览互换
          </Text>
          <Pressable
            onPress={() => setDetailSheetOpen(true)}
            style={[styles.inlineBtn, { backgroundColor: colors.surface, borderColor: colors.accentBorder }]}>
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
              推荐
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setSelected(null);
              setPreviewSwap(null);
            }}
            style={[styles.inlineBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[typography.caption2, { color: colors.textMuted }]}>取消</Text>
          </Pressable>
        </View>
      ) : null}

      {podiumPos === 'top' ? podiumBar : null}

      {/* Portrait 2-column compact group grid */}
      <View style={{ gap: 8 }}>
        {groupPairs.map((pair, rIdx) => (
          <View key={rIdx} style={{ flexDirection: 'row', gap: 8 }}>
            {pair.map((gi) => {
              const g = groups[gi] || [];
              return (
                <View
                  key={gi}
                  style={[
                    styles.seatGroupCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radius.md,
                    },
                  ]}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600', marginBottom: 6 }]}>
                    第 {gi + 1} 组
                  </Text>
                  <View style={styles.seatGrid}>
                    {g.map((si, pos) => {
                      const st = si !== null && si !== undefined ? students[si] : null;
                      if (!st) {
                        return (
                          <View
                            key={pos}
                            style={[
                              styles.seatCell,
                              { backgroundColor: colors.canvas, borderColor: colors.separator },
                            ]}>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>空座</Text>
                          </View>
                        );
                      }
                      const isSel = selected?.gi === gi && selected?.pos === pos;
                      const isLocked = lockedSet.has(st.name);
                      const isConflict = liveEval.conflictStudentNames.has(st.name);
                      const ev = ranked?.byCoordKey.get(`${gi}:${pos}`);

                      let cellBorder = colors.border;
                      let cellBg = colors.surfaceElevated;
                      if (isSel) {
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
                          accessibilityLabel={`${st.name}，第${gi + 1}组`}
                          onPress={() => {
                            triggerLightHaptic();
                            if (!selected) {
                              setSelected({ gi, pos });
                              setDetailSheetOpen(true);
                              return;
                            }
                            if (isSel) {
                              setDetailSheetOpen(true);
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
                              borderColor: cellBorder,
                              borderWidth: isSel || (ev && ev.tone !== 'neutral') ? 1.5 : 1,
                              backgroundColor: cellBg,
                            },
                          ]}>
                          <Text
                            numberOfLines={1}
                            style={[
                              typography.caption1,
                              {
                                color: isSel ? colors.accent : colors.text,
                                fontWeight: '600',
                                fontSize: 12.5,
                              },
                            ]}>
                            {isLocked ? '🔒' : ''}
                            {st.name}
                          </Text>
                          {ev && !isSel ? (
                            <Text
                              style={{
                                fontSize: 10,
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
            {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>

      {podiumPos === 'bottom' ? podiumBar : null}

      {/* Detail & Top swap suggestions Sheet */}
      <Sheet
        visible={detailSheetOpen && Boolean(selectedStudent) && Boolean(selected)}
        title={selectedStudent && selected ? `${selectedStudent.name} · 第 ${selected.gi + 1} 组` : '座位详情'}
        trailingLabel={
          selectedStudent ? (lockedSet.has(selectedStudent.name) ? '解锁' : '锁定') : undefined
        }
        trailingDisabled={busy}
        onTrailingPress={() => {
          if (selectedStudent) void toggleLock(selectedStudent.name);
        }}
        onClose={() => setDetailSheetOpen(false)}>
        {selectedStudent && ranked ? (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {selectedStudent.biasDir ? (
                <Pill label={selectedStudent.biasDir} tone="neutral" />
              ) : null}
              {selectedStudent.frontPriority ? (
                <Pill label={`前排照顾${selectedStudent.frontReason ? `：${selectedStudent.frontReason}` : ''}`} tone="warning" />
              ) : null}
              {showSlots && selectedStudent.slot ? (
                <Pill label={`${selectedStudent.slot} 号段`} tone="neutral" />
              ) : null}
              {showSlots && selectedStudent.rank ? (
                <Pill label={`名次 #${selectedStudent.rank}`} tone="neutral" />
              ) : null}
              {lockedSet.has(selectedStudent.name) ? (
                <Pill label="已锁定" tone="accent" />
              ) : null}
            </View>

            {selectedStudent.note ? (
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                备注：{selectedStudent.note}
              </Text>
            ) : null}

            {/* Active avoid pairs involving this student */}
            {(state.avoidPairs || [])
              .filter(
                (p) =>
                  p.active !== false &&
                  (p.a === selectedStudent.name || p.b === selectedStudent.name),
              )
              .map((p, i) => (
                <View
                  key={i}
                  style={[
                    styles.banner,
                    { backgroundColor: colors.dangerSoft, borderColor: colors.danger, borderRadius: 8 },
                  ]}>
                  <Text style={[typography.caption1, { color: colors.danger }]}>
                    避让提醒：{p.a} / {p.b}
                    {p.reason ? `（${p.reason}）` : ''}
                  </Text>
                </View>
              ))}

            <View style={{ gap: 8 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                推荐互换（按双方新邻座净收益排序）
              </Text>
              {ranked.best.map((cand) => (
                <Pressable
                  key={`${cand.dst.gi}:${cand.dst.pos}`}
                  disabled={busy}
                  onPress={() => {
                    setDetailSheetOpen(false);
                    setPreviewSwap(cand);
                  }}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: cand.tone === 'good' ? colors.success : colors.border,
                      borderRadius: radius.sm,
                      gap: 4,
                    },
                  ]}>
                  <View style={styles.cardRow}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      {cand.dstName}（第 {cand.dst.gi + 1} 组）
                    </Text>
                    <Pill
                      label={`平衡度 ${cand.deltaBalance >= 0 ? `+${cand.deltaBalance}` : cand.deltaBalance}`}
                      tone={cand.tone === 'good' ? 'success' : 'neutral'}
                    />
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {cand.reasons.join(' · ')}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Swap confirmation preview Sheet */}
      <Sheet
        visible={Boolean(previewSwap)}
        title={previewSwap ? `互换预览：${previewSwap.srcName} ↔ ${previewSwap.dstName}` : '互换预览'}
        onClose={() => setPreviewSwap(null)}>
        {previewSwap ? (
          <View style={{ gap: 14 }}>
            <View style={styles.inlineRow}>
              <Pill
                label={`换后平衡度 ${previewSwap.afterBalanceScore}（${previewSwap.deltaBalance >= 0 ? `+${previewSwap.deltaBalance}` : previewSwap.deltaBalance}）`}
                tone={
                  previewSwap.tone === 'good'
                    ? 'success'
                    : previewSwap.tone === 'bad'
                      ? 'danger'
                      : 'neutral'
                }
              />
              {previewSwap.locked ? <Pill label="含锁定座位" tone="warning" /> : null}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                新邻座评估理由（Top {previewSwap.reasons.length}）
              </Text>
              {previewSwap.reasons.map((r, i) => (
                <Text key={i} style={[typography.body, { color: colors.text, fontSize: 14 }]}>
                  · {r}
                </Text>
              ))}
            </View>
            <Button
              title={previewSwap.locked ? '座位已锁定，无法互换' : '确认互换座位'}
              variant={previewSwap.isHardBad ? 'secondary' : 'primary'}
              disabled={previewSwap.locked || busy}
              onPress={() => void executeSwap(previewSwap)}
            />
          </View>
        ) : null}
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
  const [busy, setBusy] = useState(false);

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
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md },
        ]}>
        <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
          已定稿 {approvedCount}/{students.length} · 已起草 {draftedCount} · 仅草稿审校，不自动外发
        </Text>
      </View>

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
          filtered.map((st, idx) => {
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
          })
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
                <Text style={[typography.caption1, { color: colors.textMuted }]}>评语正文（建议 70–165 字）</Text>
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  {liveLint.length} 字
                </Text>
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
