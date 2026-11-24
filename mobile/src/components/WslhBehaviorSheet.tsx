import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhBehaviorListQuery,
  useWslhBehaviorRulesQuery,
  useWslhBehaviorSummaryQuery,
  useWslhCreateBehaviorMutation,
  useWslhStudentsQuery,
  useWslhVoidBehaviorMutation,
} from '@/api/wslh/queries';
import type { WslhBehaviorRecord, WslhBehaviorRule } from '@/api/wslh/types';
import {
  enqueueOfflineHomeroomAction,
  isLikelyNetworkError,
} from '@/state/offlineQueue';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  EmptyState,
  GroupedList,
  Pill,
  Row,
  SearchField,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getTodayIso } from '@/utils/date';

const FALLBACK_RULES: WslhBehaviorRule[] = [
  { key: 'class_participation', ruleKey: 'class_participation', label: '课堂参与', direction: 'positive', defaultPoints: 1 },
  { key: 'learning_progress', ruleKey: 'learning_progress', label: '学习进步', direction: 'positive', defaultPoints: 2 },
  { key: 'homework_complete', ruleKey: 'homework_complete', label: '作业完成', direction: 'positive', defaultPoints: 1 },
  { key: 'peer_help', ruleKey: 'peer_help', label: '互助表现', direction: 'positive', defaultPoints: 2 },
  { key: 'class_discipline', ruleKey: 'class_discipline', label: '课堂纪律', direction: 'negative', defaultPoints: -1 },
  { key: 'homework_missing', ruleKey: 'homework_missing', label: '作业未交', direction: 'negative', defaultPoints: -1 },
];

interface WslhBehaviorSheetProps {
  visible: boolean;
  onClose: () => void;
  initialStudentId?: string | null;
}

