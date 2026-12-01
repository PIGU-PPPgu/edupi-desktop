// EduPi Core v2 (e635ef58) Capabilities Hub:
//   Tab 1: Core v2 Microkernel, 5 Official Capability Packages & Anticipatory Ready-for-Review Queue
//   Tab 2: Evidence-Backed Memory Recall + Same-Name Student Confirmation
//   Tab 3: Parent Communication Recipient Confirmation (external_send: false)
//   Tab 4: Structured Lesson Reflection Lifecycle
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import {
  fetchCoreAutonomy,
  fetchCoreCatalog,
  fetchCorePreparations,
  fetchCoreReflections,
  fetchCoreV2Anticipatory,
  fetchParentConfirmations,
  mutateCorePreparationApi,
  mutateCoreReflectionApi,
  mutateParentConfirmationApi,
  runCoreMemoryRecallApi,
  updateCoreV2AnticipatoryPrefs,
  type AnticipatoryScenarioId,
  type CoreAutonomousEngineItem,
  type CoreCapabilityPackageItem,
  type CoreLessonReflectionRecord,
  type CoreMemoryRecallResult,
  type CoreParentConfirmationRecord,
  type CorePreparationRunRecord,
  type CoreV2AnticipatoryPayload,
} from '@/api';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

type CoreTab = 'packages' | 'recall' | 'parent' | 'reflection';

