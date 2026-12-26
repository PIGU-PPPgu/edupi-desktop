import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { GraphMentorPairProposal } from '@/api';
import type { MentorRubricItem } from '@/api/workspaceUiConfig';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  ListFoldFooter,
  Pill,
  SectionHeader,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { exportHtmlPdfAndShare } from '@/utils/artifactExport';
import type { MentorPairGroup, MentorPairStudioState } from '@/utils/classroomStudioLogic';
import { buildMentorPairPrintHtml } from '@/utils/classroomStudioPrintHtml';

interface MentorPairStudioViewProps {
  className: string;
  state: MentorPairStudioState | null;
  rubric: MentorRubricItem[];
  busy: boolean;
  onSyncFromSeating: () => Promise<void>;
  onSaveRoles: (groupIndex: number, mentors: string[], apprentices: string[]) => Promise<void>;
  onRecordCheckin: (payload: {
    groupIndex: number;
    rubricId: string;
    label: string;
    actor: 'mentor' | 'apprentice' | 'both';
    actorName: string;
    partnerName?: string;
    topic?: string;
    delta?: number;
    syncPoints: boolean;
  }) => Promise<void>;
  onUndoLog: (logId: string) => Promise<void>;
  onPushToComments: () => Promise<void>;
  onPreviewGraphPairs?: () => Promise<GraphMentorPairProposal | null>;
  onApplyGraphPairs?: () => Promise<void>;
}

function isoDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().slice(0, 10);
}

