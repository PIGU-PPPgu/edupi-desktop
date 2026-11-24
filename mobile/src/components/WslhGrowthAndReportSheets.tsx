import React, { useMemo, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhBatchConfirmGrowthReviewsMutation,
  useWslhClassReportsQuery,
  useWslhConfirmGrowthReviewMutation,
  useWslhGrowthReportsQuery,
  useWslhGrowthReviewsQuery,
  useWslhPublishGrowthReportMutation,
  useWslhUpdateGrowthReviewMutation,
} from '@/api/wslh/queries';
import type {
  WslhClassReportItem,
  WslhGrowthReportJob,
  WslhGrowthReviewItem,
} from '@/api/wslh/types';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  MarkdownText,
  Pill,
  RollingNumber,
  Row,
  SearchField,
  SectionHeader,
  Sheet,
  SkeletonCard,
  TactilePushButton,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

// === Native Module #13: Student Growth Reports (成长档案评语审核与发布) ===

function reviewStatusMeta(status: WslhGrowthReviewItem['status']): {
  label: string;
  tone: 'accent' | 'neutral';
} {
  if (status === 'confirmed') return { label: '已确认', tone: 'neutral' };
  if (status === 'edited') return { label: '已修订', tone: 'accent' };
  return { label: '待核对', tone: 'accent' };
}

function formatGrowthReviewForParent(
  className: string | null,
  jobTitle: string,
  item: WslhGrowthReviewItem,
): string {
  const lines = [
    `${item.studentName}家长您好！以下为${className || '本班'}「${jobTitle}」阶段成长反馈：`,
    '',
    item.content?.summary || '本阶段学习与日常表现平稳。',
  ];
  if (item.content?.strengths?.length) {
    lines.push('', '亮点与优势：');
    item.content.strengths.forEach((s, idx) => lines.push(`${idx + 1}. ${s}`));
  }
  if (item.content?.nextSteps?.length) {
    lines.push('', '下阶段建议：');
    item.content.nextSteps.forEach((s, idx) => lines.push(`${idx + 1}. ${s}`));
  }
  return lines.join('\n');
}