export function WslhBehaviorSheet({
  visible,
  onClose,
  initialStudentId = null,
}: WslhBehaviorSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassId, activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'record' | 'history' | 'ranking'>('record');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialStudentId ? [initialStudentId] : [],
  );
  const [selectedRuleKey, setSelectedRuleKey] = useState<string>('class_participation');
  const [customPoints, setCustomPoints] = useState<number | null>(null);
  const [fact, setFact] = useState('');

  const studentsQuery = useWslhStudentsQuery(visible);
  const rulesQuery = useWslhBehaviorRulesQuery(visible);
  const historyQuery = useWslhBehaviorListQuery(undefined, visible && tab === 'history');
  const summaryQuery = useWslhBehaviorSummaryQuery(visible && tab === 'ranking');
  const createMutation = useWslhCreateBehaviorMutation();
  const voidMutation = useWslhVoidBehaviorMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );

  const rules = useMemo(() => {
    const raw = Array.isArray(rulesQuery.data) && rulesQuery.data.length > 0
      ? rulesQuery.data
      : FALLBACK_RULES;
    return raw.map((r) => {
      const normalizedKey = r.key || r.ruleKey || r.label;
      return {
        ...r,
        key: normalizedKey,
        ruleKey: normalizedKey,
      };
    });
  }, [rulesQuery.data]);

  const activeRule = useMemo(
    () => rules.find((r) => r.key === selectedRuleKey) ?? rules[0],
    [rules, selectedRuleKey],
  );

  const effectivePoints = customPoints ?? activeRule?.defaultPoints ?? 1;

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (!q) return true;
      return st.name.toLowerCase().includes(q) || String(st.no ?? '').includes(q);
    });
  }, [search, students]);

  const toggleStudent = (sid: string) => {
    triggerSelectionHaptic();
    setSelectedIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid],
    );
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0 || !activeRule) {
      triggerErrorHaptic();
      showToast('请先选择至少 1 名学生', 'warning');
      return;
    }
    if (effectivePoints === 0) {
      triggerErrorHaptic();
      showToast('积分分值不能为 0', 'warning');
      return;
    }
    try {
      await createMutation.mutateAsync({
        studentIds: selectedIds,
        behaviorKey: activeRule.key,
        behaviorLabel: activeRule.label,
        points: effectivePoints,
        fact: fact.trim() || undefined,
        occurredAt: getTodayIso(),
      });
      triggerSuccessHaptic();
      showToast(
        `已为 ${selectedIds.length} 名学生记分（${effectivePoints > 0 ? `+${effectivePoints}` : effectivePoints} 分）`,
        'success',
      );
      setSelectedIds([]);
      setFact('');
      setCustomPoints(null);
    } catch (err) {
      if (isLikelyNetworkError(err) && activeClassId && activeRule) {
        const tok = `beh-off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        await enqueueOfflineHomeroomAction({
          id: tok,
          kind: 'behavior_create',
          label: `行为积分 · ${activeRule.label}（${selectedIds.length}人）`,
          createdAt: Date.now(),
          payload: {
            classId: activeClassId,
            studentIds: selectedIds,
            behaviorKey: activeRule.key,
            behaviorLabel: activeRule.label,
            points: effectivePoints,
            fact: fact.trim() || undefined,
            occurredAt: getTodayIso(),
            requestToken: tok,
          },
        });
        setSelectedIds([]);
        setFact('');
        setCustomPoints(null);
        triggerSuccessHaptic();
        showToast('当前弱网，积分记录已存入离线待传队列，联网后自动补传', 'info');
        return;
      }
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '记分失败', 'error');
    }
  };

  const confirmVoid = (rec: WslhBehaviorRecord) => {
    const recId = rec.recordId || rec._id || rec.id || '';
    if (!recId) return;
    Alert.alert('撤销此条积分', `确认作废「${rec.behaviorLabel}（${rec.points > 0 ? `+${rec.points}` : rec.points} 分）」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '确认作废',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await voidMutation.mutateAsync({
                recordId: recId,
                reason: '教师在 EduPi 手动撤销',
                expectedVersion: rec.version,
              });
              triggerSuccessHaptic();
              showToast('已撤销该积分记录', 'success');
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '撤销失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const rankingRows = useMemo(() => {
    const list =
      summaryQuery.data?.studentStats ||
      summaryQuery.data?.studentTotals ||
      summaryQuery.data?.students ||
      [];
    return [...list].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  }, [summaryQuery.data]);

  return (
    <Sheet
      visible={visible}
      title={`行为积分${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'record' | 'history' | 'ranking'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'record', label: '快速记分' },
            { value: 'history', label: '近期流水' },
            { value: 'ranking', label: '积分排行' },
          ]}
        />

        {tab === 'record' ? (
          <View style={{ gap: spacing.md }}>
            {/* Rule Selection */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="选择行为项目" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {rules.map((rule) => {
                  const active = activeRule?.ruleKey === rule.ruleKey;
                  const pts = rule.defaultPoints;
                  return (
                    <Pressable
                      key={rule.ruleKey}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setSelectedRuleKey(rule.ruleKey);
                        setCustomPoints(null);
                      }}
                      style={[
                        styles.ruleChip,
                        {
                          borderRadius: radii.md,
                          backgroundColor: active ? colors.text : colors.surfaceSoft,
                          borderColor: active ? colors.text : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.footnote,
                          {
                            color: active ? colors.canvas : colors.text,
                            fontWeight: active ? '600' : '500',
                          },
                        ]}>
                        {rule.label} {pts > 0 ? `+${pts}` : pts}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Points Stepper */}
            <View
              style={[
                styles.stepperRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <Text style={[typography.footnote, { color: colors.textMuted, flex: 1 }]}>
                本次分值
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  // apiCore behavior.create rejects points === 0 (INVALID_POINTS), jump 1 -> -1 directly
                  const next = effectivePoints === 1 ? -1 : Math.max(-20, effectivePoints - 1);
                  setCustomPoints(next);
                }}
                style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[typography.headline, { color: colors.text }]}>−</Text>
              </Pressable>
              <Text
                style={[
                  typography.headline,
                  styles.pointsValue,
                  { color: effectivePoints >= 0 ? colors.accent : colors.danger },
                ]}>
                {effectivePoints > 0 ? `+${effectivePoints}` : effectivePoints}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  const next = effectivePoints === -1 ? 1 : Math.min(20, effectivePoints + 1);
                  setCustomPoints(next);
                }}
                style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[typography.headline, { color: colors.text }]}>+</Text>
              </Pressable>
            </View>

            {/* Fact Note */}
            <TextInput
              value={fact}
              onChangeText={setFact}
              placeholder="补充具体事实描述（可选，例如：主动帮助同桌订正错题）"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />

            {/* Multi-Select Students */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader
                title={`选择学生（已选 ${selectedIds.length} 人）`}
                actionLabel={selectedIds.length > 0 ? '清空' : undefined}
                onAction={() => setSelectedIds([])}
              />
              <SearchField value={search} onChangeText={setSearch} placeholder="搜索姓名或学号" />
              <View style={styles.studentGrid}>
                {filteredStudents.map((st) => {
                  const sid = st._id || st.id || '';
                  const picked = selectedIds.includes(sid);
                  return (
                    <Pressable
                      key={sid}
                      accessibilityRole="button"
                      onPress={() => toggleStudent(sid)}
                      style={[
                        styles.studentPill,
                        {
                          borderRadius: radii.sm,
                          backgroundColor: picked ? colors.accent : colors.surfaceSoft,
                          borderColor: picked ? colors.accent : colors.border,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          typography.footnote,
                          {
                            color: picked ? '#FFFFFF' : colors.text,
                            fontWeight: picked ? '600' : '400',
                          },
                        ]}>
                        {st.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Button
              title={
                createMutation.isPending
                  ? '正在写入积分…'
                  : `确认记分（已选 ${selectedIds.length} 人 · ${effectivePoints > 0 ? `+${effectivePoints}` : effectivePoints} 分）`
              }
              icon="checkmark"
              loading={createMutation.isPending}
              disabled={selectedIds.length === 0 || createMutation.isPending}
              onPress={() => void handleSubmit()}
              fullWidth
              size="lg"
            />
          </View>
        ) : tab === 'history' ? (
          historyQuery.isLoading ? (
            <SkeletonCard lines={3} />
          ) : (historyQuery.data ?? []).length > 0 ? (
            <GroupedList variant="flat" footer="点击任意有效记录可撤销作废，小程序实时同步。">
              {(historyQuery.data ?? []).map((rec) => {
                const sid = rec.recordId || rec._id || rec.id || '';
                const names =
                  rec.studentSnapshots?.map((s) => s.name).filter(Boolean).join('、') ||
                  rec.studentNames?.join('、') ||
                  rec.studentName ||
                  '学生';
                const voided = rec.status === 'voided';
                return (
                  <Row
                    key={sid}
                    title={`${names} · ${rec.behaviorLabel}`}
                    subtitle={[rec.occurredAt?.slice(0, 10), rec.fact].filter(Boolean).join(' · ')}
                    trailing={
                      <Pill
                        label={
                          voided
                            ? '已作废'
                            : `${rec.points > 0 ? `+${rec.points}` : rec.points} 分`
                        }
                        tone={!voided && rec.points > 0 ? 'accent' : 'neutral'}
                      />
                    }
                    onPress={
                      voided
                        ? undefined
                        : () => {
                            triggerLightHaptic();
                            confirmVoid(rec);
                          }
                    }
                  />
                );
              })}
            </GroupedList>
          ) : (
            <EmptyState icon="rosette" title="暂无行为积分记录" />
          )
        ) : summaryQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : rankingRows.length > 0 ? (
          <GroupedList variant="flat">
            {rankingRows.map((row, idx) => {
              const recCount = row.recordCount ?? row.count;
              return (
                <Row
                  key={row.studentId || `${row.studentName}-${idx}`}
                  title={`${idx + 1}. ${row.studentName}`}
                  subtitle={recCount ? `共 ${recCount} 条记录` : undefined}
                  trailing={
                    <Pill
                      label={`${row.points > 0 ? `+${row.points}` : row.points} 分`}
                      tone={row.points > 0 ? 'accent' : 'neutral'}
                    />
                  }
                />
              );
            })}
          </GroupedList>
        ) : (
          <EmptyState icon="chart.bar.xaxis" title="暂无积分排行数据" />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  ruleChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointsValue: {
    minWidth: 42,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  studentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  studentPill: {
    width: '23.2%',
    paddingHorizontal: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