export function MentorPairStudioView({
  className,
  state,
  rubric,
  busy,
  onSyncFromSeating,
  onSaveRoles,
  onRecordCheckin,
  onUndoLog,
  onPushToComments,
  onPreviewGraphPairs,
  onApplyGraphPairs,
}: MentorPairStudioViewProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const pairs = useMemo(() => (Array.isArray(state?.pairs) ? state!.pairs : []), [state]);
  const logs = useMemo(() => (Array.isArray(state?.logs) ? state!.logs : []), [state]);

  const [selectedGroupIdx, setSelectedGroupIdx] = useState<number>(pairs[0]?.groupIndex ?? 0);
  const [editingRoles, setEditingRoles] = useState(false);
  const [draftMentors, setDraftMentors] = useState<string[]>([]);
  const [selectedActor, setSelectedActor] = useState<string>('');
  const [selectedPartner, setSelectedPartner] = useState<string>('');
  const [selectedRubricId, setSelectedRubricId] = useState<string>(rubric[0]?.id ?? 'help');
  const [topicNote, setTopicNote] = useState('');
  const [syncPoints, setSyncPoints] = useState(false);
  const [logFilterGroupOnly, setLogFilterGroupOnly] = useState(false);
  const [graphProposal, setGraphProposal] = useState<GraphMentorPairProposal | null>(null);
  const [proposalLoading, setProposalLoading] = useState(false);
  const [showAllProposals, setShowAllProposals] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExportMentorPdf = async () => {
    if (!state || exportingPdf || pairs.length === 0) return;
    triggerLightHaptic();
    setExportingPdf(true);
    try {
      const html = buildMentorPairPrintHtml({ className, state });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${className} 师徒结对表`,
      });
      triggerSuccessHaptic();
      showToast('已生成白底省墨师徒结对表 PDF', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成师徒结对表 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePreviewGraphPairs = async () => {
    if (!onPreviewGraphPairs || proposalLoading) return;
    triggerLightHaptic();
    setProposalLoading(true);
    try {
      const next = await onPreviewGraphPairs();
      if (next) {
        setGraphProposal(next);
        setShowAllProposals(false);
      }
    } finally {
      setProposalLoading(false);
    }
  };

  const handleApplyGraphPairs = async () => {
    if (!onApplyGraphPairs || proposalLoading) return;
    setProposalLoading(true);
    try {
      await onApplyGraphPairs();
      setGraphProposal(null);
    } finally {
      setProposalLoading(false);
    }
  };

  const activeGroup: MentorPairGroup | undefined = useMemo(
    () => pairs.find((p) => p.groupIndex === selectedGroupIdx) ?? pairs[0],
    [pairs, selectedGroupIdx],
  );

  const activeRubric = useMemo(
    () => rubric.find((r) => r.id === selectedRubricId) ?? rubric[0],
    [rubric, selectedRubricId],
  );

  const weekCutoff = useMemo(() => isoDaysAgo(7), []);
  const weekLogs = useMemo(() => logs.filter((l) => (l.date || '') >= weekCutoff), [logs, weekCutoff]);

  const groupWeekCount = useMemo(() => {
    const map = new Map<number, number>();
    for (const l of weekLogs) {
      map.set(l.groupIndex, (map.get(l.groupIndex) ?? 0) + 1);
    }
    return map;
  }, [weekLogs]);

  const quietGroups = useMemo(
    () => pairs.filter((p) => (groupWeekCount.get(p.groupIndex) ?? 0) === 0),
    [pairs, groupWeekCount],
  );

  const visibleLogs = useMemo(() => {
    if (!logFilterGroupOnly || !activeGroup) return logs;
    return logs.filter((l) => l.groupIndex === activeGroup.groupIndex);
  }, [logs, logFilterGroupOnly, activeGroup]);

  const pagedLogs = usePaginatedList(visibleLogs, {
    initialSize: 10,
    pageSize: 10,
    resetKey: `${className}-${logFilterGroupOnly}-${activeGroup?.groupIndex ?? -1}`,
  });

  const selectGroup = (grp: MentorPairGroup) => {
    triggerSelectionHaptic();
    setSelectedGroupIdx(grp.groupIndex);
    setEditingRoles(false);
    setSelectedActor('');
    setSelectedPartner('');
  };

  const openRoleEditor = (grp: MentorPairGroup) => {
    triggerLightHaptic();
    setDraftMentors(Array.isArray(grp.mentors) ? [...grp.mentors] : []);
    setEditingRoles(true);
  };

  const toggleDraftMentor = (name: string) => {
    triggerSelectionHaptic();
    setDraftMentors((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  const handleCommitRoles = async () => {
    if (!activeGroup) return;
    const mentorSet = new Set(draftMentors);
    const apprentices = activeGroup.members.filter((m) => !mentorSet.has(m));
    await onSaveRoles(activeGroup.groupIndex, draftMentors, apprentices);
    setEditingRoles(false);
  };

  const handleSubmitCheckin = async (item: MentorRubricItem) => {
    if (!activeGroup) return;
    const fallbackActor =
      item.actor === 'mentor'
        ? activeGroup.mentors[0] || activeGroup.members[0]
        : item.actor === 'apprentice'
          ? activeGroup.apprentices[0] || activeGroup.members[0]
          : activeGroup.members[0];
    const actorName = (selectedActor && activeGroup.members.includes(selectedActor) ? selectedActor : fallbackActor) || '';
    if (!actorName) return;
    const partnerName =
      selectedPartner && selectedPartner !== actorName && activeGroup.members.includes(selectedPartner)
        ? selectedPartner
        : undefined;
    await onRecordCheckin({
      groupIndex: activeGroup.groupIndex,
      rubricId: item.id,
      label: item.label,
      actor: item.actor,
      actorName,
      partnerName,
      topic: topicNote.trim() || undefined,
      delta: item.delta,
      syncPoints,
    });
    setTopicNote('');
  };

  const renderGraphProposalCard = () => {
    if (!graphProposal) return null;
    const shownGroups = showAllProposals
      ? graphProposal.groups
      : graphProposal.groups.slice(0, 6);
    return (
      <Card variant="elevated" style={{ padding: spacing.md, gap: spacing.sm }}>
        <View style={styles.rowBetween}>
          <View style={styles.logTitleRow}>
            <SymbolIcon name="sparkles" size={15} color={colors.accent} />
            <Text style={[typography.headline, { color: colors.text }]}>
              全班图谱智能师徒方案预览
            </Text>
          </View>
          <Pressable onPress={() => setGraphProposal(null)} style={styles.textAction}>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>关闭</Text>
          </Pressable>
        </View>
        <View style={styles.chipWrap}>
          <Pill label={`共 ${graphProposal.groups.length} 组结对`} tone="accent" />
          <Pill label={`已避开 ${graphProposal.avoid_pairs_respected} 组冲突组合`} tone="neutral" />
          {graphProposal.complementary_matches > 0 ? (
            <Pill label={`${graphProposal.complementary_matches} 组薄弱互补`} tone="neutral" />
          ) : null}
          {graphProposal.buddy_matches > 0 ? (
            <Pill label={`${graphProposal.buddy_matches} 组延续互助搭档`} tone="neutral" />
          ) : null}
        </View>
        {graphProposal.groups.length === 0 ? (
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            当前班级图谱人数不足，无法生成师徒结对方案。
          </Text>
        ) : (
          <View style={{ gap: 6 }}>
            {shownGroups.map((g) => (
              <View
                key={g.groupIndex}
                style={[
                  styles.proposalRow,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.separator,
                    borderRadius: radii.md,
                  },
                ]}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                  {g.groupLabel}：师 {g.mentors.join('、')} ↔ 徒 {g.apprentices.join('、')}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>{g.reason}</Text>
              </View>
            ))}
            {graphProposal.groups.length > 6 ? (
              <Pressable
                onPress={() => setShowAllProposals((v) => !v)}
                style={{ alignSelf: 'flex-start', paddingVertical: 2 }}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  {showAllProposals
                    ? '收起部分分组'
                    : `展开查看全部 ${graphProposal.groups.length} 组`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
        <View style={styles.inlineBtns}>
          <Button
            title="取消"
            variant="secondary"
            size="sm"
            onPress={() => setGraphProposal(null)}
          />
          <View style={{ flex: 1 }}>
            <Button
              title={proposalLoading ? '应用中…' : '一键应用此智能结对方案'}
              icon="checkmark.circle.fill"
              size="sm"
              fullWidth
              disabled={busy || proposalLoading || graphProposal.groups.length === 0}
              onPress={() => void handleApplyGraphPairs()}
            />
          </View>
        </View>
      </Card>
    );
  };

  if (!state || pairs.length === 0) {
    return (
      <View style={{ gap: spacing.md }}>
        {renderGraphProposalCard()}
        <Card style={{ padding: spacing.xl, alignItems: 'center', gap: spacing.md }}>
          <SymbolIcon name="person.2" size={32} color={colors.accent} />
          <Text style={[typography.headline, { color: colors.text }]}>尚未同步师徒小组</Text>
          <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
            可直接按全班知识与关系图谱智能结对（自动避开冲突组合），或复用「{className}」座位表分组。
          </Text>
          <View style={styles.inlineBtns}>
            {onPreviewGraphPairs ? (
              <Button
                title={proposalLoading ? '计算中…' : '图谱智能结对'}
                icon="sparkles"
                onPress={() => void handlePreviewGraphPairs()}
                disabled={busy || proposalLoading}
              />
            ) : null}
            <Button
              title={busy ? '同步中…' : '从座位表同步小组'}
              variant={onPreviewGraphPairs ? 'secondary' : 'primary'}
              onPress={() => void onSyncFromSeating()}
              disabled={busy || proposalLoading}
            />
          </View>
        </Card>
      </View>
    );
  }

  const effectiveActor =
    selectedActor && activeGroup?.members.includes(selectedActor)
      ? selectedActor
      : activeRubric?.actor === 'mentor'
        ? activeGroup?.mentors[0] || activeGroup?.members[0] || ''
        : activeRubric?.actor === 'apprentice'
          ? activeGroup?.apprentices[0] || activeGroup?.members[0] || ''
          : activeGroup?.members[0] || '';

  return (
    <View style={{ gap: spacing.md }}>
      {renderGraphProposalCard()}
      {/* Summary & Toolbar */}
      <Card style={{ padding: spacing.md, gap: spacing.sm }}>
        <View style={styles.rowBetween}>
          <View style={{ gap: 2 }}>
            <Text style={[typography.headline, { color: colors.text }]}>
              {pairs.length} 个小组 · 近 7 天 {weekLogs.length} 条
            </Text>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              累计 {logs.length} 条师徒记录
              {state.syncedFromSeatingAt ? ` · 已同步分组` : ''}
            </Text>
          </View>
          <View style={styles.inlineBtns}>
            {onPreviewGraphPairs ? (
              <Pressable
                disabled={busy || proposalLoading}
                onPress={() => void handlePreviewGraphPairs()}
                style={[
                  styles.smallBtn,
                  {
                    borderRadius: radii.pill,
                    borderColor: colors.accent,
                    backgroundColor: colors.accentSoft,
                    opacity: busy || proposalLoading ? 0.55 : 1,
                  },
                ]}>
                <SymbolIcon name="sparkles" size={12} color={colors.accent} />
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                  {proposalLoading ? '计算中…' : '图谱智能结对'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={busy}
              onPress={() => void onSyncFromSeating()}
              style={[
                styles.smallBtn,
                { borderRadius: radii.pill, borderColor: colors.border, backgroundColor: colors.surfaceSoft },
              ]}>
              <SymbolIcon name="arrow.clockwise" size={12} color={colors.textMuted} />
              <Text style={[typography.caption1, { color: colors.text }]}>同步小组</Text>
            </Pressable>
            <Pressable
              disabled={busy || exportingPdf || pairs.length === 0}
              onPress={() => void handleExportMentorPdf()}
              style={[
                styles.smallBtn,
                {
                  borderRadius: radii.pill,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSoft,
                  opacity: busy || exportingPdf || pairs.length === 0 ? 0.5 : 1,
                },
              ]}>
              <SymbolIcon name="printer" size={12} color={colors.text} />
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                {exportingPdf ? '生成中…' : '打印结对表'}
              </Text>
            </Pressable>
            <Pressable
              disabled={busy || logs.length === 0}
              onPress={() => void onPushToComments()}
              style={[
                styles.smallBtn,
                {
                  borderRadius: radii.pill,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSoft,
                  opacity: busy || logs.length === 0 ? 0.5 : 1,
                },
              ]}>
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>写入评语证据</Text>
            </Pressable>
          </View>
        </View>
        {quietGroups.length > 0 && quietGroups.length < pairs.length ? (
          <Text style={[typography.caption1, { color: colors.textDim }]}>
            近 7 天暂无记录：{quietGroups.slice(0, 5).map((g) => g.groupLabel).join('、')}
            {quietGroups.length > 5 ? ` 等 ${quietGroups.length} 组` : ''}
          </Text>
        ) : null}
      </Card>

      {/* Group Selector Strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.groupStrip}>
        {pairs.map((grp) => {
          const active = activeGroup?.groupIndex === grp.groupIndex;
          const cnt = groupWeekCount.get(grp.groupIndex) ?? 0;
          return (
            <Pressable
              key={grp.groupIndex}
              onPress={() => selectGroup(grp)}
              style={[
                styles.groupTab,
                {
                  borderRadius: radii.md,
                  borderColor: active ? colors.accent : colors.border,
                  backgroundColor: active ? colors.accentSoft : colors.surface,
                },
              ]}>
              <Text
                style={[
                  typography.subheadline,
                  { color: active ? colors.accent : colors.text, fontWeight: active ? '700' : '500' },
                ]}>
                {grp.groupLabel}
              </Text>
              <Text style={[typography.caption1, { color: active ? colors.accent : colors.textDim }]}>
                {grp.mentors.length}师/{grp.apprentices.length}徒{cnt > 0 ? ` · ${cnt}次` : ''}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Active Group Panel */}
      {activeGroup ? (
        <Card style={{ padding: spacing.md, gap: spacing.md }}>
          <View style={styles.rowBetween}>
            <Text style={[typography.headline, { color: colors.text }]}>{activeGroup.groupLabel}</Text>
            {editingRoles ? (
              <View style={styles.inlineBtns}>
                <Pressable onPress={() => setEditingRoles(false)} style={styles.textAction}>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>取消</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => void handleCommitRoles()}
                  style={[styles.smallBtn, { borderRadius: radii.pill, backgroundColor: colors.accent }]}>
                  <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '600' }]}>保存角色</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => openRoleEditor(activeGroup)} style={styles.textAction}>
                <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>设置师徒角色</Text>
              </Pressable>
            )}
          </View>

          {editingRoles ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim }]}>
                点击成员切换「小师傅」与「小徒弟」：
              </Text>
              <View style={styles.chipWrap}>
                {activeGroup.members.map((name) => {
                  const isMentor = draftMentors.includes(name);
                  return (
                    <Pressable
                      key={name}
                      onPress={() => toggleDraftMentor(name)}
                      style={[
                        styles.memberChip,
                        {
                          borderRadius: radii.pill,
                          borderColor: isMentor ? colors.accent : colors.border,
                          backgroundColor: isMentor ? colors.accentSoft : colors.surfaceSoft,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          { color: isMentor ? colors.accent : colors.text, fontWeight: '600' },
                        ]}>
                        {isMentor ? '师' : '徒'} · {name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : (
            <>
              {/* Target actor selector */}
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim }]}>记录对象</Text>
                <View style={styles.chipWrap}>
                  {activeGroup.members.map((name) => {
                    const isMentor = activeGroup.mentors.includes(name);
                    const picked = effectiveActor === name;
                    return (
                      <Pressable
                        key={name}
                        onPress={() => {
                          triggerSelectionHaptic();
                          setSelectedActor(name);
                          if (selectedPartner === name) setSelectedPartner('');
                        }}
                        style={[
                          styles.memberChip,
                          {
                            borderRadius: radii.pill,
                            borderColor: picked ? colors.accent : colors.border,
                            backgroundColor: picked ? colors.accent : colors.surfaceSoft,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: picked ? '#FFFFFF' : colors.text,
                              fontWeight: picked ? '700' : '500',
                            },
                          ]}>
                          {isMentor ? '师' : '徒'} {name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Optional partner selector */}
              {activeGroup.members.length >= 2 ? (
                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textDim }]}>结对同伴（可选）</Text>
                  <View style={styles.chipWrap}>
                    {activeGroup.members
                      .filter((n) => n !== effectiveActor)
                      .map((name) => {
                        const picked = selectedPartner === name;
                        return (
                          <Pressable
                            key={name}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSelectedPartner(picked ? '' : name);
                            }}
                            style={[
                              styles.partnerChip,
                              {
                                borderRadius: radii.pill,
                                borderColor: picked ? colors.accent : colors.border,
                                backgroundColor: picked ? colors.accentSoft : 'transparent',
                              },
                            ]}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: picked ? colors.accent : colors.textMuted },
                              ]}>
                              {name}
                            </Text>
                          </Pressable>
                        );
                      })}
                  </View>
                </View>
              ) : null}

              {/* Rubric chips */}
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textDim }]}>
                  记录维度（可随时让小派自定义增删）
                </Text>
                <View style={styles.chipWrap}>
                  {rubric.map((item) => {
                    const picked = activeRubric?.id === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        disabled={busy}
                        onPress={() => {
                          triggerSelectionHaptic();
                          setSelectedRubricId(item.id);
                        }}
                        style={[
                          styles.rubricChip,
                          {
                            borderRadius: radii.md,
                            borderColor: picked ? colors.accent : colors.border,
                            backgroundColor: picked ? colors.accentSoft : colors.surfaceSoft,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.subheadline,
                            { color: picked ? colors.accent : colors.text, fontWeight: picked ? '600' : '500' },
                          ]}>
                          {item.label}
                        </Text>
                        {item.delta !== 0 ? (
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            {item.delta > 0 ? `+${item.delta}` : item.delta}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                <TextInput
                  value={topicNote}
                  onChangeText={setTopicNote}
                  placeholder={activeRubric?.needNote ? '提问内容或题号（可选，如：第5题移项）' : '补充备注（可选）'}
                  placeholderTextColor={colors.textDim}
                  style={[
                    styles.input,
                    {
                      borderRadius: radii.md,
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSoft,
                      color: colors.text,
                    },
                  ]}
                  maxLength={120}
                />

                <View style={styles.rowBetween}>
                  <View style={styles.switchRow}>
                    <Switch
                      value={syncPoints}
                      onValueChange={setSyncPoints}
                      trackColor={{ false: colors.border, true: colors.accent }}
                    />
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      同步加积分（撤销时一并回退）
                    </Text>
                  </View>
                  {activeRubric ? (
                    <Button
                      title={busy ? '记录中…' : `记 1 次`}
                      onPress={() => void handleSubmitCheckin(activeRubric)}
                      disabled={busy || !effectiveActor}
                      size="sm"
                    />
                  ) : null}
                </View>
              </View>
            </>
          )}
        </Card>
      ) : null}

      {/* Check-in Logs with true pagination */}
      <View style={{ gap: spacing.xs }}>
        <View style={styles.rowBetween}>
          <SectionHeader title={`记录流水（${visibleLogs.length}）`} />
          {activeGroup ? (
            <Pressable
              onPress={() => {
                triggerSelectionHaptic();
                setLogFilterGroupOnly((v) => !v);
              }}>
              <Text style={[typography.caption1, { color: colors.accent }]}>
                {logFilterGroupOnly ? '看全班' : `仅看${activeGroup.groupLabel}`}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {visibleLogs.length === 0 ? (
          <Card style={{ padding: spacing.lg, alignItems: 'center' }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>暂无师徒互动记录</Text>
          </Card>
        ) : (
          <Card style={{ overflow: 'hidden' }}>
            {pagedLogs.visibleItems.map((log, idx) => (
              <View
                key={log.id}
                style={[
                  styles.logRow,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                ]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.logTitleRow}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                      {log.actorName}
                      {log.partnerName ? ` ↔ ${log.partnerName}` : ''}
                    </Text>
                    <Pill label={log.label} tone="accent" />
                    {log.pointsLogId && typeof log.delta === 'number' ? (
                      <Pill label={`积分 ${log.delta > 0 ? `+${log.delta}` : log.delta}`} tone="neutral" />
                    ) : null}
                  </View>
                  {log.topic ? (
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>{log.topic}</Text>
                  ) : null}
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    {log.groupLabel} · {log.date} {String(log.time || '').slice(11, 16)}
                  </Text>
                </View>
                <Pressable
                  disabled={busy}
                  onPress={() => void onUndoLog(log.id)}
                  hitSlop={8}
                  style={styles.undoBtn}>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>撤销</Text>
                </Pressable>
              </View>
            ))}
            <View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
              <ListFoldFooter
                totalCount={pagedLogs.totalCount}
                visibleCount={pagedLogs.visibleCount}
                initialSize={pagedLogs.initialSize}
                nextStep={pagedLogs.nextStep}
                hasMore={pagedLogs.hasMore}
                canCollapse={pagedLogs.canCollapse}
                currentPage={pagedLogs.currentPage}
                totalPages={pagedLogs.totalPages}
                onLoadMore={pagedLogs.nextPage}
                onCollapse={pagedLogs.prevPage}
                onPageChange={pagedLogs.goToPage}
                unitLabel="条"
              />
            </View>
          </Card>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
  },
  textAction: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  groupStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  groupTab: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    gap: 2,
    minWidth: 82,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  memberChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
  },
  partnerChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  rubricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  logTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  undoBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  proposalRow: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
});