export function WslhGrowthReportSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const [selectedJob, setSelectedJob] = useState<WslhGrowthReportJob | null>(null);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pending'>('all');
  const [editingItem, setEditingItem] = useState<WslhGrowthReviewItem | null>(null);
  const [editSummary, setEditSummary] = useState('');
  const [editStrengths, setEditStrengths] = useState('');
  const [editNextSteps, setEditNextSteps] = useState('');

  const jobsQuery = useWslhGrowthReportsQuery(visible);
  const activeJobId = selectedJob?.jobId || null;
  const reviewsQuery = useWslhGrowthReviewsQuery(activeJobId, visible && Boolean(activeJobId));

  const updateReviewMutation = useWslhUpdateGrowthReviewMutation(activeJobId || '');
  const confirmReviewMutation = useWslhConfirmGrowthReviewMutation(activeJobId || '');
  const batchConfirmMutation = useWslhBatchConfirmGrowthReviewsMutation(activeJobId || '');
  const publishMutation = useWslhPublishGrowthReportMutation();

  const jobs = useMemo(() => (Array.isArray(jobsQuery.data) ? jobsQuery.data : []), [jobsQuery.data]);
  const reviews = useMemo(
    () => (Array.isArray(reviewsQuery.data) ? reviewsQuery.data : []),
    [reviewsQuery.data],
  );

  const stats = useMemo(() => {
    const total = reviews.length;
    const confirmed = reviews.filter((r) => r.status === 'confirmed').length;
    const aiPending = reviews.filter(
      (r) => r.status !== 'confirmed' && r.originalEvaluation?.source === 'ai',
    ).length;
    return { total, confirmed, pending: Math.max(0, total - confirmed), aiPending };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reviews.filter((r) => {
      if (filterMode === 'pending' && r.status === 'confirmed') return false;
      if (!q) return true;
      return r.studentName.toLowerCase().includes(q) || String(r.studentNo ?? '').includes(q);
    });
  }, [filterMode, reviews, search]);

  const openEditReview = (item: WslhGrowthReviewItem) => {
    setEditingItem(item);
    setEditSummary(item.content?.summary || '');
    setEditStrengths((item.content?.strengths || []).join('\n'));
    setEditNextSteps((item.content?.nextSteps || []).join('\n'));
  };

  const handleSaveEdit = async () => {
    if (!activeJobId || !editingItem) return;
    const summary = editSummary.trim();
    const strengths = editStrengths
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const nextSteps = editNextSteps
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!summary || strengths.length === 0 || nextSteps.length === 0) {
      triggerErrorHaptic();
      showToast('总评、亮点优势与下阶段建议均需至少填写 1 条', 'warning');
      return;
    }
    try {
      await updateReviewMutation.mutateAsync({
        studentId: editingItem.studentId,
        revision: editingItem.revision,
        content: { summary, strengths, nextSteps },
      });
      triggerSuccessHaptic();
      showToast(`已修订「${editingItem.studentName}」成长评语`, 'success');
      setEditingItem(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存评语修订失败', 'error');
    }
  };

  const handleConfirmSingle = async (item: WslhGrowthReviewItem) => {
    if (!activeJobId || confirmReviewMutation.isPending) return;
    try {
      await confirmReviewMutation.mutateAsync({
        studentId: item.studentId,
        revision: item.revision,
      });
      triggerSuccessHaptic();
      showToast(`已确认「${item.studentName}」评语`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '确认失败', 'error');
    }
  };

  const handleBatchConfirm = async () => {
    if (!activeJobId || batchConfirmMutation.isPending) return;
    try {
      const res = await batchConfirmMutation.mutateAsync(undefined);
      const aiCount = res.aiRequiresIndividualReview ?? 0;
      triggerSuccessHaptic();
      if (aiCount > 0) {
        showToast(
          `已批量确认 ${res.confirmedNow} 份；另有 ${aiCount} 份 AI 评语需逐条审阅确认`,
          'info',
        );
      } else {
        showToast(`已批量确认 ${res.confirmedNow} 份评语`, 'success');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '批量确认失败', 'error');
    }
  };

  const handlePublishJob = () => {
    if (!activeJobId || !selectedJob) return;
    Alert.alert(
      '发布学期成长档案',
      `确认发布「${selectedJob.title || '成长档案'}」？发布后家长可在小程序查阅本阶段反馈。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认发布',
          onPress: () => {
            void (async () => {
              try {
                await publishMutation.mutateAsync(activeJobId);
                triggerSuccessHaptic();
                showToast('成长档案已发布并同步至小程序', 'success');
                setSelectedJob((prev) => (prev ? { ...prev, status: 'published' } : prev));
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '发布成长档案失败', 'error');
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <>
      <Sheet
        visible={visible}
        title={
          selectedJob
            ? selectedJob.title || '成长档案审阅'
            : `成长档案${activeClassName ? ` · ${activeClassName}` : ''}`
        }
        onClose={() => {
          if (selectedJob) {
            setSelectedJob(null);
            setSearch('');
          } else {
            onClose();
          }
        }}
        trailingLabel={selectedJob ? '返回列表' : undefined}
        onTrailingPress={selectedJob ? () => setSelectedJob(null) : undefined}>
        {selectedJob ? (
          <View style={{ gap: spacing.md }}>
            {/* Live Review Progress Strip */}
            <View
              style={[
                styles.metricRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <View style={styles.metricCell}>
                <RollingNumber
                  value={stats.confirmed}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>已确认</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={stats.pending}
                  lineHeight={24}
                  style={{
                    ...typography.title3,
                    color: stats.pending > 0 ? colors.accent : colors.text,
                    fontWeight: '700',
                  }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>待核对</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={stats.total}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>全班份数</Text>
              </View>
            </View>

            {/* Primary Batch Action or Publish Action */}
            {selectedJob.status === 'published' ? (
              <Card variant="tinted">
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  本批次成长档案已发布。仍可点击下方任意学生一键复制家长反馈文案。
                </Text>
              </Card>
            ) : stats.pending === 0 && stats.total > 0 ? (
              <TactilePushButton
                title={publishMutation.isPending ? '正在发布…' : '全员已确认 · 发布成长档案'}
                icon="paperplane.fill"
                loading={publishMutation.isPending}
                onPress={handlePublishJob}
              />
            ) : stats.pending > 0 ? (
              <TactilePushButton
                title={
                  batchConfirmMutation.isPending
                    ? '正在批量确认…'
                    : stats.aiPending > 0
                      ? `批量确认规则评语（${stats.aiPending} 份 AI 评语需逐条核对）`
                      : `一键批量确认待核对评语（${stats.pending} 份）`
                }
                icon="checkmark.seal"
                loading={batchConfirmMutation.isPending}
                onPress={() => void handleBatchConfirm()}
              />
            ) : null}

            <View style={styles.filterBar}>
              <View style={{ flex: 1 }}>
                <SearchField value={search} onChangeText={setSearch} placeholder="搜索学生姓名" />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  setFilterMode((prev) => (prev === 'all' ? 'pending' : 'all'));
                }}
                style={[
                  styles.filterBtn,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: filterMode === 'pending' ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: filterMode === 'pending' ? colors.accent : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: filterMode === 'pending' ? colors.accent : colors.textMuted,
                      fontWeight: '600',
                    },
                  ]}>
                  {filterMode === 'pending' ? '仅看未确认' : '全部'}
                </Text>
              </Pressable>
            </View>

            {reviewsQuery.isLoading ? (
              <SkeletonCard lines={4} />
            ) : filteredReviews.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {filteredReviews.map((item) => {
                  const meta = reviewStatusMeta(item.status);
                  const isAi = item.originalEvaluation?.source === 'ai';
                  return (
                    <Card key={item.studentId}>
                      <View style={{ gap: 8 }}>
                        <View style={styles.rowBetween}>
                          <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                            {item.studentName}
                            {item.studentNo ? `  #${item.studentNo}` : ''}
                          </Text>
                          {isAi ? <Pill label="AI 生成" tone="neutral" /> : null}
                          <Pill
                            label={meta.label}
                            tone={meta.tone}
                            dot={item.status !== 'confirmed'}
                          />
                        </View>

                        <Text style={[typography.footnote, { color: colors.text }]}>
                          {item.content?.summary || '暂无总评内容'}
                        </Text>

                        {(item.content?.strengths?.length ?? 0) > 0 ? (
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>
                            亮点：{item.content.strengths.join('；')}
                          </Text>
                        ) : null}

                        {(item.content?.nextSteps?.length ?? 0) > 0 ? (
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            建议：{item.content.nextSteps.join('；')}
                          </Text>
                        ) : null}

                        <View style={styles.inlineBtns}>
                          {item.status !== 'confirmed' ? (
                            <Button
                              title="确认评语"
                              icon="checkmark"
                              size="sm"
                              loading={confirmReviewMutation.isPending}
                              onPress={() => void handleConfirmSingle(item)}
                            />
                          ) : null}
                          <Button
                            title="修订"
                            icon="pencil"
                            size="sm"
                            variant="secondary"
                            onPress={() => openEditReview(item)}
                          />
                          <Button
                            title="复制发家长"
                            icon="doc.on.doc"
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                              const txt = formatGrowthReviewForParent(
                                activeClassName,
                                selectedJob.title || '阶段成长档案',
                                item,
                              );
                              void copyTextToClipboard(txt).then((ok) => {
                                if (ok) {
                                  triggerSuccessHaptic();
                                  showToast(`已复制「${item.studentName}」成长评语`, 'success');
                                }
                              });
                            }}
                          />
                        </View>
                      </View>
                    </Card>
                  );
                })}
              </View>
            ) : (
              <EmptyState icon="checkmark.seal" title="当前筛选下暂无评语" />
            )}
          </View>
        ) : jobsQuery.isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </View>
        ) : jobs.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title="学期成长档案批次" />
            <GroupedList variant="flat" footer="点开任意批次可逐生审阅、修订、批量确认与发布。">
              {jobs.map((job) => {
                const jid = job.jobId;
                const confirmed = job.confirmedCount ?? 0;
                const total = job.studentCount ?? 0;
                const isPublished = job.status === 'published';
                const dateStr = job.createdAt ? String(job.createdAt).slice(0, 10) : null;
                return (
                  <Row
                    key={jid}
                    title={job.title || '学期成长档案'}
                    subtitle={[
                      total > 0 ? `已确认 ${confirmed}/${total} 人` : null,
                      dateStr,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    icon="doc.richtext"
                    iconTone={isPublished ? 'neutral' : 'accent'}
                    trailing={
                      <Pill
                        label={isPublished ? '已发布' : '待审阅'}
                        tone={isPublished ? 'neutral' : 'accent'}
                        dot={!isPublished}
                      />
                    }
                    chevron
                    onPress={() => {
                      triggerLightHaptic();
                      setSelectedJob(job);
                    }}
                  />
                );
              })}
            </GroupedList>
          </View>
        ) : (
          <EmptyState
            icon="doc.richtext"
            title="暂无成长档案批次"
            message="在万事留痕小程序发起成长档案生成任务后，这里可直接逐生审阅与一键发布。"
          />
        )}
      </Sheet>

      {/* Inline Review Editor Sheet */}
      <Sheet
        visible={Boolean(editingItem)}
        title={editingItem ? `修订评语 · ${editingItem.studentName}` : '修订评语'}
        onClose={() => setEditingItem(null)}
        trailingLabel={updateReviewMutation.isPending ? '保存中…' : '保存'}
        trailingDisabled={updateReviewMutation.isPending}
        onTrailingPress={() => void handleSaveEdit()}>
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>阶段总评</Text>
            <TextInput
              value={editSummary}
              onChangeText={setEditSummary}
              multiline
              textAlignVertical="top"
              placeholder="输入客观、温暖的成长总评…"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.textArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              亮点与优势（每行一条）
            </Text>
            <TextInput
              value={editStrengths}
              onChangeText={setEditStrengths}
              multiline
              textAlignVertical="top"
              placeholder="例如：课堂主动举手发言，作业书写工整"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.textArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              下阶段建议（每行一条）
            </Text>
            <TextInput
              value={editNextSteps}
              onChangeText={setEditNextSteps}
              multiline
              textAlignVertical="top"
              placeholder="例如：保持每日错题复盘，提升审题细心度"
              placeholderTextColor={colors.textDim}
              style={[
                typography.body,
                styles.textArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>
          <Button
            title={updateReviewMutation.isPending ? '正在保存…' : '保存评语修订'}
            loading={updateReviewMutation.isPending}
            onPress={() => void handleSaveEdit()}
            fullWidth
            size="lg"
          />
        </View>
      </Sheet>
    </>
  );
}