export function CoreCapabilitiesSheet({
  visible,
  onClose,
  initialTab = 'packages',
  initialQuery = '',
}: {
  visible: boolean;
  onClose: () => void;
  initialTab?: CoreTab;
  initialQuery?: string;
}) {
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [tab, setTab] = useState<CoreTab>(initialTab);
  const [loading, setLoading] = useState(false);

  // Packages & Preparation queue
  const [packages, setPackages] = useState<CoreCapabilityPackageItem[]>([]);
  const [coreCommit, setCoreCommit] = useState<string>('e635ef58');
  const [totalExtensions, setTotalExtensions] = useState<number>(1);
  const [microkernelToolCount, setMicrokernelToolCount] = useState<number>(8);
  const [autonomousEngines, setAutonomousEngines] = useState<CoreAutonomousEngineItem[]>([]);
  const [desktopOnline, setDesktopOnline] = useState<boolean>(false);
  const [anticipatory, setAnticipatory] = useState<CoreV2AnticipatoryPayload | null>(null);
  const [savingAnticipatory, setSavingAnticipatory] = useState<boolean>(false);
  const [runs, setRuns] = useState<CorePreparationRunRecord[]>([]);
  const [pkgClass, setPkgClass] = useState('');
  const [pkgNote, setPkgNote] = useState('');
  const [runningCapId, setRunningCapId] = useState<string | null>(null);

  // R04 Recall
  const [recallQuery, setRecallQuery] = useState(initialQuery);
  const [recallBusy, setRecallBusy] = useState(false);
  const [recallResult, setRecallResult] = useState<CoreMemoryRecallResult | null>(null);

  // Parent recipient confirmations
  const [confirmations, setConfirmations] = useState<CoreParentConfirmationRecord[]>([]);
  const [parentStuName, setParentStuName] = useState('');
  const [parentLabel, setParentLabel] = useState('');
  const [parentDraft, setParentDraft] = useState('');
  const [parentBusy, setParentBusy] = useState(false);

  // Structured lesson reflections
  const [reflections, setReflections] = useState<CoreLessonReflectionRecord[]>([]);
  const [reflTitle, setReflTitle] = useState('');
  const [reflClass, setReflClass] = useState('');
  const [reflTextById, setReflTextById] = useState<Record<string, string>>({});
  const [reflBusy, setReflBusy] = useState(false);

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible && !prevVisible) {
    setPrevVisible(true);
    setTab(initialTab);
    if (initialQuery) setRecallQuery(initialQuery);
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const loadAll = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [catRes, prepRes, confRes, reflRes, autoRes, antiRes] = await Promise.all([
        fetchCoreCatalog(workspaceId),
        fetchCorePreparations(workspaceId),
        fetchParentConfirmations(workspaceId),
        fetchCoreReflections(workspaceId),
        fetchCoreAutonomy(workspaceId).catch(() => null),
        fetchCoreV2Anticipatory(workspaceId).catch(() => null),
      ]);
      setPackages(catRes.capabilities || []);
      if (catRes.core_commit) setCoreCommit(catRes.core_commit.slice(0, 8));
      if (typeof catRes.total_extensions === 'number') setTotalExtensions(catRes.total_extensions);
      if (catRes.core_v2_architecture?.microkernel_tools?.length) {
        setMicrokernelToolCount(catRes.core_v2_architecture.microkernel_tools.length);
      }
      setAutonomousEngines(autoRes?.engines || catRes.autonomous_engines || []);
      setDesktopOnline(Boolean(autoRes?.desktop_online));
      if (antiRes) setAnticipatory(antiRes);
      setRuns(prepRes.runs || []);
      setConfirmations(confRes.confirmations || []);
      setReflections(reflRes.reflections || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载 Core 能力数据失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, workspaceId]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll, visible]);

  const handleToggleAnticipatoryScenario = async (
    scenarioId: AnticipatoryScenarioId,
    nextVal: boolean,
  ) => {
    if (!workspaceId || savingAnticipatory) return;
    setSavingAnticipatory(true);
    try {
      const updated = await updateCoreV2AnticipatoryPrefs(workspaceId, {
        scenario_switches: { [scenarioId]: nextVal },
      });
      setAnticipatory(updated);
      triggerLightHaptic();
      showToast(nextVal ? '已开启该场景提前备稿' : '已暂停该场景提前备稿', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新提前备稿设置失败', 'error');
    } finally {
      setSavingAnticipatory(false);
    }
  };

  const handleRunPackage = async (cap: CoreCapabilityPackageItem) => {
    if (!workspaceId || runningCapId) return;
    setRunningCapId(cap.capability_id);
    try {
      await mutateCorePreparationApi(workspaceId, {
        op: 'run_capability',
        capabilityId: cap.capability_id,
        title: `${cap.title}${pkgClass.trim() ? ` · ${pkgClass.trim()}` : ''}`,
        className: pkgClass.trim() || undefined,
        contextNote: pkgNote.trim() || undefined,
      });
      triggerSuccessHaptic();
      showToast(`已生成「${cap.title}」内部草稿`, 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '执行能力包失败', 'error');
    } finally {
      setRunningCapId(null);
    }
  };

  const [mutatingRunId, setMutatingRunId] = useState<string | null>(null);

  const handleMutateRun = async (runId: string, op: 'cancel' | 'retry') => {
    if (!workspaceId || mutatingRunId) return;
    setMutatingRunId(runId);
    try {
      await mutateCorePreparationApi(workspaceId, { op, runId });
      triggerSuccessHaptic();
      showToast(op === 'cancel' ? '已取消该准备任务' : '已重新执行该准备任务', 'success');
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setMutatingRunId(null);
    }
  };

  const handleRecall = async (confirmedStudentId?: string) => {
    if (!workspaceId || !recallQuery.trim() || recallBusy) return;
    setRecallBusy(true);
    try {
      const res = await runCoreMemoryRecallApi(workspaceId, {
        query: recallQuery.trim(),
        confirmedStudentId: confirmedStudentId || null,
      });
      setRecallResult(res);
      triggerLightHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '溯源回忆失败', 'error');
    } finally {
      setRecallBusy(false);
    }
  };

  const handleCreateParentConfirm = async () => {
    if (!workspaceId || !parentStuName.trim() || parentBusy) return;
    setParentBusy(true);
    try {
      await mutateParentConfirmationApi(workspaceId, {
        op: 'create',
        studentName: parentStuName.trim(),
        recipientLabel: parentLabel.trim() || `${parentStuName.trim()}家长`,
        messageDraft: parentDraft.trim() || undefined,
      });
      triggerSuccessHaptic();
      showToast('已创建家长沟通防错发确认卡', 'success');
      setParentStuName('');
      setParentLabel('');
      setParentDraft('');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '创建失败', 'error');
    } finally {
      setParentBusy(false);
    }
  };

  const handleParentDecision = async (c: CoreParentConfirmationRecord, op: 'confirm_recipient' | 'cancel') => {
    if (!workspaceId || parentBusy) return;
    setParentBusy(true);
    try {
      await mutateParentConfirmationApi(workspaceId, { op, confirmationId: c.confirmation_id });
      if (op === 'confirm_recipient') {
        await copyTextToClipboard(c.message_draft);
        triggerSuccessHaptic();
        showToast('收件人已核对并复制草稿（系统不自动外发）', 'success');
      } else {
        triggerLightHaptic();
        showToast('已取消该条家长确认卡', 'info');
      }
      await loadAll();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setParentBusy(false);
    }
  };

  const handleRegisterReflection = async () => {
    if (!workspaceId || !reflTitle.trim() || reflBusy) return;
    setReflBusy(true);
    try {
      await mutateCoreReflectionApi(workspaceId, {
        op: 'register',
        lessonTitle: reflTitle.trim(),
        className: reflClass.trim() || undefined,
      });
      triggerSuccessHaptic();
      setReflTitle('');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '登记课节失败', 'error');
    } finally {
      setReflBusy(false);
    }
  };

  const handleAdvanceReflection = async (r: CoreLessonReflectionRecord) => {
    if (!workspaceId) return;
    setReflBusy(true);
    try {
      if (r.stage === 'registered') {
        await mutateCoreReflectionApi(workspaceId, {
          op: 'capture_completion',
          reflectionId: r.reflection_id,
          completionStatus: 'completed',
          completionNote: reflTextById[r.reflection_id]?.trim() || '按计划完成课堂教学',
        });
      } else if (r.stage === 'completion_captured') {
        await mutateCoreReflectionApi(workspaceId, {
          op: 'capture_content',
          reflectionId: r.reflection_id,
          reflectionContent:
            reflTextById[r.reflection_id]?.trim() || '本节重难点讲解清晰，下节课补充 2 道分层变式练习。',
          nextAdjustments: ['下节前 5 分钟复盘易错点'],
        });
      } else if (r.stage === 'content_captured') {
        await mutateCoreReflectionApi(workspaceId, {
          op: 'review',
          reflectionId: r.reflection_id,
          reviewDecision: 'accepted',
        });
      }
      triggerSuccessHaptic();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '推进复盘状态失败', 'error');
    } finally {
      setReflBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Core 能力中枢" scrollable>
      <View style={{ gap: spacing.md, paddingBottom: spacing.xl }}>
        <SegmentedControl<CoreTab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'packages', label: '能力包' },
            { value: 'recall', label: '溯源回忆' },
            { value: 'parent', label: '防错发' },
            { value: 'reflection', label: '复盘流' },
          ]}
        />

        {loading && tab !== 'recall' ? <SkeletonCard lines={3} /> : null}

        {tab === 'packages' ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="md">
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  Core v2 ({coreCommit}) · 极简微内核（{totalExtensions} 核心扩展 / {microkernelToolCount} 工具）· {packages.length || 5} 大能力包，全部仅产出内部待审草稿，绝不自动外发
                </Text>
                {autonomousEngines.length > 0 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    {autonomousEngines.map((eng) => (
                      <Pill
                        key={eng.id}
                        label={eng.title}
                        tone={eng.tier === 'Core v2' || desktopOnline ? 'success' : 'neutral'}
                        size="sm"
                      />
                    ))}
                    <Pill
                      label={desktopOnline ? '电脑端已联动' : '云端独立运行中'}
                      tone={desktopOnline ? 'success' : 'accent'}
                      size="sm"
                    />
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: 4 }}>
                  <TextInput
                    value={pkgClass}
                    onChangeText={setPkgClass}
                    placeholder="班级（可选，如 705班）"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                  <TextInput
                    value={pkgNote}
                    onChangeText={setPkgNote}
                    placeholder="补充说明（可选）"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 1.4, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                </View>
              </View>
            </Card>

            {anticipatory ? (
              <Card variant="soft" padding="md">
                <View style={{ gap: spacing.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                      校历提前备好（提前 1–7 天）
                    </Text>
                    <Pill
                      label={`今日配额 ${anticipatory.budget_state.runs_used}/${anticipatory.budget_state.daily_max_runs}`}
                      tone="accent"
                      size="sm"
                    />
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>
                    根据校历和截止日期静默备好待审文档，先核查防串档再交给你查看，绝不自动发给家长。
                  </Text>

                  {anticipatory.scheduled.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                        即将自动备好（{anticipatory.scheduled.length} 项）
                      </Text>
                      {anticipatory.scheduled.slice(0, 4).map((item) => (
                        <View
                          key={item.event_key}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            paddingVertical: 6,
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.border,
                          }}>
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.footnote, { color: colors.text, fontWeight: '500' }]} numberOfLines={1}>
                              {item.title}
                            </Text>
                            <Text style={[typography.caption2, { color: colors.textDim }]}>
                              {item.scenario_title} · 截止 {item.due_date}（还有 {item.days_until} 天）
                            </Text>
                          </View>
                          <Pill label="待备稿" tone="accent" size="sm" />
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {anticipatory.ready_artifacts.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                        近期待审成品（{anticipatory.ready_artifacts.length} 份）
                      </Text>
                      {anticipatory.ready_artifacts.slice(0, 3).map((art) => (
                        <View
                          key={art.artifact_id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            paddingVertical: 6,
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.border,
                          }}>
                          <Text style={[typography.footnote, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                            {art.title}
                          </Text>
                          <Pill label="待审阅" tone="success" size="sm" />
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View style={{ gap: 6 }}>
                    {anticipatory.scenarios.map((sc) => (
                      <View
                        key={sc.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          paddingTop: 6,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                        }}>
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '500' }]}>
                            {sc.title} · 提前 {sc.lead_days} 天
                          </Text>
                          <Text style={[typography.caption2, { color: colors.textDim }]} numberOfLines={1}>
                            {sc.summary}
                          </Text>
                        </View>
                        <Switch
                          value={sc.enabled}
                          disabled={savingAnticipatory}
                          onValueChange={(v) => void handleToggleAnticipatoryScenario(sc.id, v)}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              </Card>
            ) : null}

            {packages.map((cap) => (
              <Card key={cap.capability_id} variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                    {cap.title}
                  </Text>
                  <Pill label={`风险:${cap.risk_level}`} tone="neutral" size="sm" />
                </View>
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 4 }]}>
                  产出：{cap.deliverables.map((d) => d.title).join(' · ')}
                </Text>
                <View style={{ marginTop: spacing.sm }}>
                  <Button
                    title={runningCapId === cap.capability_id ? '生成中…' : '运行能力包（草稿）'}
                    size="sm"
                    loading={runningCapId === cap.capability_id}
                    onPress={() => void handleRunPackage(cap)}
                  />
                </View>
              </Card>
            ))}

            <SectionHeader title={`课前准备与能力队列（${runs.length}）`} />
            {runs.length === 0 ? (
              <EmptyState title="暂无准备队列记录" message="点击上方任意能力包即可生成带证据缺口清单的草稿。" />
            ) : (
              runs.slice(0, 8).map((r) => (
                <Card key={r.run_id} variant="soft" padding="md">
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Pill
                      label={`${r.status} · 第${r.attempt}次`}
                      tone={r.status === 'completed' ? 'success' : r.status === 'cancelled' ? 'neutral' : 'accent'}
                      size="sm"
                    />
                  </View>
                  {r.deliverables_json?.[0]?.content ? (
                    <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 6, lineHeight: 18 }]} numberOfLines={5}>
                      {r.deliverables_json[0].content}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.sm }}>
                    {r.deliverables_json?.[0]?.content ? (
                      <Button
                        title="复制草稿"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          const full = r.deliverables_json.map((d) => d.content).join('\n\n---\n\n');
                          void copyTextToClipboard(full);
                          showToast('已复制全部草稿交付件', 'success');
                        }}
                      />
                    ) : null}
                    {r.status !== 'cancelled' ? (
                      <Button title="取消" size="sm" variant="secondary" onPress={() => void handleMutateRun(r.run_id, 'cancel')} />
                    ) : null}
                    <Button title="重试" size="sm" variant="secondary" onPress={() => void handleMutateRun(r.run_id, 'retry')} />
                  </View>
                </Card>
              ))
            )}
          </View>
        ) : null}

        {tab === 'recall' ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="md">
              <Text style={[typography.caption1, { color: colors.textMuted, marginBottom: 8 }]}>
                Core R04 溯源核验：优先调用在线桌面 Core Daemon，离线走云端同源证据检索；遇到同名学生先确认身份防串档。
              </Text>
              <TextInput
                value={recallQuery}
                onChangeText={setRecallQuery}
                placeholder="输入问题，例如：某同学近期作业或课堂观察有哪些？"
                placeholderTextColor={colors.textDim}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
              />
              <View style={{ marginTop: spacing.sm }}>
                <Button title={recallBusy ? '正在溯源核验…' : '带证据链回忆'} loading={recallBusy} onPress={() => void handleRecall()} fullWidth />
              </View>
            </Card>

            {recallResult ? (
              <Card variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Pill
                    label={recallResult.desktop_bridged ? '桌面 Core 实机核验' : '云端 Core R04 核验'}
                    tone="accent"
                    size="sm"
                  />
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {recallResult.evidences.length} 条原始证据
                  </Text>
                </View>
                <Text style={[typography.footnote, { color: colors.text, marginTop: spacing.sm, lineHeight: 20 }]}>
                  {recallResult.answer}
                </Text>

                {recallResult.needs_person_confirmation && Array.isArray(recallResult.ambiguous_persons) ? (
                  <View style={{ gap: 8, marginTop: spacing.sm }}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      请先确认具体是哪位「{recallResult.ambiguous_name}」：
                    </Text>
                    {recallResult.ambiguous_persons.map((p) => (
                      <Pressable
                        key={p.student_id}
                        onPress={() => void handleRecall(p.student_id)}
                        style={[styles.personPick, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md }]}>
                        <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>{p.name}</Text>
                        <Pill label={p.class_name || '默认班'} tone="accent" size="sm" />
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {recallResult.evidences.length > 0 ? (
                  <View style={{ gap: 8, marginTop: spacing.md }}>
                    <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                      原文证据片段
                    </Text>
                    {recallResult.evidences.map((ev) => (
                      <View
                        key={ev.evidence_id}
                        style={[styles.evidenceBox, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                            {ev.title}
                          </Text>
                          {ev.observed_on ? (
                            <Text style={[typography.caption2, { color: colors.textDim }]}>{ev.observed_on}</Text>
                          ) : null}
                        </View>
                        <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 3, lineHeight: 17 }]}>
                          {ev.excerpt}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Card>
            ) : null}
          </View>
        ) : null}

        {tab === 'parent' ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="md">
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  Core 防错发约束：起草家长消息必须先锁定学生与收件人，经老师显式核对后才允许复制使用（绝不自动外发）。
                </Text>
                <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: 4 }}>
                  <TextInput
                    value={parentStuName}
                    onChangeText={setParentStuName}
                    placeholder="学生姓名（必填）"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                  <TextInput
                    value={parentLabel}
                    onChangeText={setParentLabel}
                    placeholder="收件人（如：妈妈）"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                </View>
                <TextInput
                  value={parentDraft}
                  onChangeText={setParentDraft}
                  placeholder="家长沟通草稿（留空自动生成温和模板）"
                  placeholderTextColor={colors.textDim}
                  multiline
                  style={[styles.input, { minHeight: 68, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                />
                <Button title="生成收件人确认卡" loading={parentBusy} onPress={() => void handleCreateParentConfirm()} />
              </View>
            </Card>

            {confirmations.map((c) => (
              <Card key={c.confirmation_id} variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={[typography.callout, { color: colors.text, fontWeight: '600' }]}>
                    {c.student_name} → {c.recipient_label}
                  </Text>
                  <Pill
                    label={
                      c.status === 'recipient_confirmed'
                        ? '已核对收件人'
                        : c.status === 'cancelled'
                          ? '已取消'
                          : '待核对防错发'
                    }
                    tone={c.status === 'recipient_confirmed' ? 'success' : c.status === 'cancelled' ? 'neutral' : 'warning'}
                    size="sm"
                  />
                </View>
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 6, lineHeight: 18 }]}>
                  {c.message_draft}
                </Text>
                {c.status === 'pending_confirm' ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.sm }}>
                    <Button title="核对无误并复制" size="sm" onPress={() => void handleParentDecision(c, 'confirm_recipient')} />
                    <Button title="取消" size="sm" variant="secondary" onPress={() => void handleParentDecision(c, 'cancel')} />
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        ) : null}

        {tab === 'reflection' ? (
          <View style={{ gap: spacing.md }}>
            <Card variant="soft" padding="md">
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  Core 结构化课后复盘流：登记课节 → 捕获完成度 → 写入复盘与调整 → 审阅归档（带修订版本轨迹）。
                </Text>
                <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: 4 }}>
                  <TextInput
                    value={reflTitle}
                    onChangeText={setReflTitle}
                    placeholder="课程名称（如：二元一次方程组）"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 1.4, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                  <TextInput
                    value={reflClass}
                    onChangeText={setReflClass}
                    placeholder="班级"
                    placeholderTextColor={colors.textDim}
                    style={[styles.input, { flex: 0.7, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                  />
                </View>
                <Button title="登记新课节" loading={reflBusy} onPress={() => void handleRegisterReflection()} />
              </View>
            </Card>

            {reflections.map((r) => (
              <Card key={r.reflection_id} variant="soft" padding="md">
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[typography.callout, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                    {r.lesson_title} {r.class_name ? `(${r.class_name})` : ''}
                  </Text>
                  <Pill label={`v${r.revision} · ${r.stage}`} tone={r.stage === 'reviewed' ? 'success' : 'accent'} size="sm" />
                </View>
                <Text style={[typography.caption2, { color: colors.textDim, marginTop: 2 }]}>
                  {r.lesson_date} · 完成度：{r.completion_status}
                </Text>
                {r.reflection_content ? (
                  <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 6, lineHeight: 18 }]}>
                    {r.reflection_content}
                  </Text>
                ) : null}
                {r.stage !== 'reviewed' ? (
                  <View style={{ gap: 8, marginTop: spacing.sm }}>
                    <TextInput
                      value={reflTextById[r.reflection_id] || ''}
                      onChangeText={(txt) => setReflTextById((p) => ({ ...p, [r.reflection_id]: txt }))}
                      placeholder={
                        r.stage === 'registered'
                          ? '可选：补充本节完成情况'
                          : r.stage === 'completion_captured'
                            ? '写下本节复盘要点与下节调整'
                            : '可选：审阅备注'
                      }
                      placeholderTextColor={colors.textDim}
                      style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, color: colors.text }]}
                    />
                    <Button
                      size="sm"
                      title={
                        r.stage === 'registered'
                          ? '下一步：标记完成度'
                          : r.stage === 'completion_captured'
                            ? '下一步：写入复盘正文'
                            : '完成：审阅归档'
                      }
                      loading={reflBusy}
                      onPress={() => void handleAdvanceReflection(r)}
                    />
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  personPick: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  evidenceBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
