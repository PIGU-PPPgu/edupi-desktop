// M98 (#3): Classroom Recording Sticking-Points -> Fused Graph Sync & Tonight 3-Tier Homework Card
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  syncRecordingGraphAndHomeworkApi,
  type RecordingHomeworkSyncResponse,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { queryKeys } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface RecordingHomeworkSyncCardProps {
  workspaceId: string | null;
  recordingId: string | null;
  onOpenChatWithPrompt: (prompt: string) => void;
  quickQuizPrompt?: string | null;
}

export function RecordingHomeworkSyncCard({
  workspaceId,
  recordingId,
  onOpenChatWithPrompt,
  quickQuizPrompt,
}: RecordingHomeworkSyncCardProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [busy, setBusy] = useState(false);
  const [syncingGraph, setSyncingGraph] = useState(false);
  const [launchingDoc, setLaunchingDoc] = useState<'hw' | 'quiz' | null>(null);
  const [result, setResult] = useState<RecordingHomeworkSyncResponse | null>(null);
  const [resultRecId, setResultRecId] = useState<string | null>(null);

  if (!workspaceId || !recordingId) return null;

  const activeResult = result && resultRecId === recordingId ? result : null;

  const handleAnalyze = async () => {
    if (busy || syncingGraph) return;
    setBusy(true);
    try {
      const res = await syncRecordingGraphAndHomeworkApi(workspaceId, {
        recordingId,
        apply: false,
      });
      setResult(res);
      setResultRecId(recordingId);
      triggerSuccessHaptic();
      showToast(
        `已识别 ${res.plan.sticking_points.length} 处课堂卡壳点与三层作业方案`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '分析课堂卡壳点失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCommitGraph = async () => {
    if (syncingGraph || busy) return;
    setSyncingGraph(true);
    try {
      const res = await syncRecordingGraphAndHomeworkApi(workspaceId, {
        recordingId,
        apply: true,
      });
      setResult(res);
      setResultRecId(recordingId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['class-trends-preclass', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
      triggerSuccessHaptic();
      showToast(
        res.inserted_events > 0
          ? `已回流 ${res.inserted_events} 条课堂卡壳点到全班融合图谱`
          : '本节课堂卡壳点已同步在融合图谱中',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '回流融合图谱失败', 'error');
    } finally {
      setSyncingGraph(false);
    }
  };

  return (
    <Card padding="md">
      <View style={{ gap: spacing.sm }}>
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <SymbolIcon name="arrow.triangle.branch" size={14} color={colors.accent} />
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
              课后巩固与练习
            </Text>
          </View>
          {activeResult?.applied ? <Pill label="已回流图谱" tone="success" /> : null}
        </View>

        {!activeResult ? (
          <>
            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
              自动从本节课堂实录与复盘中抽取高频卡壳知识点和易错点，结合全班融合图谱分层，一键回流并出今晚作业。
            </Text>
            <View style={styles.btnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  title={busy ? '正在抽取…' : '抽取卡壳点与分层作业'}
                  icon="sparkles"
                  size="sm"
                  loading={busy}
                  disabled={busy}
                  onPress={() => void handleAnalyze()}
                  fullWidth
                />
              </View>
              {quickQuizPrompt ? (
                <View style={{ flex: 1 }}>
                  <Button
                    title={launchingDoc === 'quiz' ? '生成中…' : '下节 3 题小练'}
                    icon="doc.richtext"
                    size="sm"
                    variant="secondary"
                    loading={launchingDoc === 'quiz'}
                    disabled={launchingDoc !== null}
                    onPress={() => {
                      triggerLightHaptic();
                      setLaunchingDoc('quiz');
                      void triggerHeadlessJob({
                        workspaceId,
                        jobKind: 'warmup_pdf',
                        title: '下节课 3 题随堂小练',
                        prompt: quickQuizPrompt,
                      })
                        .then(() => {
                          triggerSuccessHaptic();
                          showToast('已在后台生成 3 题小练，做好后顶部横幅直接预览打印', 'success');
                        })
                        .catch(() => {
                          onOpenChatWithPrompt(quickQuizPrompt);
                        })
                        .finally(() => setLaunchingDoc(null));
                    }}
                    fullWidth
                  />
                </View>
              ) : null}
            </View>
          </>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {/* Sticking points */}
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                高频卡壳点（{activeResult.plan.sticking_points.length} 处）
              </Text>
              {activeResult.plan.sticking_points.map((sp) => (
                <View
                  key={sp.topic}
                  style={[
                    styles.itemBox,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <View style={styles.headerRow}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                      {sp.topic}
                    </Text>
                    {sp.weak_count_in_graph > 0 ? (
                      <Pill label={`图谱 ${sp.weak_count_in_graph} 人薄弱`} tone="warning" />
                    ) : null}
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                    {sp.misconception}
                  </Text>
                </View>
              ))}
            </View>

            {/* 3-Tier tonight homework */}
            <View style={{ gap: 6 }}>
              <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                今晚三层分层作业方案（{activeResult.plan.class_name}）
              </Text>
              {activeResult.plan.tiers.map((t) => (
                <View
                  key={t.tier_id}
                  style={[
                    styles.itemBox,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <View style={styles.headerRow}>
                    <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                      {t.label}
                    </Text>
                    <Pill label={`${t.student_count} 人`} tone="accent" />
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                    {t.question_plan} · {t.goal}
                  </Text>
                </View>
              ))}
            </View>

            {/* Actions */}
            <View style={styles.btnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  title={
                    syncingGraph
                      ? '回流中…'
                      : activeResult.applied
                        ? '已回流图谱'
                        : '回流融合图谱'
                  }
                  icon="checkmark.circle"
                  size="sm"
                  variant="secondary"
                  disabled={syncingGraph || activeResult.applied}
                  onPress={() => void handleCommitGraph()}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={launchingDoc === 'hw' ? '后台排版中…' : '出今晚分层作业'}
                  icon="doc.richtext"
                  size="sm"
                  loading={launchingDoc === 'hw'}
                  disabled={launchingDoc !== null}
                  onPress={() => {
                    triggerLightHaptic();
                    setLaunchingDoc('hw');
                    void triggerHeadlessJob({
                      workspaceId,
                      jobKind: 'layered_homework',
                      title: `${activeResult.plan.class_name || '本班'} 今晚分层作业`,
                      prompt: activeResult.plan.homework_prompt,
                      className: activeResult.plan.class_name,
                    })
                      .then(() => {
                        triggerSuccessHaptic();
                        showToast('已在后台生成分层作业，无需切进对话，做好直接打印', 'success');
                      })
                      .catch(() => {
                        onOpenChatWithPrompt(activeResult.plan.homework_prompt);
                      })
                      .finally(() => setLaunchingDoc(null));
                  }}
                  fullWidth
                />
              </View>
            </View>
            {quickQuizPrompt ? (
              <Button
                title={launchingDoc === 'quiz' ? '后台生成中…' : '按本节总结生成下节课 3 题小练'}
                icon="doc.richtext"
                size="sm"
                variant="secondary"
                loading={launchingDoc === 'quiz'}
                disabled={launchingDoc !== null}
                onPress={() => {
                  triggerLightHaptic();
                  setLaunchingDoc('quiz');
                  void triggerHeadlessJob({
                    workspaceId,
                    jobKind: 'warmup_pdf',
                    title: `${activeResult.plan.class_name || '本班'} 下节课 3 题小练`,
                    prompt: quickQuizPrompt,
                    className: activeResult.plan.class_name,
                  })
                    .then(() => {
                      triggerSuccessHaptic();
                      showToast('已在后台生成 3 题小练，做好后顶部横幅直接打开', 'success');
                    })
                    .catch(() => {
                      onOpenChatWithPrompt(quickQuizPrompt);
                    })
                    .finally(() => setLaunchingDoc(null));
                }}
                fullWidth
              />
            ) : null}
          </View>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  itemBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
