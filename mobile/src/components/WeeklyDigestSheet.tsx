import { useQuery } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  applyWeeklyDigestCommentEvidenceApi,
  applyWeeklyDigestTasksApi,
  fetchWeeklyHomeroomDigestApi,
  type WeeklyNextActionItem,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
} from '@/utils/offlineOutbox';

const WEEKLY_DIGEST_DISMISSED_KEY = 'edupi_weekly_digest_dismissed_week_v1';

function getCurrentWeekMondayKey(now = new Date()): string {
  const day = now.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
  const y = mon.getFullYear();
  const m = String(mon.getMonth() + 1).padStart(2, '0');
  const d = String(mon.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function WeeklyDigestWeekendBanner({
  workspaceId,
  onOpen,
}: {
  workspaceId: string | null;
  onOpen: () => void;
}) {
  const { colors, radii, typography } = useTheme();
  const now = new Date();
  const dow = now.getDay();
  const isWeekendWindow = dow === 5 || dow === 6 || dow === 0;
  const weekKey = getCurrentWeekMondayKey(now);
  const [dismissedWeek, setDismissedWeek] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!isWeekendWindow || !workspaceId) return;
    let active = true;
    void SecureStore.getItemAsync(WEEKLY_DIGEST_DISMISSED_KEY)
      .then((val) => {
        if (active) {
          setDismissedWeek(val || null);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isWeekendWindow, workspaceId]);

  if (!isWeekendWindow || !workspaceId || !loaded || dismissedWeek === weekKey) {
    return null;
  }

  return (
    <View
      style={[
        styles.bannerRow,
        {
          backgroundColor: colors.surface,
          borderColor: colors.accentBorder,
          borderRadius: radii.md,
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          triggerLightHaptic();
          onOpen();
        }}
        style={styles.bannerMain}>
        <SymbolIcon name="sparkles" size={14} color={colors.accent} />
        <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600', flex: 1 }]}>
          本周班务小结已备好 · 查看与下周行动单
        </Text>
        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>查看</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="本周不再提示"
        hitSlop={8}
        onPress={() => {
          triggerLightHaptic();
          setDismissedWeek(weekKey);
          void SecureStore.setItemAsync(WEEKLY_DIGEST_DISMISSED_KEY, weekKey).catch(() => {});
        }}
        style={{ padding: 2 }}>
        <SymbolIcon name="xmark" size={12} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

interface WeeklyDigestSheetProps {
  visible: boolean;
  workspaceId: string | null;
  onClose: () => void;
  onTasksChanged?: () => Promise<void> | void;
}

export function WeeklyDigestSheet({
  visible,
  workspaceId,
  onClose,
  onTasksChanged,
}: WeeklyDigestSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedClass, setSelectedClass] = useState<string | null>(null);
  const [expandedStudent, setExpandedStudent] = useState<string | null>(null);
  const [draftTone, setDraftTone] = useState<'gentle' | 'objective'>('gentle');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [addedActionIds, setAddedActionIds] = useState<string[]>([]);
  const [evidenceSavedWeek, setEvidenceSavedWeek] = useState<string | null>(null);

  const digestQuery = useQuery({
    queryKey: ['weekly-homeroom-digest', workspaceId, weekOffset, selectedClass || 'all'],
    queryFn: () =>
      fetchWeeklyHomeroomDigestApi(workspaceId!, {
        weekOffset,
        className: selectedClass,
      }),
    enabled: Boolean(visible && workspaceId),
    staleTime: 30_000,
    retry: false,
  });

  const digest = digestQuery.data ?? null;

  const copyWithToast = async (text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerSuccessHaptic();
      showToast(`已复制${label}（仅复制，不会自动发送）`, 'success');
    } else {
      triggerErrorHaptic();
      showToast('复制失败，请稍后重试', 'warning');
    }
  };

  const handleExportPdf = async () => {
    if (!digest || exportingPdf) return;
    triggerLightHaptic();
    setExportingPdf(true);
    try {
      const scopeLabel = selectedClass || '班级';
      await exportArtifactPdfAndShare({
        title: `${scopeLabel}每周班务小结`,
        subtitle: digest.week_label,
        markdown: digest.markdown,
      });
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出周报 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleAddAction = async (item: WeeklyNextActionItem) => {
    if (!workspaceId || !digest || busyKey) return;
    triggerLightHaptic();
    setBusyKey(`act:${item.id}`);
    const payload = {
      weekStart: digest.week_start,
      tasks: [{ id: item.id, title: item.title, due_date: item.due_date, note: item.note }],
    };
    try {
      const res = await applyWeeklyDigestTasksApi(workspaceId, payload);
      setAddedActionIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      triggerSuccessHaptic();
      showToast(res.summary || '已加入待办', 'success');
      await onTasksChanged?.();
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `wd_task:${digest.week_start}:${item.id}`,
          workspaceId,
          kind: 'weekly_digest_tasks',
          label: `周报待办 · ${item.title.slice(0, 20)}`,
          payload,
        });
        setAddedActionIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
        triggerSuccessHaptic();
        showToast('网络不稳定，已暂存本地，联网后自动补传', 'info');
      } else {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '转待办失败', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddAllActions = async () => {
    if (!workspaceId || !digest || busyKey || digest.next_week_actions.length === 0) return;
    triggerLightHaptic();
    setBusyKey('act:all');
    const payload = {
      weekStart: digest.week_start,
      all: true,
      tasks: digest.next_week_actions.map((a) => ({
        id: a.id,
        title: a.title,
        due_date: a.due_date,
        note: a.note,
      })),
    };
    try {
      const res = await applyWeeklyDigestTasksApi(workspaceId, payload);
      setAddedActionIds((prev) =>
        Array.from(new Set([...prev, ...digest.next_week_actions.map((a) => a.id)])),
      );
      triggerSuccessHaptic();
      showToast(res.summary || '已全部加入待办', 'success');
      await onTasksChanged?.();
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `wd_all:${digest.week_start}:${selectedClass || 'all'}`,
          workspaceId,
          kind: 'weekly_digest_tasks',
          label: `周报全部待办（${digest.next_week_actions.length} 项）`,
          payload,
        });
        setAddedActionIds((prev) =>
          Array.from(new Set([...prev, ...digest.next_week_actions.map((a) => a.id)])),
        );
        triggerSuccessHaptic();
        showToast('网络不稳定，已暂存本地，联网后自动补传', 'info');
      } else {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '批量转待办失败', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveEvidence = async () => {
    if (!workspaceId || !digest || busyKey || digest.comment_evidence.length === 0) return;
    triggerLightHaptic();
    setBusyKey('evidence');
    try {
      const res = await applyWeeklyDigestCommentEvidenceApi(workspaceId, {
        weekStart: digest.week_start,
        className: selectedClass,
        evidenceItems: digest.comment_evidence,
      });
      setEvidenceSavedWeek(`${digest.week_start}:${selectedClass || 'all'}`);
      triggerSuccessHaptic();
      showToast(res.summary || '已写入评语素材', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '写入评语素材失败', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const weekKey = digest ? `${digest.week_start}:${selectedClass || 'all'}` : '';
  const evidenceAlreadySaved = Boolean(weekKey && evidenceSavedWeek === weekKey);

  return (
    <Sheet visible={visible} onClose={onClose} title="本周班务小结">
      <ScrollView
        style={{ maxHeight: 580 }}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}
        showsVerticalScrollIndicator={false}>
        {/* Week switcher + copy Markdown */}
        <View style={styles.topRow}>
          <View style={styles.weekSwitch}>
            {[
              { label: '本周', off: 0 },
              { label: '上周', off: -1 },
              { label: '两周前', off: -2 },
            ].map((w) => {
              const active = weekOffset === w.off;
              return (
                <Pressable
                  key={w.off}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setWeekOffset(w.off);
                    setExpandedStudent(null);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accent : colors.surfaceSoft,
                      borderColor: active ? colors.accent : colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: active ? colors.accentContrast : colors.text, fontWeight: '600' },
                    ]}>
                    {w.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {digest ? (
            <View style={styles.weekSwitch}>
              <Pressable
                accessibilityRole="button"
                disabled={exportingPdf}
                hitSlop={6}
                onPress={() => void handleExportPdf()}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  {exportingPdf ? '导出中…' : '导出 PDF'}
                </Text>
              </Pressable>
              <Text style={[typography.caption2, { color: colors.textDim }]}>·</Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => void copyWithToast(digest.markdown, '完整周报')}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  复制
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Class filter when >1 class exists */}
        {digest && digest.available_classes.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {[null, ...digest.available_classes].map((cls) => {
              const active = selectedClass === cls;
              return (
                <Pressable
                  key={cls || 'all'}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelectedClass(cls);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.surface : 'transparent',
                      borderColor: active ? colors.accentBorder : colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: active ? colors.accent : colors.textMuted, fontWeight: '600' },
                    ]}>
                    {cls || '全部班级'}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {digestQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>正在汇总本周班务记录…</Text>
          </View>
        ) : digestQuery.error ? (
          <View style={styles.centerBox}>
            <Text style={[typography.footnote, { color: colors.danger }]}>
              {digestQuery.error instanceof Error ? digestQuery.error.message : '加载失败'}
            </Text>
            <Button title="重试" size="sm" variant="secondary" onPress={() => void digestQuery.refetch()} />
          </View>
        ) : digest ? (
          <>
            {/* Headline & Metrics Grid */}
            <View
              style={[
                styles.box,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>{digest.week_label}</Text>
              <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                {digest.headline}
              </Text>
              <View style={styles.metricsRow}>
                {[
                  { k: '观察', v: `${digest.metrics.events_total}` },
                  {
                    k: '积分 ±',
                    v: `+${digest.metrics.points_plus_count}/-${digest.metrics.points_minus_count}`,
                  },
                  {
                    k: '值日',
                    v: `${digest.metrics.duty_done_count}/${digest.metrics.duty_total_count}`,
                  },
                  { k: '未清待办', v: `${digest.metrics.open_tasks_count}` },
                ].map((m) => (
                  <View key={m.k} style={styles.metricCell}>
                    <Text
                      style={[
                        typography.subheadline,
                        { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                      ]}>
                      {m.v}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>{m.k}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Focus Students */}
            {digest.focus_students.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                  重点关注（{digest.focus_students.length}）
                </Text>
                {digest.focus_students.map((st) => {
                  const key = `f:${st.class_name || ''}:${st.student_name}`;
                  const open = expandedStudent === key;
                  const activeDraft =
                    st.drafts.find((d) => d.tone === draftTone) ?? st.drafts[0];
                  return (
                    <View
                      key={key}
                      style={[
                        styles.box,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setExpandedStudent((prev) => (prev === key ? null : key));
                        }}
                        style={styles.rowBetween}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                            {st.student_name}
                            {st.class_name ? ` · ${st.class_name}` : ''}
                          </Text>
                          <Text style={[typography.caption2, { color: colors.accent }]}>
                            {st.score_tag}
                          </Text>
                        </View>
                        <SymbolIcon
                          name={open ? 'chevron.up' : 'chevron.down'}
                          size={12}
                          color={colors.textDim}
                        />
                      </Pressable>
                      {st.reasons.length > 0 ? (
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {st.reasons.join('；')}
                        </Text>
                      ) : null}
                      {open && activeDraft ? (
                        <View style={[styles.subPanel, { borderTopColor: colors.border }]}>
                          <View style={styles.rowBetween}>
                            <View style={styles.weekSwitch}>
                              {(['gentle', 'objective'] as const).map((t) => (
                                <Pressable
                                  key={t}
                                  accessibilityRole="button"
                                  onPress={() => setDraftTone(t)}
                                  style={[
                                    styles.miniChip,
                                    {
                                      borderColor: draftTone === t ? colors.accent : colors.border,
                                      borderRadius: radii.sm,
                                    },
                                  ]}>
                                  <Text
                                    style={[
                                      typography.caption2,
                                      { color: draftTone === t ? colors.accent : colors.textMuted },
                                    ]}>
                                    {t === 'gentle' ? '温和版' : '客观版'}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void copyWithToast(activeDraft.body, '家长草稿')}>
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                复制草稿
                              </Text>
                            </Pressable>
                          </View>
                          <Text style={[typography.caption2, { color: colors.text }]}>
                            {activeDraft.body}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Praise Spotlight */}
            {digest.praise_students.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                  本周亮点表扬（{digest.praise_students.length}）
                </Text>
                {digest.praise_students.map((st) => (
                  <View
                    key={`p:${st.class_name || ''}:${st.student_name}`}
                    style={[
                      styles.box,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                          {st.student_name} · {st.score_tag}
                        </Text>
                        <Text numberOfLines={2} style={[typography.caption2, { color: colors.textMuted }]}>
                          {st.highlights.join('；')}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => void copyWithToast(st.draft.body, '表扬草稿')}>
                        <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                          复制表扬
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Comment Evidence Increment */}
            {digest.comment_evidence.length > 0 ? (
              <View
                style={[
                  styles.box,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.sm,
                  },
                ]}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    可沉淀 {digest.comment_evidence.length} 条评语素材
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busyKey === 'evidence' || evidenceAlreadySaved}
                    onPress={() => void handleSaveEvidence()}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: evidenceAlreadySaved ? colors.success : colors.accent,
                          fontWeight: '600',
                        },
                      ]}>
                      {busyKey === 'evidence'
                        ? '写入中…'
                        : evidenceAlreadySaved
                          ? '已存入'
                          : '一键存入'}
                    </Text>
                  </Pressable>
                </View>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  自动去重，绝不覆盖已审核通过的评语。
                </Text>
              </View>
            ) : null}

            {/* Zero-Name-Leak Meeting Talking Points */}
            <View style={{ gap: spacing.xs }}>
              <View style={styles.rowBetween}>
                <View style={styles.weekSwitch}>
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                    下周班会 / 家长会要点
                  </Text>
                  {digest.zero_name_leak_verified ? <Pill label="零姓名脱敏" tone="neutral" /> : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() =>
                    void copyWithToast(
                      digest.meeting_points.map((p) => `- ${p}`).join('\n'),
                      '脱敏要点',
                    )
                  }>
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                    复制
                  </Text>
                </Pressable>
              </View>
              <View
                style={[
                  styles.box,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.sm,
                  },
                ]}>
                {digest.meeting_points.map((pt) => (
                  <Text key={pt} style={[typography.caption2, { color: colors.text }]}>
                    · {pt}
                  </Text>
                ))}
              </View>
            </View>

            {/* Next-Week Action Plan */}
            <View style={{ gap: spacing.xs }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                  下周行动单（{digest.next_week_actions.length}）
                </Text>
                {digest.next_week_actions.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busyKey === 'act:all'}
                    onPress={() => void handleAddAllActions()}>
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                      {busyKey === 'act:all' ? '添加中…' : '全部转待办'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {digest.next_week_actions.map((a) => {
                const done = addedActionIds.includes(a.id);
                const busy = busyKey === `act:${a.id}`;
                return (
                  <View
                    key={a.id}
                    style={[
                      styles.box,
                      {
                        backgroundColor: colors.surface,
                        borderColor: a.priority === 'high' ? colors.accentBorder : colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          {a.title}
                        </Text>
                        <Text style={[typography.caption2, { color: colors.textMuted }]}>
                          {a.due_date.slice(5)} · {a.reason}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        disabled={done || busy}
                        onPress={() => void handleAddAction(a)}
                        style={[
                          styles.miniChip,
                          { borderColor: done ? colors.success : colors.border, borderRadius: radii.sm },
                        ]}>
                        <Text
                          style={[
                            typography.caption2,
                            { color: done ? colors.success : colors.accent, fontWeight: '600' },
                          ]}>
                          {busy ? '…' : done ? '已添加' : '转待办'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  weekSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  miniChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 8,
  },
  box: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  subPanel: {
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bannerMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
