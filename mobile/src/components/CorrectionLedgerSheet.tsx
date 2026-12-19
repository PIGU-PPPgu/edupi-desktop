// M99 (#4 & #6): Correction Ledger (Batch / Spoken Clearance + 7-Day Reforge Quiz) & Pre-Exam Review Clusters / 1-Page Personal Mistake Sheets
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchCorrectionLedgerAndClusters,
  resolveCorrectionLedgerApi,
  type CorrectionLedgerItem,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SearchField,
  SegmentedControl,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

function isUrgentLedgerItem(item: CorrectionLedgerItem): boolean {
  return Boolean(
    item.is_relapsed ||
      item.urgency_tier === 'critical' ||
      item.urgency_tier === 'due' ||
      item.due_for_reforge ||
      (typeof item.retention_pct === 'number' && item.retention_pct <= 60),
  );
}

interface CorrectionLedgerSheetProps {
  visible: boolean;
  onClose: () => void;
  className?: string;
  onOpenChatWithPrompt: (prompt: string) => void;
}

export function CorrectionLedgerSheet({
  visible,
  onClose,
  className,
  onOpenChatWithPrompt,
}: CorrectionLedgerSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId, phase } = useSession();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'ledger' | 'clusters'>('ledger');
  const [ledgerMode, setLedgerMode] = useState<'risk' | 'urgent' | 'topic'>('risk');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [spokenClearText, setSpokenClearText] = useState('');
  const [awardPoints, setAwardPoints] = useState(true);
  const [resolving, setResolving] = useState(false);
  const [launchingKey, setLaunchingKey] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState('');

  const launchHeadlessDoc = (key: string, title: string, prompt: string, studentName?: string) => {
    if (!workspaceId) {
      onClose();
      onOpenChatWithPrompt(prompt);
      return;
    }
    setLaunchingKey(key);
    void triggerHeadlessJob({
      workspaceId,
      jobKind: 'variant_practice',
      title,
      prompt,
      className: className && className !== 'ALL' ? className : undefined,
      studentName,
    })
      .then(() => {
        triggerSuccessHaptic();
        showToast(`已在后台生成「${title}」，做好后直接在横幅打开或打印`, 'success');
      })
      .catch((err) => {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '后台启动失败，请重试');
      })
      .finally(() => setLaunchingKey(null));
  };

  const query = useQuery({
    queryKey: ['correction-ledger', workspaceId, className || 'ALL'],
    queryFn: () => fetchCorrectionLedgerAndClusters(workspaceId!, className),
    enabled: visible && phase === 'ready' && Boolean(workspaceId),
    staleTime: 20_000,
    retry: false,
  });

  const ledger = query.data?.ledger ?? null;
  const clustersData = query.data?.clusters ?? null;

  const relapsedPendingCount = useMemo(
    () => (ledger?.pending_items ?? []).filter((item) => item.is_relapsed).length,
    [ledger?.pending_items],
  );

  const urgentPendingCount = useMemo(
    () => (ledger?.pending_items ?? []).filter(isUrgentLedgerItem).length,
    [ledger?.pending_items],
  );

  const displayedPendingItems = useMemo(() => {
    const base = [...(ledger?.pending_items ?? [])];
    if (ledgerMode === 'urgent') {
      return base
        .filter(isUrgentLedgerItem)
        .sort((a, b) => (b.urgency_score ?? b.days_pending) - (a.urgency_score ?? a.days_pending));
    }
    if (ledgerMode === 'topic') {
      return base.sort(
        (a, b) =>
          a.topic.localeCompare(b.topic, 'zh-Hans-CN') ||
          (b.urgency_score ?? b.days_pending) - (a.urgency_score ?? a.days_pending),
      );
    }
    return base.sort(
      (a, b) => (b.urgency_score ?? b.days_pending) - (a.urgency_score ?? a.days_pending),
    );
  }, [ledger?.pending_items, ledgerMode]);

  const filteredPackets = useMemo(() => {
    const list = clustersData?.personal_packets ?? [];
    const q = studentSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.weak_topics.some((t) => t.toLowerCase().includes(q)),
    );
  }, [clustersData?.personal_packets, studentSearch]);

  const toggleKey = (key: string) => {
    triggerSelectionHaptic();
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleResolve = async (opts: { itemKeys?: string[]; spokenText?: string }) => {
    if (!workspaceId || resolving) return;
    setResolving(true);
    try {
      const res = await resolveCorrectionLedgerApi(workspaceId, {
        className,
        itemKeys: opts.itemKeys,
        spokenText: opts.spokenText,
        awardPoints,
      });
      const failedCount = Number((res as { failed_count?: number }).failed_count || 0);
      if ((res as { ok?: boolean }).ok === false || (res.resolved_count === 0 && failedCount > 0)) {
        triggerErrorHaptic();
        showToast(
          (res as { error?: string }).error || `订正消账写入失败（${failedCount} 项未保存），请重试`,
          'error',
        );
      } else if (res.resolved_count === 0) {
        showToast('未匹配到待订正条目，请核对学生姓名或勾选清单', 'info');
      } else {
        setSelectedKeys([]);
        if (opts.spokenText) setSpokenClearText('');
        await Promise.all([
          query.refetch(),
          queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
          queryClient.invalidateQueries({ queryKey: ['classroom-studios', workspaceId] }),
          queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        ]);
        triggerSuccessHaptic();
        showToast(
          `已消账 ${res.resolved_count} 项（${res.resolved_names.slice(0, 4).join('、')}${res.resolved_names.length > 4 ? '等' : ''}）${res.points_awarded > 0 ? ` · 积分 +1 (${res.points_awarded}人)` : ''}${failedCount > 0 ? ` · ${failedCount} 项失败` : ''}`,
          failedCount > 0 ? 'warning' : 'success',
        );
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '订正消账失败', 'error');
    } finally {
      setResolving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="订正与复习 · 回炉小测与考前分簇">
      <View style={{ gap: spacing.sm }}>
        <SegmentedControl
          value={tab}
          onChange={(next) => {
            triggerSelectionHaptic();
            setTab(next);
          }}
          options={[
            { value: 'ledger', label: `订正与回炉 (${ledger?.pending_count ?? 0})` },
            { value: 'clusters', label: `考前分簇/一人一卷 (${clustersData?.clusters.length ?? 0})` },
          ]}
        />

        {query.isLoading && !query.data ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>正在汇总全班薄弱项与分簇…</Text>
          </View>
        ) : query.isError ? (
          <Card variant="soft" padding="md">
            <View style={{ gap: 8 }}>
              <Text style={[typography.subheadline, { color: colors.danger, fontWeight: '700' }]}>
                订正账本加载失败
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {query.error instanceof Error ? query.error.message : '网络或云端服务暂不可用，请重试'}
              </Text>
              <Button
                title="重试加载"
                size="sm"
                variant="secondary"
                onPress={() => void query.refetch()}
                fullWidth
              />
            </View>
          </Card>
        ) : tab === 'ledger' ? (
          <ScrollView style={{ maxHeight: 530 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 18 }}>
            {/* Top metrics */}
            <View style={styles.pillWrap}>
              <Pill label={`待消账 ${ledger?.pending_count ?? 0} 项`} tone="accent" />
              <Pill label={`近14天已过关 ${ledger?.resolved_recent_count ?? 0} 项`} tone="success" />
              <Pill label={`满5天待回炉 ${ledger?.reforge_due_count ?? 0} 专题`} tone="warning" />
              {relapsedPendingCount > 0 ? (
                <Pill label={`复发预警 ${relapsedPendingCount} 项`} tone="danger" />
              ) : null}
            </View>

            {/* 7-Day Reforge Quiz Card */}
            {ledger && (ledger.reforge_candidates.length > 0 || ledger.pending_count > 0) ? (
              <Card padding="md">
                <View style={{ gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.titleRow}>
                      <SymbolIcon name="flame.fill" size={14} color={colors.warning} />
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                        满 5 天旧错回炉小测
                      </Text>
                    </View>
                    <Pill label="艾宾浩斯防遗忘" tone="warning" />
                  </View>
                  {ledger.reforge_candidates.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      {ledger.reforge_candidates.slice(0, 3).map((rc) => (
                        <View key={rc.topic} style={{ gap: 3 }}>
                          <View style={styles.pillWrap}>
                            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                              • {rc.topic}
                            </Text>
                            {typeof rc.avg_retention_pct === 'number' ? (
                              <Pill
                                label={`平均保留 ${rc.avg_retention_pct}%`}
                                tone={
                                  rc.avg_retention_pct <= 42
                                    ? 'danger'
                                    : rc.avg_retention_pct <= 65
                                      ? 'warning'
                                      : 'neutral'
                                }
                              />
                            ) : null}
                            {(rc.relapsed_count ?? 0) > 0 ? (
                              <Pill label={`含 ${rc.relapsed_count} 人复发`} tone="danger" />
                            ) : null}
                          </View>
                          <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                            {rc.reason}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      当前可将全班最新待巩固薄弱点一键生成 5 分钟过关变式卷。
                    </Text>
                  )}
                  <Button
                    title="一键出 5 分钟旧错回炉小测"
                    icon="doc.richtext"
                    size="sm"
                    onPress={() => {
                      triggerLightHaptic();
                      launchHeadlessDoc('reforge', `${className && className !== 'ALL' ? className : '本班'} 7天回炉测验`, ledger.reforge_quiz_prompt);
                    }}
                    loading={launchingKey === 'reforge'}
                    disabled={launchingKey !== null}
                    fullWidth
                  />
                </View>
              </Card>
            ) : null}

            {/* Quick batch spoken/text clearance */}
            <Card padding="md">
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                  快速报名字批量消账
                </Text>
                <TextInput
                  value={spokenClearText}
                  onChangeText={setSpokenClearText}
                  placeholder="例：张明远、李思涵、王浩然订正过关了"
                  placeholderTextColor={colors.textMuted}
                  style={[
                    typography.footnote,
                    styles.input,
                    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                  ]}
                />
                <View style={styles.rowBetween}>
                  <View style={styles.titleRow}>
                    <Switch
                      value={awardPoints}
                      onValueChange={(v) => {
                        triggerLightHaptic();
                        setAwardPoints(v);
                      }}
                      trackColor={{ false: colors.border, true: colors.accent }}
                    />
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>过关自动 +1 分</Text>
                  </View>
                  <Button
                    title={resolving ? '消账中…' : '按名单消账'}
                    size="sm"
                    disabled={resolving || spokenClearText.trim().length < 2}
                    onPress={() => void handleResolve({ spokenText: spokenClearText })}
                  />
                </View>
              </View>
            </Card>

            {/* Pending items checklist */}
            {!ledger || ledger.pending_items.length === 0 ? (
              <EmptyState
                icon="checkmark.seal"
                title="全班暂无待订正账单"
                message="智学网、拍照录分或随手记中出现薄弱点后会自动进入这里，方便批量核销和 7 天回炉。"
              />
            ) : (
              <View style={{ gap: 6 }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                    待订正清单（显示 {displayedPendingItems.length}/{ledger.pending_items.length} 项 · 已选 {selectedKeys.length} 项）
                  </Text>
                </View>
                <SegmentedControl
                  value={ledgerMode}
                  onChange={(next) => {
                    triggerSelectionHaptic();
                    setLedgerMode(next);
                  }}
                  options={[
                    { value: 'risk', label: '按遗忘风险' },
                    { value: 'urgent', label: `仅急需 (${urgentPendingCount})` },
                    { value: 'topic', label: '按知识点' },
                  ]}
                />
                {displayedPendingItems.length === 0 ? (
                  <Text style={[typography.caption2, { color: colors.textMuted, paddingVertical: 8 }]}>
                    当前没有高遗忘风险条目，可切回「按遗忘风险」查看全部待订正记录。
                  </Text>
                ) : (
                  displayedPendingItems.slice(0, 35).map((item) => {
                    const checked = selectedKeys.includes(item.item_key);
                    const retentionTone =
                      typeof item.retention_pct === 'number'
                        ? item.retention_pct <= 42
                          ? 'danger'
                          : item.retention_pct <= 65
                            ? 'warning'
                            : 'neutral'
                        : 'neutral';
                    return (
                      <Pressable
                        key={item.item_key}
                        onPress={() => toggleKey(item.item_key)}
                        style={[
                          styles.rowCard,
                          {
                            backgroundColor: checked ? colors.accentSoft : colors.surface,
                            borderColor: checked
                              ? colors.accent
                              : item.is_relapsed || item.urgency_tier === 'critical'
                                ? colors.danger
                                : colors.separator,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <SymbolIcon
                          name={checked ? 'checkmark.circle.fill' : 'circle'}
                          size={17}
                          color={checked ? colors.accent : colors.textDim}
                        />
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.pillWrap}>
                            <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                              {item.student_name}
                            </Text>
                            <Pill label={item.topic} tone="neutral" />
                            {item.is_relapsed ? (
                              <Pill label="过关后复发" tone="danger" />
                            ) : null}
                            {typeof item.retention_pct === 'number' ? (
                              <Pill label={`保留 ${item.retention_pct}%`} tone={retentionTone} />
                            ) : null}
                            {item.due_for_reforge ? (
                              <Pill label={`待补 ${item.days_pending}天`} tone="warning" />
                            ) : null}
                          </View>
                          <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                            {item.summary}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })
                )}
                {selectedKeys.length > 0 ? (
                  <Button
                    title={resolving ? '正在批量消账…' : `确认勾选消账（${selectedKeys.length} 项）`}
                    icon="checkmark.circle.fill"
                    loading={resolving}
                    disabled={resolving}
                    onPress={() => void handleResolve({ itemKeys: selectedKeys })}
                    fullWidth
                  />
                ) : null}
              </View>
            )}
          </ScrollView>
        ) : (
          <ScrollView style={{ maxHeight: 530 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 18 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
              按融合图谱自动把全班聚成 3–4 个考前精准提分簇，也可以点任意同学一键出「1 页个人专属错题巩固单」。
            </Text>

            {/* 3-4 Review Clusters */}
            {(clustersData?.clusters ?? []).map((cl) => (
              <Card key={cl.cluster_id} padding="md">
                <View style={{ gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                      {cl.title}
                    </Text>
                    <Pill label={`${cl.student_count} 人`} tone="accent" />
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                    {cl.study_goal}
                  </Text>
                  <View style={styles.pillWrap}>
                    {cl.students.slice(0, 8).map((s) => (
                      <Pill key={s.student_id} label={s.name} tone="neutral" />
                    ))}
                    {cl.students.length > 8 ? (
                      <Pill label={`+${cl.students.length - 8}人`} tone="neutral" />
                    ) : null}
                  </View>
                  <Button
                    title={launchingKey === cl.cluster_id ? '后台生成中…' : '一键生成本簇考前专练'}
                    icon="doc.richtext"
                    size="sm"
                    loading={launchingKey === cl.cluster_id}
                    disabled={launchingKey !== null}
                    onPress={() => {
                      triggerLightHaptic();
                      launchHeadlessDoc(cl.cluster_id, `${cl.title} 考前专练`, cl.cluster_pack_prompt);
                    }}
                    fullWidth
                  />
                </View>
              </Card>
            ))}

            {/* 1-Page Per-Student Mistake Packets */}
            <View style={{ gap: 8, marginTop: 4 }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                重点学生「一人一卷」个人错题单
              </Text>
              <SearchField value={studentSearch} onChangeText={setStudentSearch} placeholder="搜姓名或薄弱专题" />
              {filteredPackets.length === 0 ? (
                <EmptyState
                  icon="doc.text"
                  title="暂无可生成个人错题单的学生"
                  message="录入作业/成绩或同步智学网后，将自动列出每位学生的近 30 天专属薄弱题单。"
                />
              ) : (
                filteredPackets.slice(0, 40).map((pkt) => (
                  <Card key={pkt.student_id} padding="sm">
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.pillWrap}>
                          <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                            {pkt.name}
                          </Text>
                          {pkt.weak_topics.map((wt) => (
                            <Pill key={wt} label={wt} tone="warning" />
                          ))}
                        </View>
                        {pkt.error_cues[0] ? (
                          <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                            {pkt.error_cues[0]}
                          </Text>
                        ) : null}
                      </View>
                      <Pressable
                        disabled={launchingKey !== null}
                        onPress={() => {
                          triggerLightHaptic();
                          launchHeadlessDoc(
                            pkt.student_id,
                            `${pkt.name} 个人错题巩固单`,
                            pkt.personal_sheet_prompt,
                            pkt.name,
                          );
                        }}
                        style={[styles.miniBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
                        <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                          {launchingKey === pkt.student_id ? '生成中' : '出个人卷'}
                        </Text>
                      </Pressable>
                    </View>
                  </Card>
                ))
              )}
            </View>
          </ScrollView>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  miniBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