// === Native Module #14: Class Development Report (班级发展报告) ===

export function WslhClassReportSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const [selectedReport, setSelectedReport] = useState<WslhClassReportItem | null>(null);
  const reportsQuery = useWslhClassReportsQuery(visible);
  const reports = useMemo(
    () => (Array.isArray(reportsQuery.data) ? reportsQuery.data : []),
    [reportsQuery.data],
  );

  return (
    <Sheet
      visible={visible}
      title={
        selectedReport
          ? selectedReport.title || selectedReport.examTitle || '班级发展报告'
          : `班级发展报告${activeClassName ? ` · ${activeClassName}` : ''}`
      }
      onClose={() => {
        if (selectedReport) setSelectedReport(null);
        else onClose();
      }}
      trailingLabel={selectedReport ? '返回列表' : undefined}
      onTrailingPress={selectedReport ? () => setSelectedReport(null) : undefined}>
      {selectedReport ? (
        <View style={{ gap: spacing.md }}>
          <Card>
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Pill label={selectedReport.reportType || '班情分析'} tone="accent" />
                {selectedReport.createdAt ? (
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    {String(selectedReport.createdAt).slice(0, 10)}
                  </Text>
                ) : null}
              </View>
              <Text style={[typography.title2, { color: colors.text }]}>
                {selectedReport.title || selectedReport.examTitle || '班级阶段发展报告'}
              </Text>
              <View style={styles.inlineBtns}>
                <Button
                  title="复制全文"
                  icon="doc.on.doc"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const txt = selectedReport.reportText || '';
                    void copyTextToClipboard(txt).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('报告正文已复制', 'success');
                      }
                    });
                  }}
                />
                <Button
                  title="转发分享"
                  icon="square.and.arrow.up"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    triggerLightHaptic();
                    void Share.share({
                      title: selectedReport.title || '班级发展报告',
                      message: selectedReport.reportText || '',
                    });
                  }}
                />
              </View>
            </View>
          </Card>

          <Card variant="soft">
            <MarkdownText content={selectedReport.reportText || '该报告暂无正文内容。'} />
          </Card>
        </View>
      ) : reportsQuery.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : reports.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="历次班级发展报告" />
          <GroupedList variant="flat">
            {reports.map((rep) => {
              const rid = rep.reportId;
              const dateStr = rep.createdAt ? String(rep.createdAt).slice(0, 10) : null;
              return (
                <Row
                  key={rid}
                  title={rep.title || rep.examTitle || '班级发展报告'}
                  subtitle={[rep.reportType, dateStr]
                    .filter(Boolean)
                    .join(' · ')}
                  icon="doc.text.magnifyingglass"
                  iconTone="accent"
                  chevron
                  onPress={() => {
                    triggerLightHaptic();
                    setSelectedReport(rep);
                  }}
                />
              );
            })}
          </GroupedList>
        </View>
      ) : (
        <EmptyState
          icon="doc.text.magnifyingglass"
          title="暂无班级发展报告"
          message="基于考试成绩与日常行为生成班级阶段报告后，可在此原生阅读并一键转发。"
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  metricRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 10,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterBtn: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  textArea: {
    minHeight: 88,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
